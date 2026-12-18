import "server-only";
import type { ShopifyOrder } from "@/lib/shopify";

/*
 * GetOut Operations → Shopify
 *
 * Appen "GetOut ops" i Shopifys Dev Dashboard ger oss en nyckel via client credentials:
 * SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET byts mot en åtkomstnyckel som gäller ett dygn.
 * Behörigheter som appen behöver: read_orders, read_merchant_managed_fulfillment_orders,
 * write_merchant_managed_fulfillment_orders.
 */

const API_VERSION = "2026-07";

type Token = { value: string; expiresAt: number };
let cached: Token | null = null;

export function isShopifyAdminConfigured() {
  return Boolean(process.env.SHOPIFY_SHOP && process.env.SHOPIFY_CLIENT_ID && process.env.SHOPIFY_CLIENT_SECRET);
}

/** "getout" eller "getout.myshopify.com" eller en hel adress → "getout.myshopify.com" */
function shopDomain() {
  const raw = (process.env.SHOPIFY_SHOP ?? "").trim().toLowerCase();
  const host = raw.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!host) throw new Error("SHOPIFY_SHOP saknas i Vercel");
  return host.endsWith(".myshopify.com") ? host : `${host}.myshopify.com`;
}

async function accessToken(signal?: AbortSignal): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.value;
  if (!isShopifyAdminConfigured()) {
    throw new Error("Shopify-kopplingen är inte inställd (SHOPIFY_SHOP, SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET)");
  }
  const res = await fetch(`https://${shopDomain()}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: process.env.SHOPIFY_CLIENT_ID!,
      client_secret: process.env.SHOPIFY_CLIENT_SECRET!,
    }),
    signal,
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Shopify godkände inte inloggningen (${res.status}). Kontrollera Client ID/secret och att appen är installerad. ${text.slice(0, 200)}`);
  }
  const json = (await res.json()) as { access_token: string; expires_in?: number };
  cached = { value: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 86_399) * 1000 };
  return cached.value;
}

async function gql<T>(query: string, variables: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`https://${shopDomain()}/admin/api/${API_VERSION}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": await accessToken(signal) },
    body: JSON.stringify({ query, variables }),
    signal,
    cache: "no-store",
  });
  if (res.status === 401) cached = null;
  const json = (await res.json().catch(() => ({}))) as { data?: T; errors?: { message: string }[] };
  if (!res.ok || json.errors?.length) {
    throw new Error(`Shopify svarade med fel: ${json.errors?.map((e) => e.message).join("; ") ?? res.status}`);
  }
  return json.data as T;
}

type ShippingOrder = {
  id: string;
  shippingLines: {
    nodes: { title: string; code: string | null }[];
    pageInfo: { hasNextPage: boolean };
  };
};

export async function getExpressOrders(orderIds: string[]) {
  const byGid = new Map(orderIds.map((id) => [id.startsWith("gid://") ? id : `gid://shopify/Order/${id}`, id]));
  const ids = [...byGid.keys()];
  const matches = new Set<string>();
  let incomplete = false;
  const signal = AbortSignal.timeout(15000);
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    const { nodes } = await gql<{ nodes: (ShippingOrder | null)[] }>(
      `query ExpressOrders($ids: [ID!]!) {
        nodes(ids: $ids) {
          ... on Order {
            id
            shippingLines(first: 5, includeRemovals: false) {
              nodes { title code }
              pageInfo { hasNextPage }
            }
          }
        }
      }`,
      { ids: batch },
      signal,
    );
    for (const order of nodes) {
      if (!order) {
        incomplete = true;
        continue;
      }
      const { nodes: lines, pageInfo } = order.shippingLines;
      if (lines.some(({ title, code }) => /express/i.test(title) || /express/i.test(code ?? ""))) {
        matches.add(byGid.get(order.id)!);
      } else if (pageInfo.hasNextPage) {
        incomplete = true;
      }
    }
  }
  return { matches, incomplete };
}

export const GIFT_BAG_SKU = "GO-PRESENTPASE";
export const GIFT_WRAP_LABEL = "Kortlek att slå in";
export type GiftWrapChoices = { deck: string | null; quantity: number }[];

type GiftWrapOrder = {
  order: {
    lineItems: {
      nodes: {
        sku: string | null;
        title: string;
        currentQuantity: number;
        customAttributes: { key: string; value: string | null }[];
      }[];
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
    };
  } | null;
};

/** Hämtar packinstruktionen även på ordrar som importerats sedan tidigare. */
export async function getShopifyGiftWrapChoices(shopifyOrderId: string): Promise<GiftWrapChoices | null> {
  const id = shopifyOrderId.startsWith("gid://") ? shopifyOrderId : `gid://shopify/Order/${shopifyOrderId}`;
  const quantities = new Map<string | null, number>();
  const signal = AbortSignal.timeout(5000);
  let after: string | null = null;
  try {
    do {
      const data: GiftWrapOrder = await gql<GiftWrapOrder>(
        `query OrderGiftWrap($id: ID!, $after: String) {
          order(id: $id) {
            lineItems(first: 50, after: $after) {
              nodes { sku title currentQuantity customAttributes { key value } }
              pageInfo { hasNextPage endCursor }
            }
          }
        }`,
        { id, after },
        signal,
      );
      if (!data.order) return null;
      const { nodes, pageInfo } = data.order.lineItems;
      for (const line of nodes) {
        if (line.currentQuantity <= 0) continue;
        if (line.sku !== GIFT_BAG_SKU && line.title !== "Presentpåse till kortlek") continue;
        const deck = line.customAttributes.find(({ key }) => key === GIFT_WRAP_LABEL)?.value?.trim() || null;
        quantities.set(deck, (quantities.get(deck) ?? 0) + line.currentQuantity);
      }
      after = pageInfo.hasNextPage ? pageInfo.endCursor : null;
    } while (after);
    return Array.from(quantities, ([deck, quantity]) => ({ deck, quantity }));
  } catch {
    return null;
  }
}

