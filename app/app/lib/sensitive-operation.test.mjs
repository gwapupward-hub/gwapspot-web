import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  __resetSensitiveOperationsForTest,
  confirmLeaveDuringSensitiveOperation,
  isSensitiveOperationActive,
  SENSITIVE_LEAVE_MESSAGE,
} from "./sensitive-operation.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("navigation proceeds without prompting when nothing is in flight", () => {
  __resetSensitiveOperationsForTest();
  assert.equal(isSensitiveOperationActive(), false);
  let asked = false;
  assert.equal(confirmLeaveDuringSensitiveOperation(() => { asked = true; return false; }), true);
  assert.equal(asked, false);
});

test("the leave prompt states that an operation is still in progress", () => {
  assert.match(SENSITIVE_LEAVE_MESSAGE, /signature or confirmation is still in progress/);
});

test("send, proof and agreement flows register only signing and confirming phases", () => {
  assert.match(read("../send/page.tsx"), /useSensitiveOperation\(phase === "signing" \|\| phase === "confirming"\)/);
  assert.match(read("../ppv/proofs/proof-actions.tsx"), /useSensitiveOperation\(state === "signing" \|\| state === "confirming"\)/);
  assert.match(read("../ppv/agreements/agreement-workspace.tsx"), /useSensitiveOperation\(state === "signing" \|\| state === "confirming"\)/);
});

test("the guard never touches signing calls and only wraps shell chrome links", () => {
  const guard = read("./sensitive-operation.ts");
  assert.doesNotMatch(guard, /signAndSend|signTransaction|sendTransaction/);
  const shell = read("../components/os-shell.tsx");
  assert.match(shell, /onClickCapture=\{guardChromeNavigation\}/);
  assert.match(shell, /\.os-menubar, \.os-dock, \.os-route-hierarchy, \.gwap-action-sheet/);
});
