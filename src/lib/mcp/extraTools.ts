// MCP tools for raw bottle inventory, the email system (sent log, conversations,
// sending, scheduled sends, contacts), gift cards and bottle refills. Merged into
// MCP_TOOLS / MCP_HANDLERS in ./tools.ts.
import { revalidateTag } from "next/cache";
import {
  getAllBottleInventory,
  updateBottleType,
  addBottleType,
  BOTTLE_INVENTORY_TAG,
  type BottleInventoryItem,
} from "@/lib/bottleInventoryStore";
import { listEmailLog, getLoggedEmail, syncRecentFromResend } from "@/lib/emailLog";
import {
  listThreads,
  getThread,
  getThreadMessages,
  markThreadRead,
  latestInboundMessageId,
  createThread,
  deleteThread,
  replyDomain,
} from "@/lib/emailThreadsStore";
import { sendAdminMessage } from "@/lib/adminMessages";
import { listContacts, listOptedOut } from "@/lib/contacts";
import {
  listScheduledEmails,
  cancelScheduledEmail,
  recordScheduledEmail,
  scheduleTimeError,
} from "@/lib/scheduledEmails";
import { listFrames } from "@/lib/emailFramesStore";
import type { EmailDesign } from "@/lib/emailFrames";
import { listGiftCards } from "@/lib/giftCards";
import { listRefillRequests, refillLabel } from "@/lib/refills";
import { logAdminAction } from "@/lib/adminLogs";

type Args = Record<string, unknown>;
type ToolResult = { content: Array<{ type: "text"; text: string }> };
const t = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fmt = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const day = (iso: string | Date | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/Phoenix", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function mcpLog(action: string, success: boolean, details: Record<string, unknown>) {
  await logAdminAction({ action, adminEmail: "mcp", ip: "mcp", userAgent: "mcp", success, details }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Bottle helpers
// ---------------------------------------------------------------------------

const rawTotal = (b: BottleInventoryItem) => b.qtyUncut + b.qtyCutUnpolished + b.qtyCutPolished;

function bottleLine(b: BottleInventoryItem): string {
  const extras = [
    b.alcoholType ? `type: ${b.alcoholType}` : null,
    b.capacityWaterOz ? `${b.capacityWaterOz} oz` : null,
    b.linkedCandleProductSlug ? `candle: ${b.linkedCandleProductSlug}${b.linkedSizeId ? ` (${b.linkedSizeId})` : ""}` : null,
    b.usableForHomeGoods ? null : "not for home goods",
    b.archived ? "ARCHIVED" : null,
  ].filter(Boolean);
  return `• ${b.name} (id: ${b.id})\n  Uncut ${b.qtyUncut} | Cut unpolished ${b.qtyCutUnpolished} | Cut polished ${b.qtyCutPolished} | Raw total ${rawTotal(b)} | Poured as candles ${b.qtyCutPoured}${extras.length ? `\n  ${extras.join(" · ")}` : ""}`;
}

async function findBottle(idOrName: string): Promise<BottleInventoryItem | string> {
  if (!idOrName.trim()) return "Error: bottle is required (id or name).";
  const all = await getAllBottleInventory();
  const q = idOrName.trim().toLowerCase();
  const exact = all.find((b) => b.id === q || b.name.toLowerCase() === q);
  if (exact) return exact;
  const partial = all.filter((b) => b.name.toLowerCase().includes(q) || b.id.includes(q));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) return `"${idOrName}" matches ${partial.length} bottles — use an exact id:\n${partial.slice(0, 15).map((b) => `  • ${b.name} (id: ${b.id})`).join("\n")}`;
  return `No bottle found matching "${idOrName}". Use list_bottle_inventory to see ids.`;
}

const STAGES = { uncut: "qtyUncut", cutUnpolished: "qtyCutUnpolished", cutPolished: "qtyCutPolished" } as const;
type StageKey = keyof typeof STAGES;

// ---------------------------------------------------------------------------
// Email helpers
// ---------------------------------------------------------------------------

function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h[1-6]|li|table)>/gi, "\n")
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function cleanDesign(design: unknown): EmailDesign | null {
  const d = design as Partial<EmailDesign> | null | undefined;
  if (!d?.frameId) return null;
  return {
    frameId: String(d.frameId),
    headline: String(d.headline ?? "").trim(),
    offer: String(d.offer ?? "").trim() || undefined,
    code: String(d.code ?? "").trim().toUpperCase() || undefined,
    endsText: String(d.endsText ?? "").trim() || undefined,
    ctaLabel: String(d.ctaLabel ?? "").trim() || undefined,
    ctaUrl: String(d.ctaUrl ?? "").trim() || "/shop",
    productSlugs: (Array.isArray(d.productSlugs) ? d.productSlugs : []).map(String).slice(0, 3),
    pickupNote: d.pickupNote !== false,
  };
}

