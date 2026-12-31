"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CornerDownLeft, Package, Search, ShoppingCart } from "lucide-react";
import { DASHBOARD_ITEM, NAV_GROUPS, SHORTCUTS, type NavItem } from "./nav";

type Entry = NavItem & { group: string };

const ENTRIES: Entry[] = [
  { ...DASHBOARD_ITEM, group: "" },
  ...NAV_GROUPS.flatMap((g) => g.items.map((item) => ({ ...item, group: g.label }))),
];

const SEARCHABLE: Entry[] = [...ENTRIES, ...SHORTCUTS.map((item) => ({ ...item, group: "Shortcut" }))];

type Found = {
  orders: { id: string; email: string; name: string | null; totalCents: number; createdAt: string }[];
  products: { slug: string; name: string; sku: string | null; priceCents: number }[];
};

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

function toEntries(found: Found): Entry[] {
  return [
    ...found.products.map((p) => ({
      href: `/admin/products?edit=${encodeURIComponent(p.slug)}`,
      title: p.name,
      description: [p.sku, dollars(p.priceCents)].filter(Boolean).join(" · "),
      icon: Package,
      group: "Product",
    })),
    ...found.orders.map((o) => ({
      href: `/admin/orders?order=${encodeURIComponent(o.id)}`,
      title: o.name || o.email || "Walk-in customer",
      description: `${dollars(o.totalCents)} · ${new Date(o.createdAt).toLocaleDateString()} · ${o.id}`,
      icon: ShoppingCart,
      group: "Order",
    })),
  ];
}

export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const [found, setFound] = useState<{ query: string; entries: Entry[] }>({ query: "", entries: [] });
  const trimmed = query.trim();
  const searching = open && trimmed.length >= 2 && found.query !== trimmed;

  const results = useMemo(() => {
    const q = trimmed.toLowerCase();
    if (!q) return ENTRIES;
    const pages = SEARCHABLE.filter((e) => `${e.title} ${e.description} ${e.group}`.toLowerCase().includes(q));
    return found.query === trimmed ? [...pages, ...found.entries] : pages;
  }, [trimmed, found]);

  // Orders and products come from the server, shortly after typing stops.
  useEffect(() => {
    if (!open || trimmed.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/quick-search?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal });
        const entries = res.ok ? toEntries((await res.json()) as Found) : [];
        setFound({ query: trimmed, entries });
      } catch {
        if (!controller.signal.aborted) setFound({ query: trimmed, entries: [] });
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, trimmed]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIdx(0);
    inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-idx="${activeIdx}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIdx]);

  if (!open) return null;

  function go(entry: Entry | undefined) {
    if (!entry) return;
    onClose();
    router.push(entry.href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(results[activeIdx]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  }

  return (
    <div className="a-ui fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Find a page, order or product">
      <button type="button" aria-label="Close" className="a-fade-enter absolute inset-0 bg-black/30" onClick={onClose} />
      <div className="a-card a-fade-enter relative w-full max-w-lg overflow-hidden shadow-2xl">
        <div className="flex items-center gap-3 border-b border-[var(--a-line)] px-4 focus-within:shadow-[inset_0_-2px_0_var(--a-accent)]">
          <Search className="h-4 w-4 shrink-0 text-[var(--a-faint)]" aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Find a page, order or product…"
            role="combobox"
            aria-expanded="true"
            aria-controls="admin-palette-list"
            aria-activedescendant={results[activeIdx] ? `admin-palette-${activeIdx}` : undefined}
            autoComplete="off"
            spellCheck={false}
            className="h-12 flex-1 bg-transparent text-[15px] text-[var(--a-ink)] outline-none placeholder:text-[var(--a-faint)]"
          />
          <span className="a-kbd">Esc</span>
        </div>

        <ul ref={listRef} id="admin-palette-list" role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
          {results.length === 0 && (
            <li className="px-3 py-8 text-center text-sm text-[var(--a-muted)]">{searching ? "Searching…" : <>Nothing matches “{query}”.</>}</li>
          )}
          {results.map((entry, idx) => {
            const Icon = entry.icon;
            const active = idx === activeIdx;
            return (
              <li
                key={entry.href}
                id={`admin-palette-${idx}`}
                data-idx={idx}
                role="option"
                aria-selected={active}
                onMouseMove={() => setActiveIdx(idx)}
                onClick={() => go(entry)}
                className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 ${active ? "bg-[var(--a-tint)]" : ""}`}
              >
                <Icon className="h-4 w-4 shrink-0 text-[var(--a-muted)]" strokeWidth={1.75} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-[var(--a-ink)]">{entry.title}</span>
                  <span className="block truncate text-xs text-[var(--a-muted)]">{entry.description}</span>
                </span>
                {entry.group && <span className="shrink-0 text-xs text-[var(--a-faint)]">{entry.group}</span>}
                {active && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-[var(--a-faint)]" aria-hidden />}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
