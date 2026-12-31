import {
  BarChart2,
  Boxes,
  Calculator,
  DollarSign,
  FileText,
  Image as ImageIcon,
  Inbox,
  LayoutDashboard,
  Mail,
  Megaphone,
  Package,
  Palette,
  PieChart,
  Plus,
  Receipt,
  ScrollText,
  Send,
  Settings,
  ShoppingCart,
  Star,
  Stethoscope,
  Tag,
  TestTube,
  TrendingUp,
  Truck,
  Undo2,
  Users,
  Video,
  Wine,
  Link2,
  Gift,
  RefreshCw,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type NavItem = {
  href: string;
  title: string;
  description: string;
  icon: LucideIcon;
};

export type NavGroup = {
  id: string;
  label: string;
  items: NavItem[];
};

export const DASHBOARD_ITEM: NavItem = {
  href: "/admin",
  title: "Dashboard",
  description: "Admin home",
  icon: LayoutDashboard,
};

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "sell",
    label: "Sell",
    items: [
      { href: "/admin/orders", title: "Orders", description: "View and manage customer orders", icon: ShoppingCart },
      { href: "/admin/manual-sale", title: "Manual Sale", description: "Record in-person and cash sales", icon: FileText },
      { href: "/admin/refunds", title: "Refunds", description: "Process refunds and manage returns", icon: Undo2 },
      { href: "/admin/invoices", title: "Order Invoices", description: "Search orders and send invoice emails", icon: Mail },
      { href: "/admin/promotions", title: "Promotions", description: "Discount codes and promotions", icon: Tag },
      { href: "/admin/gift-cards", title: "Gift Cards", description: "Gift cards, balances and store credit", icon: Gift },
      { href: "/admin/refills", title: "Refills", description: "Bottle refill requests", icon: RefreshCw },
    ],
  },
  {
    id: "catalog",
    label: "Catalog",
    items: [
      { href: "/admin/products", title: "Products", description: "Inventory, pricing and product details", icon: Package },
      { href: "/admin/scents", title: "Scents", description: "Global scent library and availability", icon: Palette },
      { href: "/admin/alcohol-types", title: "Alcohol Types", description: "Bottle type categories", icon: Wine },
      { href: "/admin/inventory", title: "Bottle Inventory", description: "Raw bottle stock by cutting and polishing stage", icon: Boxes },
      { href: "/admin/reviews", title: "Google Reviews", description: "Import and manage customer reviews", icon: Star },
    ],
  },
  {
    id: "marketing",
    label: "Marketing",
    items: [
      { href: "/admin/social", title: "Social Media", description: "Generate, review and schedule posts", icon: Megaphone },
      { href: "/admin/emails", title: "Send Emails", description: "Custom emails and shipping notifications", icon: Send },
      { href: "/admin/emails?view=conversations", title: "Email Inbox", description: "Read and answer customer replies", icon: Inbox },
      { href: "/admin/links", title: "Links", description: "Tracking links and where sales come from", icon: Link2 },
    ],
  },
  {
    id: "insights",
    label: "Insights",
    items: [
      { href: "/admin/analytics-overview", title: "Business Overview", description: "Revenue, costs and profit margins", icon: DollarSign },
      { href: "/admin/analytics", title: "Sales Analytics", description: "What sold, where it sold and what it earned", icon: TrendingUp },
      { href: "/admin/traffic", title: "Traffic", description: "Page views, peak times and cart abandonment", icon: BarChart2 },
      { href: "/admin/purchases", title: "Cost of Goods", description: "Purchases, receipts and inventory costs", icon: Receipt },
      { href: "/admin/purchases/analytics", title: "Purchase Analytics", description: "Spending by category, vendor and month", icon: PieChart },
      { href: "/admin/refunds-analytics", title: "Refund Analytics", description: "Why refunds happen and which products they come from", icon: Undo2 },
      { href: "/admin/calculator", title: "Cost Calculator", description: "Material costs and profit margins", icon: Calculator },
    ],
  },
  {
    id: "system",
    label: "System",
    items: [
      { href: "/admin/settings", title: "Settings", description: "Product templates and defaults", icon: Settings },
      { href: "/admin/users", title: "Admin Users", description: "Admin accounts and permissions", icon: Users },
      { href: "/admin/activity-logs", title: "Activity Logs", description: "Admin actions and logins", icon: ScrollText },
      { href: "/admin/stripe-product-sync", title: "Stripe Image Sync", description: "Copy product photos to Stripe", icon: ImageIcon },
      { href: "/admin/diagnostics/stripe-prices", title: "Stripe Diagnostics", description: "Check Stripe price mappings", icon: Stethoscope },
      { href: "/admin/diagnostics/square-catalog", title: "Square Diagnostics", description: "Check Square catalog mappings", icon: Stethoscope },
      { href: "/admin/tiktok-shop", title: "TikTok Shop", description: "Sync products to TikTok Shop", icon: Video },
      { href: "/admin/test-order", title: "Test Order", description: "Create test transactions", icon: TestTube },
      { href: "/admin/test-shipstation", title: "Test ShipStation", description: "Create test shipping orders", icon: Truck },
    ],
  },
];

export const ALL_NAV_ITEMS: NavItem[] = [DASHBOARD_ITEM, ...NAV_GROUPS.flatMap((g) => g.items)];

/** Views inside a page and common actions: found by Ctrl+K, but not listed in the sidebar. */
export const SHORTCUTS: NavItem[] = [
  { href: "/admin/orders?view=ship", title: "Orders to ship", description: "Paid orders waiting for a label or pickup", icon: Truck },
  { href: "/admin/products?new=1", title: "New product", description: "Add a candle or home goods listing", icon: Plus },
  { href: "/admin/emails?view=sent", title: "Sent emails", description: "Every email sent to customers", icon: Send },
  { href: "/admin/emails?view=contacts", title: "Email contacts", description: "Your customer contact list", icon: Users },
];

/** The nav item for the current address: the longest matching href wins, and a matching ?view= beats a plain path. */
export function activeNavItem(pathname: string, view?: string | null): NavItem | undefined {
  let best: NavItem | undefined;
  let bestLen = -1;
  for (const item of ALL_NAV_ITEMS) {
    const [path, query] = item.href.split("?");
    if (query && query !== `view=${view}`) continue;
    const match = pathname === path || (path !== "/admin" && pathname.startsWith(path + "/"));
    if (match && item.href.length > bestLen) {
      best = item;
      bestLen = item.href.length;
    }
  }
  return best;
}
