export const expensePeople = ["Noah", "Ludvig", "Oskar", "Filip"] as const;
export const mileageStatuses = {
  pending: "Att ersätta",
  due: "Ska betalas ut",
  paid: "Utbetald",
  rejected: "Avslagen",
} as const;

export const expenseStatuses = {
  pending: mileageStatuses.pending,
  booked_unpaid: "Bokförd skuld – ej betald",
  paid: mileageStatuses.paid,
  rejected: mileageStatuses.rejected,
} as const;

export type MileageStatus = keyof typeof mileageStatuses;
export type ExpenseStatus = keyof typeof expenseStatuses;
export const imageReceiptMaxBytes = 900_000;
export const pdfReceiptMaxBytes = 4_000_000;
export const pdfReceiptType = "application/pdf";
export const pdfReceiptHeader = "%PDF-";
export const expenseReceiptMaxFiles = 10;

export async function readExpenseReceipt(file: File) {
  if (!file || file.size < 4) throw new Error("Filen är tom eller kunde inte läsas.");
  const isPdf = file.type === pdfReceiptType || file.name.toLowerCase().endsWith(".pdf");
  if (isPdf && file.size > pdfReceiptMaxBytes) throw new Error("PDF-filen får vara högst 4 MB.");
  if (!isPdf && (file.type !== "image/jpeg" || file.size > imageReceiptMaxBytes)) {
    throw new Error("Bifoga en JPG-bild eller PDF. JPG-bilder får vara högst 900 kB.");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const validImage = file.type === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9;
  if (!validImage && !(isPdf && isPdfReceipt(bytes))) throw new Error("Filen kunde inte läsas. Välj en annan JPG-bild eller PDF.");
  return { bytes, contentType: isPdf ? pdfReceiptType : "image/jpeg" };
}

export function isPdfReceipt(bytes: Uint8Array) {
  const decoder = new TextDecoder();
  const header = decoder.decode(bytes.subarray(0, 8));
  const tail = decoder.decode(bytes.subarray(-1024));
  return /^%PDF-[12]\.\d$/.test(header) && /%%EOF[\t\n\f\r ]*$/.test(tail);
}

export const expenseIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseExpenseAmount(input: string) {
  const match = /^(\d{1,6})(?:[,.](\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  const ore = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return ore > 0 ? ore : null;
}

const currency = new Intl.NumberFormat("sv-SE", { style: "currency", currency: "SEK" });
export const formatExpenseAmount = (ore: number) => currency.format(ore / 100);
