"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Printer, Truck } from "lucide-react";
import { Button, buttonClass, cn } from "@/components/ui";
import { useToast } from "@/components/toast";
import { bookWithPostnord, type BookResult } from "@/lib/actions/shipping";
import { ShippingFields } from "@/components/shipping-fields";
import { shippingDetailsSchema, type ShippingDetails } from "@/lib/shipping-details";
import { orderRef } from "@/lib/labels";

type Row = { id: string; orderNumber: number; name: string; city: string | null; qty: number; ready: boolean; shippingDetails: ShippingDetails };

/** "Att packa": boka flera ordrar hos PostNord på en gång och skriv ut etiketterna */
export function PostnordBatch({
  rows,
  bookedToday,
  bookingBlocked,
}: {
  rows: Row[];
  bookedToday: number[];
  bookingBlocked: string | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const running = useRef(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const pending = progress !== null;
  const [interruption, setInterruption] = useState("");
  // Inget är ikryssat från början: varje bokning är en riktig, betald försändelse
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const readyIds = rows.filter((r) => r.ready).map((r) => r.id);
  const allSelected = readyIds.length > 0 && readyIds.every((id) => selected.has(id));
  const [details, setDetails] = useState<Record<string, ShippingDetails>>({});
  const [result, setResult] = useState<BookResult | null>(null);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const book = async (smallLabel = false) => {
    if (running.current || bookingBlocked) return;
    const queue = rows.filter((r) => r.ready && selected.has(r.id)).sort((a, b) => a.orderNumber - b.orderNumber);
    if (!queue.length) return;
    running.current = true;
    try {
      const bookingDetails: Record<string, ShippingDetails> = {};
      for (const row of queue) {
        const parsed = shippingDetailsSchema.safeParse(details[row.id] ?? row.shippingDetails);
        if (!parsed.success) {
          toast({ kind: "error", text: `${orderRef(row.orderNumber)}: ${parsed.error.issues[0].message}` });
          return;
        }
        bookingDetails[row.id] = parsed.data;
      }
      setResult(null);
      setInterruption("");
      setProgress({ done: 0, total: queue.length });
      const combined: BookResult = { ok: true, booked: [], failed: [] };
      // Korta anrop under serverns gräns på 50. Gör aldrig automatiska omförsök vid oklart svar.
      const size = 10;
      for (let i = 0; i < queue.length; i += size) {
        const group = queue.slice(i, i + size);
        const ids = group.map((r) => r.id);
        const fields = Object.fromEntries(ids.map((id) => [id, bookingDetails[id]]));
        try {
          const res = await bookWithPostnord(ids, fields, smallLabel);
          combined.booked.push(...res.booked);
          combined.failed.push(...res.failed);
          combined.ok &&= res.ok;
          const reported = new Set([...res.booked, ...res.failed].map((r) => r.orderNumber));
          if (group.some((r) => !reported.has(r.orderNumber))) throw new Error("Ofullständigt svar");
        } catch {
          const refs = group.map((r) => orderRef(r.orderNumber)).join(", ");
          setInterruption(`Bokningen avbröts. Kontrollera dessa ordrar hos PostNord innan du försöker igen: ${refs}. Antal kvar som inte påbörjats: ${queue.length - i - group.length}.`);
          combined.ok = false;
          break;
        }
        setProgress({ done: i + group.length, total: queue.length });
      }
      setResult(combined);
      setSelected(new Set());
      if (combined.booked.length) toast({ kind: "ok", text: `${combined.booked.length} bokade hos PostNord` });
      if (combined.failed.length) toast({ kind: "error", text: `${combined.failed.length} ordrar behöver kontrolleras` });
      router.refresh();
    } finally {
      running.current = false;
      setProgress(null);
    }
  };

  const labelLink = (numbers: number[]) => `/api/etiketter?ordrar=${numbers.join(",")}`;
  const justBooked = result?.booked.map((b) => b.orderNumber) ?? [];

  if (rows.length === 0 && bookedToday.length === 0 && !result && !pending) return null;

  return (
    <section className="mb-6 rounded-xl border border-line p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[14px] font-semibold text-ink">Boka hos PostNord</h2>
          <p className="text-[12px] text-muted">
            {bookingBlocked ??
              "Home Small Prio. Spårningsnumret läggs in i Shopify och kunden får ett mejl direkt. Ordern ligger kvar under Att packa tills du markerar den som skickad."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {bookedToday.length ? (
            <a href={labelLink(bookedToday)} target="_blank" rel="noreferrer" className={buttonClass("secondary")}>
              <Printer className="size-3.5" /> Dagens etiketter ({bookedToday.length})
            </a>
          ) : null}
          {bookedToday.length ? (
            <a href={`${labelLink(bookedToday)}&jul=1`} target="_blank" rel="noreferrer" className={buttonClass("secondary")}>
              <Printer className="size-3.5" /> Dagens juletiketter ({bookedToday.length})
            </a>
          ) : null}
          {readyIds.length ? (
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => setSelected(allSelected ? new Set() : new Set(readyIds))}
            >
              {allSelected ? "Avmarkera alla" : "Markera alla"}
            </Button>
          ) : null}
          {rows.length ? (
            <Button variant="primary" onClick={() => book()} disabled={pending || selected.size === 0 || Boolean(bookingBlocked)}>
              <Truck className="size-3.5" />
              {pending ? "Bokar…" : `Boka ${selected.size} st`}
            </Button>
          ) : null}
          {rows.length ? (
            <Button variant="secondary" onClick={() => book(true)} disabled={pending || selected.size === 0 || Boolean(bookingBlocked)}>
              <Truck className="size-3.5" /> Boka med liten etikett
            </Button>
          ) : null}
        </div>
      </div>

      {progress && (
        <div role="status" className="mb-3 text-[13px]">
          PostNord har behandlat {progress.done} av {progress.total} ordrar. Håll sidan öppen tills bokningen är klar.
          <progress className="mt-1 block w-full" value={progress.done} max={progress.total} />
        </div>
      )}
      {interruption && <p role="alert" className="mb-3 text-[13px] text-danger">{interruption}</p>}
      {result && (justBooked.length || result.failed.length) ? (
        <div className="mb-3 flex flex-col gap-2 rounded-lg bg-canvas p-3 text-[13px]">
          {justBooked.length ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-ink">{justBooked.length} bokade.</span>
              <a href={labelLink(justBooked)} target="_blank" rel="noreferrer" className={buttonClass("primary", "sm")}>
                <Printer className="size-3.5" /> Skriv ut etiketterna
              </a>
              <a href={`${labelLink(justBooked)}&jul=1`} target="_blank" rel="noreferrer" className={buttonClass("secondary", "sm")}>
                <Printer className="size-3.5" /> Skriv ut med julhälsning
              </a>
            </div>
          ) : null}
          {result.failed.map((f) => (
            <div key={f.orderNumber} className="text-danger">
              {orderRef(f.orderNumber)}: {f.error}
            </div>
          ))}
        </div>
      ) : null}

      {rows.length ? (
        <ul className="flex flex-col divide-y divide-line text-[13px]">
          {rows.map((r) => (
            <li key={r.id}>
              <label className={cn("flex items-center gap-3 py-2", !r.ready && "opacity-60")}>
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--color-ink,black)]"
                  checked={selected.has(r.id)}
                  disabled={!r.ready || pending}
                  onChange={() => toggle(r.id)}
                />
                <span className="w-16 font-medium text-ink">{orderRef(r.orderNumber)}</span>
                <span className="min-w-0 flex-1 truncate text-ink">
                  {r.name}
                  {r.city ? <span className="text-muted">, {r.city}</span> : null}
                </span>
                <span className="tabular text-muted">{r.ready ? `${r.qty} st` : "Adress saknas"}</span>
              </label>
              {selected.has(r.id) ? (
                <div className="pb-4 pl-7">
                  <ShippingFields id={`batch-shipping-${r.id}`} value={details[r.id] ?? r.shippingDetails}
                    onChange={(value) => setDetails((prev) => ({ ...prev, [r.id]: value }))} disabled={pending} />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-muted">Inga ordrar kvar att boka.</p>
      )}
    </section>
  );
}
