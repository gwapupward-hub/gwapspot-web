# Operation CLARITY: GWAP OS Unified Experience Optimization

| | |
|---|---|
| Date | 2026-12-13 |
| Branch | `feat/operation-clarity-gwap-os` |
| Base | `origin/main` at `86605e888e97b940ab9519c751e87ed4b00199b3` (after #352) |
| Founder authorizations | CL-F01 to CL-F05 |
| Status | **PARTIAL**: implementation complete; real-device and live-authentication evidence missing |
| Merge / deploy | Not merged, not deployed. Needs founder authorization. |

## 1. Executive summary

GWAP OS had three competing navigation systems:
- a five-item dock (Home, Build, Identity, Vault, More);
- a menubar status strip (identity, copy, TRUST, balance) with a settings gear and Sign out;
- an Apps directory that repeated both.

This branch replaces them with one model: four permanent destinations (**Home, Wallet, Work, Explore**) and one **Account** entry in the header. Every existing route remains reachable. Each route now belongs to exactly one section, has a predictable back link, and keeps its URL.

Home now shows one dominant contextual action, "Continue where you left off", and recent activity. Secondary content is collapsed under "More for you".

What did not change:
- The visual design (palette, typography, glass surfaces, cream feature card, green primary).
- Authentication, wallet signing, proof, agreement, GwapScore and API code.

In-flight wallet signatures are now guarded against accidental navigation away from the screen.

The three reference images mentioned in the brief were **not attached** to the conversation. This work applies the written principles (one objective per screen, one dominant action, progressive disclosure, persistent navigation), not the images.

## 2. Navigation architecture

```
Header:  [GWAP OS · <screen title>]                         [● avatar  name.gwap] → /app/account
                                                              (+ PPV inbox, devnet badge, Search ⌘K where shown)
Dock:    Home /app   ·   Wallet /app/wallet   ·   Work /app/work   ·   Explore /app/apps
FAB (+): action sheet (Build · Work · Wallet · Account), unchanged mechanics
```

| Section | Hub | Routes (parent → back link) |
|---|---|---|
| Home | `/app` | `/app` |
| Wallet | `/app/wallet` (new) | `/app/send`, `/app/receive`, `/app/activity` → Wallet |
| Work | `/app/work` (new) | `/app/ideas/lab` (Projects) → Work; `/app/ideas/lab/start`, `/app/ideas/workspace/*` → Projects; `/app/ppv/*` → Work; `/app/vault/receipts/*` → Work; `/app/vault` ("How the vault works") → Work |
| Explore | `/app/apps` (same URL, now "Explore") | `/app/ideas`, `/app/ideas/validate`, `/app/marketplace`, `/app/browser/*`, `/app/developer` → Explore |
| Account | `/app/account` (new) | `/app/identity`, `/app/score`, `/app/profile`, `/app/trust`, `/app/trust/relationships`, `/app/settings` → Account |

Source of truth: `app/app/lib/os-navigation.ts` (`osDock`, `osAccountEntry`, `osRoutes`, `getOsNavigation`). Unknown routes fall back to Explore with a back link to `/app/apps`.

The old-to-new mapping:
- Build → Explore (Daily Ideas is the Explore primary action).
- Identity → Account.
- Vault → Work.
- More → Explore.

## 3. Component disposition register

| # | Element (before) | Location | Disposition | After |
|---|---|---|---|---|
| 1 | Dock: Home, Build, Identity, Vault, More | `os-navigation.ts`, `os-shell.tsx` | CONSOLIDATE | Home, Wallet, Work, Explore |
| 2 | Menubar status strip (identity + Copy, TRUST score, wallet balance) | `os-shell.tsx` | RELOCATE | Identity/score → Account hub; balance → Wallet hub; Copy address → Wallet header |
| 3 | Menubar settings gear | `os-shell.tsx` | CONSOLIDATE | Account entry → Account → "Preferences, security and privacy" → `/app/settings` |
| 4 | Menubar Sign out | `os-shell.tsx` | RELOCATE | Account hub (`SignOutButton`, 44px) |
| 5 | Portfolio fetch on every screen (`useWalletPortfolio` in shell) | `os-shell.tsx` | REMOVE (presentation/fetch only) | Portfolio loads on Wallet only. Fewer network requests. |
| 6 | Search / command palette trigger "Ask GWAP" | `os-shell.tsx` | SIMPLIFY | Label "Search", 44px target. Still hidden in wallet mode by a pre-existing rule. ⌘K unchanged. |
| 7 | Route hierarchy back link | `os-shell.tsx` | KEEP | Every route has a section parent |
| 8 | Sync, devnet and PPV inbox banners/indicators | `os-shell.tsx` | KEEP | Unchanged |
| 9 | Home identity pass, Today feature, GwapMojis promo | `dashboard-view.tsx` | KEEP | Unchanged; one `nextAction` CTA |
| 10 | Home "What you are actually building" | `dashboard-view.tsx` | SIMPLIFY | "Continue where you left off" (`TrustHomeActiveWork`) directly after Today |
| 11 | Home "What people can learn about you" (Trust Foundation), opportunity readiness, quick paths | `dashboard-view.tsx` | COLLAPSE | Under "More for you" (`<details>`), all content intact |
| 12 | Home "Wallet context" + `WalletPortfolioCard` | `dashboard-view.tsx` | RELOCATE | Wallet hub |
| 13 | Home quick path "Account settings" | `dashboard-view.tsx` | CONSOLIDATE | Account entry (header) |
| 14 | First-time "How GWAP works" (Build. Establish. Prove. Protect.) | `dashboard-view.tsx` | NEW (copy only) | Shown only when no `.gwap` identity is found; returning users never see it |
| 15 | Apps directory (`/app/apps`) | `apps/page.tsx`, `apps.module.css` | SIMPLIFY | Explore hub: one primary action (Open Daily Ideas); Discover / Learn / Build with GWAP sections; links to Account, Work, Wallet |
| 16 | Apps tiles for identity, score, trust, PPV, activity | `apps/page.tsx` | RELOCATE | Account hub (identity, score, trust) and Work hub (PPV, activity) |
| 17 | Identity "Connected wallet / Identity anchor" card | `identity-wallet-view.tsx` | COLLAPSE | "Ownership and verification details" disclosure |
| 18 | Vault "Create proof" / "Create agreement" cards (non-interactive) | `vault/page.tsx` | SIMPLIFY | Now links to the real workspaces. Roadmap items stay non-interactive and labelled. |
| 19 | Action sheet "Vault" group | `gwap-action-sheet.tsx` | CONSOLIDATE | "Work" group (Continue a project, Proof Workspace, Agreement Workspace, gated invoice/payment) |
| 20 | Action sheet "Account" group | `gwap-action-sheet.tsx` | SIMPLIFY | Account, Explore |
| 21 | 404 "Open Apps" | `not-found.tsx` | SIMPLIFY | "Explore" |
| 22 | Send, proof and agreement signing | `send/page.tsx`, `proof-actions.tsx`, `agreement-workspace.tsx` | KEEP + guard | `useSensitiveOperation` confirms before leaving during `signing`/`confirming`; adds a `beforeunload` prompt. Signing code untouched. |
| 23 | Low-contrast secondary text (vault, identity, score, dock labels) | CSS | SIMPLIFY | Same neutral hue, contrast ≥ 4.5:1 |

New shared primitives in `app/app/components/os-hub.tsx`:
- `HubPage`, `HubHeader`, `HubPrimary`, `HubPrimaryLink`, `HubSecondaryLink`, `HubSection`, `HubDisclosure`, `HubNote`.

They reuse the existing tokens and add no new palette.

## 4. Progressive disclosure per product

| Product | Level 1: Essential | Level 2: Contextual | Level 3: Advanced |
|---|---|---|---|
| Home | Today `nextAction` | Continue where you left off; recent activity | "More for you": trust foundation, opportunities, quick paths |
| .gwap identity | Name, View/Claim/Manage, Share (unchanged actions) | Stats, pipeline, GwapScore card | "Ownership and verification details": wallet anchor, resolution, continuity |
| GwapScore | Score page unchanged; reachable in 2 taps (Account → GwapScore) | Explanation and methodology unchanged | Unchanged |
| Proof Vault | Work → Proofs / Agreements / Receipts | Verified activity | "Advanced": PPV overview, advanced agreements, escrow (gated), How the vault works |
| Daily Ideas | Explore primary "Open Daily Ideas" | Validate an idea | Saved ideas listed in Work |
| Wallet | Holdings (`WalletPortfolioCard`), Send/Receive | Activity | Signing note; devnet copy "Mainnet transfers are disabled here" |

All fees, signing requirements, warnings and confirmations on Send, proofs and agreements are unchanged and remain visible.

## 5. Functional preservation matrix

| Capability | Before | After | Evidence |
|---|---|---|---|
| All 40+ `page.tsx` routes reachable | dock/apps | dock/hubs/back links | `os-navigation.test.mjs`: every page maps to a section; every hub/action-sheet/dashboard href resolves to a real page |
| Deep links | 200 | 200 | Harness: `/app/ppv/proofs`, `/app/vault/receipts`, `/app/ideas/lab`, `/app/settings`, `/app/trust/relationships` all 200 |
| Back / history | browser | browser + section back link | Harness: account entry → `/app/account` → back → `/app/work` |
| Client-side navigation | yes | yes | Harness: dock tap to Work in 97 ms, no reload |
| Settings | gear (1 tap) | Account → Settings (2 taps) | Founder decision D2 |
| Sign out | menubar | Account hub | `account-hub-view.tsx` |
| Copy wallet address | status strip | Wallet header | `wallet-hub-view.tsx` |
| Balance view | status strip + Home | Wallet hub | `WalletPortfolioCard` unchanged |
| Auth gate (Privy, server layout) | unchanged | unchanged | `layout.tsx` only adds a CSS import |
| Wallet signing / proof / agreement logic | unchanged | unchanged + leave guard | Diff limited to one hook call per file |
| GwapScore calculation | unchanged | unchanged | `score-view.tsx`: only `role="img"` added |
| DB / API contracts | unchanged | unchanged | No `app/api`, `lib/server`, schema or migration changes |
| New dependencies | n/a | none | `package.json` / lockfile unchanged |

## 6. Test results

| Gate | Baseline (main `86605e8`) | Branch | Result |
|---|---|---|---|
| `npm ci` (clean) | ok | ok | PASS |
| `npm audit --omit=dev --audit-level=critical` | ok (0 critical, 25 high, 12 moderate) | ok (0 critical, 25 high, 12 moderate) | PASS (unchanged) |
| `npm run lint` | 0 errors, 22 warnings | 0 errors, 22 warnings | PASS (no new warnings) |
| `npm run typecheck` | ok | ok | PASS |
| `npm test` | 636/636 | 646/646 | PASS (+10 new tests) |
| `npm run build` (Next 16.4.2, Turbopack) | ok | ok | PASS |

New or updated tests:
- `app/app/lib/os-navigation.test.mjs`
- `app/app/lib/sensitive-operation.test.mjs`
- `app/app/components/dashboard-view.test.mjs`
- `app/app/components/wallet-view.test.mjs`
- `app/lib/trust-home-active-work-flow.test.mjs`

### 6a. Full gate run on branch head

Clean run (`rm -rf node_modules .next`, then each gate) at `29ee7f2502e4acdf1f6a9ba118ec675a64b739b9`, merge base `86605e888e97b940ab9519c751e87ed4b00199b3`:
`ci=0, audit_prod_critical_gate=0, lint=0 (0 errors / 22 warnings), typecheck=0, test=0 (646 pass / 0 fail), build=0`.

The full (dev-inclusive) audit is unchanged from baseline: 1 critical, 25 high, 19 moderate. No dependency was changed.
No end-to-end suite is committed in this repository. The harness checks in §5 and §7–§8 were run ad hoc against a local production build and are not CI checks.

No open pull request modifies any file in this change set (checked against all open PRs on 2026-12-13).

## 7. Accessibility (axe-core 4.x, WCAG 2.0/2.1/2.2 A+AA tags, Chromium)

Scanned 20 routes at 390×844 and 1440×900 with reduced motion. Harness: production build, fixture identity, blocked auth hosts.

| Route | Before | After |
|---|---|---|
| `/app/identity` | color-contrast ×6 | 0 |
| `/app/score` | aria-prohibited-attr ×1, color-contrast ×3–7 | 0 |
| `/app`, `/app/apps`, `/app/vault`, `/app/settings`, `/app/ideas`, `/app/ppv/proofs`, `/app/send`, `/app/activity`, `/app/ideas/lab`, `/app/ppv/agreements`, `/app/vault/receipts`, `/app/receive`, `/app/developer`, `/app/profile` | 0 | 0 |
| `/app/wallet`, `/app/work`, `/app/account` | (new) | 0 |
| `/app/marketplace` (not modified) | aria-required-children ×4, color-contrast ×5–6 | unchanged, pre-existing |

Other accessibility results:
- **Touch targets:** header controls and the Account entry are 44px. Controls under 24px dropped from 1–2 per screen to 0 on all scanned screens.
- **Focus:** visible `:focus-visible` outlines on all shell controls and hub links.
- **Disclosures:** native `<details>`, so they are keyboard and screen-reader operable.
- **Reduced motion:** hub transitions are disabled under `prefers-reduced-motion`.
- **Screen reader:** not tested with VoiceOver or TalkBack. Automated checks only.

## 8. Performance

| Measure | Before | After |
|---|---|---|
| Client JS per existing `/app/*` route (gzip, Turbopack manifests) | e.g. `/app` 856,273 B | `/app` 855,335 B (about −0.6 KB on every route except `/app/identity` +0.6 KB) |
| Total static JS (gzip) | 3,135,847 B | 3,145,958 B (+10 KB for the three new hub routes) |
| Portfolio requests per non-wallet screen | 1 | 0 |
| CLS on `/app`, `/app/wallet`, `/app/work`, `/app/apps`, `/app/account` | 0 | 0 |
| Dock tap to rendered Work hub | n/a | 97 ms (client-side) |

The networkidle load times (2.1–3.0 s both before and after) are dominated by the auth hosts the harness blocks, so they are not comparable.

## 9. Security impact

- **Authentication, authorization, signing, proof integrity, escrow and settlement:** no change to code paths.
- **New guard:** `useSensitiveOperation` blocks chrome navigation (menubar, dock, back link, action sheet) and page unload while a signature or confirmation is in flight.
  - It is client-side UX only and cannot bypass or weaken any check.
- **Fewer requests:** the shell no longer fetches the wallet portfolio on every screen.
- **Unchanged:** no new dependency, secret, environment variable, API route, migration or contract.
- **Audit:** the prod audit critical gate is unchanged (see §6a).
- **Visible information:** no security warnings, fee disclosures or confirmation steps were removed or collapsed.

## 10. Device testing

All device results are **Chromium emulation via Playwright** in a cloud container. There was **no real-device testing**: iPhone Safari, the installed iOS PWA and Android Chrome were not tested.

## 11. Known limitations and blockers

1. **Live auth not tested.** The container's network blocks `auth.privy.io` and `explorer-api.walletconnect.com`. So live Privy login, sessions, wallet connection, portfolio data, signing and the API-backed activity were not exercised. The harness replaces the server auth gate with a fixture identity, and that patch is not committed.
2. **No real devices** (see §10).
3. **No moderated first-time-user study.** The "meaningful value in five minutes" target (GATE-08) is supported only structurally: one primary action and a first-time explainer.
4. **The Search trigger stays hidden** in wallet mode because of a pre-existing rule in `gwapos-wallet.css`. ⌘K still works.
5. **GwapMojis floating promo** (`.gwapmojis-float`) now sits over the top-right of the identity pass on mobile, because the header is shorter. It was left unchanged pending decision D3.
6. **Marketplace** accessibility issues are pre-existing and out of scope.
7. **Haptics** were not added. The web platform offers no reliable iOS haptic API, so per the brief they were left out.

## 12. Founder decisions required

| # | Decision | Default in this branch |
|---|---|---|
| D1 | Move the Home wallet portfolio card to the Wallet hub. This changes the #352 "supporting context" placement. | Relocated |
| D2 | Move Settings and Sign out from the menubar into Account (settings goes from 1 tap to 2) | Relocated |
| D3 | GwapMojis floating promo overlaps the identity pass on mobile: move, shrink or keep | Unchanged |
| D4 | Rename "Ask GWAP" to "Search" | Renamed |
| D5 | Keep Explore at the `/app/apps` URL (no redirect needed) | Kept |
| D6 | Provide the three reference images if a visual pass against them is wanted | Not provided |

## 13. Rollback

- **Whole change:** revert the PR merge commit (`git revert -m 1 <merge>`). No data, schema or configuration needs to be rolled back.
- **Single piece:** revert an individual commit on the branch. They are independent apart from tests:
  - `4643333`: navigation and hubs
  - `d3327cc`: signing guard and shell layout
  - `29ee7f2`: contrast and ARIA
  - the docs commit
- The new routes `/app/wallet`, `/app/work` and `/app/account` simply disappear on revert. All previous URLs continue to work in both directions.

## 14. Acceptance gates

| Gate | Status | Evidence | Remaining |
|---|---|---|---|
| GATE-01 Approved visual design preserved | PASS (emulation) | Before/after screenshots in `screens/`; no palette/typography changes; `os-hub` reuses existing tokens | Founder visual sign-off; real-device check |
| GATE-02 Functional capabilities preserved | PARTIAL | Route-coverage tests, deep links 200, preservation matrix | Live auth/wallet/API flows untested (blocked host) |
| GATE-03 One primary objective per screen | PASS (hubs/Home) | Tests assert one `HubPrimaryLink` per hub (Wallet: one per devnet/mainnet branch); Home has one `nextAction` | Deeper product screens were not re-audited one by one |
| GATE-04 No unnecessary competing primary buttons | PASS (emulation) | Header controls 5→2, dock 5→4, Home controls 20→18 | n/a |
| GATE-05 Essential information within 3 interactions | PASS | Section parent depth ≤ 4 enforced by test; identity, score, settings, proofs, receipts, send ≤ 2 taps from the dock or Account entry | n/a |
| GATE-06 Consistent navigation across products | PASS (emulation) | Single dock + account entry on all 20 scanned routes; tests assert one nav | Real-device check |
| GATE-07 No regression in authentication, wallet or proof security | PARTIAL | No code-path changes (diff review); guard added; unit tests pass | Live signing and auth regression on staging |
| GATE-08 First-time value in five minutes | PARTIAL | First-time explainer; conversion path unchanged | Real user test |
| GATE-09 No unauthorized merge or production deployment | PASS | Draft PR only, no deploy | n/a |

**Overall: PARTIAL.** Production readiness: **not yet**. Before merging, run a staging check of login, wallet connect, Send (devnet), proof create, agreement sign and receipts on a real iPhone and an Android phone, and decide D1–D3.
