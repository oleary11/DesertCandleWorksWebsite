"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Modal } from "./ui";
import { useModal } from "@/hooks/useModal";

export type RefundReason =
  | "customer_request"
  | "damaged_product"
  | "wrong_item_sent"
  | "quality_issue"
  | "shipping_delay"
  | "duplicate_order"
  | "other";

export const REASON_LABELS: Record<RefundReason, string> = {
  customer_request: "Customer Request",
  damaged_product: "Damaged Product",
  wrong_item_sent: "Wrong Item Sent",
  quality_issue: "Quality Issue",
  shipping_delay: "Shipping Delay",
  duplicate_order: "Duplicate Order",
  other: "Other",
};

export type RefundableOrder = {
  id: string;
  email: string;
  totalCents: number;
  status: string;
  items: Array<{ productName: string; quantity: number; priceCents: number }>;
};

type PastRefund = { orderId: string; amountCents: number; status: string; restoreInventory?: boolean };

type Match = { id: string; email: string; name: string | null; totalCents: number; createdAt: string };

const money = (cents: number) =>
  `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Refund an order. Open it with `order` when it's already known, or without to search for one first. */
export default function RefundDialog({
  order: initialOrder,
  refunds,
  onClose,
  onSettled,
}: {
  order?: RefundableOrder;
  /** Earlier refunds, so the amount starts at what's left. */
  refunds: PastRefund[];
  onClose: () => void;
  /** Called after every attempt: a failed one is recorded too. */
  onSettled: () => void | Promise<void>;
}) {
  const { showToast } = useModal();
  const [order, setOrder] = useState<RefundableOrder | null>(initialOrder ?? null);
  const [reason, setReason] = useState<RefundReason>("customer_request");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState(() => (initialOrder ? startingAmount(initialOrder, refunds) : ""));
  const [restock, setRestock] = useState(() => (initialOrder ? !alreadyRestocked(initialOrder, refunds) : true));
  const [confirming, setConfirming] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");

  const refundedCents = order ? refundedFor(order, refunds) : 0;
  const leftCents = order ? order.totalCents - refundedCents : 0;
  const amountCents = Math.round(parseFloat(amount) * 100);

  function choose(next: RefundableOrder) {
    setOrder(next);
    setAmount(startingAmount(next, refunds));
    setRestock(!alreadyRestocked(next, refunds));
    setError("");
  }

  function review(e: React.FormEvent) {
    e.preventDefault();
    if (!order) return;
    if (!Number.isFinite(amountCents) || amountCents <= 0 || amountCents > leftCents) {
      setError(`Enter an amount between $0.01 and ${money(leftCents)}.`);
      return;
    }
    setError("");
    setConfirming(true);
  }

  async function submit() {
    if (!order) return;
    setProcessing(true);
    setError("");
    try {
      const res = await fetch("/api/admin/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          reason,
          reasonNote: note.trim() || undefined,
          amountCents,
          restoreInventory: restock,
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail = typeof result.details === "string" ? ` ${result.details}` : "";
        throw new Error(`${result.error || "Refund failed"}.${detail}`);
      }
      showToast(`Refunded ${money(amountCents)} to ${order.email}`);
      onClose();
    } catch (err) {
      setConfirming(false);
      setError(err instanceof Error ? err.message : "Refund failed.");
    } finally {
      setProcessing(false);
      void onSettled();
    }
  }

  return (
    <Modal
      title={initialOrder ? "Refund order" : "New refund"}
      description={order ? order.email : "Find the order to refund."}
      onClose={onClose}
      busy={processing}
      footer={
        confirming && order ? (
          <>
            <p className="mr-auto text-sm font-medium text-[var(--a-ink)]">
              Send {money(amountCents)} back to {order.email}? This can&apos;t be undone.
            </p>
            <button type="button" className="a-btn" onClick={() => setConfirming(false)} disabled={processing}>
              Back
            </button>
            <button
              type="button"
              className="a-btn border-[#b42318] bg-[#b42318] text-white hover:bg-[#912018]"
              onClick={submit}
              disabled={processing}
            >
              {processing ? "Refunding…" : "Yes, refund"}
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onClose} className="a-btn">
              Cancel
            </button>
            <button type="submit" form="refund-form" className="a-btn a-btn-primary" disabled={!order || leftCents <= 0}>
              {order && amountCents > 0 ? `Refund ${money(amountCents)}` : "Refund"}
            </button>
          </>
        )
      }
    >
      {!order ? (
        <OrderSearch onChoose={choose} />
      ) : (
        <form id="refund-form" onSubmit={review}>
          <fieldset disabled={confirming} className="space-y-5">
            <div className="a-panel space-y-2 text-sm">
              <ul className="space-y-1">
                {order.items.map((item, idx) => (
                  <li key={idx} className="flex justify-between gap-4">
                    <span>
                      {item.quantity} × {item.productName}
                    </span>
                    <span className="tabular-nums">{money(item.priceCents)}</span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-between gap-4 border-t border-[var(--a-line)] pt-2 font-semibold">
                <span>Order total</span>
                <span className="tabular-nums">{money(order.totalCents)}</span>
              </div>
              {refundedCents > 0 && (
                <div className="flex justify-between gap-4 text-[#b42318]">
                  <span>Already refunded</span>
                  <span className="tabular-nums">−{money(refundedCents)}</span>
                </div>
              )}
              {!initialOrder && (
                <button
                  type="button"
                  className="text-[var(--a-accent-ink)] hover:underline"
                  onClick={() => {
                    setOrder(null);
                    setError("");
                  }}
                >
                  Pick a different order
                </button>
              )}
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="refund-amount" className="a-label">
                  Amount
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[var(--a-faint)]">$</span>
                  <input
                    id="refund-amount"
                    type="text"
                    inputMode="decimal"
                    className="a-input pl-7 tabular-nums"
                    value={amount}
                    aria-invalid={!!error}
                    aria-describedby="refund-amount-help"
                    onChange={(e) => {
                      if (/^\d*\.?\d{0,2}$/.test(e.target.value)) setAmount(e.target.value);
                    }}
                  />
                </div>
                <p id="refund-amount-help" className="a-help">
                  Up to {money(leftCents)}
                </p>
              </div>
              <div>
                <label htmlFor="refund-reason" className="a-label">
                  Reason
                </label>
                <select id="refund-reason" className="a-select" value={reason} onChange={(e) => setReason(e.target.value as RefundReason)}>
                  {Object.entries(REASON_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="refund-note" className="a-label">
                Notes <span className="font-normal text-[var(--a-muted)]">(optional)</span>
              </label>
              <textarea id="refund-note" className="a-textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>

            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input type="checkbox" className="a-check mt-0.5" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
              <span>
                <span className="font-medium text-[var(--a-ink)]">Put items back in stock</span>
                <span className="block text-[var(--a-muted)]">Adds back everything in the order, even for a partial refund.</span>
              </span>
            </label>
          </fieldset>
        </form>
      )}

      {error && (
        <p role="alert" className="a-error mt-4 text-sm">
          {error}
        </p>
      )}
    </Modal>
  );
}

function refundedFor(order: RefundableOrder, refunds: PastRefund[]) {
  return refunds.filter((r) => r.orderId === order.id && r.status === "completed").reduce((sum, r) => sum + r.amountCents, 0);
}

function startingAmount(order: RefundableOrder, refunds: PastRefund[]) {
  return (Math.max(0, order.totalCents - refundedFor(order, refunds)) / 100).toFixed(2);
}

function alreadyRestocked(order: RefundableOrder, refunds: PastRefund[]) {
  return refunds.some((r) => r.orderId === order.id && r.status === "completed" && r.restoreInventory);
}

function OrderSearch({ onChoose }: { onChoose: (order: RefundableOrder) => void }) {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setMatches(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/quick-search?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        if (!res.ok) throw new Error();
        setMatches((await res.json()).orders);
        setError("");
      } catch {
        if (!controller.signal.aborted) setError("Couldn't search orders. Try again.");
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  async function pick(id: string) {
    setError("");
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(id)}`);
      if (!res.ok) throw new Error();
      const order = (await res.json()) as RefundableOrder;
      if (order.status !== "completed") {
        setError("Only completed orders can be refunded.");
        return;
      }
      onChoose(order);
    } catch {
      setError("Couldn't load that order.");
    }
  }

  return (
    <div>
      <label className="relative block">
        <span className="a-label">Customer or order ID</span>
        <Search className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 text-[var(--a-faint)]" aria-hidden />
        <input
          type="text"
          autoFocus
          autoComplete="off"
          className="a-input pl-9"
          placeholder="Name, email or order ID"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="a-error">
          {error}
        </p>
      )}
      {matches && (
        <ul className="mt-3 divide-y divide-[var(--a-line)] rounded-lg border border-[var(--a-line)]">
          {matches.length === 0 && <li className="px-3 py-6 text-center text-sm text-[var(--a-muted)]">No orders match.</li>}
          {matches.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => pick(m.id)}
                className="flex w-full items-center justify-between gap-4 px-3 py-2.5 text-left text-sm hover:bg-[var(--a-canvas)] focus-visible:bg-[var(--a-tint)] focus-visible:outline-none"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium text-[var(--a-ink)]">{m.name || m.email}</span>
                  <span className="block truncate text-xs text-[var(--a-muted)]">
                    {new Date(m.createdAt).toLocaleDateString()} · {m.id}
                  </span>
                </span>
                <span className="shrink-0 font-semibold tabular-nums">{money(m.totalCents)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