export const postnordTrackingUrl = (trackingNumber: string) =>
  `https://tracking.postnord.com/se/?id=${encodeURIComponent(trackingNumber)}`;

/** Hämtar en orders aktuella kund-, leverans- och statusuppgifter direkt från Shopify. */
export async function fetchShopifyOrder(shopifyOrderId: string): Promise<ShopifyOrder> {
  const id = shopifyOrderId.startsWith("gid://") ? shopifyOrderId : `gid://shopify/Order/${shopifyOrderId}`;
  const data = await gql<{
    order: {
      name: string;
      email: string | null;
      phone: string | null;
      processedAt: string | null;
      cancelledAt: string | null;
      displayFinancialStatus: string | null;
      displayFulfillmentStatus: string | null;
      shippingAddress: ShopifyGraphqlAddress | null;
      billingAddress: ShopifyGraphqlAddress | null;
      fulfillments: { createdAt: string; trackingInfo: { number: string | null }[] }[];
    } | null;
  }>(
    `query GetOrderForSync($id: ID!) {
      order(id: $id) {
        name email phone processedAt cancelledAt displayFinancialStatus displayFulfillmentStatus
        shippingAddress { name firstName lastName company address1 address2 city zip countryCode phone }
        billingAddress { name firstName lastName company address1 address2 city zip countryCode phone }
        fulfillments { createdAt trackingInfo { number } }
      }
    }`,
    { id },
  );
  if (!data.order) throw new Error("Ordern finns inte i Shopify");
  const order = data.order;
  return {
    // Behåll Shopifys numeriska ID-format som redan används i orders.shopify_order_id.
    id: shopifyOrderId.replace(/^gid:\/\/shopify\/Order\//, ""),
    name: order.name,
    email: order.email,
    contact_email: order.email,
    phone: order.phone,
    processed_at: order.processedAt,
    cancelled_at: order.cancelledAt,
    financial_status: order.displayFinancialStatus?.toLowerCase() ?? null,
    fulfillment_status: order.displayFulfillmentStatus === "FULFILLED" ? "fulfilled" : null,
    shipping_address: toShopifyAddress(order.shippingAddress),
    billing_address: toShopifyAddress(order.billingAddress),
    fulfillments: order.fulfillments.map((fulfillment) => ({
      created_at: fulfillment.createdAt,
      tracking_number: fulfillment.trackingInfo.find((tracking) => tracking.number)?.number ?? null,
    })),
  };
}

type ShopifyGraphqlAddress = {
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  zip: string | null;
  countryCode: string | null;
  phone: string | null;
};

function toShopifyAddress(address: ShopifyGraphqlAddress | null) {
  if (!address) return null;
  return {
    name: address.name,
    first_name: address.firstName,
    last_name: address.lastName,
    company: address.company,
    address1: address.address1,
    address2: address.address2,
    city: address.city,
    zip: address.zip,
    country_code: address.countryCode,
    phone: address.phone,
  };
}

type FulfillmentOrders = {
  order: {
    id: string;
    name: string;
    displayFulfillmentStatus: string;
    fulfillmentOrders: { nodes: { id: string; status: string }[] };
  } | null;
};

/**
 * Markerar Shopify-ordern som skickad med PostNord-spårning.
 * Shopify mejlar kunden sin leveransbekräftelse med spårningslänken.
 * Returnerar "redan" om ordern redan var helt skickad i Shopify.
 */
export async function fulfillWithTracking(
  shopifyOrderId: string,
  trackingNumber: string,
  notifyCustomer = true,
): Promise<"skickad" | "redan"> {
  const id = shopifyOrderId.startsWith("gid://") ? shopifyOrderId : `gid://shopify/Order/${shopifyOrderId}`;

  const data = await gql<FulfillmentOrders>(
    `query OrderFulfillmentOrders($id: ID!) {
      order(id: $id) {
        id
        name
        displayFulfillmentStatus
        fulfillmentOrders(first: 10) { nodes { id status } }
      }
    }`,
    { id },
  );
  if (!data.order) throw new Error("Ordern finns inte i Shopify");

  const open = data.order.fulfillmentOrders.nodes.filter((f) => ["OPEN", "IN_PROGRESS"].includes(f.status));
  if (open.length === 0) {
    if (data.order.displayFulfillmentStatus === "FULFILLED") return "redan";
    throw new Error(`Ordern ${data.order.name} har inget att skicka i Shopify (${data.order.displayFulfillmentStatus})`);
  }

  const result = await gql<{
    fulfillmentCreate: { fulfillment: { id: string } | null; userErrors: { field: string[] | null; message: string }[] };
  }>(
    `mutation CreateFulfillment($fulfillment: FulfillmentInput!) {
      fulfillmentCreate(fulfillment: $fulfillment) {
        fulfillment { id }
        userErrors { field message }
      }
    }`,
    {
      fulfillment: {
        lineItemsByFulfillmentOrder: open.map((f) => ({ fulfillmentOrderId: f.id })),
        notifyCustomer,
        trackingInfo: {
          company: "PostNord SE",
          number: trackingNumber,
          url: postnordTrackingUrl(trackingNumber),
        },
      },
    },
  );
  const errors = result.fulfillmentCreate.userErrors;
  if (errors.length) throw new Error(`Shopify: ${errors.map((e) => e.message).join("; ")}`);
  return "skickad";
}
