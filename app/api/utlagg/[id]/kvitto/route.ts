import { getCurrentUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { canManageExpenses } from "@/lib/expense-access";
import { expenseIdPattern, formatExpenseAmount } from "@/lib/expenses";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const { id } = await params;
  if (!user || !canManageExpenses(user) || !expenseIdPattern.test(id)) return new Response(null, { status: 404 });
  const [receipt] = await sql<{ file_name: string; content_type: string; content: Buffer; person: string; amount_ore: number }[]>`
    select r.file_name, r.content_type, r.content, e.person, e.amount_ore
    from public.expense_receipts r join public.expenses e on e.id = r.expense_id
    where e.id = ${id} order by r.created_at, r.id limit 1`;
  if (!receipt) return new Response(null, { status: 404 });
  const disposition = receipt.content_type === "image/jpeg" && !new URL(request.url).searchParams.has("download")
    ? "inline" : "attachment";
  const filename = receipt.file_name || `kvitto ${receipt.person} ${formatExpenseAmount(receipt.amount_ore)}`;
  return new Response(new Uint8Array(receipt.content), {
    headers: {
      "Content-Type": receipt.content_type,
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
