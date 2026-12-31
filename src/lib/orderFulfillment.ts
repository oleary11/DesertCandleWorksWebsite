/** Which orders still need something from us. Shared by the Orders page, the dashboard and the API. */

type FulfillmentOrder = {
  id: string;
  status: string;
  totalCents: number;
  shippingStatus?: string | null;
  trackingNumber?: string | null;
  isLocalPickup?: boolean | null;
  shippingAddress?: { line1?: string | null } | null;
  createdAt: string | Date;
};

/** Website orders before this date were saved without an address, so they can't be told apart from finished ones. */
const ADDRESSES_SAVED_SINCE = new Date("2026-02-01T00:00:00Z");

export const isManualSale = (orderId: string) => orderId.startsWith("MS") || orderId.toLowerCase().startsWith("manual");
export const isSquareSale = (orderId: string) => orderId.startsWith("SQ");

/** "ship" = pack and send, "pickup" = waiting for the customer to collect, null = nothing to do. */
export function fulfillmentNeeded(order: FulfillmentOrder, refundedCents = 0): "ship" | "pickup" | null {
  if (order.status !== "completed" || isManualSale(order.id) || isSquareSale(order.id)) return null;
  if (order.shippingStatus === "shipped" || order.shippingStatus === "delivered") return null;
  if (refundedCents > 0 && refundedCents >= order.totalCents) return null;
  if (order.isLocalPickup) return "pickup";
  // A recent order with no address still shows up: that's a problem to look at, not one to hide.
  if (!order.shippingAddress?.line1 && new Date(order.createdAt) < ADDRESSES_SAVED_SINCE) return null;
  return "ship";
}
