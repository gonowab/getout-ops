import { NextResponse } from "next/server";
import { PDFDocument } from "pdf-lib";
import { getCurrentUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { fetchLabels } from "@/lib/postnord";
import { GIFT_BAG_SKU, getShopifyGiftWrapChoices } from "@/lib/shopify-admin";
import { isSmallPostNordLabel, makeChristmasLabels } from "@/lib/christmas-labels";

// PostNord-etiketter som en PDF för en eller flera bokade ordrar: /api/etiketter?ordrar=1016,1017
// Etiketten sparas vid bokningen; saknas den hämtas den från PostNord.
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Inte inloggad", { status: 401 });

  const params = new URL(req.url).searchParams;
  const christmas = params.get("jul") === "1";
  const numbers = (params.get("ordrar") ?? "")
    .split(",")
    .map((n) => parseInt(n.replace(/\D/g, ""), 10))
    .filter((n) => Number.isInteger(n) && n > 0);
  if (numbers.length === 0) return new NextResponse("Inga ordrar valda", { status: 400 });

  const rows = await sql<{ id: string; order_number: number; tracking_number: string; recipient: string | null; shopify_order_id: string | null }[]>`
    select id, order_number, tracking_number, shopify_order_id,
      case when source = 'shopify' then coalesce(nullif(btrim(ship_name), ''), contact_name) end as recipient
    from orders
    where order_number in ${sql(numbers)} and postnord_booked_at is not null and tracking_number is not null
    order by order_number`;
  if (rows.length === 0) return new NextResponse("Ordrarna är inte bokade hos PostNord", { status: 404 });

  try {
    let out: Uint8Array;
    if (christmas) {
      // Hämta varje kolli separat så att hälsningen följer rätt fraktsedel.
      const [saved, items] = await Promise.all([
        storedLabels(rows),
        sql<{ order_id: string; sku: string; region: string; edition: string | null; quantity: number }[]>`
          select l.order_id, p.sku, p.region, p.edition, l.quantity
          from order_lines l join products p on p.id = l.product_id
          where l.order_id in ${sql(rows.map((r) => r.id))}
          order by p.sort_order, p.id`,
      ]);
      const itemsByOrder = new Map<string, typeof items>();
      for (const item of items) {
        const orderItems = itemsByOrder.get(item.order_id) ?? [];
        orderItems.push(item);
        itemsByOrder.set(item.order_id, orderItems);
      }
      const labels = [];
      for (let start = 0; start < rows.length; start += 5) {
        const batch = await Promise.all(rows.slice(start, start + 5).map(async (row) => {
          const orderItems = itemsByOrder.get(row.id) ?? [];
          const decks = new Map<string, number>();
          let bagCount = 0;
          for (const item of orderItems) {
            if (item.sku === GIFT_BAG_SKU) bagCount += item.quantity;
            else if (item.edition !== null) {
              const label = item.edition === "gammal" ? `${item.region} (G)` : item.region;
              decks.set(label, (decks.get(label) ?? 0) + item.quantity);
            }
          }
          const choices = bagCount > 0 && row.shopify_order_id
            ? await getShopifyGiftWrapChoices(row.shopify_order_id)
            : null;
          const packLines = [[...decks].map(([label, quantity]) => `${quantity} × ${label}`).join(" + ")];
          if (bagCount > 0) {
            const selected = choices?.filter(({ deck }) => deck !== null) ?? [];
            const assigned = selected.reduce((total, { quantity }) => total + quantity, 0);
            const details = selected.map(({ deck, quantity }) => `${quantity} × ${deck}`);
            if (assigned < bagCount) details.push(`${bagCount - assigned} utan angivet val`);
            if (assigned > bagCount) details.push("kontrollera antal i ordern");
            packLines.push(`Presentpåsar (${bagCount}): ${details.join(" + ")}`);
          }
          const extra = { recipient: row.recipient, packLines: packLines.filter(Boolean) };
          const original = saved.get(row.id);
          if (original && await isSmallPostNordLabel(original)) return { pdf: original, ...extra };
          try {
            const small = await fetchLabels([row.tracking_number], "small");
            if (await isSmallPostNordLabel(small)) return { pdf: small, ...extra };
          } catch {
            // Äldre kollin kan sakna den lilla etiketten hos PostNord.
          }
          if (original) return { pdf: original, ...extra };
          try {
            return { pdf: await fetchLabels([row.tracking_number]), ...extra };
          } catch {
            throw new Error(`GO-${row.order_number}: ingen fraktsedel kunde hämtas hos PostNord.`);
          }
        }));
        labels.push(...batch);
      }
      out = await makeChristmasLabels(labels);
    } else {
      out = await standardLabels(rows);
    }
    return new NextResponse(new Uint8Array(out), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${christmas ? "juletiketter" : "etiketter"}-${numbers.join("-").slice(0, 60)}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return new NextResponse(e instanceof Error ? e.message : "Kunde inte hämta etiketterna", {
      status: 502,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

async function storedLabels(rows: { id: string }[]) {
  let stored = new Map<string, Buffer>();
  try {
    const saved = await sql<{ order_id: string; pdf: Buffer }[]>`
      select order_id, pdf from postnord_labels where order_id in ${sql(rows.map((r) => r.id))}`;
    stored = new Map(saved.map((s) => [s.order_id, s.pdf]));
  } catch {
    // Tabellen finns inte än (0007 inte körd) – hämta allt från PostNord
  }

  return stored;
}

async function standardLabels(rows: { id: string; tracking_number: string }[]) {
  const stored = await storedLabels(rows);
  const pdfs: Buffer[] = [];
  const missing = rows.filter((r) => !stored.has(r.id));
  for (const r of rows) {
    const pdf = stored.get(r.id);
    if (pdf) pdfs.push(pdf);
  }
  if (missing.length) pdfs.push(await fetchLabels(missing.map((r) => r.tracking_number)));

  return pdfs.length === 1 ? pdfs[0] : mergePdfs(pdfs);
}

async function mergePdfs(pdfs: Buffer[]) {
  const merged = await PDFDocument.create();
  for (const bytes of pdfs) {
    const doc = await PDFDocument.load(bytes);
    const pages = await merged.copyPages(doc, doc.getPageIndices());
    pages.forEach((p) => merged.addPage(p));
  }
  return Buffer.from(await merged.save());
}
