/**
 * Unpublished product edits.
 *
 * A draft keeps the product as it was when editing began (`base`) next to the edited copy.
 * Publishing sends only what changed between the two, so a draft that sat for a while can't
 * put back stock that sold in the meantime, or undo someone else's edit.
 */
import type { Product } from "@/lib/productsStore";

export type ProductDraft<P extends Product = Product> = {
  /** null for a product that hasn't been created yet. */
  base: P | null;
  product: P;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function changedKeys<P extends Product>({ base, product }: ProductDraft<P>): (keyof P)[] {
  const keys = new Set([...Object.keys(product), ...Object.keys(base ?? {})]) as Set<keyof P>;
  return [...keys].filter((key) => !same(base?.[key], product[key]));
}

/** The draft's own edits applied on top of `current`, the product as it is now. */
export function applyDraft<P extends Product>(draft: ProductDraft<P>, current: P): P {
  const { base, product } = draft;
  if (!base) return product;
  const result = { ...current };
  for (const key of changedKeys(draft)) result[key] = product[key];

  const [was, edited, now] = [base.variantConfig, product.variantConfig, current.variantConfig];
  if (was && edited && now && !same(was, edited)) {
    // Stock is per variant, so keep the live number for every variant that wasn't edited.
    const variantData: typeof now.variantData = {};
    for (const id of new Set([...Object.keys(now.variantData), ...Object.keys(edited.variantData)])) {
      const value = same(was.variantData[id], edited.variantData[id]) ? now.variantData[id] : edited.variantData[id];
      if (value) variantData[id] = value;
    }
    result.variantConfig = {
      ...now,
      sizes: same(was.sizes, edited.sizes) ? now.sizes : edited.sizes,
      wickTypes: same(was.wickTypes, edited.wickTypes) ? now.wickTypes : edited.wickTypes,
      variantData,
    };
  }
  return result;
}

/** The fields to send to the server to publish the draft over `current`. */
export function draftPatch<P extends Product>(draft: ProductDraft<P>, current: P): Partial<P> {
  const merged = applyDraft(draft, current);
  const patch: Partial<P> = {};
  for (const key of Object.keys(merged) as (keyof P)[]) {
    if (!same(current[key], merged[key])) patch[key] = merged[key];
  }
  return patch;
}
