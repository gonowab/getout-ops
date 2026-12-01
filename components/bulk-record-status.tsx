"use client";

import { useId, useState, type ReactNode } from "react";
import { Button, Select } from "@/components/ui";

type SaveStatus = (ids: string[], status: string) => Promise<{ error?: string; count?: number }>;

export function BulkRecordStatus({ name, statuses, save }: {
  name: string;
  statuses: Record<string, string>;
  save: SaveStatus;
}) {
  const id = useId();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function apply(form: HTMLFormElement | null) {
    if (!form || busy || !status) return;
    const ids = new FormData(form).getAll(name).map(String);
    if (!ids.length) {
      setMessage("Markera de poster du vill ändra.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const result = await save(ids, status);
      if (result.error) {
        setMessage(result.error);
        return;
      }
      form.reset();
      setMessage(result.count === 1 ? "Status ändrad för 1 post."
        : result.count ? `Status ändrad för ${result.count} poster.` : "De markerade posterna har redan vald status.");
    } catch {
      setMessage("Statusen kunde inte sparas. Försök igen.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="mb-4 flex flex-wrap items-end gap-3">
    <label htmlFor={id} className="grid gap-1 text-sm font-medium">
      Ny status för markerade
      <Select id={id} value={status} disabled={busy} onChange={(event) => {
        setStatus(event.target.value);
        setMessage("");
      }}>
        <option value="">Välj status</option>
        {Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </Select>
    </label>
    <Button type="button" disabled={!status || busy} onClick={(event) => void apply(event.currentTarget.form)}>
      {busy ? "Sparar…" : "Ändra status"}
    </Button>
    <p role="status" className="w-full text-sm text-muted empty:hidden">{message}</p>
  </div>;
}

export function RecordSelectionForm({ children }: { children: ReactNode }) {
  return <form onSubmit={(event) => event.preventDefault()}>{children}</form>;
}
