import assert from "node:assert/strict";
import test from "node:test";
import { getOsNavigation, osDock } from "./os-navigation.ts";

test("the five main navigation destinations remain real authenticated app routes", () => {
  assert.deepEqual(osDock.map(({ href }) => href), [
    "/app", "/app/ideas", "/app/identity", "/app/vault", "/app/apps",
  ]);
  assert.deepEqual(osDock.map(({ label }) => label), [
    "Home", "Build", "Identity", "Vault", "More",
  ]);
});

test("primary destinations never show a redundant back link", () => {
  for (const tab of osDock) {
    const context = getOsNavigation(tab.href);
    assert.equal(context.section, tab.id);
    assert.equal(context.backHref, null);
  }
});

test("nested screens highlight the correct outcome-based main tab", () => {
  const routes = {
    build: ["/app/ideas/lab", "/app/ideas/lab/start", "/app/ideas/validate", "/app/ideas/workspace/project_123", "/app/marketplace"],
    identity: ["/app/score", "/app/profile", "/app/trust", "/app/trust/relationships"],
    vault: ["/app/vault/receipts", "/app/vault/receipts/rcpt_123", "/app/ppv", "/app/ppv/proofs", "/app/ppv/agreements/advanced", "/app/ppv/escrow"],
    home: ["/app/send", "/app/receive"],
    more: ["/app/activity", "/app/developer", "/app/browser", "/app/browser/emerald.gwap", "/app/settings"],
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
  assert.equal(getOsNavigation("/app/trust/relationships").backHref, "/app/trust");
  assert.equal(getOsNavigation("/app/ppv/agreements/advanced").backHref, "/app/ppv/agreements");
  assert.equal(getOsNavigation("/app/vault/receipts/rcpt_123").backHref, "/app/vault");
  assert.equal(getOsNavigation("/app/settings").backHref, "/app/apps");
  assert.equal(getOsNavigation("/app").backHref, null);
});

test("unknown and malformed path segments never become actionable destination links", () => {
  const unknown = getOsNavigation("/app/new-feature/bad%2Furl");
  assert.equal(unknown.section, "more");
  assert.equal(unknown.backHref, "/app/apps");
  assert.equal(unknown.title, "GWAP OS");
  assert.equal(getOsNavigation(null).section, "home");
  assert.equal(getOsNavigation("/app/ideas/").section, "build");
});
