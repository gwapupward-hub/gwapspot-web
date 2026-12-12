/**
 * Route-aware navigation for the existing GWAP OS shell.
 *
 * This is presentation-only. Routes, entitlements, data and transaction
 * authority remain owned by their existing pages and services.
 */
export const osDock = [
  { id: "home", href: "/app", label: "Home", icon: "⌂" },
  { id: "build", href: "/app/ideas", label: "Build", icon: "✦" },
  { id: "identity", href: "/app/identity", label: "Identity", icon: "◎" },
  { id: "vault", href: "/app/vault", label: "Vault", icon: "◇" },
  { id: "more", href: "/app/apps", label: "More", icon: "▦" },
] as const;

export type OsDockId = (typeof osDock)[number]["id"];

type RouteInfo = {
  path: string;
  title: string;
  parent?: string;
  descendants?: boolean;
};

const routeInfo: readonly RouteInfo[] = [
  { path: "/app/ideas/workspace", title: "Project workspace", parent: "/app/ideas/lab", descendants: true },
  { path: "/app/ideas/lab/start", title: "Start a project", parent: "/app/ideas/lab" },
  { path: "/app/ideas/validate", title: "Validate an idea", parent: "/app/ideas" },
  { path: "/app/ideas/lab", title: "Idea Lab", parent: "/app/ideas" },
  { path: "/app/ideas", title: "Daily Ideas" },
  { path: "/app/marketplace", title: "Marketplace", parent: "/app/ideas" },
  { path: "/app/trust/relationships", title: "Relationships", parent: "/app/trust" },
  { path: "/app/trust", title: "Trust Graph", parent: "/app/identity" },
  { path: "/app/score", title: "Reputation", parent: "/app/identity" },
  { path: "/app/profile", title: "Profile", parent: "/app/identity" },
  { path: "/app/identity", title: "Identity" },
  { path: "/app/ppv/agreements/advanced", title: "Advanced agreements", parent: "/app/ppv/agreements" },
  { path: "/app/ppv/agreements", title: "Agreements", parent: "/app/ppv" },
  { path: "/app/ppv/proofs", title: "Proofs", parent: "/app/ppv" },
  { path: "/app/ppv/escrow", title: "Escrow", parent: "/app/ppv" },
  { path: "/app/ppv/activity", title: "Verified activity", parent: "/app/ppv" },
  { path: "/app/ppv/receipts", title: "PPV receipt", parent: "/app/ppv", descendants: true },
  { path: "/app/ppv", title: "Private Proof Vault", parent: "/app/vault" },
  { path: "/app/vault/receipts", title: "Receipts", parent: "/app/vault", descendants: true },
  { path: "/app/vault", title: "Vault" },
  { path: "/app/browser", title: "GWAP Browser", parent: "/app/apps", descendants: true },
  { path: "/app/developer", title: "Developer tools", parent: "/app/apps" },
  { path: "/app/activity", title: "Activity", parent: "/app/apps" },
  { path: "/app/settings", title: "Settings", parent: "/app/apps" },
  { path: "/app/send", title: "Send", parent: "/app" },
  { path: "/app/receive", title: "Receive", parent: "/app" },
  { path: "/app/apps", title: "All tools" },
  { path: "/app", title: "Home" },
];

function normalizePathname(pathname: string | null) {
  const path = (pathname || "/app").split(/[?#]/, 1)[0].replace(/\/+$/, "");
  return path || "/app";
}

function matchesSection(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(prefix + "/");
}

export function getOsNavigation(pathname: string | null) {
  const path = normalizePathname(pathname);
  let section: OsDockId = "more";

  if (path === "/app" || matchesSection(path, "/app/send") || matchesSection(path, "/app/receive")) {
    section = "home";
  } else if (matchesSection(path, "/app/ideas") || matchesSection(path, "/app/marketplace")) {
    section = "build";
  } else if (
    matchesSection(path, "/app/identity") ||
    matchesSection(path, "/app/score") ||
    matchesSection(path, "/app/trust") ||
    matchesSection(path, "/app/profile")
  ) {
    section = "identity";
  } else if (matchesSection(path, "/app/vault") || matchesSection(path, "/app/ppv")) {
    section = "vault";
  }

  const tab = osDock.find((item) => item.id === section)!;
  const detail = routeInfo.find(
    (route) => route.path === path || (route.descendants && matchesSection(path, route.path)),
  );
  const title = detail?.title || (path === tab.href ? tab.label : "GWAP OS");
  const isPrimaryScreen = path === tab.href;
  const backHref = isPrimaryScreen ? null : detail?.parent || tab.href;
  const parent = backHref ? routeInfo.find((route) => route.path === backHref) : null;

  return {
    section,
    title,
    sectionTitle: tab.label,
    backHref,
    backLabel: backHref ? parent?.title || tab.label : null,
  };
}
