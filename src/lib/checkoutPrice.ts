import type { Product } from "@/lib/products";

/**
 * What checkout charges for one candle, in cents: the price shown on the site.
 *
 * The Stripe price ID in the cart only says which product it is. For candles with sizes the
 * chosen variant decides the size, so a cheap size's price ID can't buy a bigger one.
 * Returns null when no usable price is found.
 */
export function candleUnitCents(product: Product, stripePriceId: string, variantId?: string): number | null {
  const sizes = product.variantConfig?.sizes ?? [];
  const size =
    // Longest match first, in case one size ID starts with another ("8oz" and "8oz-tall").
    [...sizes].sort((a, b) => b.id.length - a.id.length).find((s) => variantId?.startsWith(`${s.id}-`)) ??
    sizes.find((s) => s.stripePriceId === stripePriceId);
  const cents = size ? size.priceCents : Math.round(product.price * 100);
  return Number.isInteger(cents) && cents > 0 ? cents : null;
}
