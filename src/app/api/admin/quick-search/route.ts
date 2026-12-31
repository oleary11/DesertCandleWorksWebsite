import { NextRequest, NextResponse } from "next/server";
import { desc, ilike, or } from "drizzle-orm";
import { isAdminAuthed } from "@/lib/adminSession";
import { db } from "@/lib/db/client";
import { orders, products } from "@/lib/db/schema";

export const runtime = "nodejs";

/** GET /api/admin/quick-search?q=... - a few matching orders and products for the Ctrl+K menu. */
export async function GET(req: NextRequest) {
  if (!(await isAdminAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
  if (q.length < 2) return NextResponse.json({ orders: [], products: [] });
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

  try {
    const [orderRows, productRows] = await Promise.all([
      db
        .select({
          id: orders.id,
          email: orders.email,
          name: orders.shippingName,
          totalCents: orders.totalCents,
          createdAt: orders.createdAt,
        })
        .from(orders)
        .where(or(ilike(orders.id, like), ilike(orders.email, like), ilike(orders.shippingName, like)))
        .orderBy(desc(orders.createdAt))
        .limit(5),
      db
        .select({ slug: products.slug, name: products.name, sku: products.sku, priceCents: products.priceCents })
        .from(products)
        .where(or(ilike(products.name, like), ilike(products.sku, like), ilike(products.slug, like)))
        .orderBy(products.name)
        .limit(6),
    ]);
    return NextResponse.json({ orders: orderRows, products: productRows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[Quick search] Failed:", error);
    return NextResponse.json({ error: "Search failed" }, { status: 500 });
  }
}
