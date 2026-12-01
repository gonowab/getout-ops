import Link from "next/link";
import { ButtonLink, PageHeader, cn } from "@/components/ui";
import { sql } from "@/lib/db";
import { requireExpenseManager } from "@/lib/expense-access";
import { formatExpenseAmount, type MileageStatus } from "@/lib/expenses";
import type { mileageAmounts } from "@/lib/mileage";
import { shortDate } from "@/lib/format";
import { MileagePayoutSummary } from "./payout-summary";
import { MileageExportSelection } from "./export-selection";

const groups = [
  ["pending", "Att ersätta", "bg-warn-soft text-warn"],
  ["due", "Ska betalas ut", "bg-brand-soft text-brand-strong"],
  ["paid", "Utbetalda", "bg-brand-soft text-brand-strong"],
  ["rejected", "Avslagna", "bg-danger-soft text-danger"],
] as const;

export default async function MileageManagementPage() {
  await requireExpenseManager();
  const claims = await sql<{
    id: string; driver: string; origin: string; destination: string; travel_date: string;
    distance_tenths: number; amounts: ReturnType<typeof mileageAmounts>; status: MileageStatus;
  }[]>`
    select id, driver, origin, destination, travel_date, distance_tenths, status, amounts
    from public.mileage_claims order by travel_date desc, created_at desc, id desc`;

  return (
    <>
      <PageHeader title="Hantera körersättning" actions={<ButtonLink href="/korersattning">Tillbaka</ButtonLink>} />
      <MileageExportSelection>
        <div className="space-y-5">
          {groups.map(([status, label, tone]) => {
            const rows = claims.filter((claim) => claim.status === status);
            return (
              <section key={status} aria-labelledby={`mileage-${status}`} className="overflow-hidden rounded-lg border border-line bg-surface">
                <div className={cn("flex flex-wrap items-baseline justify-between gap-2 px-4 py-3", tone)}>
                  <h2 id={`mileage-${status}`} className="font-semibold">{label} <span className="font-normal">· {rows.length}</span></h2>
                  {status !== "due" && <strong>{formatExpenseAmount(rows.reduce((sum, claim) => sum + claim.amounts.totalOre, 0))}</strong>}
                </div>
                {status === "due" && <MileagePayoutSummary amounts={rows.map((claim) => claim.amounts)} />}
                {rows.length === 0 ? <p className="px-4 py-3 text-muted">Inga resor i den här gruppen.</p> : (
                  <ul className="divide-y divide-line">
                    {rows.map((claim) => (
                      <li key={claim.id} className="flex items-stretch">
                        <label className="grid w-11 shrink-0 cursor-pointer place-items-center border-r border-line hover:bg-hover">
                          <input type="checkbox" name="resor" value={claim.id}
                            aria-label={`Välj resan ${claim.travel_date}, ${claim.driver}, ${claim.origin} till ${claim.destination}`} />
                        </label>
                        <Link href={`/korersattning/hantera/${claim.id}`} className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 hover:bg-hover">
                          <div className="min-w-0">
                            <p className="break-words font-medium">{claim.origin} → {claim.destination}</p>
                            <p className="text-xs text-muted">{claim.driver} · {shortDate(claim.travel_date)} · {(claim.distance_tenths / 10).toLocaleString("sv-SE")} km</p>
                          </div>
                          <strong>{formatExpenseAmount(claim.amounts.totalOre)}</strong>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </MileageExportSelection>
    </>
  );
}
