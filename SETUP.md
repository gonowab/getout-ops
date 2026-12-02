# Driftsättning – GetOut Operations

Engångsuppsättning, ca 20 minuter. Nycklar och lösenord läggs bara in i Supabase och Vercel, aldrig i koden eller i chatten.

## 1. Supabase – databas och inloggning

1. Skapa ett projekt på supabase.com: namn `getout-ops`, region **Stockholm (North EU)**. Spara databaslösenordet i en lösenordshanterare.
2. Öppna **SQL Editor** → New query → klistra in hela `supabase/migrations/0001_init.sql` → **Run**.
3. Vill ni prova med testdata först: kör `supabase/seed.sql` på samma sätt.
   Inför skarp start rensar ni den med `supabase/clear_test_data.sql`.
4. **Authentication → Sign In / Providers**: stäng av *Allow new users to sign up*.
5. **Authentication → Users → Add user → Create new user**: lägg in er fyra med e-post och ett tillfälligt lösenord, och kryssa i *Auto Confirm User*. Var och en byter lösenord under Inställningar i appen.

## 2. Hämta värdena som Vercel behöver

| Variabel i Vercel | Var den finns i Supabase |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project Settings → API (eller *Connect*): Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Project Settings → API Keys: *Publishable key* (heter *anon* på äldre projekt – då används `NEXT_PUBLIC_SUPABASE_ANON_KEY`) |
| `SUPABASE_SECRET_KEY` | Project Settings → API Keys: *Secret key* (heter *service_role* på äldre projekt – då används `SUPABASE_SERVICE_ROLE_KEY`) |
| `DATABASE_URL` | Knappen **Connect** → *Transaction pooler* (port 6543). Byt `[YOUR-PASSWORD]` mot databaslösenordet. |

Secret key och databaslösenordet ger full åtkomst. De ska bara in i Vercel.

## 3. Vercel – driftsättning

1. Logga in på vercel.com med GitHub → **Add New → Project** → importera `getout-ops`.
2. Lägg in de fyra variablerna ovan under **Environment Variables** innan ni trycker **Deploy**.
3. Klart. Varje push till `main` driftsätts automatiskt.

Appen visar inte sidor för sökmotorer, och Supabase publika API är avstängt för alla tabeller – all data går via appens server.

## Shopify (ordrar från webbshoppen)

1. Kör `supabase/migrations/0002_shopify.sql` i Supabase SQL Editor (en gång).
2. Shopify-admin → **Inställningar → Aviseringar → Webhooks** → **Skapa webhook**, tre gånger:
   - Händelse: *Orderskapande*, *Orderuppdatering* respektive *Orderavbokning*
   - Format: JSON
   - URL: `https://getout-ops.vercel.app/api/webhooks/shopify`
3. Under listan står *"Dina webhooks kommer att signeras med …"*. Kopiera nyckeln och lägg in den i Vercel som
   `SHOPIFY_WEBHOOK_SECRET` (typ Secret). Driftsätt om.
4. Testa med **Skicka testavisering** på en webhook. Den syns under Inställningar → Senast från Shopify.

Nya ordrar hamnar under Att packa. Markeras de som skickade i Shopify (t.ex. via Synca) ligger de kvar
under Att packa – de blir Skickade här och dras från lagret först när man klickar Markera skickad.
Avbryts de i Shopify blir de Makulerade. Äldre, redan skickade ordrar importeras aldrig.
En öppen äldre order hämtas in genom att man ändrar den i Shopify, t.ex. lägger till en tagg.

## Frakt – spårningsnummer till Shopify

1. Kör `supabase/migrations/0004_frakt.sql` i Supabase SQL Editor (en gång).
2. Appen **GetOut ops** i Shopifys Dev Dashboard (dev.shopify.com) med behörigheterna `read_orders`,
   `read_merchant_managed_fulfillment_orders` och `write_merchant_managed_fulfillment_orders`, installerad på butiken.
3. I Vercel: `SHOPIFY_SHOP` (t.ex. `dinbutik.myshopify.com`), `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`
   (från appens Inställningar), samt `POSTNORD_API_KEY` och `POSTNORD_CUSTOMER_NUMBER`.

