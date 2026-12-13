import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PULL_MAX, PULL_THRESHOLD, canStartPull, pullDistance } from "./pull-to-refresh-gesture.ts";

test("pull distance resists the finger and is capped", () => {
  assert.equal(pullDistance(-20), 0);
  assert.equal(pullDistance(0), 0);
  assert.equal(pullDistance(100), 50);
  assert.equal(pullDistance(1000), PULL_MAX);
  assert.ok(pullDistance(PULL_THRESHOLD * 2) >= PULL_THRESHOLD, "a deliberate pull reaches the threshold");
});

test("a pull only starts at the top and outside form fields", () => {
  assert.equal(canStartPull(0, null, false), true);
  assert.equal(canStartPull(12, null, false), false);
  const field = { closest: (selector) => (selector.includes("input") ? {} : null) };
  assert.equal(canStartPull(0, field, false), false);
  const card = { closest: () => null };
  assert.equal(canStartPull(0, card, false), true);
});

test("a pull never starts while a wallet signature is in flight", () => {
  assert.equal(canStartPull(0, null, true), false);
  const source = readFileSync(new URL("./pull-to-refresh.ts", import.meta.url), "utf8");
  assert.match(source, /canStartPull\(scroller\.scrollTop, event\.target, isSensitiveOperationActive\(\)\)/);
  assert.match(source, /current\.distance >= PULL_THRESHOLD && !isSensitiveOperationActive\(\)/);
});

test("the shell enables pull-to-refresh only when nothing modal is open", () => {
  const shell = readFileSync(new URL("../components/os-shell.tsx", import.meta.url), "utf8");
  assert.match(shell, /usePullToRefresh\(scrollRef, \{ enabled: !keyboardOpen && !actionOpen && !commandOpen \}\)/);
  assert.match(shell, /role="status">Refreshing</);
});

test("GwapMojis is not promoted inside GWAP OS", () => {
  const dashboard = readFileSync(new URL("../components/dashboard-view.tsx", import.meta.url), "utf8");
  const promo = readFileSync(new URL("../../components/gwapmojis-promo.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(dashboard, /GwapMojisPromo/);
  assert.doesNotMatch(promo, /gwapos_home/);
});
