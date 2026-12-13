import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("each product has its own layout composition", () => {
  const products = {
    "identity passport": ["./identity-wallet-view.tsx", /styles\.passport\b/],
    "score dashboard": ["./score-view.tsx", /styles\.gauge/],
    "wallet": ["./wallet-hub-view.tsx", /styles\.balance/],
    "work safe": ["./work-hub-view.tsx", /styles\.safe\b/],
    "ideas magazine": ["./daily-ideas-view.tsx", /is-magazine/],
    "explore editorial": ["../apps/page.tsx", /styles\.cover\b/],
  };
  for (const [name, [path, marker]] of Object.entries(products)) assert.match(read(path), marker, name);
  for (const css of ["./score-view.module.css", "./wallet-hub.module.css", "./work-hub.module.css", "./daily-ideas-magazine.css", "../apps/explore.module.css"]) {
    assert.ok(existsSync(new URL(css, import.meta.url)), css);
  }
});

test("GwapScore view displays the canonical score without recalculating it", () => {
  const score = read("./score-view.tsx");
  assert.match(score, /gnsIdentity\.score/);
  assert.match(score, /getGwapScoreLabel\(score\)/);
  // The gauge only maps the published 300–900 range onto an arc.
  assert.match(score, /Math\.max\(300, Math\.min\(900/);
  assert.match(score, /<SocialVerificationPanel \/>/);
  assert.match(score, /<SocialSnapshotPanel \/>/);
});

test("identity keeps ownership, sharing and management actions", () => {
  const identity = read("./identity-wallet-view.tsx");
  for (const text of ["Verified owner", "Share profile", "Open public profile", "Copy wallet", "Manage .gwap", "Complete profile", "Ownership and verification details", "<GnsProfileEditor", "<PpvVerifiedActivity"]) {
    assert.ok(identity.includes(text), text);
  }
  assert.match(identity, /navigator\.share/);
});

test("wallet keeps send, receive, activity and the signing notice", () => {
  const wallet = read("./wallet-hub-view.tsx");
  for (const href of ["/app/send", "/app/receive", "/app/activity"]) assert.ok(wallet.includes(`href="${href}"`), href);
  assert.match(wallet, /<WalletPortfolioCard \/>/);
  assert.match(wallet, /Mainnet transfers are disabled here/);
  assert.match(wallet, /Signing always happens in your wallet/);
  // Devnet never links to Send.
  assert.match(wallet, /\{devnet \? \(\s*<span className=\{styles\.actionDisabled\} aria-disabled="true">/);
});

test("Daily Ideas keeps workspace context, lifecycle and sections", () => {
  const ideas = read("./daily-ideas-view.tsx");
  for (const text of ["daily-ideas-context", "daily-ideas-lifecycle", "daily-ideas-tabs", "Identity settings", "<h1>Daily Ideas 2.0</h1>"]) assert.ok(ideas.includes(text), text);
});