Allt skickas med PostNord Home Small Prio (tjänstekod 86). Orderns vikt hämtas från Shopify.
När spårningsnumret skickas markeras ordern som skickad i Shopify,
kunden får Shopifys leveransmejl med spårningslänk och ordern hamnar under Att packa. Den blir Skickad
(och lagret dras) först när någon klickar Markera skickad.

## PostNord – bokning direkt från appen

1. Kör `supabase/migrations/0005_postnord_bokning.sql` i Supabase SQL Editor (en gång).
2. I Vercel, utöver `POSTNORD_API_KEY` och `POSTNORD_CUSTOMER_NUMBER`:
   - `POSTNORD_SENDER_ADDRESS` – avsändaradressen, t.ex. `Storgatan 1, 211 22 Malmö`
   - `POSTNORD_BOOKING` = `on` – först när testetiketten är kontrollerad (se nedan).
     Innan dess bokas inga riktiga försändelser.
3. **Inställningar → PostNord → Gör en testetikett** gör en testbokning till er själva
   (testIndicator: true – ingen EDI skickas till PostNord) och visar etiketten. Applikations-ID 2758
   skickas med automatiskt (kan ändras med `POSTNORD_APPLICATION_ID`).
   - Valfritt: `POSTNORD_PAPER_SIZE` (A4, A5, A6 eller LABEL, standard LABEL = etikettstorlek) och
     `POSTNORD_BASE_URL=https://atapi2.postnord.com` för PostNords testmiljö.

Under **Ordrar → Att packa** listas webbshoppens ordrar. **Boka** bokar Home Small Prio för de markerade,
lägger in kolli-ID i Shopify (kunden får mejl med spårningslänk). Ordrarna ligger kvar under Att packa
tills de markeras som skickade.
**Skriv ut etiketterna** öppnar en PDF. Dagens etiketter kan skrivas ut igen hela dagen.
Ordrar över 3 kg bokas inte (gränsen för Home Small).

## Återförsäljare – uppföljning

Kör `supabase/migrations/0003_aterforsaljare_uppfoljning.sql` i Supabase SQL Editor (en gång) innan sidan **Återförsäljare** används.
Där läggs en leverans in med namn, antal, datum och anteckning. Uppföljningen sätts till en månad efter leveransen och syns som en röd siffra i menyn när det är dags.

## Lokal utveckling (valfritt)

Kräver Node 20+ och Postgres.

```bash
npm install
./scripts/db-reset-local.sh          # skapar databasen getout_dev med testdata
cp .env.example .env.local           # DEV_AUTH=true = inloggning hoppas över lokalt
npm run dev
```

`DEV_AUTH` fungerar aldrig på Vercel, oavsett vad variabeln är satt till.

## Utlägg – registrering och hantering

1. Kör utläggsmigreringarna i nummerordning, från `0011_expenses.sql` till och med `0021_expense_receipt_compat.sql`. I en miljö där tidigare migreringar redan körts räcker det att köra `0020_expense_receipts.sql` och därefter `0021_expense_receipt_compat.sql`.
2. GetOuts befintliga produktionsprojekt har `info@getout.nu` som utläggsansvarig. I andra miljöer, eller för att byta ansvarig, sätter ni `EXPENSE_ADMIN_EMAIL` i Vercel till den ansvarigas adress i Supabase Authentication och driftsätter om.

Inloggade kollegor registrerar utlägg via **Utlägg → Nytt utlägg**. Filip öppnar **Hantera utlägg** för att se kvitton, totalsumman att ersätta och ändra status efter utbetalning. Appen registrerar status. Själva utbetalningen görs separat.

## Körersättning

Kör `supabase/migrations/0014_mileage_claims.sql` i Supabase innan funktionen driftsätts. Behörigheten för **Hantera körersättning** följer samma inställning som **Hantera utlägg**.

För att aktivera automatisk uppskattning av körsträcka för enkel väg och tur och retur, aktivera Google Maps Routes API i Google Cloud och sätt den serverbaserade variabeln `GOOGLE_ROUTES_API_KEY` i Vercel. Utan nyckeln anger användaren körda kilometer själv.