const FROM_PERSONAL = "Josh & Cori | Desert Candle Works <contact@desertcandleworks.com>";
const FROM_STANDARD = "Desert Candle Works <noreply@desertcandleworks.com>";

// ---------------------------------------------------------------------------
// Tool definitions
// ---------------------------------------------------------------------------

const stageProps = {
  uncut: { type: "number", description: "Uncut bottles" },
  cutUnpolished: { type: "number", description: "Cut but not yet polished" },
  cutPolished: { type: "number", description: "Cut and polished (ready to pour / use for home goods)" },
};

export const EXTRA_MCP_TOOLS = [
  // ---- Raw bottle inventory ----
  {
    name: "list_bottle_inventory",
    description: "Raw bottle stock (the physical empty bottles): per bottle type, how many are Uncut, Cut-unpolished and Cut-polished, plus how many are already poured as candles (live from candle stock). Also shows alcohol type, capacity and linked candle product. Home Goods listings draw from the raw (non-poured) counts.",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string", description: "Filter by bottle name or id (substring)" },
        inStockOnly: { type: "boolean", description: "Only bottles with at least one raw (uncut/cut) bottle" },
        includeArchived: { type: "boolean", description: "Include archived bottle types (default false)" },
        sortBy: { type: "string", enum: ["name", "raw_desc", "uncut_desc", "polished_desc"], description: "Default name" },
      },
    },
  },
  {
    name: "update_bottle_stock",
    description: "Change raw bottle counts for one bottle type. Use `set` for absolute counts, `adjust` for +/- changes (applied after set). To record cutting/polishing, move between stages with adjust, e.g. cut 3 bottles: adjust {uncut: -3, cutUnpolished: 3}. Poured candle counts are not edited here (they come from candle product stock — use update_stock). Counts never go below 0.",
    inputSchema: {
      type: "object",
      properties: {
        bottle: { type: "string", description: "Bottle id or name (exact or unique substring)" },
        set: { type: "object", properties: stageProps, description: "Absolute counts" },
        adjust: { type: "object", properties: stageProps, description: "Relative changes, e.g. {uncut: 5} after collecting 5 bottles" },
      },
      required: ["bottle"],
    },
  },
  {
    name: "add_bottle_type",
    description: "Add a new raw bottle type (e.g. a new liquor brand/size) with optional starting counts. If it already exists (same name), it is returned (and un-archived) instead.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "e.g. \"Casamigos Blanco\" or \"Grey Goose Vodka (25 oz)\"" },
        uncut: { type: "number" },
        cutUnpolished: { type: "number" },
        cutPolished: { type: "number" },
        capacityWaterOz: { type: "number", description: "Water capacity in oz" },
        defaultPriceCents: { type: "number", description: "Default Home Goods price for this bottle, in cents" },
      },
      required: ["name"],
    },
  },
  {
    name: "update_bottle_details",
    description: "Edit a bottle type's non-count details: name, alcohol type, capacity, default price, container cost/supplier/notes, whether it's usable for Home Goods, or archive/unarchive it.",
    inputSchema: {
      type: "object",
      properties: {
        bottle: { type: "string", description: "Bottle id or name" },
        name: { type: "string" },
        alcoholType: { type: "string" },
        capacityWaterOz: { type: "number" },
        defaultPriceCents: { type: "number" },
        containerCostPerUnitCents: { type: "number" },
        containerSupplier: { type: "string" },
        containerNotes: { type: "string" },
        usableForHomeGoods: { type: "boolean" },
        archived: { type: "boolean" },
      },
      required: ["bottle"],
    },
  },

  // ---- Email: sent log ----
  {
    name: "list_sent_emails",
    description: "Every email the store has sent through its Resend sender (order confirmations, shipping/delivery, refunds, account, admin messages, promos, review requests, etc.) with recipient, subject, type, related order and delivery status (delivered/opened/clicked/bounced…). Refreshes the last few days from Resend first.",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", enum: ["order", "shipping", "delivered", "refund", "account", "message", "personal", "notification", "review", "other"] },
        status: { type: "string", description: "Delivery status: delivered, opened, clicked, bounced, complained, failed, delivery_delayed, scheduled, sent — or \"problem\" for any failure" },
        search: { type: "string", description: "Matches recipient email, subject or order id" },
        limit: { type: "number", description: "Default 25, max 200" },
        offset: { type: "number" },
      },
    },
  },
  {
    name: "get_sent_email",
    description: "Full content of one sent email (as readable text) plus from/to/reply-to and delivery status. Use the id from list_sent_emails.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Resend email id" },
        includeHtml: { type: "boolean", description: "Also return the raw HTML (default false)" },
      },
      required: ["id"],
    },
  },

  // ---- Email: conversations ----
  {
    name: "list_email_threads",
    description: "Customer email conversations (one-to-one emails sent from admin and the customers' replies). Shows unread counts and the latest message snippet.",
    inputSchema: {
      type: "object",
      properties: {
        unreadOnly: { type: "boolean" },
        search: { type: "string", description: "Customer email, name or subject" },
        limit: { type: "number", description: "Default 25" },
      },
    },
  },
  {
    name: "get_email_thread",
    description: "Read a full customer conversation (all messages in and out).",
    inputSchema: {
      type: "object",
      properties: {
        threadId: { type: "string" },
        markRead: { type: "boolean", description: "Mark it read (default false)" },
      },
      required: ["threadId"],
    },
  },
  {
    name: "reply_to_email_thread",
    description: "Reply to a customer in an existing conversation, from the store's email sender, keeping it threaded in their mail client. Two steps: call without confirm to preview, then call again with confirm: true ONLY after the user has approved the exact text.",
    inputSchema: {
      type: "object",
      properties: {
        threadId: { type: "string" },
        message: { type: "string", description: "Plain text; blank lines become paragraphs" },
        personal: { type: "boolean", description: "Sign as Josh & Cori from contact@ (default: whatever the conversation used)" },
        confirm: { type: "boolean", description: "true = actually send. Omit/false = preview only." },
      },
      required: ["threadId", "message"],
    },
  },

  // ---- Email: send ----
  {
    name: "send_email",
    description: "Send an email from the store's own sender (Resend, desertcandleworks.com) in the store's branded layout — same as the admin Emails page. One recipient = a tracked conversation (their reply shows up in list_email_threads). Several recipients or audience \"all_contacts\" = a mass email with an unsubscribe link that skips anyone who unsubscribed. Optional festive frame (see list_email_frames) for promos, and optional scheduled send up to 30 days ahead. Two steps: call without confirm to get a preview (recipient count, from address, text), then call again with confirm: true ONLY after the user has approved it.",
    inputSchema: {
      type: "object",
      properties: {
        recipients: {
          type: "array",
          items: { type: "object", properties: { email: { type: "string" }, name: { type: "string" } }, required: ["email"] },
          description: "Who to send to. Omit when using audience.",
        },
        audience: { type: "string", enum: ["all_contacts"], description: "Send to every contact who hasn't unsubscribed (website customers, newsletter, in-person, Square)" },
        subject: { type: "string" },
        message: { type: "string", description: "Plain text body (rendered into the branded layout). Optional when using a design." },
        personal: { type: "boolean", description: "From contact@ signed by Josh & Cori, instead of noreply@ (default false)" },
        orderId: { type: "string", description: "Attach to an order so the email shows under it" },
        scheduleAt: { type: "string", description: "ISO time to send later (≥1 minute, ≤30 days ahead)" },
        design: {
          type: "object",
          description: "Framed promo email",
          properties: {
            frameId: { type: "string" },
            headline: { type: "string" },
            offer: { type: "string" },
            code: { type: "string" },
            endsText: { type: "string" },
            ctaLabel: { type: "string" },
            ctaUrl: { type: "string", description: "Default /shop" },
            productSlugs: { type: "array", items: { type: "string" }, description: "Up to 3 products to feature" },
            pickupNote: { type: "boolean" },
          },
          required: ["frameId", "headline"],
        },
        confirm: { type: "boolean", description: "true = actually send. Omit/false = preview only." },
      },
      required: ["subject"],
    },
  },
  {
    name: "list_email_frames",
    description: "Festive email frames available for send_email's design option (id + name).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_scheduled_emails",
    description: "Emails scheduled to send later (and ones sent/cancelled in the last 30 days).",
    inputSchema: { type: "object", properties: { upcomingOnly: { type: "boolean" } } },
  },
  {
    name: "cancel_scheduled_email",
    description: "Cancel a scheduled email (all recipients' copies) before it goes out.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
  {
    name: "list_contacts",
    description: "Everyone the store can email: website customers, accounts, newsletter, in-person and Square — with order count, total spent, last order, and whether they unsubscribed.",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string", description: "Email, name, phone or location" },
        source: { type: "string", enum: ["website", "in_person", "account", "newsletter", "square"] },
        excludeOptedOut: { type: "boolean" },
        sortBy: { type: "string", enum: ["spent", "recent", "orders", "name"], description: "Default spent" },
        limit: { type: "number", description: "Default 50, max 500" },
      },
    },
  },

  // ---- Gift cards & refills ----
  {
    name: "list_gift_cards",
    description: "Gift cards: code, initial value, remaining balance, status, purchaser/recipient, and when it was emailed.",
    inputSchema: { type: "object", properties: { status: { type: "string", enum: ["pending", "active", "void"] } } },
  },
  {
    name: "list_refill_requests",
    description: "Bottle refill requests (customer sends a bottle back to be re-poured): number, customer, bottle, scent, send/return method, status and payment.",
    inputSchema: {
      type: "object",
      properties: { status: { type: "string", enum: ["requested", "awaiting_payment", "paid", "done", "broken", "cancelled"] }, openOnly: { type: "boolean", description: "Only requested/awaiting_payment/paid" } },
    },
  },
];

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export const EXTRA_MCP_HANDLERS: Record<string, (args: Args) => Promise<ToolResult>> = {
  async list_bottle_inventory({ search, inStockOnly, includeArchived, sortBy }) {
    let items = await getAllBottleInventory();
    if (!includeArchived) items = items.filter((b) => !b.archived);
    if (search) {
      const q = String(search).toLowerCase();
      items = items.filter((b) => b.name.toLowerCase().includes(q) || b.id.includes(q) || b.alcoholType?.toLowerCase().includes(q));
    }
    if (inStockOnly) items = items.filter((b) => rawTotal(b) > 0);
    if (sortBy === "raw_desc") items.sort((a, b) => rawTotal(b) - rawTotal(a));
    else if (sortBy === "uncut_desc") items.sort((a, b) => b.qtyUncut - a.qtyUncut);
    else if (sortBy === "polished_desc") items.sort((a, b) => b.qtyCutPolished - a.qtyCutPolished);
    if (!items.length) return t("No bottles match.");
    const sum = (k: (b: BottleInventoryItem) => number) => items.reduce((s, b) => s + k(b), 0);
    const header = [
      `Raw bottle inventory — ${items.length} bottle types`,
      `Totals: Uncut ${sum((b) => b.qtyUncut)} | Cut unpolished ${sum((b) => b.qtyCutUnpolished)} | Cut polished ${sum((b) => b.qtyCutPolished)} | Raw total ${sum(rawTotal)} | Poured as candles ${sum((b) => b.qtyCutPoured)}`,
      "",
    ];
    return t([...header, ...items.map(bottleLine)].join("\n"));
  },

  async update_bottle_stock({ bottle, set, adjust }) {
    const found = await findBottle(String(bottle ?? ""));
    if (typeof found === "string") return t(found);
    const s = (set ?? {}) as Partial<Record<StageKey, number>>;
    const a = (adjust ?? {}) as Partial<Record<StageKey, number>>;
    const patch: Record<string, number> = {};
    const changes: string[] = [];
    for (const key of Object.keys(STAGES) as StageKey[]) {
      const field = STAGES[key];
      const before = found[field];
      let next = before;
      if (typeof s[key] === "number") next = s[key]!;
      if (typeof a[key] === "number") next += a[key]!;
      next = Math.max(0, Math.floor(next));
      if (next !== before) { patch[field] = next; changes.push(`${key} ${before} → ${next}`); }
    }
    if (!changes.length) return t(`No changes for ${found.name} — pass set and/or adjust with uncut / cutUnpolished / cutPolished.`);
    const updated = await updateBottleType(found.id, patch);
    if (!updated) return t(`Error: bottle ${found.id} disappeared.`);
    revalidateTag(BOTTLE_INVENTORY_TAG);
    await mcpLog("bottle-inventory.update", true, { id: found.id, patch });
    return t(`Updated ${found.name}: ${changes.join(", ")}\n\n${bottleLine(updated)}`);
  },

  async add_bottle_type({ name, uncut, cutUnpolished, cutPolished, capacityWaterOz, defaultPriceCents }) {
    const trimmed = String(name ?? "").trim();
    if (!trimmed) return t("Error: name is required.");
    const created = await addBottleType(trimmed, defaultPriceCents as number | undefined, {
      qtyUncut: uncut as number | undefined,
      qtyCutUnpolished: cutUnpolished as number | undefined,
      qtyCutPolished: cutPolished as number | undefined,
      capacityWaterOz: capacityWaterOz as number | undefined,
    });
    revalidateTag(BOTTLE_INVENTORY_TAG);
    await mcpLog("bottle-inventory.create", true, { id: created.id, name: created.name });
    return t(`Bottle type ready:\n\n${bottleLine(created)}`);
  },

  async update_bottle_details(args) {
    const found = await findBottle(String(args.bottle ?? ""));
    if (typeof found === "string") return t(found);
    const keys = ["name", "alcoholType", "capacityWaterOz", "defaultPriceCents", "containerCostPerUnitCents", "containerSupplier", "containerNotes", "usableForHomeGoods", "archived"] as const;
    const patch: Record<string, unknown> = {};
    for (const k of keys) if (typeof args[k] !== "undefined") patch[k] = args[k];
    if (!Object.keys(patch).length) return t("Nothing to change.");
    const updated = await updateBottleType(found.id, patch);
    if (!updated) return t(`Error: bottle ${found.id} disappeared.`);
    revalidateTag(BOTTLE_INVENTORY_TAG);
    await mcpLog("bottle-inventory.update", true, { id: found.id, patch });
    return t(`Updated ${found.name}:\n\n${bottleLine(updated)}`);
  },

  async list_sent_emails({ category, status, search, limit, offset }) {
    await syncRecentFromResend();
    const { emails, total, counts } = await listEmailLog({
      category: category as string | undefined,
      status: status as string | undefined,
      q: search as string | undefined,
      limit: Math.min(Number(limit ?? 25), 200),
      offset: Number(offset ?? 0),
    });
    if (!emails.length) return t("No sent emails match.");
    const lines = emails.map((e) => `• ${day(e.sentAt)} — ${e.toEmail}\n  "${e.subject}" [${e.category}] ${e.lastEvent ?? "?"}${e.orderId ? ` | order ${e.orderId}` : ""} | from ${e.fromEmail}\n  id: ${e.resendId}`);
    const countLine = Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(", ");
    return t(`${emails.length} of ${total} emails (by type: ${countLine})\n\n${lines.join("\n")}`);
  },

  async get_sent_email({ id, includeHtml }) {
    const e = await getLoggedEmail(String(id));
    if (!e) return t(`No sent email with id ${id}.`);
    const body = e.textBody?.trim() || (e.htmlBody ? htmlToText(e.htmlBody) : "(content not stored)");
    return t([
      `Subject: ${e.subject}`,
      `From: ${e.fromEmail}`,
      `To: ${e.toEmail}`,
      e.replyTo ? `Reply-To: ${e.replyTo}` : null,
      `Sent: ${day(e.sentAt)} | Status: ${e.lastEvent ?? "?"} | Type: ${e.category}${e.orderId ? ` | Order: ${e.orderId}` : ""}`,
      "",
      body,
      includeHtml && e.htmlBody ? `\n--- HTML ---\n${e.htmlBody}` : null,
    ].filter((l) => l !== null).join("\n"));
  },

  async list_email_threads({ unreadOnly, search, limit }) {
    let threads = await listThreads();
    if (unreadOnly) threads = threads.filter((th) => th.unreadCount > 0);
    if (search) {
      const q = String(search).toLowerCase();
      threads = threads.filter((th) => th.customerEmail.toLowerCase().includes(q) || th.customerName?.toLowerCase().includes(q) || th.subject.toLowerCase().includes(q));
    }
    threads = threads.slice(0, Math.min(Number(limit ?? 25), 200));
    if (!threads.length) return t("No conversations match.");
    const lines = threads.map((th) => `• ${th.customerName ? `${th.customerName} <${th.customerEmail}>` : th.customerEmail} — "${th.subject}"${th.unreadCount ? ` — ${th.unreadCount} UNREAD` : ""}\n  ${th.messageCount} messages, last ${day(th.lastMessageAt)} (${th.lastDirection === "in" ? "from customer" : "from us"}): ${th.lastSnippet.slice(0, 140)}\n  threadId: ${th.id}`);
    return t(`${threads.length} conversations:\n\n${lines.join("\n")}`);
  },

  async get_email_thread({ threadId, markRead }) {
    const thread = await getThread(String(threadId));
    if (!thread) return t(`No conversation ${threadId}.`);
    const messages = await getThreadMessages(thread.id);
    if (markRead) await markThreadRead(thread.id);
    const lines = messages.map((m) => `--- ${m.direction === "in" ? "CUSTOMER" : "US"} (${m.fromEmail}) — ${day(m.createdAt)}${m.subject ? ` — ${m.subject}` : ""}\n${m.bodyText.trim()}`);
    return t(`Conversation with ${thread.customerName ? `${thread.customerName} <${thread.customerEmail}>` : thread.customerEmail}\nSubject: ${thread.subject} | ${thread.personal ? "personal (contact@)" : "standard (noreply@)"} | unread ${markRead ? 0 : thread.unreadCount}\n\n${lines.join("\n\n")}`);
  },

  async reply_to_email_thread({ threadId, message, personal, confirm }) {
    const thread = await getThread(String(threadId));
    if (!thread) return t(`No conversation ${threadId}.`);
    const text = String(message ?? "").trim();
    if (!text) return t("Error: message is required.");
    const isPersonal = typeof personal === "boolean" ? personal : thread.personal;
    const subject = /^re:/i.test(thread.subject) ? thread.subject : `Re: ${thread.subject}`;
    if (confirm !== true) {
      return t(`PREVIEW — not sent.\nFrom: ${isPersonal ? FROM_PERSONAL : FROM_STANDARD}\nTo: ${thread.customerEmail}\nSubject: ${subject}\n\n${text}\n\nShow this to the user; call again with confirm: true only after they approve.`);
    }
    try {
      await sendAdminMessage({ to: thread.customerEmail, subject, message: text, personal: isPersonal, threadId: thread.id, inReplyTo: await latestInboundMessageId(thread.id) });
      await markThreadRead(thread.id);
      await mcpLog("email.reply", true, { threadId: thread.id, to: thread.customerEmail, personal: isPersonal });
      return t(`Reply sent to ${thread.customerEmail} ("${subject}").`);
    } catch (err) {
      await mcpLog("email.reply", false, { threadId: thread.id, error: String(err) });
      return t(`Error sending reply: ${err instanceof Error ? err.message : String(err)}`);
    }
  },

  async send_email({ recipients, audience, subject, message, personal, orderId, scheduleAt, design, confirm }) {
    const subj = String(subject ?? "").trim();
    const text = String(message ?? "").trim();
    const dsn = cleanDesign(design);
    if (dsn && !dsn.headline) return t("Error: a framed email needs a headline.");
    if (!subj || (!text && !dsn)) return t("Error: subject and message are required (message optional only with a design).");
    if (dsn) {
      const frames = await listFrames();
      if (!frames.some((f) => f.id === dsn.frameId)) return t(`Error: unknown frame "${dsn.frameId}". Frames: ${frames.map((f) => f.id).join(", ")}`);
    }
    const scheduledAt = scheduleAt ? new Date(String(scheduleAt)) : undefined;
    const timeError = scheduledAt && scheduleTimeError(scheduledAt);
    if (timeError) return t(`Error: ${timeError}`);

    let list: Array<{ email: string; name?: string }>;
    if (audience === "all_contacts") {
      const { contacts } = await listContacts();
      list = contacts.map((c) => ({ email: c.email, name: c.name ?? undefined }));
    } else {
      list = Array.isArray(recipients) ? (recipients as Array<{ email: string; name?: string }>) : [];
    }
    const seen = new Set<string>();
    list = list.filter((r) => {
      const email = r?.email?.trim().toLowerCase();
      if (!email || !EMAIL.test(email) || seen.has(email)) return false;
      seen.add(email);
      return true;
    });
    if (!list.length) return t("Error: no valid recipients.");

    const bulk = list.length > 1 || audience === "all_contacts";
    let skipped = 0;
    if (bulk) {
      const optedOut = await listOptedOut();
      const before = list.length;
      list = list.filter((r) => !optedOut.has(r.email.trim().toLowerCase()));
      skipped = before - list.length;
      if (!list.length) return t("Everyone selected has unsubscribed — nothing to send.");
    }
    const isPersonal = !!personal;

    if (confirm !== true) {
      const shown = list.slice(0, 10).map((r) => r.name ? `${r.name} <${r.email}>` : r.email).join(", ");
      return t([
        "PREVIEW — not sent.",
        `From: ${isPersonal ? FROM_PERSONAL : FROM_STANDARD}`,
        `To: ${list.length} recipient${list.length === 1 ? "" : "s"}${bulk ? " (mass email, with unsubscribe link)" : " (tracked conversation)"}: ${shown}${list.length > 10 ? `, … +${list.length - 10} more` : ""}`,
        skipped ? `Skipped ${skipped} unsubscribed.` : null,
        `Subject: ${subj}`,
        scheduledAt ? `Scheduled for: ${day(scheduledAt)} (Arizona time)` : "Sends: immediately",
        dsn ? `Frame: ${dsn.frameId} — headline "${dsn.headline}"${dsn.offer ? `, offer "${dsn.offer}"` : ""}${dsn.code ? `, code ${dsn.code}` : ""}${dsn.productSlugs.length ? `, products ${dsn.productSlugs.join(", ")}` : ""}` : null,
        orderId ? `Order: ${orderId}` : null,
        "",
        text || "(no note — frame only)",
        "",
        "Show this to the user; call again with the same arguments and confirm: true only after they approve.",
      ].filter((l) => l !== null).join("\n"));
    }

    const thread = !bulk ? await createThread({ customerEmail: list[0].email.trim(), customerName: list[0].name, subject: subj, personal: isPersonal }) : null;
    let sent = 0;
    const errors: string[] = [];
    const resendIds: string[] = [];
    for (const r of list) {
      try {
        const id = await sendAdminMessage({ to: r.email.trim(), subject: subj, message: text, personal: isPersonal, threadId: thread?.id, orderId: (orderId as string) || undefined, bulk, design: dsn, scheduledAt });
        if (id) resendIds.push(id);
        sent++;
      } catch (err) {
        errors.push(`${r.email}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (thread && sent === 0) await deleteThread(thread.id);
    if (scheduledAt && sent > 0) {
      await recordScheduledEmail({ subject: subj, recipientsLabel: bulk ? `${sent} contacts` : list[0].name?.trim() || list[0].email.trim(), recipientCount: sent, scheduledAt, resendIds, threadId: thread?.id });
    }
    await mcpLog("email.send", errors.length === 0, { recipientCount: list.length, subject: subj, personal: isPersonal, scheduledAt: scheduledAt?.toISOString(), successCount: sent, failedCount: errors.length, orderId, via: "mcp" });
    return t([
      `${scheduledAt ? "Scheduled" : "Sent"} ${sent}/${list.length}${scheduledAt ? ` for ${day(scheduledAt)}` : ""}.`,
      skipped ? `Skipped ${skipped} unsubscribed.` : null,
      thread && sent ? `Conversation threadId: ${thread.id}${replyDomain() ? " (replies will be tracked)" : " (reply tracking not configured — replies go to contact@)"}` : null,
      errors.length ? `Failures:\n${errors.slice(0, 20).join("\n")}` : null,
    ].filter(Boolean).join("\n"));
  },

  async list_email_frames() {
    const frames = await listFrames();
    return t(`${frames.length} frames:\n\n${frames.map((f) => `• ${f.name} (id: ${f.id})`).join("\n")}`);
  },

  async list_scheduled_emails({ upcomingOnly }) {
    let items = await listScheduledEmails();
    if (upcomingOnly) items = items.filter((s) => s.status === "scheduled");
    if (!items.length) return t("No scheduled emails.");
    return t(items.map((s) => `• [${s.status}] ${day(s.scheduledAt)} — "${s.subject}" → ${s.recipientsLabel} (${s.recipientCount})\n  id: ${s.id}`).join("\n"));
  },

  async cancel_scheduled_email({ id }) {
    const r = await cancelScheduledEmail(String(id));
    await mcpLog("email.schedule.cancel", r.failed === 0, { id, ...r });
    return t(`Cancelled ${r.cancelled} copies${r.failed ? `, ${r.failed} failed (may have already sent)` : ""}.`);
  },

  async list_contacts({ search, source, excludeOptedOut, sortBy, limit }) {
    const { contacts: all, warnings } = await listContacts();
    let contacts = all;
    if (search) {
      const q = String(search).toLowerCase();
      contacts = contacts.filter((c) => c.email.includes(q) || c.name?.toLowerCase().includes(q) || c.phone?.includes(q) || c.location?.toLowerCase().includes(q));
    }
    if (source) contacts = contacts.filter((c) => c.sources.includes(source as never));
    if (excludeOptedOut) contacts = contacts.filter((c) => !c.optedOut);
    const sorters: Record<string, (a: typeof all[number], b: typeof all[number]) => number> = {
      spent: (a, b) => b.spentCents - a.spentCents,
      orders: (a, b) => b.orders - a.orders,
      recent: (a, b) => (b.lastOrderAt ?? b.firstSeenAt ?? "").localeCompare(a.lastOrderAt ?? a.firstSeenAt ?? ""),
      name: (a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email),
    };
    contacts = [...contacts].sort(sorters[String(sortBy ?? "spent")] ?? sorters.spent);
    const total = contacts.length;
    const optedOut = contacts.filter((c) => c.optedOut).length;
    contacts = contacts.slice(0, Math.min(Number(limit ?? 50), 500));
    const lines = contacts.map((c) => `• ${c.name ? `${c.name} <${c.email}>` : c.email}${c.optedOut ? " — UNSUBSCRIBED" : ""}\n  ${c.orders} orders, ${fmt(c.spentCents)} spent${c.lastOrderAt ? `, last ${new Date(c.lastOrderAt).toLocaleDateString()}` : ""} | ${c.sources.join(", ")}${c.phone ? ` | ${c.phone}` : ""}${c.location ? ` | ${c.location}` : ""}`);
    return t(`${total} contacts (${optedOut} unsubscribed), showing ${contacts.length}:${warnings.length ? `\nWarnings: ${warnings.join("; ")}` : ""}\n\n${lines.join("\n")}`);
  },

  async list_gift_cards({ status }) {
    let cards = await listGiftCards();
    if (status) cards = cards.filter((c) => c.status === status);
    if (!cards.length) return t("No gift cards.");
    const outstanding = cards.filter((c) => c.status === "active").reduce((s, c) => s + c.balanceCents, 0);
    const lines = cards.map((c) => `• ${c.code} [${c.status}] — ${fmt(c.balanceCents)} left of ${fmt(c.initialCents)} (${c.source})\n  To: ${c.recipientName ? `${c.recipientName} <${c.recipientEmail}>` : c.recipientEmail}${c.purchaserEmail ? ` | From: ${c.purchaserName ?? ""} <${c.purchaserEmail}>` : ""} | created ${day(c.createdAt)} | ${c.emailedAt ? `emailed ${day(c.emailedAt)}` : c.sendAt ? `sends ${day(c.sendAt)}` : "not emailed"}`);
    return t(`${cards.length} gift cards — outstanding active balance ${fmt(outstanding)}\n\n${lines.join("\n")}`);
  },

  async list_refill_requests({ status, openOnly }) {
    let items = await listRefillRequests();
    if (status) items = items.filter((r) => r.status === status);
    if (openOnly) items = items.filter((r) => ["requested", "awaiting_payment", "paid"].includes(r.status));
    if (!items.length) return t("No refill requests.");
    const lines = items.map((r) => `• ${refillLabel(r)} [${r.status}] — ${r.name} <${r.email}> ${r.phone}\n  ${r.bottle} → ${r.scent} | send: ${r.sendMethod}, return: ${r.returnMethod}${r.shippingCents != null ? ` | shipping ${fmt(r.shippingCents)}` : ""}${r.paidCents != null ? ` | paid ${fmt(r.paidCents)}` : ""} | ${day(r.createdAt)}${r.notes ? `\n  Notes: ${r.notes}` : ""}`);
    return t(`${items.length} refill requests:\n\n${lines.join("\n")}`);
  },
};
