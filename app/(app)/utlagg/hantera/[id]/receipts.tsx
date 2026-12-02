"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button, Input } from "@/components/ui";
import { addExpenseReceipts, deleteExpenseReceipt } from "@/lib/actions/expenses";

type Receipt = { id: string; file_name: string; content_type: string };

export function ExpenseReceipts({ expenseId, receipts }: { expenseId: string; receipts: Receipt[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const selected = (formElement.elements.namedItem("files") as HTMLInputElement).files;
    if (!selected?.length) { setError("Välj minst en PDF eller JPG-bild."); return; }
    if (selected.length > 10) { setError("Du kan lägga till högst 10 filer åt gången."); return; }
    const files = Array.from(selected);
    setBusy(true);
    setError("");
    try {
      for (const file of files) {
        const form = new FormData();
        form.set("id", expenseId);
        form.set("files", file, file.name);
        const result = await addExpenseReceipts(form);
        if (result) { setError(`${file.name}: ${result}`); router.refresh(); return; }
      }
      formElement.reset();
      router.refresh();
    } catch { setError("Filerna kunde inte läggas till. Försök igen."); router.refresh(); }
    finally { setBusy(false); }
  }

  async function remove(receiptId: string) {
    setBusy(true);
    setError("");
    try {
      const result = await deleteExpenseReceipt(expenseId, receiptId);
      if (result) setError(result);
      else router.refresh();
    } catch { setError("Bilagan kunde inte tas bort. Försök igen."); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <ul className="space-y-3">
        {receipts.map((receipt) => {
          const href = `/api/utlagg/${expenseId}/kvitto/${receipt.id}`;
          return (
            <li key={receipt.id} className="flex items-center justify-between gap-3 rounded-lg border border-line p-3">
              <div className="min-w-0">
                {receipt.content_type === "image/jpeg" && <a href={href} target="_blank" rel="noreferrer" className="block w-fit">
                  {/* eslint-disable-next-line @next/next/no-img-element -- Bilagan kräver inloggad session. */}
                  <img src={href} alt={`Förhandsvisning av ${receipt.file_name}`} className="mb-2 max-h-56 max-w-full rounded-md border border-line object-contain" />
                </a>}
                <a href={href} target="_blank" rel="noreferrer" className="break-all text-sm font-medium underline">{receipt.file_name}</a>
                <p className="text-xs text-muted">{receipt.content_type === "application/pdf" ? "PDF" : "JPG-bild"}</p>
              </div>
              <Button type="button" disabled={busy} onClick={() => void remove(receipt.id)} className="shrink-0 text-danger">Ta bort</Button>
            </li>
          );
        })}
      </ul>
      <form onSubmit={add} className="space-y-3 border-t border-line pt-4">
        <label htmlFor="expense-receipt-files" className="block text-sm font-medium">Lägg till PDF eller JPG-bilder</label>
        <Input id="expense-receipt-files" name="files" type="file" multiple accept=".pdf,application/pdf,image/jpeg" disabled={busy}
          className="h-auto py-2 max-md:min-h-11 max-md:min-w-0" />
        <p className="text-xs text-muted">Upp till 10 filer åt gången. PDF högst 4 MB och JPG högst 900 kB per fil.</p>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button type="submit" variant="primary" disabled={busy}>{busy ? "Sparar…" : "Lägg till filer"}</Button>
      </form>
    </div>
  );
}
