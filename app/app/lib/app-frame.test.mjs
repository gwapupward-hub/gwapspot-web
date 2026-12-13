import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const shell = read("../components/os-shell.tsx");
const frameCss = read("../os-app-frame.css");
const layout = read("../layout.tsx");

test("the shell renders one dock after the scrolling content region", () => {
  assert.equal((shell.match(/<nav className="os-dock"/g) || []).length, 1);
  const body = shell.indexOf('className="os-frame-body"');
  const workspace = shell.indexOf('id="gwapos-screen"');
  const fab = shell.indexOf('className="gwapos-action-fab"');
  const dock = shell.indexOf('<nav className="os-dock"');
  assert.ok(body > 0 && body < workspace && workspace < fab && fab < dock, "frame body > workspace > action button, then dock");
  assert.match(shell, /os-app-frame/);
  assert.match(layout, /import "\.\/os-app-frame\.css";/);
});

test("the content region is the only scroller and the dock sits in flow", () => {
  assert.match(frameCss, /\.os-frame-body > \.os-v2-workspace \{[^}]*overflow-y: auto;/);
  assert.match(frameCss, /\.os-app-frame > \.os-dock \{[^}]*position: relative;/);
  assert.match(frameCss, /\.os-app-frame > \.os-dock \{[^}]*env\(safe-area-inset-bottom\)/);
  assert.match(frameCss, /body:has\(\.gwap-os\.os-app-frame\)[^{]*\{[^}]*overflow: hidden;/);
  // The floating dock's centring is undone in its own rule (a combined rule loses it when minified).
  assert.match(frameCss, /nav\.os-dock \{\s*translate: none;\s*\}/);
});

test("the dock and action button step aside for a virtual keyboard", () => {
  assert.match(shell, /window\.visualViewport/);
  assert.match(shell, /is-keyboard-open/);
  assert.match(frameCss, /\.is-keyboard-open > \.os-dock/);
});

test("back/forward restores scroll, other navigation starts at the top", () => {
  assert.match(shell, /addEventListener\("popstate"/);
  assert.match(shell, /scrollPositions\.get\(pathname\)/);
  // Registered at module load so it runs before the App Router re-renders.
  assert.match(shell, /navigationApi\.addEventListener\("navigate"/);
  assert.match(shell, /navigationType === "traverse"/);
  assert.match(shell, /window\.addEventListener\("popstate"/);
  assert.match(shell, /el\.scrollTop = saved \?\? 0/);
});

test("the shell still guards in-flight signatures and keeps the dock items", () => {
  assert.match(shell, /confirmLeaveDuringSensitiveOperation\(\)/);
  assert.match(shell, /osDock\.map/);
  assert.match(shell, /<OsDockIcon id=\{item\.id\} \/>/);
});
