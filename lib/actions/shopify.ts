"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { sql } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fetchShopifyOrder } from "@/lib/shopify-admin";
import { processShopifyOrder } from "@/lib/shopify";
import type { ActionResult } from "@/lib/types";

/** Flytta webbshoppens variant i en region mellan gammal och ny ask */
export async function setShopifyEdition(region: string, edition: "gammal" | "ny"): Promise<ActionResult> {
  try {
    await requireUser();
    z.enum(["gammal", "ny"]).parse(edition);
    await sql.begin(async (tx) => {
      const rows = await tx<{ id: number; edition: string; shopify_variant_id: string | null }[]>`
        select id, edition, shopify_variant_id from products where region = ${region} for update`;
      const variant = rows.find((r) => r.shopify_variant_id)?.shopify_variant_id;
      if (!variant) throw new Error(`Ingen Shopify-variant är kopplad till ${region}. Kör databasuppdateringen 0002 först.`);
      const target = rows.find((r) => r.edition === edition);
      if (!target) throw new Error("Produkten finns inte");
      await tx`update products set shopify_variant_id = null where region = ${region}`;
      await tx`update products set shopify_variant_id = ${variant} where id = ${target.id}`;
    });
    revalidatePath("/", "layout");
    return { ok: true, message: `Webbshoppens ${region}-ordrar drar nu från ${edition === "gammal" ? "gamla" : "nya"} askar` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Koppla en Shopify-produkt (variant-ID) till en artikel, t.ex. när en ny produkt läggs upp */
export async function addShopifyVariant(rawVariantId: string, productId: number): Promise<ActionResult> {
  try {
    await requireUser();
    const variantId = z
      .string()
      .trim()
      .regex(/^\d{6,20}$/, "Variant-ID är bara siffror, t.ex. 64071120027978")
      .parse(rawVariantId);
    z.number().int().positive().parse(productId);
    await sql`insert into shopify_variants (shopify_variant_id, product_id) values (${variantId}, ${productId})
              on conflict (shopify_variant_id) do update set product_id = excluded.product_id`;
    revalidatePath("/installningar");
    return { ok: true, message: "Produkten är kopplad. Nya ordrar med den kommer in automatiskt." };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Ogiltigt variant-ID" };
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function removeShopifyVariant(variantId: string): Promise<ActionResult> {
  try {
    await requireUser();
    await sql`delete from shopify_variants where shopify_variant_id = ${variantId}`;
    revalidatePath("/installningar");
    return { ok: true, message: "Kopplingen är borttagen" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Hämtar senaste uppgifterna för valda Shopify-ordrar och synkar dem till orderflödet. */
export async function syncShopifyOrders(orderIds: string[]): Promise<ActionResult & { synced?: number }> {
  try {
    await requireUser();
    const ids = [...new Set(z.array(z.string().uuid()).min(1).max(25).parse(orderIds))];
    const rows = await sql<{ id: string; shopify_order_id: string | null; order_number: number }[]>`
      select id, shopify_order_id, order_number from orders
      where id in ${sql(ids)} and source = 'shopify'`;
    if (rows.length !== ids.length || rows.some((row) => !row.shopify_order_id)) {
      throw new Error("Ett eller flera val är inte Shopify-ordrar. Ladda om orderlistan och försök igen.");
    }

    const results = await Promise.all(rows.map(async (row) => {
      try {
        const latest = await fetchShopifyOrder(row.shopify_order_id!);
        await processShopifyOrder("orders/updated", latest, null);
        return { row, error: null as string | null };
      } catch (error) {
        return {
          row,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }));

    revalidatePath("/ordrar", "page");
    for (const row of rows) revalidatePath(`/ordrar/${row.order_number}`, "page");
    revalidatePath("/", "layout");

    const failed = results.filter((result) => result.error);
    const synced = results.length - failed.length;
    if (failed.length) {
      const details = failed.map(({ row, error }) => `GO-${row.order_number}: ${error}`).join("; ");
      return { ok: false, error: `Synkade ${synced} av ${results.length}. Kunde inte synka: ${details}`, synced };
    }
    return { ok: true, message: `${synced} ${synced === 1 ? "order synkad" : "ordrar synkade"} från Shopify`, synced };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Hämtar senaste uppgifterna för en Shopify-order från orderns detaljsida. */
export async function syncShopifyOrder(orderId: string): Promise<ActionResult> {
  return syncShopifyOrders([orderId]);
}
