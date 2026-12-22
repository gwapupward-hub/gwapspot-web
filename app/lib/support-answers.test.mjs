import assert from "node:assert/strict";
import test from "node:test";
import { replyTo, suggestedIds, supportAnswers } from "./support-answers.ts";

const id = (q) => {
  const r = replyTo(q);
  return r.kind === "answer" ? r.entry.id : r.kind;
};

test("common questions reach the right answer", () => {
  const cases = {
    "What is GWAP?": "gwap",
    "what is GNS": "gns",
    "how do .gwap names work": "gns",
    "what is gwapscore": "gwapscore",
    "what is the GwapSpot Marketplace?": "marketplace",
    "is PPV live": "private-proof-vault",
    "Will staff DM me first?": "staff-dm",
    "my phantom wallet won't connect": "wallet-connect",
    "how do I get an api key": "developer-api",
    "where are lil gwapz stickers": "lil-gwapz",
  };
  for (const [question, expected] of Object.entries(cases)) assert.equal(id(question), expected, question);
});

test("every suggested question answers itself", () => {
  for (const s of suggestedIds) assert.equal(id(supportAnswers.find((a) => a.id === s).question), s);
});

test("safety rules win over keyword matches", () => {
  assert.equal(id("apple river table chair cloud stone green house water light music paper"), "secret");
  assert.equal(id(`[${Array(64).fill(7).join(",")}]`), "secret");
  assert.equal(id("my wallet was drained on the marketplace"), "urgent");
  assert.equal(id("should i buy gwapscore"), "price");
  assert.equal(id("do you have an android app"), "none");
});
