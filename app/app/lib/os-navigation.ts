/**
 * Route-aware navigation for the GWAP OS shell (Operation CLARITY).
 *
 * One information architecture: four permanent destinations (Home, Wallet,
 * Work, Explore) plus a single Account entry point. Every existing route keeps
 * its URL; this module only decides which destination a route belongs to, its
 * title and its stable parent for back navigation.
 *
 * This is presentation-only. Routes, entitlements, data and transaction
 * authority remain owned by their existing pages and services.
 */
export const osDock = [
  { id: "home", href: "/app", label: "Home", icon: "⌂" },
  { id: "wallet", href: "/app/wallet", label: "Wallet", icon: "◈" },
  { id: "work", href: "/app/work", label: "Work", icon: "◇" },
  { id: "explore", href: "/app/apps", label: "Explore", icon: "✦" },
] as const;

export const osAccountEntry = {
  id: "account",
  href: "/app/account",
  label: "Account",
} as const;

export type OsDockId = (typeof osDock)[number]["id"];
export type OsSectionId = OsDockId | typeof osAccountEntry.id;

type RouteInfo = {
  path: string;
  title: string;
  section: OsSectionId;
  parent?: string;
  descendants?: boolean;
};

/**
 * Ordered most-specific first. `descendants` routes also match any nested
 * segment (dynamic ids such as receipts, projects and browser addresses).
 */
export const osRoutes: readonly RouteInfo[] = [
  // Work: projects, proofs, agreements, receipts and saved work.
  { path: "/app/ideas/workspace", title: "Project workspace", section: "work", parent: "/app/ideas/lab", descendants: true },
  { path: "/app/ideas/lab/start", title: "Start a project", section: "work", parent: "/app/ideas/lab" },
  { path: "/app/ideas/lab", title: "Projects", section: "work", parent: "/app/work" },
  { path: "/app/ppv/agreements/advanced", title: "Advanced agreements", section: "work", parent: "/app/ppv/agreements" },
  { path: "/app/ppv/agreements", title: "Agreements", section: "work", parent: "/app/work" },
  { path: "/app/ppv/proofs", title: "Proofs", section: "work", parent: "/app/work" },
  { path: "/app/ppv/escrow", title: "Escrow", section: "work", parent: "/app/ppv" },
  { path: "/app/ppv/activity", title: "Verified activity", section: "work", parent: "/app/work" },
  { path: "/app/ppv/receipts", title: "PPV receipt", section: "work", parent: "/app/vault/receipts", descendants: true },
  { path: "/app/ppv", title: "Private Proof Vault", section: "work", parent: "/app/work" },
  { path: "/app/vault/receipts", title: "Receipts", section: "work", parent: "/app/work", descendants: true },
  { path: "/app/vault", title: "How the vault works", section: "work", parent: "/app/work" },
  { path: "/app/work", title: "Work", section: "work" },

  // Explore: discovery, ideas, opportunities and ecosystem services.
  { path: "/app/ideas/validate", title: "Validate an idea", section: "explore", parent: "/app/ideas" },
  { path: "/app/ideas", title: "Daily Ideas", section: "explore", parent: "/app/apps" },
  { path: "/app/marketplace", title: "Marketplace", section: "explore", parent: "/app/apps" },
  { path: "/app/browser", title: "GWAP Browser", section: "explore", parent: "/app/apps", descendants: true },
  { path: "/app/developer", title: "Developer tools", section: "explore", parent: "/app/apps" },
  { path: "/app/apps", title: "Explore", section: "explore" },

  // Wallet: holdings, wallet operations and activity.
  { path: "/app/send", title: "Send", section: "wallet", parent: "/app/wallet" },
  { path: "/app/receive", title: "Receive", section: "wallet", parent: "/app/wallet" },
  { path: "/app/activity", title: "Activity", section: "wallet", parent: "/app/wallet" },
  { path: "/app/wallet", title: "Wallet", section: "wallet" },

  // Account: .gwap identity, reputation, profile, trust and settings.
  { path: "/app/trust/relationships", title: "Relationships", section: "account", parent: "/app/trust" },
  { path: "/app/trust", title: "Trust Graph", section: "account", parent: "/app/account" },
  { path: "/app/score", title: "GwapScore", section: "account", parent: "/app/account" },
  { path: "/app/profile", title: "Public profile", section: "account", parent: "/app/account" },
  { path: "/app/identity", title: ".gwap identity", section: "account", parent: "/app/account" },
  { path: "/app/settings", title: "Settings", section: "account", parent: "/app/account" },
  { path: "/app/account", title: "Account", section: "account" },

  { path: "/app", title: "Home", section: "home" },
];

const primaryHrefs = new Set<string>([...osDock.map((tab) => tab.href), osAccountEntry.href]);

function normalizePathname(pathname: string | null) {
  const path = (pathname || "/app").split(/[?#]/, 1)[0].replace(/\/+$/, "");
  return path || "/app";
}

function matchesSection(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(prefix + "/");
}

export function findOsRoute(pathname: string | null) {
  const path = normalizePathname(pathname);
  return (
    osRoutes.find(
      (route) => route.path === path || (route.descendants && matchesSection(path, route.path)),
    ) ?? null
  );
}

export function getOsNavigation(pathname: string | null) {
  const path = normalizePathname(pathname);
  const detail = findOsRoute(path);
  // Unknown app routes fall back to Explore, the ecosystem directory.
  const section: OsSectionId = detail?.section ?? "explore";
  const tab = section === "account" ? osAccountEntry : osDock.find((item) => item.id === section)!;
  const title = detail?.title || "GWAP OS";
  const isPrimaryScreen = primaryHrefs.has(path);
  const backHref = isPrimaryScreen ? null : detail?.parent || tab.href;
  const parent = backHref ? osRoutes.find((route) => route.path === backHref) : null;

  return {
    section,
    title,
    sectionTitle: tab.label,
    backHref,
    backLabel: backHref ? parent?.title || tab.label : null,
  };
}
