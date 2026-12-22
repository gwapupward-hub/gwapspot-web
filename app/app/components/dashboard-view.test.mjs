import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("./dashboard-view.tsx", import.meta.url), "utf8");

test("GWAP OS home leads with identity and one contextual next action", () => {
  assert.match(source, /GWAP identity/);
  assert.match(source, /nextAction.href/);
  assert.equal((source.match(/nextAction\.label/g) || []).length, 1);
  assert.match(source, /Continue where you left off/);
  assert.match(source, /Recent activity/);

  assert.doesNotMatch(source, /AVAILABLE SOL/);
  assert.doesNotMatch(source, />Send</);
  assert.doesNotMatch(source, />Receive</);
});

test("secondary trust context is collapsed, not removed", () => {
  assert.match(source, /<HubDisclosure summary="More for you"/);
  assert.match(source, /Your Trust Foundation/);
  assert.match(source, /TrustHomeOpportunityReadiness/);
  assert.match(source, /href="\/app\/trust"/);
  assert.match(source, /href: "\/app\/identity"/);
  assert.match(source, /href="\/app\/score"/);
  assert.match(source, /href="\/app\/ppv"/);
  assert.match(source, /PpvVerifiedActivity/);
});

test("wallet holdings moved to the Wallet destination and stay one tap away", () => {
  assert.match(source, /href="\/app\/wallet"/);
  assert.doesNotMatch(source, /WalletPortfolioCard/);
  const wallet = readFileSync(new URL("./wallet-hub-view.tsx", import.meta.url), "utf8");
  assert.match(wallet, /<WalletPortfolioCard \/>/);
});

test("first-time foundations appear only before an identity exists", () => {
  assert.match(source, /gnsIdentity.status !== "found" \?/);
  for (const word of ["Build", "Establish", "Prove", "Protect"]) {
    assert.match(source, new RegExp(`<strong>${word}</strong>`));
  }
});
