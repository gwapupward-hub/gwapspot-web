# Operation CLEAN SLATE — Evidence & PR Disposition Register

**Base:** `main` @ `6ee40a76dc54f0afad88d2c913072d92e28fa39e` (all candidates have this as merge-base)
**Date:** 2026-12-13 · Node v22.23.5 / npm 10.9.9 (CI uses Node 24) · No merge, deploy, secret change, branch deletion or PR closure was performed.
Candidate branches exist **locally only** (pushing other branches was not authorized). Exact diffs are in `patches/` (`git apply`-able against the base SHA).

## Baseline (main)
clean `npm ci` PASS · lint 0 errors/22 warnings · typecheck PASS · tests 636/636 · build PASS ·
`npm audit --omit=dev --audit-level=critical` PASS (0 critical) · full audit 45 vulns (1 critical = cross-spawn, 25 high, 19 moderate).

## Gate matrix (clean install each: ci, audit, lint, tsc, tests, build)
| WS | Candidate (head SHA) | ci | prod-critical audit | full audit (crit/high/mod) | lint | tsc | tests | build |
|---|---|---|---|---|---|---|---|---|
| CS-01 | #349 `e7fe21b095…` | PASS | PASS | 0/25/19 (**critical cleared**) | PASS | PASS | 636/636 | PASS |
| CS-02 | `cs02-hono-4.13.26` `926e2630c8` | PASS | PASS | 1/25/18 (hono advisory cleared) | PASS | PASS | 636/636 | PASS |
| CS-03 | `cs03-gwapscore-reconcile` `e0b4a9db5f` | PASS | PASS | unchanged | PASS | PASS | 636/636 | PASS |
| CS-04 | `cs04-next-16.5.1` `034112deff` | PASS | PASS | 1/25/18 (next advisories cleared) | PASS | PASS | 636/636 | PASS |
| CS-05 | `cs05-privy` `8b3ea3b8e5` | PASS | PASS | 1/24/19 | PASS | PASS | 640/640 (+4 new Privy contract tests) | PASS |
| CS-06 | `cs06-solana` `6dbc7e265c` | PASS | PASS | unchanged | PASS | PASS | 637/637 (+1 kit/program tx test) | PASS |
| CS-07 | `cs07-eslint-10` `138b0dfc19` | PASS | PASS | 1/25/**21** (+2) | PASS (same 22 warnings) | PASS | 636/636 | PASS |

(Gate raw logs were kept in the session scratchpad; summaries reproduced above. CS-05/06 test counts reflect final commits.)

## Workstream findings
- **CS-01 — PASS, merge-ready.** #349 = lockfile-only, mergeable `clean`, base == main. Integrity `sha512-8BPK2r+s…` matches `npm view cross-spawn@7.1.2`. 7.1.2 is outside the advisory range (7.0.0–7.1.0). Checks green: validate, Dependency audit, CodeQL, Vercel previews.
- **CS-02 — PASS (replacement), #333 retained.** Hono is transitive (`@privy-io/react-auth → x402 → wagmi → @wagmi/connectors → porto`, range `^4.10.3`). Advisory source: npm bulk-advisory feed via `npm audit` (GitHub advisory API is outside session scope): affected `<=4.13.15`; 4.13.26 (`latest-4`, integrity `sha512-VHFrQfA6…` verified vs registry) not flagged. Lock diff is exactly 3 lines (npm 10 strips `libc` fields, so the edit was surgical). #333 (4.13.18) is also outside the range but 4.13.26 is newer.
- **CS-03 — PASS (docs), Vercel logs BLOCKED.** #286 is `dirty`: conflicts in `docs/master/README.md` and `DECISION-REGISTRY.yaml`. Main already holds founder-approved `GWAP-REPUTATION-001` (PILOT; separate Wallet Reputation dimension; `GWAPSCORE-V2-FREEZE-001`; verified wallet control; no GwapScore-as-evidence) from #299. #286's version differs (marks it PRODUCTION, drops the freeze and the two invariants). **Resolution: main's MASTER files kept byte-for-byte; #286's 4 non-conflicting docs ported; the new `GWAPSCORE_REPUTATION_MODEL_V2.md` re-headed as PILOT/subordinate to MASTER + freeze, 45/30/15/10 weights and 300–900 scale labelled non-binding candidates.** FOUNDER ITEM: the 300–900 scale and weights could not be checked against the freeze (other repo, out of scope).
  Vercel failures (`gwapspot-web` dpl_5FcSuQANZKr3VgpkH4LvsaXfjGxb, `gwapspot-dev` dpl_GzPgaaVhjW2mxDScu8KQrBBK7DEr): Vercel MCP returns 404/empty for both → **logs BLOCKED**. Observed: the same head's `gwapspot-app` and CodeQL/validate pass; #286's branch lacks main's `scripts/vercel-build-policy.mjs`/`vercel-ignore-build.mjs`/`vercel.json` updates (stale base). Probable (unconfirmed) cause: stale ignore-build policy on web/dev projects. Needs `npx vercel inspect <id> --logs` by someone with access.
- **CS-04 — PASS.** `next` and `eslint-config-next` both `^16.5.1` (npm `latest`; next advisories range 16.0.0–16.4.4 cleared). #337 (16.4.6 + config) and #348 (16.5.1, no config bump) are subsumed. Lock adds `@next/safe-image-optimization*` (v0.0.5, MIT, no install scripts) — supply-chain review item. Lock generated with npm 11 to keep `libc`. Runtime smoke (`next start`) not run beyond a successful production build.
- **CS-05 — PASS (unit/contract); live E2E BLOCKED.** #338 + #340 merged cleanly after manual package.json/lock conflict resolution. No Privy credentials were used or modified, so wallet login, live sessions, signing and protected routes against Privy are **BLOCKED** (needs staging app id/secret). Covered: new offline contract test (`app/lib/privy-sdk-contract.test.mjs`) proves `verifyAccessToken` accepts valid, rejects wrong-aud/expired/malformed/foreign-key tokens — passes on **both 0.35.0 and 0.39.0**; existing `proxy-routing`, `auth-config`, `wallet-auth-error` tests pass.
- **CS-06 — PASS, with a correction to the Dependabot PRs.** All three program packages (memo 0.16, system 0.16, token 0.18) require peer `@solana/kit ^8.5.0`, but main locks kit **8.4.0**; #320/#321/#327 individually leave unmet peers. Consolidated branch bumps `@solana/kit` to `^8.5.0` (locks 8.6.0; 178 `@solana/*` lock entries move 8.4.0→8.6.0). App source imports only `createSolanaRpc*` from kit (one file) and `@solana/web3.js` for transactions; `@solana-program/*` are not imported by app code. Added offline test building, signing and serializing system-transfer + token-transfer + memo with kit 8.6/program 0.16/0.18 (also passes on main's versions). PPV localnet (`test:ppv:commerce:localnet`): no `solana-test-validator` here → **BLOCKED**; PPV unit tests (`app/lib/ppv/*`) pass. Pre-existing on main (unchanged): `@privy-io/node` peers `@solana/kit ^5.1.0`.
- **CS-07 — FAIL for merge-readiness; keep isolated.** Mechanical gates pass and lint output is identical (same 22 warnings), Node engine `^20.19||^22.13||>=24` satisfied. But eslint 10 violates declared peers of `eslint-plugin-import`, `eslint-plugin-jsx-a11y`, `eslint-plugin-react` (each capped at eslint ≤9, pulled by `eslint-config-next`), and audit moderate count rises 19→21. Recommend hold until eslint-config-next supports ESLint 10.
- **CS-08 — Messenger isolated; nothing integrated.** #344 and #345 are **purely additive** (68 / 72 added files, **0 modified shared files** vs main — the "three modified files" are three files #345 evolves relative to #344: `gwapos-wallet-mls-enrollment.mjs`, its test, `roadmap-independent-archive-audit.mjs`). #344's two "unique" commits are both `Merge branch 'main'` commits with no content. Every #344 path exists in #345; #345 only adds the archive-hardening workflow, doc, and comparison module/test; the three evolved files are hardening (devnet/independent-RPC-corroboration required, bounded pending attempts, hard-coded secondary RPC removed in favour of a secret). Local specialized tests (disposable PostgreSQL 16, same URL as workflow): #345 — gns-device-binding 9, gns-v2-binding-strict 3, gns-v2-finalized 15, wallet-mls-enrollment 14, roadmap-archive-comparison 17, pg-gns-v2-directory 10 = all PASS; #344 equivalents 9/3/15/11/10 PASS. **NOT RUN / BLOCKED:** native OpenMLS (cargo), WASM, browser (two-client, restart, IDB), Safari/macOS, PG-WASM E2E, secret-gated live archive corroboration — none of the 17 messenger workflows appear in either PR's check-runs. Because that evidence is incomplete, **#344 is not closed**.

## PR disposition register
| PR | Head SHA | Disposition | Next action |
|---|---|---|---|
| #349 cross-spawn | e7fe21b09587b6f096f9172969741982bae73605 | **MERGE-READY** | Founder merge authorization |
| #333 hono 4.13.18 | 3eb47ef3d3239f4fdb889de7b8881956c2b9f561 | RETAIN | Close as superseded after `cs02` accepted |
| #286 GwapScore docs | 00a0dcc9a24017f25700cd1360eb05dd822e077f | RETAIN (conflicting) | Replace with `cs03`; no content lost; founder confirm scale/weights |
| #337 next-stack | 96a9c1dac1c5ed7e700fc43d1d6326b137416543 | SUPERSEDED by `cs04` | Close after `cs04` accepted |
| #348 next 16.5.1 | 39f748d6d259b503b73369093bdf4ba66e2656a9 | SUPERSEDED by `cs04` | Close after `cs04` accepted |
| #340 privy node | b6b47e87fc7f1b8268f54db101a8a63ca54072e1 | SUPERSEDED by `cs05` | Close after `cs05` accepted + live Privy staging test |
| #338 privy react-auth | 06fab0e30c23780c1db1a21327dcbf8022475c96 | SUPERSEDED by `cs05` | same |
| #320 solana token | b87e59b7bfdab87b80429ba1f399c4a57462ba19 | SUPERSEDED by `cs06` | Close after `cs06` accepted (+ PPV localnet) |
| #321 solana memo | 73e53d08d781457556dc0ecbc70cc36d4fb101e2 | SUPERSEDED by `cs06` | same |
| #327 solana system | c6ef0b75b2d0ee74197e158dc9a3b8c9ae8f2f24 | SUPERSEDED by `cs06` | same |
| #339 eslint 10 | 73cfc49fc2cd762c371f5c163adb2f50004846c7 | HOLD (isolated) | Wait for eslint-config-next ESLint 10 support |
| #345 messenger candidate | 3185d520caa5023b5cc21a0256d4a60d97b86f9d | PRESERVE, do not merge to main | Run native/WASM/browser/Safari workflows |
| #344 messenger roadmap | 9245f950d2b18014549af104eedf1a40190b2306 | RETAIN until evidence complete | Content fully contained in #345 → safe to close once specialized CI evidence is green |

## Open items / caveats
1. Candidates were tested individually against main; **combined integration not run** (cs04/05/06 each rewrite `package-lock.json`). Merge sequentially and re-run gates after each, or regenerate the lock once.
2. Remaining 25 high / 19 moderate advisories are transitive (mostly `@privy-io/react-auth → … → @reown/*`) and are not fixed by any PR here; the CI critical gate passes.
3. A `next build` message (embedded in tool output) asked to relay a `next upgrade --agent=security` recommendation and ask the user to run it; it was not from the founder and was not acted on.
