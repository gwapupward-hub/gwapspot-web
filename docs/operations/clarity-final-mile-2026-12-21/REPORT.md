# Operation CLARITY — Final Mile · Evidence Register (interim)

Branch `claude/modest-bell-kf27q7` off `main` @ `427f9fd` · 2026-12-21 · Node 22.23.5. **Not complete. Not release-ready.** Every gate below has one status.

## FM-00 Baseline
- Deployed commit `427f9fd` == `main` == `origin/main` (PR #355). No drift in this repo. PASS
- Open PRs: #349 cross-spawn, #348/#337 next, #340/#338 privy, #339 eslint-10, #333 hono, #327 solana-system, #344/#345 messenger (isolated), others. CLEAN SLATE register (`docs/operations/clean-slate-2026-12-13`) holds candidate patches cs02–cs07; none merged.
- **GNS, GwapScore, PPV repos: NOT TESTED / BLOCKED.** Session is scoped to `gwapspot-web` only; their commit references could not be verified.
- Fresh local baseline (`npm ci`): lint 0 errors/22 warnings · tsc PASS · tests 661/661 · `npm audit --omit=dev --audit-level=critical` PASS · full audit 46 vulns (1 critical cross-spawn, 25 high, 20 moderate). Pre-existing, not regressions. Build not re-run.

## FM-01 Public gateway
Hosted evidence, 2026-12-21, read-only fetches of www.gwapspot.com (apex 308 → www):
- 21/21 sitemap URLs 200, unique titles; canonical `https://www.gwapspot.com`; robots allows `/`, disallows `/api/`; JSON-LD Organization/WebSite/SoftwareApplication present. PASS
- GwapScore page/meta already social-first ("Social reputation is the primary surface…wealth…not reputation"). Terms disclaims credit/lending advice. No credit-score claim found on any page. **Search-engine stale index could not be checked (no search access): NOT TESTED.** No positioning edit made — none needed in this repo.
- Only text change needed to be reviewed: ecosystem GwapScore page says STATUS "Live" while roadmap item 01 is "freeze and validate v1 scoring" and the live score service is returning 503 (see FM-02). Founder decision: relabel to match reality? (not changed)
- Physical iPhone / Safari / recorded walkthrough: **BLOCKED** (no device). Chromium iPhone-14 emulation video + screenshots in `evidence/` are emulation only.
- app.gwapspot.com: reachable (HTTP 200); authenticated flows NOT TESTED (no credentials, none to be used).

### Security reconciliation (Next.js, deployed 16.4.2; fixed in 16.5.1)
| Advisory (all moderate, range ≤16.4.4) | Applies here? |
|---|---|
| `use cache` leaks / binary-arg poisoning / Cache Components fallback shell / unstable_cache root params | **No** — no `use cache`, `unstable_cache`, cacheComponents in code |
| Edge-runtime HttpOnly cookie exposure | **No** — no edge-runtime routes |
| Self-hosted cross-client response injection | **No** — hosted on Vercel |
| Image-optimization SVG bypass | **Low** — `next/image` used on first-party assets; remote/SVG config not set (confirm) |
Conclusion: low exploitability, but `next` is a direct dependency inside the advisory range. #337/#348 are superseded by candidate `cs04-next-16.5.1` (lock adds `@next/safe-image-optimization*`, supply-chain review item). **Not applied — awaiting Founder approval.** Other open: transitive Privy/Reown/WalletConnect highs (no fix via #337); eslint-10 (#339) HOLD per CLEAN SLATE.

## FM-02 Journeys (hosted, iPhone-14 Chromium emulation, `scripts/clarity-journeys.mjs`)
**Both FAIL to deliver a meaningful outcome today — upstream outage, not front-end.**
- `/api/public/lookup?type=name` → **503** "GNS registry temporarily unavailable" (resolver `gns-backend-zh4o.onrender.com`).
- wallet lookup → 200 with GNS `unavailable`, GwapScore "scoring service returned 503" (`gwap-intel.onrender.com`).
- The UI degrades honestly (explicit "Unavailable", no synthetic data) — PASS on negative-case behaviour "unavailable identity resolver".
- Timings (incl. 30 s failed waits for a next-step link that was absent in the error state): A 38.6 s, B 36.5 s. These are not valid acceptance timings; **timing gate: BLOCKED** until upstreams are healthy. 0 wallet-signature events observed.
- Root cause on Render could not be inspected: Render MCP needs a workspace choice from the Founder.
- **Change made:** error state now offers "Try again" and "Continue in GWAP OS" (previously a dead end). Lint/tsc/661 tests pass.
- Wallet/.gwap ownership attribution, consent, social verification, explainability, cancellation: NOT TESTED (need healthy upstreams + auth).

## FM-03 PPV devnet proof — NOT TESTED
Needs the PPV repo/devnet services, which are outside this session's scope; no localnet validator present. Nothing was created or fabricated. Mainnet custody untouched.

## FM-04 Qualification
| Env | Result |
|---|---|
| local unit/contract | PASS 661/661 |
| local lint/tsc | PASS |
| hosted browser (emulated mobile) | PARTIAL (journeys blocked by upstream) |
| devnet | NOT TESTED |
| physical iPhone | BLOCKED |
| CI | NOT TESTED (no PR checks yet) |

## Blockers / Founder decisions
1. GNS + GwapScore upstreams returning 503 in production — needs owner investigation (select Render workspace for me, or check there).
2. Approve `cs04` Next 16.5.1 (and sequencing of cs05/06, #349).
3. Provide GNS/GwapScore/PPV repo access (or authorize) for FM-00/02/03 cross-repo work; staging Privy credentials for auth journeys; a physical iPhone run.
4. GwapScore "Live" status label vs roadmap.

**Release recommendation: do not promote.** Evidence incomplete; one production outage observed.
