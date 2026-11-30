import { notFound } from "next/navigation";
import { ButtonLink, PageHeader } from "@/components/ui";
import { sql } from "@/lib/db";
import { requireExpenseManager } from "@/lib/expense-access";
import { expenseIdPattern } from "@/lib/expenses";
import { todayISO } from "@/lib/format";
import type { MileageAddress, MileagePerson, MileageTripKind } from "@/lib/mileage";
import { MileageWizard } from "../../../ny/wizard";

export default async function EditMileagePage({ params }: { params: Promise<{ id: string }> }) {
  await requireExpenseManager();
  const { id } = await params;
  if (!expenseIdPattern.test(id)) notFound();

  const [trip] = await sql<{
  id: string; version: string; driver: string; travel_date: string; origin: string; destination: string;
  distance_tenths: number; purpose: string; trip_kind: MileageTripKind | null; fuel_ore: number;
  fuel_payer: string | null; recipients: MileagePerson[];
  }[]>`
    select id, xmin::text as version, driver, travel_date, origin, destination, distance_tenths,
      purpose, trip_kind, fuel_ore, fuel_payer, recipients
    from public.mileage_claims
    where id = ${id} and status <> 'paid'
  `;
  if (!trip) notFound();

  const addresses = await sql<MileageAddress[]>`select id, name, address from public.mileage_addresses order by name`;
  return <>
    <PageHeader title="Redigera resa" actions={<ButtonLink href={`/korersattning/hantera/${id}`}>Avbryt</ButtonLink>} />
    <MileageWizard trip={trip} initialAddresses={addresses} today={todayISO()} routeEnabled={Boolean(process.env.GOOGLE_ROUTES_API_KEY)} />
  </>;
}
