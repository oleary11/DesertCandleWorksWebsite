"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, X } from "lucide-react";

/* ---------- Types ---------- */
type ModalButton = {
  label: string;
  onClick: () => void;
  variant?: "primary" | "secondary" | "danger";
};

type ModalConfig = {
  title?: string;
  message: string;
  buttons: ModalButton[];
  onClose?: () => void;
};

type Toast = {
  id: number;
  message: string;
  action?: { label: string; href: string };
};

type ModalContextType = {
  /** Resolves when the message is dismissed, however that happens (OK, backdrop or Escape). */
  showAlert: (message: string, title?: string) => Promise<void>;
  showConfirm: (message: string, title?: string) => Promise<boolean>;
  showPrompt: (message: string, title?: string, defaultValue?: string) => Promise<string | null>;
  showModal: (config: Omit<ModalConfig, "buttons"> & { buttons?: ModalButton[] }) => void;
  closeModal: () => void;
  /** Small notice that fades on its own. For good news; use showAlert for errors. */
  showToast: (message: string, action?: Toast["action"]) => void;
};

/* ---------- Context ---------- */
const ModalContext = createContext<ModalContextType | null>(null);

/* ---------- Provider ---------- */
export function ModalProvider({ children }: { children: ReactNode }) {
  const [modalConfig, setModalConfig] = useState<ModalConfig | null>(null);
  const [promptConfig, setPromptConfig] = useState<{ message: string; title: string; defaultValue: string } | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  // What to do if the open dialog is dismissed without pressing one of its buttons.
  const dismissRef = useRef<(() => void) | null>(null);
  const promptRef = useRef<((value: string | null) => void) | null>(null);
  const toastId = useRef(0);

  const value = useMemo<ModalContextType>(() => {
    const open = (config: ModalConfig, onDismiss: (() => void) | null) => {
      // A dialog replaced by another counts as dismissed, so nothing waits forever.
      const previous = dismissRef.current;
      dismissRef.current = onDismiss;
      previous?.();
      setModalConfig(config);
    };

    const close = (then?: () => void) => {
      dismissRef.current = null;
      setModalConfig(null);
      then?.();
    };

    return {
      closeModal: () => close(dismissRef.current ?? undefined),

      showAlert: (message, title) =>
        new Promise<void>((resolve) => {
          open(
            {
              title: title || "Notice",
              message,
              buttons: [{ label: "OK", variant: "primary", onClick: () => close(resolve) }],
            },
            resolve
          );
        }),

      showConfirm: (message, title) =>
        new Promise<boolean>((resolve) => {
          open(
            {
              title: title || "Confirm",
              message,
              buttons: [
                { label: "Cancel", variant: "secondary", onClick: () => close(() => resolve(false)) },
                { label: "OK", variant: "primary", onClick: () => close(() => resolve(true)) },
              ],
            },
            () => resolve(false)
          );
        }),

      showPrompt: (message, title, defaultValue) =>
        new Promise<string | null>((resolve) => {
          promptRef.current?.(null);
          promptRef.current = resolve;
          setPromptConfig({ message, title: title || "Enter Value", defaultValue: defaultValue || "" });
        }),

      showModal: (config) =>
        open(
          {
            title: config.title,
            message: config.message,
            // Picking any button closes the dialog first, then runs its action.
            buttons: (config.buttons ?? [{ label: "OK", variant: "primary" as const, onClick: () => config.onClose?.() }]).map((b) => ({
              ...b,
              onClick: () => close(b.onClick),
            })),
          },
          config.onClose ?? null
        ),

      showToast: (message, action) => setToast({ id: ++toastId.current, message, action }),
    };
  }, []);

  const settlePrompt = (answer: string | null) => {
    const resolve = promptRef.current;
    promptRef.current = null;
    setPromptConfig(null);
    resolve?.(answer);
  };

  return (
    <ModalContext.Provider value={value}>
      {children}
      {modalConfig && <ModalDialog config={modalConfig} onBackdropClick={value.closeModal} />}
      {promptConfig && (
        <PromptDialog config={promptConfig} onCancel={() => settlePrompt(null)} onSubmit={(v) => settlePrompt(v)} />
      )}
      {/* Always mounted, so screen readers announce what appears in it. */}
      <div role="status" aria-live="polite">
        {toast && <ToastNotice key={toast.id} toast={toast} onDone={() => setToast(null)} />}
      </div>
    </ModalContext.Provider>
  );
}

/* ---------- Toast ---------- */
function ToastNotice({ toast, onDone }: { toast: Toast; onDone: () => void }) {
  const [paused, setPaused] = useState(false);
  const isAdmin = usePathname()?.startsWith("/admin");
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => doneRef.current(), toast.action ? 6000 : 4000);
    return () => clearTimeout(timer);
  }, [paused, toast.action]);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-[10010] flex justify-center px-4">
      <div
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
        className={`pointer-events-auto flex max-w-md items-center gap-3 px-4 py-3 text-sm shadow-lg motion-safe:animate-[toast-in_.18s_ease-out] ${
          isAdmin ? "rounded-xl bg-[#2f2a25] text-white" : "rounded-full bg-[#2f2a25] pl-5 text-white"
        }`}
      >
        <Check className="h-4 w-4 shrink-0 text-[#d9a66c]" aria-hidden />
        <span className="min-w-0 [overflow-wrap:anywhere]">{toast.message}</span>
        {toast.action && (
          <Link
            href={toast.action.href}
            onClick={onDone}
            className="shrink-0 rounded px-1 font-semibold !text-white underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d9a66c]"
          >
            {toast.action.label}
          </Link>
        )}
        <button
          type="button"
          onClick={onDone}
          aria-label="Dismiss"
          className="-mr-1 shrink-0 rounded-full p-1 text-white/70 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d9a66c]"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

