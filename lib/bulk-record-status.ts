import "server-only";
import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { requireExpenseManager } from "@/lib/expense-access";
import { expenseIdPattern, expenseStatuses, mileageStatuses } from "@/lib/expenses";

export async function saveBulkRecordStatus(kind: "expense" | "mileage", rawIds: unknown[], status: string) {
  await requireExpenseManager();
  const mileage = kind === "mileage";
  const statuses = mileage ? mileageStatuses : expenseStatuses;
  if (!Object.hasOwn(statuses, status)) return { error: "Välj en giltig status." };
  if (!Array.isArray(rawIds) || !rawIds.length || rawIds.length > 500 ||
      rawIds.some((id) => typeof id !== "string" || !expenseIdPattern.test(id))) {
    return { error: "Markera mellan 1 och 500 poster." };
  }
  const ids = [...new Set((rawIds as string[]).map((id) => id.toLowerCase()))];
  const overview = mileage ? "/korersattning/hantera" : "/utlagg/hantera";
  const table = mileage ? sql`public.mileage_claims` : sql`public.expenses`;

  try {
    const changed = await sql.begin(async (tx) => {
      const rows = await tx<{ id: string }[]>`
        select id from ${table} where id in ${tx(ids)} order by id for update`;
      if (rows.length !== ids.length) return null;
      return tx<{ id: string }[]>`
        update ${table} set status = ${status}, status_updated_at = now()
        where id in ${tx(ids)} and status <> ${status}
        returning id`;
    });
    if (!changed) return { error: "En markerad post saknas eller är låst för statusändring. Uppdatera listan och välj igen." };
    if (changed.length) {
      revalidatePath(overview);
      for (const { id } of changed) revalidatePath(`${overview}/${id}`);
    }
    return { count: changed.length };
  } catch {
    return { error: "Statusen kunde inte sparas. Försök igen." };
  }
}
