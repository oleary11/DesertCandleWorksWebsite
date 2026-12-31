"use client";

import { useState } from "react";
import { Modal } from "../_components/ui";

/** A price in the product list that turns into a text box when clicked. */
export function PriceCell({ price, name, onSave }: { price: number; name: string; onSave: (price: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);

  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => setDraft(price.toFixed(2))}
        aria-label={`Change the price of ${name}, now $${price.toFixed(2)}`}
        title="Click to change"
        className="-mr-2 rounded-md px-2 py-1 tabular-nums hover:bg-[var(--a-tint)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--a-accent)]"
      >
        ${price.toFixed(2)}
      </button>
    );
  }

  const value = parseFloat(draft);
  const valid = Number.isFinite(value) && value > 0;
  function finish() {
    if (valid && value !== price) onSave(Math.round(value * 100) / 100);
    setDraft(null);
  }
  return (
    <input
      autoFocus
      type="text"
      inputMode="decimal"
      aria-label={`Price of ${name}`}
      aria-invalid={!valid}
      className="a-input ml-auto h-8 w-20 px-2 text-right tabular-nums"
      value={draft}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        if (/^\d*\.?\d{0,2}$/.test(e.target.value)) setDraft(e.target.value);
      }}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish();
        if (e.key === "Escape") setDraft(null);
      }}
    />
  );
}

export type StockRow = { id: string; label: string; stock: number };

/** Every variant's stock in one short list, without opening the full editor. */
export function StockDialog({
  name,
  rows,
  busy,
  onClose,
  onSave,
}: {
  name: string;
  rows: StockRow[];
  busy: boolean;
  onClose: () => void;
  onSave: (stock: Record<string, number>, publish: boolean) => void;
}) {
  const [values, setValues] = useState<Record<string, number>>(() => Object.fromEntries(rows.map((r) => [r.id, r.stock])));
  const changed = rows.filter((r) => values[r.id] !== r.stock);
  const total = rows.reduce((sum, r) => sum + values[r.id], 0);
  const set = (id: string, value: number) => setValues((prev) => ({ ...prev, [id]: Math.max(0, Math.floor(value) || 0) }));

  function save(publish: boolean) {
    if (changed.length === 0) return onClose();
    onSave(Object.fromEntries(changed.map((r) => [r.id, values[r.id]])), publish);
  }

  return (
    <Modal
      title="Stock"
      description={name}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <p className="mr-auto text-sm text-[var(--a-muted)]">
            Total <span className="font-semibold tabular-nums text-[var(--a-ink)]">{total}</span>
          </p>
          <button type="button" className="a-btn" onClick={() => save(false)} disabled={busy || changed.length === 0}>
            Save draft
          </button>
          <button type="submit" form="stock-form" className="a-btn a-btn-primary" disabled={busy || changed.length === 0}>
            Save &amp; publish
          </button>
        </>
      }
    >
      <form
        id="stock-form"
        onSubmit={(e) => {
          e.preventDefault();
          save(true);
        }}
      >
        <ul className="divide-y divide-[var(--a-line)]">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-4 py-2 first:pt-0 last:pb-0">
              <span className={`min-w-0 text-sm ${values[r.id] !== r.stock ? "font-semibold" : ""}`}>{r.label}</span>
              <span className="flex shrink-0 items-center gap-1">
                <button type="button" className="a-btn a-btn-sm w-8 px-0" onClick={() => set(r.id, values[r.id] - 1)} disabled={values[r.id] === 0} aria-label={`One less ${r.label}`}>
                  −
                </button>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label={`${r.label} stock`}
                  className="a-input h-8 w-16 px-2 text-center tabular-nums"
                  value={values[r.id]}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => set(r.id, Number(e.target.value))}
                />
                <button type="button" className="a-btn a-btn-sm w-8 px-0" onClick={() => set(r.id, values[r.id] + 1)} aria-label={`One more ${r.label}`}>
                  +
                </button>
              </span>
            </li>
          ))}
        </ul>
      </form>
    </Modal>
  );
}
