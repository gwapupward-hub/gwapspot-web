import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { findOsRoute, getOsNavigation, osAccountEntry, osDock, osRoutes } from "./os-navigation.ts";

const appDir = fileURLToPath(new URL("..", import.meta.url));

function pageRoutes(dir = appDir) {
  const routes = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) routes.push(...pageRoutes(full));
    else if (entry === "page.tsx") {
      const rel = relative(appDir, dir).split("\\").join("/");
      routes.push(("/app/" + rel).replace(/\/$/, ""));
    }
  }
  return routes;
}

const concrete = (route) => route.replace(/\[[^\]]+\]/g, "sample_id");
const existingRoutes = pageRoutes();

test("four permanent destinations plus one account entry point", () => {
  assert.deepEqual(osDock.map(({ href }) => href), ["/app", "/app/wallet", "/app/work", "/app/apps"]);
  assert.deepEqual(osDock.map(({ label }) => label), ["Home", "Wallet", "Work", "Explore"]);
  assert.equal(osAccountEntry.href, "/app/account");
  for (const href of [...osDock.map((tab) => tab.href), osAccountEntry.href]) {
    assert.ok(existingRoutes.includes(href), `${href} must be a real page`);
  }
});

test("every existing GWAP OS page belongs to exactly one known destination", () => {
  assert.ok(existingRoutes.length >= 30);
  for (const route of existingRoutes) {
    const match = findOsRoute(concrete(route));
    assert.ok(match, `${route} has no navigation mapping`);
    assert.ok(["home", "wallet", "work", "explore", "account"].includes(match.section), route);
  }
});

test("every back target is a real page and no back chain loops", () => {
  for (const route of osRoutes) {
    if (!route.parent) continue;
    assert.ok(existingRoutes.includes(route.parent), `${route.path} parent ${route.parent} is not a page`);
  }
  for (const route of existingRoutes) {
    const seen = new Set();
    let current = concrete(route);
    while (current) {
      assert.ok(!seen.has(current), `back-navigation loop at ${route}`);
      seen.add(current);
      current = getOsNavigation(current).backHref;
    }
    assert.ok(seen.size <= 5, `${route} is more than four steps from a destination`);
  }
});

test("primary destinations never show a redundant back link", () => {
  for (const tab of [...osDock, osAccountEntry]) {
    const context = getOsNavigation(tab.href);
    assert.equal(context.section, tab.id);
    assert.equal(context.backHref, null);
  }
});

test("nested screens highlight the correct destination", () => {
  const routes = {
    wallet: ["/app/send", "/app/receive", "/app/activity"],
    work: ["/app/ideas/lab", "/app/ideas/lab/start", "/app/ideas/workspace/project_123", "/app/ppv", "/app/ppv/proofs", "/app/ppv/agreements/advanced", "/app/ppv/escrow", "/app/vault", "/app/vault/receipts", "/app/vault/receipts/rcpt_123"],
    explore: ["/app/ideas", "/app/ideas/validate", "/app/marketplace", "/app/browser", "/app/browser/emerald.gwap", "/app/developer"],
    account: ["/app/identity", "/app/score", "/app/profile", "/app/trust", "/app/trust/relationships", "/app/settings"],
  };
  for (const [section, paths] of Object.entries(routes)) {
    for (const path of paths) {
      assert.equal(getOsNavigation(path).section, section, path);
      assert.ok(getOsNavigation(path).backHref?.startsWith("/app"), path);
    }
  }
});

test("subscreen back links go to a stable parent instead of arbitrary browser history", () => {
  assert.equal(getOsNavigation("/app/ideas/lab/start").backHref, "/app/ideas/lab");
  assert.equal(getOsNavigation("/app/ideas/workspace/project_123").backHref, "/app/ideas/lab");
  assert.equal(getOsNavigation("/app/ideas/lab").backHref, "/app/work");
  assert.equal(getOsNavigation("/app/trust/relationships").backHref, "/app/trust");
  assert.equal(getOsNavigation("/app/ppv/agreements/advanced").backHref, "/app/ppv/agreements");
  assert.equal(getOsNavigation("/app/vault/receipts/rcpt_123").backHref, "/app/work");
  assert.equal(getOsNavigation("/app/send").backHref, "/app/wallet");
  assert.equal(getOsNavigation("/app/settings").backHref, "/app/account");
  assert.equal(getOsNavigation("/app/score").backLabel, "Account");
  assert.equal(getOsNavigation("/app").backHref, null);
});

test("unknown and malformed path segments never become actionable destination links", () => {
  const unknown = getOsNavigation("/app/new-feature/bad%2Furl");
  assert.equal(unknown.section, "explore");
  assert.equal(unknown.backHref, "/app/apps");
  assert.equal(unknown.title, "GWAP OS");
  assert.equal(getOsNavigation(null).section, "home");
  assert.equal(getOsNavigation("/app/ideas/").section, "explore");
  assert.equal(getOsNavigation("/app/ideas/lab?x=1#y").section, "work");
});

test("quick actions and hubs only link to real GWAP OS pages", () => {
  const sources = [
    "../components/gwap-action-sheet.tsx",
    "../components/wallet-hub-view.tsx",
    "../components/work-hub-view.tsx",
    "../components/account-hub-view.tsx",
    "../components/dashboard-view.tsx",
    "../components/score-view.tsx",
    "../components/identity-wallet-view.tsx",
    "../vault/page.tsx",
    "../apps/page.tsx",
  ];
  for (const source of sources) {
    const text = readFileSync(new URL(source, import.meta.url), "utf8");
    for (const [, href] of text.matchAll(/href(?:=|: )"(\/app[^"#?]*)/g)) {
      assert.ok(existingRoutes.includes(href), `${source} links to missing page ${href}`);
    }
  }
});

test("each hub presents exactly one dominant primary action", () => {
  const work = readFileSync(new URL("../components/work-hub-view.tsx", import.meta.url), "utf8");
  // Work's dominant action is the "continue" project row (or "Start your first project").
  assert.match(work, /Continue where you left off/);
  assert.match(work, /<TrustHomeActiveWork \/>/);
  assert.equal((work.match(/<HubPrimaryLink/g) || []).length, 0);
  for (const source of ["../components/account-hub-view.tsx", "../apps/page.tsx"]) {
    const text = readFileSync(new URL(source, import.meta.url), "utf8");
    assert.equal((text.match(/<HubPrimaryLink/g) || []).length, 1, source);
    assert.equal((text.match(/<HubPrimary\b/g) || []).length <= 1, true, source);
  }
  const wallet = readFileSync(new URL("../components/wallet-hub-view.tsx", import.meta.url), "utf8");
  // Wallet marks exactly one primary action per runtime branch (devnet: Receive, mainnet: Send).
  assert.equal((wallet.match(/data-primary-action/g) || []).length, 2);
  assert.match(wallet, /devnet \?/);
});

test("the shell has one primary navigation system and one account entry", () => {
  const shell = readFileSync(new URL("../components/os-shell.tsx", import.meta.url), "utf8");
  assert.equal((shell.match(/aria-label="GWAP OS main navigation"/g) || []).length, 1);
  assert.equal((shell.match(/os-account-entry/g) || []).length, 1);
  assert.doesNotMatch(shell, /SignOutButton/, "sign-out lives in Account, not the menubar");
  assert.doesNotMatch(shell, /useWalletPortfolio/, "the shell no longer fetches the portfolio on every screen");
  // Sensitive banners remain in the shell.
  assert.match(shell, /Account sync paused/);
  assert.match(shell, /GWAP OS DEVNET/);
});