/** Escape closes the top dialog only, not the editor or modal underneath it. */
function useEscape(onEscape: () => void) {
  const ref = useRef(onEscape);
  ref.current = onEscape;
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      ref.current();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}

/* ---------- Hook ---------- */
export function useModal() {
  const context = useContext(ModalContext);
  if (!context) {
    throw new Error("useModal must be used within a ModalProvider");
  }
  return context;
}

/* ---------- Modal Dialog Component ---------- */
function ModalDialog({ config, onBackdropClick }: { config: ModalConfig; onBackdropClick: () => void }) {
  useEscape(onBackdropClick);
  const getButtonClass = (variant?: string) => {
    switch (variant) {
      case "primary":
        return "btn btn-primary";
      case "danger":
        return "btn bg-rose-600 text-white hover:bg-rose-700";
      default:
        return "btn";
    }
  };

  const isAdmin = usePathname()?.startsWith("/admin");

  if (isAdmin) {
    const adminButton = (variant?: string) =>
      variant === "primary"
        ? "a-btn a-btn-primary"
        : variant === "danger"
          ? "a-btn border-[#b42318] bg-[#b42318] text-white hover:bg-[#912018]"
          : "a-btn";
    return (
      <div className="fixed inset-0 z-[10000] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="alertdialog" aria-modal="true" aria-label={config.title}>
        <div className="absolute inset-0" onClick={onBackdropClick} />
        <div className="admin a-ui a-dialog a-fade-enter relative flex w-full max-w-md flex-col rounded-t-[var(--a-radius)] border border-[var(--a-line)] shadow-2xl sm:rounded-[var(--a-radius)]">
          <div className="px-6 pb-2 pt-5">
            {config.title && <h2 className="text-lg font-semibold tracking-tight text-[var(--a-ink)]">{config.title}</h2>}
            <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[var(--a-muted)]">{config.message}</p>
          </div>
          <div className="flex items-center justify-end gap-2 px-6 pb-5 pt-4">
            {config.buttons.map((button, idx) => (
              <button
                key={idx}
                className={adminButton(button.variant)}
                onClick={button.onClick}
                autoFocus={idx === 0}
              >
                {button.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      {/* Backdrop */}
      <div className="absolute inset-0" onClick={onBackdropClick} />

      {/* Modal */}
      <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl flex flex-col animate-in fade-in zoom-in duration-200">
        {/* Header */}
        {config.title && (
          <div className="px-6 py-4 border-b border-neutral-200 bg-gradient-to-r from-neutral-50 to-white rounded-t-2xl">
            <h2 className="text-lg font-semibold text-[var(--color-ink)]">{config.title}</h2>
          </div>
        )}

        {/* Content */}
        <div className="px-6 py-6">
          <p className="text-[var(--color-ink)] whitespace-pre-wrap">{config.message}</p>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-neutral-200 bg-neutral-50 rounded-b-2xl">
          {config.buttons.map((button, idx) => (
            <button key={idx} className={getButtonClass(button.variant)} onClick={button.onClick}>
              {button.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- Prompt Dialog Component ---------- */
function PromptDialog({
  config,
  onCancel,
  onSubmit,
}: {
  config: { message: string; title: string; defaultValue: string };
  onCancel: () => void;
  onSubmit: (value: string) => void;
}) {
  const [value, setValue] = useState(config.defaultValue);
  useEscape(onCancel);
  const isAdmin = usePathname()?.startsWith("/admin");

  if (isAdmin) {
    return (
      <div className="fixed inset-0 z-[10000] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={config.title}>
        <div className="absolute inset-0" onClick={onCancel} />
        <form
          className="admin a-ui a-dialog a-fade-enter relative flex w-full max-w-md flex-col rounded-t-[var(--a-radius)] border border-[var(--a-line)] shadow-2xl sm:rounded-[var(--a-radius)]"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit(value);
          }}
        >
          <div className="px-6 pb-2 pt-5">
            <h2 className="text-lg font-semibold tracking-tight text-[var(--a-ink)]">{config.title}</h2>
            <label className="mt-1.5 block">
              <span className="mb-3 block text-sm text-[var(--a-muted)]">{config.message}</span>
              <input
                type="text"
                className="a-input"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                autoFocus
              />
            </label>
          </div>
          <div className="flex items-center justify-end gap-2 px-6 pb-5 pt-4">
            <button type="button" className="a-btn" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="a-btn a-btn-primary">
              OK
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      {/* Backdrop */}
      <div className="absolute inset-0" onClick={onCancel} />

      {/* Modal */}
      <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl flex flex-col animate-in fade-in zoom-in duration-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-neutral-200 bg-gradient-to-r from-neutral-50 to-white rounded-t-2xl">
          <h2 className="text-lg font-semibold text-[var(--color-ink)]">{config.title}</h2>
        </div>

        {/* Content */}
        <div className="px-6 py-6 space-y-4">
          <p className="text-[var(--color-ink)]">{config.message}</p>
          <input
            type="text"
            className="input w-full"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onSubmit(value);
            }}
            autoFocus
          />
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-neutral-200 bg-neutral-50 rounded-b-2xl">
          <button className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => onSubmit(value)}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
