/**
 * Keeps website orders and Shippo's Orders list in step: sends an order over, and finds the
 * ones that never made it (a failed send is otherwise only a line in the server log).
 */
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { orders } from "@/lib/db/schema";
import { fulfillmentNeeded } from "@/lib/orderFulfillment";
import { listRefunds } from "@/lib/refundStore";
import { listResolvedProducts } from "@/lib/resolvedProducts";
import { createShippoOrder, getProductWeight, listShippoOrdersSince, type ShippoListedOrder } from "@/lib/shippo";
import { getOrderById } from "@/lib/userStore";

const DAY = 24 * 60 * 60 * 1000;
/** New orders are sent within seconds of payment, so give them a moment before calling them missing. */
const GRACE_MS = 5 * 60 * 1000;

type Match = { id: string; name?: string | null; postalCode?: string | null };

const clean = (s?: string | null) => (s ?? "").trim().toLowerCase();

/** Same order number, or one typed into Shippo by hand (no number) for the same person and ZIP. */
export function isInShippo(order: Match, listed: ShippoListedOrder[]): boolean {
  return listed.some(
    (s) =>
      s.order_number === order.id ||
      (!s.order_number &&
        !!clean(order.name) &&
        !!clean(order.postalCode) &&
        clean(s.to_address?.name) === clean(order.name) &&
        clean(s.to_address?.zip).slice(0, 5) === clean(order.postalCode).slice(0, 5))
  );
}

/** IDs of paid orders waiting to ship that aren't in Shippo. Throws if Shippo can't be reached. */
export async function ordersMissingFromShippo(): Promise<string[]> {
  const [rows, refunds] = await Promise.all([
    db
      .select({
        id: orders.id,
        status: orders.status,
        totalCents: orders.totalCents,
        shippingStatus: orders.shippingStatus,
        isLocalPickup: orders.isLocalPickup,
        name: orders.shippingName,
        line1: orders.shippingLine1,
        postalCode: orders.shippingPostalCode,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(eq(orders.shippingStatus, "pending")),
    listRefunds(),
  ]);
  const refunded = new Map<string, number>();
  for (const r of refunds) {
    if (r.status === "completed") refunded.set(r.orderId, (refunded.get(r.orderId) ?? 0) + r.amountCents);
  }
  const waiting = rows.filter(
    (o) =>
      fulfillmentNeeded({ ...o, shippingAddress: { line1: o.line1 } }, refunded.get(o.id)) === "ship" &&
      Date.now() - o.createdAt.getTime() > GRACE_MS
  );
  if (waiting.length === 0) return [];

  const oldest = Math.min(...waiting.map((o) => o.createdAt.getTime()));
  const listed = await listShippoOrdersSince(new Date(oldest - DAY));
  return waiting.filter((o) => !isInShippo(o, listed)).map((o) => o.id);
}

/** Copies a saved order to Shippo. Doesn't buy a label. Does nothing if it's already there. */
export async function sendOrderToShippo(orderId: string): Promise<"sent" | "already-there"> {
  const order = await getOrderById(orderId);
  if (!order) throw new Error("Order not found");
  if (fulfillmentNeeded(order) !== "ship") throw new Error("This order doesn't need shipping");
  const to = order.shippingAddress;
  if (!to?.line1 || !to.city || !to.state || !to.postalCode) throw new Error("This order has no full shipping address");

  const createdAt = new Date(order.createdAt);
  const listed = await listShippoOrdersSince(new Date(createdAt.getTime() - DAY));
  if (isInShippo({ id: order.id, name: to.name, postalCode: to.postalCode }, listed)) return "already-there";

  const products = new Map((await listResolvedProducts()).map((p) => [p.slug, p]));
  await createShippoOrder({
    orderNumber: order.id,
    stripeSessionId: order.notes?.match(/cs_\w+/)?.[0] ?? order.id,
    placedAt: createdAt.toISOString(),
    email: order.email,
    phone: order.phone,
    toAddress: { name: to.name, line1: to.line1, line2: to.line2, city: to.city, state: to.state, postalCode: to.postalCode, country: to.country },
    lineItems: order.items.map((item) => {
      const product = products.get(item.productSlug);
      return {
        sku: product?.sku || item.productSlug,
        title: item.productName,
        variantTitle: item.sizeName || item.variantId,
        quantity: item.quantity,
        totalPriceCents: item.priceCents,
        weightOz: getProductWeight(product, item.sizeName),
      };
    }),
    subtotalCents: order.productSubtotalCents ?? order.items.reduce((sum, item) => sum + item.priceCents, 0),
    totalCents: order.totalCents,
    taxCents: order.taxCents ?? 0,
    shippingCents: order.shippingCents ?? 0,
    shippingMethod: order.shippingMethod || "Carrier shipping",
  });
  return "sent";
}

/** Same, but tries again after a hiccup. Each try looks for the order first, so it can't be added twice. */
export async function sendOrderToShippoWithRetry(orderId: string, waitsMs = [1000, 3000]) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await sendOrderToShippo(orderId);
    } catch (err) {
      if (attempt >= waitsMs.length) throw err;
      console.warn(`[Shippo] Order ${orderId} try ${attempt + 1} failed, trying again:`, err);
      await new Promise((resolve) => setTimeout(resolve, waitsMs[attempt]));
    }
  }
}
