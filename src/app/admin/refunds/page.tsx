"use client";

import { useEffect, useState } from "react";
import { BarChart2, Package, Undo2 } from "lucide-react";
import PageHeader from "../_components/PageHeader";
import RefundDialog, { REASON_LABELS, type RefundReason } from "../_components/RefundDialog";
import { Badge, Stat } from "../_components/ui";
import Link from "next/link";
import CandleSpinner from "@/components/CandleSpinner";

type RefundStatus = "pending" | "processing" | "completed" | "failed";

type Refund = {
  id: string;
  orderId: string;
  stripeRefundId?: string;
  email: string;
  userId?: string;
  amountCents: number;
  reason: RefundReason;
  reasonNote?: string;
  status: RefundStatus;
  restoreInventory: boolean;
  pointsToDeduct?: number;
  processedBy?: string;
  createdAt: string;
  processedAt?: string;
  items: Array<{
    productSlug: string;
    productName: string;
    quantity: number;
    variantId?: string;
    refundAmountCents: number;
  }>;
};

export default function RefundsPage() {
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);

  useEffect(() => {
    loadRefunds();
  }, []);

  async function loadRefunds() {
    try {
      const res = await fetch(`/api/admin/refunds?t=${Date.now()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setRefunds(data);
      }
    } catch (err) {
      console.error("Failed to load refunds:", err);
    } finally {
      setLoading(false);
    }
  }

  const STATUS_TONE: Record<RefundStatus, "green" | "blue" | "red" | "amber"> = {
    completed: "green",
    processing: "blue",
    failed: "red",
    pending: "amber",
  };

  const money = (cents: number) =>
    `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const completed = refunds.filter((r) => r.status === "completed");
  const refundedTotal = completed.reduce((sum, r) => sum + r.amountCents, 0);

  return (
    <div className="a-ui mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        title="Refunds"
        description="Refund an order and, if you like, put the items back in stock."
        actions={
          <>
            <Link href="/admin/refunds-analytics" className="a-btn">
              <BarChart2 className="h-4 w-4" aria-hidden />
              Analytics
            </Link>
            <button onClick={() => setShowCreateModal(true)} className="a-btn a-btn-primary">
              <Undo2 className="h-4 w-4" aria-hidden />
              New refund
            </button>
          </>
        }
      />

      {loading ? (
        <div className="flex flex-col items-center justify-center gap-4 py-16">
          <CandleSpinner />
          <p className="text-sm font-medium text-[var(--a-muted)]">Loading refunds…</p>
        </div>
      ) : refunds.length === 0 ? (
        <div className="a-card flex flex-col items-center px-6 py-16 text-center">
          <span className="a-icon-tile mb-3 h-11 w-11">
            <Undo2 className="h-5 w-5" strokeWidth={1.75} aria-hidden />
          </span>
          <p className="font-medium text-[var(--a-ink)]">No refunds yet</p>
          <p className="mt-1 text-sm text-[var(--a-muted)]">Refunds you process will show up here.</p>
        </div>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Refunds" value={refunds.length} hint={`${completed.length} completed`} />
            <Stat label="Refunded" value={money(refundedTotal)} hint="Completed refunds" />
            <Stat
              className="col-span-2 sm:col-span-1"
              label="Restocked"
              value={completed.filter((r) => r.restoreInventory).length}
              hint="Completed refunds that put items back"
            />
          </div>

          {/* Desktop table */}
          <div className="a-card hidden overflow-hidden md:block">
            <table className="a-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th className="text-center">Restocked</th>
                  <th>Date</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {refunds.map((refund) => (
                  <tr key={refund.id}>
                    <td>
                      <p className="font-medium text-[var(--a-ink)]">{refund.email}</p>
                      <p
                        className="mt-0.5 font-mono text-xs text-[var(--a-muted)]"
                        title={`Refund ${refund.id}${refund.stripeRefundId ? ` · ${refund.stripeRefundId}` : ""}`}
                      >
                        <Link href={`/admin/orders?order=${encodeURIComponent(refund.orderId)}`} className="hover:underline">
                          Order {refund.orderId.slice(0, 14)}
                        </Link>
                      </p>
                    </td>
                    <td>
                      <p>{REASON_LABELS[refund.reason]}</p>
                      {refund.reasonNote && <p className="mt-0.5 max-w-xs text-xs text-[var(--a-muted)]">{refund.reasonNote}</p>}
                    </td>
                    <td>
                      <Badge tone={STATUS_TONE[refund.status]}>{refund.status}</Badge>
                    </td>
                    <td className="text-center">
                      {refund.restoreInventory ? (
                        <Package className="inline h-4 w-4 text-[#1f6b3a]" aria-label="Inventory restored" />
                      ) : (
                        <span className="text-[var(--a-faint)]" aria-label="Not restocked">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap">
                      <p>{new Date(refund.createdAt).toLocaleDateString()}</p>
                      <p className="text-xs text-[var(--a-muted)]">
                        {new Date(refund.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                      </p>
                    </td>
                    <td className="a-num font-semibold">{money(refund.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile list */}
          <ul className="a-card divide-y divide-[var(--a-line)] md:hidden">
            {refunds.map((refund) => (
              <li key={refund.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium text-[var(--a-ink)]">{refund.email}</p>
                  <p className="mt-0.5 text-sm text-[var(--a-muted)]">
                    {REASON_LABELS[refund.reason]} · {new Date(refund.createdAt).toLocaleDateString()}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    <Badge tone={STATUS_TONE[refund.status]}>{refund.status}</Badge>
                    {refund.restoreInventory && <Badge>Restocked</Badge>}
                  </div>
                </div>
                <span className="shrink-0 font-semibold tabular-nums">{money(refund.amountCents)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {showCreateModal && <RefundDialog refunds={refunds} onClose={() => setShowCreateModal(false)} onSettled={loadRefunds} />}
    </div>
  );
}
