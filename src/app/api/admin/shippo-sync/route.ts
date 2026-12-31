import { NextRequest, NextResponse } from "next/server";
import { isAdminAuthed } from "@/lib/adminSession";
import { ordersMissingFromShippo, sendOrderToShippo } from "@/lib/shippoSync";

export const runtime = "nodejs";

/** GET - IDs of orders waiting to ship that never reached Shippo. */
export async function GET() {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ missing: await ordersMissingFromShippo() });
  } catch (err) {
    console.error("[Shippo] Couldn't check for missing orders:", err);
    return NextResponse.json({ error: "Couldn't check Shippo" }, { status: 502 });
  }
}

/** POST { orderId } - add that order to Shippo. Doesn't buy a label. */
export async function POST(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { orderId } = (await req.json().catch(() => ({}))) as { orderId?: unknown };
  if (typeof orderId !== "string" || !orderId) return NextResponse.json({ error: "Order ID is required" }, { status: 400 });
  try {
    return NextResponse.json({ result: await sendOrderToShippo(orderId) });
  } catch (err) {
    console.error(`[Shippo] Sending ${orderId} failed:`, err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Couldn't send to Shippo" }, { status: 502 });
  }
}
