import { expensePeople, formatExpenseAmount } from "@/lib/expenses";
import type { mileageAmounts } from "@/lib/mileage";

export function MileagePayoutSummary({ amounts }: { amounts: ReturnType<typeof mileageAmounts>[] }) {
  const people = expensePeople.map((person) => ({ person, fuel: 0, shared: 0, total: 0, included: false }));
  for (const trip of amounts) {
    for (const payout of trip.payouts) {
      const row = people.find(({ person }) => person === payout.person);
      if (!row) continue;
      row.fuel += payout.fuel;
      row.shared += payout.shared;
      row.total += payout.total;
      row.included = true;
    }
  }

  return (
    <div className="space-y-4 border-b border-line px-4 py-4">
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {([
          ["Totalt att betala ut", people.reduce((sum, row) => sum + row.total, 0)],
          ["Reserverat för bensin", people.reduce((sum, row) => sum + row.fuel, 0)],
          ["Kvar att dela på", people.reduce((sum, row) => sum + row.shared, 0)],
        ] as const).map(([label, amount]) => (
          <div key={label} className="rounded-md bg-canvas px-3 py-2">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="font-semibold tabular">{formatExpenseAmount(amount)}</dd>
          </div>
        ))}
      </dl>
      {amounts.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="mb-2 text-left font-semibold">Att betala per person</caption>
            <thead>
              <tr className="border-b border-line text-muted">
                <th scope="col" className="py-2 pr-3 text-left">Person</th>
                <th scope="col" className="px-2 py-2 text-right">Bensin</th>
                <th scope="col" className="px-2 py-2 text-right">Andel av resten</th>
                <th scope="col" className="py-2 pl-3 text-right">Totalt att få</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {people.filter((row) => row.included).map((row) => (
                <tr key={row.person}>
                  <th scope="row" className="py-2 pr-3 text-left font-medium">{row.person}</th>
                  <td className="whitespace-nowrap px-2 py-2 text-right tabular">{formatExpenseAmount(row.fuel)}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right tabular">{formatExpenseAmount(row.shared)}</td>
                  <td className="whitespace-nowrap py-2 pl-3 text-right font-semibold tabular">{formatExpenseAmount(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
