import Link from "next/link";
import { AlertCircle, ChevronRight } from "lucide-react";
import { isAdminAuthed } from "@/lib/adminSession";
import { ordersMissingFromShippo } from "@/lib/shippoSync";

/** Dashboard notice for paid orders that never reached Shippo. Shows nothing when all is well. */
export default async function ShippoWarning() {
  if (!(await isAdminAuthed())) return null;

  let missing: string[];
  try {
    missing = await ordersMissingFromShippo();
  } catch (err) {
    console.error("[Dashboard] Shippo check failed:", err);
    return <p className="mb-3 text-sm text-[var(--a-muted)]">Couldn&apos;t check Shippo for missing orders. Refresh to try again.</p>;
  }
  if (missing.length === 0) return null;

  return (
    <Link
      href="/admin/orders?view=ship"
      className="mb-3 flex items-center gap-3 rounded-xl border border-[#f3c5bf] bg-[#fef3f2] px-4 py-3 text-sm text-[#b42318] hover:border-[#e59a90] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b42318]"
    >
      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
      <span className="flex-1">
        <span className="font-semibold">
          {missing.length === 1 ? "1 paid order isn't in Shippo." : `${missing.length} paid orders aren't in Shippo.`}
        </span>{" "}
        {missing.slice(0, 3).join(", ")}
        {missing.length > 3 && "…"}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
    </Link>
  );
}
