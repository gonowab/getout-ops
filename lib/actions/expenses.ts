"use server";

import { revalidatePath } from "next/cache";
import { saveBulkRecordStatus } from "@/lib/bulk-record-status";
import { requireUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { requireExpenseManager } from "@/lib/expense-access";
import { expenseIdPattern, expensePeople, expenseReceiptMaxFiles, expenseStatuses, parseExpenseAmount, readExpenseReceipt } from "@/lib/expenses";

export async function submitExpense(form: FormData) {
  const user = await requireUser();
  const id = form.get("id");
  const person = form.get("person");
  const reason = String(form.get("reason") ?? "").trim();
  const amount = parseExpenseAmount(String(form.get("amount") ?? ""));
  const file = form.get("receipt");

  if (typeof id !== "string" || !expenseIdPattern.test(id)) return "Formuläret kunde inte läsas. Öppna Nytt utlägg igen.";
  if (!expensePeople.some((name) => name === person)) return "Välj vem som gjorde utlägget.";
  if (!reason || reason.length > 160) return "Ange en anledning på högst 160 tecken.";
  if (amount === null) return "Ange ett giltigt belopp i kronor.";
  if (!(file instanceof File)) {
    return "Lägg till kvittot som bild eller PDF.";
  }
  let receipt: Awaited<ReturnType<typeof readExpenseReceipt>>;
  try { receipt = await readExpenseReceipt(file); }
  catch (error) { return error instanceof Error ? error.message : "Kvittot kunde inte läsas."; }

  let saved: { expense_number: string } | undefined;
  try {
    saved = await sql.begin(async (tx) => {
      const [created] = await tx<{ expense_number: string }[]>`
        insert into public.expenses (id, person, reason, amount_ore, receipt, submitted_by)
        values (${id}, ${person}, ${reason}, ${amount}, ${Buffer.from(receipt.bytes)}, ${user.id})
        on conflict (id) do nothing returning expense_number`;
      if (created) {
        await tx`insert into public.expense_receipts ${tx({
          expense_id: id, file_name: file.name.slice(0, 255) || "kvitto.jpg",
          content_type: receipt.contentType, content: Buffer.from(receipt.bytes),
        })}`;
        return created;
      }
      const [existing] = await tx<{ expense_number: string }[]>`
        select expense_number from public.expenses where id = ${id} and submitted_by = ${user.id}`;
      return existing;
    });
    if (!saved) return "Utlägget kunde inte sparas. Öppna Nytt utlägg igen.";
  } catch (error) {
    console.error("[expenses] Kunde inte spara utlägg", error instanceof Error ? error.message : "");
    return "Det gick inte att spara utlägget. Dina uppgifter finns kvar så att du kan försöka igen.";
  }
  revalidatePath("/utlagg/hantera");
  return { expenseNumber: saved.expense_number };
}

export async function addExpenseReceipts(form: FormData) {
  await requireExpenseManager();
  const id = form.get("id");
  const files = form.getAll("files").filter((file): file is File => file instanceof File && file.size > 0);
  if (typeof id !== "string" || !expenseIdPattern.test(id)) return "Välj ett giltigt utlägg.";
  if (!files.length) return "Välj minst en PDF eller JPG-bild.";
  if (files.length > expenseReceiptMaxFiles) return `Du kan lägga till högst ${expenseReceiptMaxFiles} filer åt gången.`;
  try {
    const receipts = await Promise.all(files.map(async (file) => ({
      file_name: file.name.slice(0, 255) || "kvitto.jpg",
      ...await readExpenseReceipt(file),
    })));
    const [expense] = await sql<{ id: string }[]>`select id from public.expenses where id = ${id}`;
    if (!expense) return "Utlägget hittades inte.";
    await sql`insert into public.expense_receipts ${receipts.map((receipt) => ({
      expense_id: id, file_name: receipt.file_name, content_type: receipt.contentType, content: Buffer.from(receipt.bytes),
    }))}`;
  } catch (error) {
    return error instanceof Error ? error.message : "Filerna kunde inte läggas till.";
  }
  revalidatePath(`/utlagg/hantera/${id}`);
  return null;
}

export async function deleteExpenseReceipt(expenseId: string, receiptId: string) {
  await requireExpenseManager();
  if (!expenseIdPattern.test(expenseId) || !expenseIdPattern.test(receiptId)) return "Bilagan kunde inte hittas.";
  const [deleted] = await sql<{ id: string }[]>`
    delete from public.expense_receipts where id = ${receiptId} and expense_id = ${expenseId} returning id`;
  if (!deleted) return "Bilagan kunde inte hittas.";
  revalidatePath(`/utlagg/hantera/${expenseId}`);
  return null;
}

export async function updateExpenseStatus(id: string, previous: string, _: string | null, form: FormData) {
  await requireExpenseManager();
  const status = form.get("status");
  if (!expenseIdPattern.test(id) || typeof status !== "string" || !Object.hasOwn(expenseStatuses, status)) {
    return "Välj en giltig status.";
  }
  try {
    const [updated] = await sql<{ id: string }[]>`
      update public.expenses set status = ${status}, status_updated_at = now()
      where id = ${id} and status = ${previous} and status <> ${status}
      returning id`;
    if (!updated) {
      revalidatePath(`/utlagg/hantera/${id}`);
      return "Statusen kunde inte ändras. Kontrollera den aktuella statusen.";
    }
  } catch {
    return "Statusen kunde inte sparas. Försök igen.";
  }
  revalidatePath("/utlagg/hantera");
  revalidatePath(`/utlagg/hantera/${id}`);
  return null;
}

export async function updateExpenseStatuses(ids: string[], status: string) {
  return saveBulkRecordStatus("expense", ids, status);
}
