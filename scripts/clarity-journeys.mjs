// Operation CLARITY — Final Mile: timed, read-only acceptance journeys.
// Usage: BASE_URL=https://www.gwapspot.com node scripts/clarity-journeys.mjs [outDir]
// Never signs in, never signs a transaction, never registers a name. It stops at the
// authentication boundary and records what a visitor would see. Evidence is
// labelled with the environment it came from (local | hosted) and the device profile.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");

const BASE = (process.env.BASE_URL || "https://www.gwapspot.com").replace(/\/$/, "");
const OUT = process.argv[2] || "docs/operations/clarity-final-mile-2026-12-21/evidence";
const LIMIT_MS = 300_000;
const WALLET = process.env.CLARITY_WALLET || "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const NAME = process.env.CLARITY_NAME || "claritydemo7gwap";
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const results = [];

async function journey(id, label, fn) {
  const ctx = await browser.newContext({
    ...devices["iPhone 14"],
    recordVideo: { dir: `${OUT}/video-${id}`, size: { width: 390, height: 664 } },
  });
  const page = await ctx.newPage();
  const signing = [];
  page.on("console", (m) => /signTransaction|signMessage|wallet_/i.test(m.text()) && signing.push(m.text()));
  const steps = [];
  const t0 = Date.now();
  const step = async (name, f) => {
    const s = Date.now();
    let ok = true, note = "";
    try { note = (await f()) || ""; } catch (e) { ok = false; note = String(e.message).split("\n")[0]; }
    steps.push({ name, ok, ms: Date.now() - s, note });
    await page.screenshot({ path: `${OUT}/${id}-${String(steps.length).padStart(2, "0")}.png` }).catch(() => {});
    return ok;
  };
  const requests = [];
  page.on("request", (r) => /\/api\//.test(r.url()) && requests.push(`${r.method()} ${new URL(r.url()).pathname}`));
  await fn(page, step);
  const total = Date.now() - t0;
  const body = (await page.locator("body").innerText().catch(() => "")).slice(0, 1500);
  results.push({ id, label, device: "iPhone 14 (Chromium emulation, NOT Safari)", base: BASE, totalMs: total,
    withinLimit: total <= LIMIT_MS, allStepsOk: steps.every((s) => s.ok), steps,
    finalUrl: page.url(), apiCalls: [...new Set(requests)], walletSignatureEvents: signing.length, finalText: body });
  await ctx.close();
}

async function lookup(page, step, mode, value) {
  await step(`open home`, async () => { await page.goto(BASE, { waitUntil: "domcontentloaded" }); });
  await step(`select lookup type: ${mode}`, async () => {
    await page.getByRole("button", { name: mode === "wallet" ? "Solana wallet" : ".gwap name" }).click();
  });
  await step(`enter ${mode} and run lookup (no signup)`, async () => {
    await page.locator("#hero-utility-input").fill(value);
    await page.getByRole("button", { name: "Run lookup" }).click();
  });
  await step("result rendered (not loading/error)", async () => {
    await page.waitForFunction(() => {
      const f = document.querySelector(".hero-utility-feedback");
      const snap = document.querySelector('[data-testid="gns-live-snapshot"]');
      return !!snap || (f && f.innerText.trim().length > 0 && !/Querying/.test(f.innerText));
    }, null, { timeout: 30000 });
    const t = await page.locator(".hero-utility-feedback, [data-testid=gns-live-snapshot]").first().innerText();
    if (/error|unavailable|try again/i.test(t)) throw new Error("degraded: " + t.slice(0, 120));
    return t.replace(/\s+/g, " ").slice(0, 200);
  });
}

await journey("A", "Beginner: discovery → intent → unauthenticated lookup → guided OS entry", async (page, step) => {
  await step("open home", async () => { await page.goto(BASE, { waitUntil: "domcontentloaded" }); });
  await step("see intent choices", async () => {
    const t = await page.locator("body").innerText();
    if (!/identity/i.test(t)) throw new Error("no identity intent visible");
  });
  await lookup(page, step, "name", NAME);
  await step("guided next step toward OS (stop at auth boundary)", async () => {
    const link = page.locator('a[href*="/app/identity"]').first();
    await link.click();
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1500);
    return page.url();
  });
});

await journey("B", "Experienced: direct wallet lookup → resolution → OS action boundary", async (page, step) => {
  await lookup(page, step, "wallet", WALLET);
  await step("relevant OS action reachable (stop at auth boundary)", async () => {
    const link = page.locator('a[href*="/app"], a[href*="os-sign-in"]').first();
    await link.click();
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(1500);
    return page.url();
  });
});

await browser.close();
const report = { generatedAt: new Date().toISOString(), base: BASE, limitMs: LIMIT_MS, results };
writeFileSync(`${OUT}/journeys.json`, JSON.stringify(report, null, 2));
for (const r of results) {
  console.log(`\n${r.id} ${r.label}\n  total ${r.totalMs} ms (limit ${LIMIT_MS}) withinLimit=${r.withinLimit} allStepsOk=${r.allStepsOk} signingEvents=${r.walletSignatureEvents}`);
  for (const s of r.steps) console.log(`  ${s.ok ? "ok  " : "FAIL"} ${String(s.ms).padStart(6)}ms ${s.name} ${s.note ? "— " + s.note : ""}`);
  console.log(`  final: ${r.finalUrl}\n  api: ${r.apiCalls.join(", ")}`);
}
