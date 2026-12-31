"use client";

import { useState } from "react";
import { ShoppingBag } from "lucide-react";
import type { Product, ProductVariant } from "@/lib/productsStore";
import type { GlobalScent } from "@/lib/scents";
import { useCartStore } from "@/lib/cartStore";
import { useModal } from "@/hooks/useModal";
import { trackEvent } from "@/components/AnalyticsTracker";
import ShopDialog from "@/components/shop/ShopDialog";
import VariantOptions, { StockLine } from "@/components/shop/VariantOptions";
import { useVariantSelection } from "@/components/shop/useVariantSelection";
import { btnPrimary, money } from "@/components/shop/styles";

type QuickAddModalProps = {
  product: Product & { _computedStock?: number };
  variants: ProductVariant[];
  globalScents: GlobalScent[];
  /** Kept for compatibility; wick types come from the product's variant config. */
  wickTypes?: Array<{ id: string; name: string }>;
  onClose: () => void;
};

export default function QuickAddModal({ product, variants, globalScents, onClose }: QuickAddModalProps) {
  const addItem = useCartStore((state) => state.addItem);
  const v = useVariantSelection(product, variants, globalScents);
  const { showToast } = useModal();
  const [error, setError] = useState("");

  function add() {
    const item = v.cartItem();
    if (!item) return;
    setError("");
    if (addItem(item)) {
      trackEvent("cart_add", {
        productSlug: product.slug,
        productName: product.name,
        variantId: item.variantId,
        priceCents: Math.round(item.price * 100),
      });
      const choice = [item.sizeName, item.scentName].filter(Boolean).join(", ");
      showToast(`Added ${product.name}${choice ? ` (${choice})` : ""}`, { label: "View cart", href: "/cart" });
      onClose();
    } else {
      setError("You already have all we have of this one in your cart.");
    }
  }

  return (
    <ShopDialog
      title="Choose your candle"
      subtitle={product.name}
      onClose={onClose}
      footer={
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <StockLine v={v} />
            <p className="text-lg font-semibold tabular-nums text-[var(--home-ink)]">{money(v.price)}</p>
          </div>
          {error && (
            <p role="alert" className="text-sm text-[#9b3b2a]">
              {error}
            </p>
          )}
          <button type="button" className={`${btnPrimary} w-full`} onClick={add} disabled={!v.canBuy || v.remaining <= 0}>
            <ShoppingBag className="h-4 w-4" aria-hidden />
            {v.canBuy && v.remaining <= 0 ? "All in your cart" : "Add to cart"}
          </button>
        </div>
      }
    >
      <VariantOptions v={v} compact />
    </ShopDialog>
  );
}
