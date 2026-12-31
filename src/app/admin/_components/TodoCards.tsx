import Link from "next/link";
import { ChevronRight, Inbox, Package, RefreshCw, Truck } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { eq } from "drizzle-orm";
import { isAdminAuthed } from "@/lib/adminSession";
import { db } from "@/lib/db/client";
import { orders, products } from "@/lib/db/schema";
import { totalUnread } from "@/lib/emailThreadsStore";
import { fulfillmentNeeded } from "@/lib/orderFulfillment";
import { listRefillRequests } from "@/lib/refills";
import { listRefunds } from "@/lib/refundStore";
import type { VariantConfig } from "@/lib/products";

type Todo = { href: string; label: string; count: number; hint: string; icon: LucideIcon };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

async function ordersTodo(): Promise<Todo> {
  const [rows, refunds] = await Promise.all([
    db
      .select({
        id: orders.id,
        status: orders.status,
        totalCents: orders.totalCents,
        shippingStatus: orders.shippingStatus,
        isLocalPickup: orders.isLocalPickup,
        line1: orders.shippingLine1,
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
  const needs = rows.map((o) => fulfillmentNeeded({ ...o, shippingAddress: { line1: o.line1 } }, refunded.get(o.id)));
  const ship = needs.filter((n) => n === "ship").length;
  const pickup = needs.filter((n) => n === "pickup").length;
  return {
    href: "/admin/orders?view=ship",
    label: "Orders to ship",
    count: ship + pickup,
    hint: pickup > 0 ? `Includes ${plural(pickup, "local pickup")}` : ship > 0 ? "Add tracking to finish them" : "All caught up",
    icon: Truck,
  };
}

async function refillsTodo(): Promise<Todo> {
  const open = (await listRefillRequests()).filter((r) => ["requested", "awaiting_payment", "paid"].includes(r.status));
  const ready = open.filter((r) => r.status === "paid").length;
  return {
    href: "/admin/refills",
    label: "Open refills",
    count: open.length,
    hint: ready > 0 ? `${ready} paid, ready to pour` : open.length > 0 ? "Waiting on a bottle or payment" : "None waiting",
    icon: RefreshCw,
  };
}

async function repliesTodo(): Promise<Todo> {
  const count = await totalUnread();
  return {
    href: "/admin/emails?view=conversations",
    label: "Unread emails",
    count,
    hint: count > 0 ? "Customer replies" : "Inbox is clear",
    icon: Inbox,
  };
}

async function stockTodo(): Promise<Todo> {
  const rows = await db
    .select({ type: products.productType, stock: products.stock, variantConfig: products.variantConfig })
    .from(products)
    .where(eq(products.visibleOnWebsite, true));
  // Home goods stock comes from the bottle inventory, not from the product.
  const totals = rows
    .filter((p) => p.type !== "home_goods")
    .map((p) => {
      const config = p.variantConfig as VariantConfig | null;
      return config ? Object.values(config.variantData).reduce((sum, v) => sum + (v.stock ?? 0), 0) : p.stock;
    });
  const last = totals.filter((n) => n === 1).length;
  return {
    href: "/admin/products?stock=out",
    label: "Out of stock",
    count: totals.filter((n) => n <= 0).length,
    hint: last > 0 ? `${last} more down to the last one` : "Candles showing on the shop",
    icon: Package,
  };
}

/** What needs doing today, each card one click from the place to do it. */
export default async function TodoCards() {
  if (!(await isAdminAuthed())) return null;

  // One failing source shouldn't hide the others.
  const results = await Promise.allSettled([ordersTodo(), refillsTodo(), repliesTodo(), stockTodo()]);
  const todos = results.flatMap((r) => {
    if (r.status === "fulfilled") return [r.value];
    console.error("[Dashboard] To-do card failed:", r.reason);
    return [];
  });
  const failed = results.length - todos.length;

  return (
    <>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {todos.map(({ href, label, count, hint, icon: Icon }) => (
          <li key={href}>
            <Link
              href={href}
              className="a-card group flex h-full items-start gap-4 p-4 transition-[border-color,box-shadow] hover:border-[var(--a-line-strong)] hover:shadow-[var(--a-shadow-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--a-accent)]"
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm text-[var(--a-muted)]">
                  <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                  {label}
                </span>
                <span className={`mt-1 block text-3xl font-semibold tabular-nums tracking-tight ${count > 0 ? "text-[var(--a-ink)]" : "text-[var(--a-faint)]"}`}>
                  {count}
                </span>
                <span className="mt-0.5 block text-sm text-[var(--a-muted)]">{hint}</span>
              </span>
              <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-[var(--a-faint)] transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {failed > 0 && <p className="mt-2 text-sm text-[#b42318]">Some counts couldn&apos;t load. Refresh to try again.</p>}
    </>
  );
}
