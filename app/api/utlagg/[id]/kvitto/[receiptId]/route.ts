import { getCurrentUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { canManageExpenses } from "@/lib/expense-access";
import { expenseIdPattern } from "@/lib/expenses";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; receiptId: string }> }) {
  const user = await getCurrentUser();
  const { id, receiptId } = await params;
  if (!user || !canManageExpenses(user) || !expenseIdPattern.test(id) || !expenseIdPattern.test(receiptId)) {
    return new Response(null, { status: 404 });
  }
  const [receipt] = await sql<{ file_name: string; content_type: string; content: Buffer }[]>`
    select file_name, content_type, content from public.expense_receipts where expense_id = ${id} and id = ${receiptId}`;
  if (!receipt) return new Response(null, { status: 404 });
  const isImage = receipt.content_type === "image/jpeg";
  return new Response(new Uint8Array(receipt.content), {
    headers: {
      "Content-Type": receipt.content_type,
      "Content-Disposition": `${isImage ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(receipt.file_name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
