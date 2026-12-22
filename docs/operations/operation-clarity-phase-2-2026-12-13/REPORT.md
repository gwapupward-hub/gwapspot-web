# Operation CLARITY Phase II: Persistent Navigation and Product Experience Differentiation

| | |
|---|---|
| Date | 2026-12-13 |
| Branch | `feat/operation-clarity-phase-2` |
| Base | `origin/main` at `e68b7817155b9e900477f7d5cbfbd9937c72a0ff` (Operation CLARITY #353 merged) |
| Status | **PARTIAL**: implemented and verified in Chromium emulation; real-device, Safari and live-auth evidence missing |
| Merge / deploy | Not merged, not deployed. Needs founder authorization. |

The founder's three reference images (Home with identity card, Today, Workspace) were used as interaction guidance.

What was adopted from them:
- the solid bottom bar with line icons and labels;
- the identity card as a centrepiece;
- one dominant action per screen;
- the project cover image for Workspace.

What was not adopted:
- the light theme of reference 2;
- the Workspace / Library / Account tab set of reference 3.

The approved dark GWAP OS palette and the founder-approved Home / Wallet / Work / Explore navigation stay.

## 1. Persistent navigation architecture

Before this change, the dock was `position: fixed` and floated over the page, and the whole document scrolled. Content scrolled underneath the dock and the centred action button, and stayed partly hidden at the end of every screen.

The new frame is implemented once, in `OsShell` (`app/app/components/os-shell.tsx`) and `app/app/os-app-frame.css`:

```
main.os-app-frame  (position: fixed; inset: 0; flex column; overflow hidden)
├─ header.os-menubar          brand · screen title · account entry     (flex: none)
├─ sync / devnet banners                                                (flex: none)
├─ nav.os-route-hierarchy     ‹ section / screen back link              (flex: none, own row)
├─ div.os-frame-body                                                     (flex: 1; min-height: 0)
│  ├─ section#gwapos-screen   THE ONLY SCROLLER (overflow-y: auto; overscroll contain)
│  └─ .gwapos-action-fab      anchored to the content region's corner, above the dock
└─ nav.os-dock                Home · Wallet · Work · Explore  (in flow; safe-area padding)
```

| Requirement | Implementation | Evidence |
|---|---|---|
| Dock always visible | In-flow bar at the bottom of a fixed-height frame | Harness: 21 routes × 2 viewports, content scrolled to the end: dock visible, exactly 1 dock, 0 px overlap, 0 document scroll |
| Independent content scroller | `#gwapos-screen` is the only scroll container; `html`/`body` do not scroll | Same harness check; `app/app/lib/app-frame.test.mjs` |
| Content never obscured | Dock is in flow; content region ends where the dock starts; 88 px bottom padding keeps the last line clear of the action button | Harness `overlap: 0`; back-link row has its own row (removed a legacy `-23px` margin that overlapped content) |
| Safe areas | Dock padding includes `env(safe-area-inset-bottom/left/right)`; header keeps its existing `safe-area-inset-top` | CSS + test; **not verified on a notched device** |
| Active state, history, deep links | Same `osDock` / `getOsNavigation` model; Next.js client navigation | Harness: active tab follows the route, no full reload, deep links 200 |
| Scroll position | Forward navigation starts at the top; Back/Forward restores the previous screen's position, including content that loads late | Harness (Chromium): push → `scrollTop 0`; back → `420 → 420` |
| No layout jumps | No CLS on 9 measured screens | CLS 0 before and 0 after |
| No duplicate docks | One `nav.os-dock` in the shell; no page renders its own | Test + harness (`docks: 1` on every route) |
| Virtual keyboard | `visualViewport` resize > 150 px hides the dock and action button so the focused field keeps the space | Unit test only; **not verifiable in emulation** |
| Sensitive operations | Shell-chrome navigation still asks before leaving during an in-flight signature (`confirmLeaveDuringSensitiveOperation`) | Existing tests pass |
| Iconography | Dock glyphs replaced by inline SVG line icons (`os-dock-icon.tsx`, no dependency) | Screenshots |

### Implementation note on Back navigation

Next.js 16 handles Back and Forward synchronously, through the Navigation API where available. So the shell detects history traversal with listeners registered when its module loads, which run before the router's own listeners:
- `navigation` `navigate` events with `navigationType === "traverse"`;
- `popstate` as the fallback.

Browsers without the Navigation API fall back to `popstate`. This was not tested in WebKit, because WebKit is not available in this environment. If `popstate` arrives too late there, Back starts at the top of the previous screen. That is a degradation from native window scroll restoration, but not a functional one. Verify on iOS before merging.

## 2. Product experience inventory and layouts

| Product / surface | Route | Direction | What changed (implemented) | Primary action |
|---|---|---|---|---|
| .gwap identity | `/app/identity` | Premium digital passport | Passport card is the centrepiece:<br>• engraved texture, `GWAP` issuer, verified-owner seal (amber while revalidating), photo, name;<br>• fields: owner wallet, resolution, GwapScore, tier;<br>• machine-readable strip.<br>The former "Identity snapshot" stat grid is consolidated into the passport. Added **Share profile**: Web Share where supported, otherwise copies the existing public profile URL. | Share profile, or Complete profile |
| GwapScore | `/app/score` | Personal reputation dashboard | 270° gauge on the published 300–900 range, readout, tier and live status.<br>"What your score stands on": identity resolution, proof of account control, scoring source.<br>"Strengthen it": verify social, Trust Graph, relationships.<br>Source details collapsed; social verification and snapshot panels unchanged. **The score is displayed, never recalculated.** | Verify a social account |
| Wallet | `/app/wallet` | Premium financial app | Balance-statement hero (existing `WalletPortfolioCard`, restyled in scope).<br>Round Send / Receive / Activity actions, recent activity, signing notice.<br>Devnet shows Send as disabled and makes Receive primary. | Send (mainnet), Receive (devnet) |
| Work + Private Proof Vault | `/app/work` | Immersive workspace + private digital safe | Project cover card (studio image) framing "Continue where you left off", with All projects.<br>Proof Vault "safe" with document-preview tiles for Proofs, Agreements, Receipts and Verified activity, each with a status chip. | Continue the active project |
| How the vault works | `/app/vault` | Private digital safe | PPV mark; vault actions rendered as documents (folded corner); roadmap items shown as dashed placeholders, still non-interactive | Create proof |
| Daily Ideas 2.0 | `/app/ideas` | Interactive innovation magazine | Masthead (logo, "Today's edition", date), large title, lede.<br>Workspace context collapsed into "Workspace details"; lifecycle as a contents strip; departments as underlined tabs.<br>Idea card as a cream feature article (drop cap, ruled sections); saved ideas and projects as a numbered story list.<br>Readable sizes: the former 6–9 px text is now 10–16 px. | Today's idea actions (unchanged) |
| Explore | `/app/apps` | Curated ecosystem discovery | Masthead, cream "cover story" for Daily Ideas, and a product shelf with brand marks (Marketplace, Private Proof Vault, .gwap identity, GwapScore, GWAP Browser marked "In development"). Learn, Build with GWAP and "Also in your OS" kept. | Open Daily Ideas |
| Home | `/app` | Personal OS home (references 1 and 2) | Unchanged from Phase I apart from the persistent frame | Today `nextAction` |
| Account | `/app/account` | Account hub | Unchanged (Phase I hub) | Profile action |
| Send / Receive | `/app/send`, `/app/receive` | Transaction flows | Unchanged: confirmation, fee and signing UI untouched | Review and sign / Copy address |
| Activity, Proofs, Agreements, Escrow, Receipts, PPV overview | `/app/activity`, `/app/ppv/*`, `/app/vault/receipts*` | Evidence and protocol workspaces | Unchanged: purpose-built PPV layouts, signing flows untouched | Per workspace |
| Idea Lab, Validate, Workspace | `/app/ideas/lab*`, `/app/ideas/validate`, `/app/ideas/workspace/*` | Project builder | Unchanged | Per screen |
| Settings, Profile, Trust, Relationships, Marketplace, Developer, Browser | various | Already product-specific | Unchanged in Phase II | Per screen |

**Shared design system preserved:**
- GWAP palette: green `#13dd13`/`#006d32`, cream `#faf2e5`, near-black surfaces; typography; button hierarchy (green pill primary, outlined secondary); focus rings.
- Status chip language (green = ready/open, amber = test/pending).
- Disclosure pattern.
- No new colours, fonts or dependencies.
- Images reused from `public/` (`engraving.webp`, `studio.webp`, product logos).

## 3. Functional preservation matrix

| Capability | Before | After | Evidence |
|---|---|---|---|
| All `/app` routes reachable with one dock | yes | yes | Harness 21 routes (200); `os-navigation.test.mjs` |
| Identity: copy wallet, open public profile, manage .gwap, complete profile, profile editor, verified activity, ownership details | yes | yes (+ Share) | `product-experiences.test.mjs` |
| GwapScore: score, tier, message, wallet/identity/verification facts, social verification, snapshots, Trust links | yes | yes | Test; screenshots |
| Wallet: portfolio, refresh/retry, Send, Receive, Activity, copy address, devnet guard, signing notice | yes | yes | Test asserts devnet never links to Send |
| Work: active work, proofs, agreements, receipts, verified activity, saved ideas, briefs, advanced PPV links | yes | yes | Route-reality test |
| Daily Ideas: workspace context, identity settings link, lifecycle, tabs, Today/Discover/Saved/Projects/Preferences | yes | yes (context collapsed) | Test |
| Explore: Daily Ideas, Marketplace, Browser, Vault, Validate, Developer, Account/Work/Wallet links | yes | yes (+ identity, score shortcuts) | Route-reality test |
| Signing leave-guard | yes | yes | Tests |
| Auth, API, DB, scoring, proof logic | n/a | unchanged | Diff touches no `lib/server`, `app/api`, schema or signing code |

## 4. Automated results

Before = main `e68b781`; after = this branch.

| Gate | Before | After | Result |
|---|---|---|---|
| `npm ci` (clean) | ok | ok | PASS |
| `npm audit --omit=dev --audit-level=critical` | 0 critical / 25 high / 12 moderate | same | PASS (unchanged) |
| `npm run lint` | 0 errors / 22 warnings | 0 errors / 22 warnings | PASS |
| `npm run typecheck` | ok | ok | PASS |
| `npm test` | 646 / 646 | 661 / 661 | PASS (+15 new) |
| `npm run build` (Next 16.4.2, Turbopack) | ok | ok | PASS |

New tests:
- `app/app/lib/app-frame.test.mjs` (frame structure, single scroller, in-flow dock, safe area, keyboard, scroll restoration, guard);
- `app/app/components/product-experiences.test.mjs` (distinct layouts, score not recalculated, preserved actions).

### 4a. Clean gate run on the branch head

At `c228c9143f28aa98997f46997e43c1a00d75a881`, merge base `e68b7817155b9e900477f7d5cbfbd9937c72a0ff`, after `rm -rf node_modules .next`:
`ci=0, audit_prod_critical_gate=0, lint=0 (0 errors / 22 warnings), typecheck=0, test=0 (661 pass / 0 fail), build=0`.

The full dev-inclusive audit is unchanged: 1 critical, 25 high, 19 moderate. No dependency changed.

The harness checks (frame, axe, CLS, navigation, screenshots) ran against a local production build with a fixture identity. They are not CI checks and are not committed.

No open pull request touches the files in this change; all open PRs are dependency or Messenger branches.

## 5. Accessibility and performance

The axe-core scan covered WCAG 2.0/2.1/2.2 A and AA on 21 routes, at 390×844 and 1440×900 with reduced motion. No new violations; equal or better everywhere:

| Route | Before | After |
|---|---|---|
| all modified routes (`/app`, wallet, work, apps, account, identity, score, ideas, vault, ppv/*, send, receive, activity, settings, profile, developer, ideas/lab) | 0 | 0 |
| `/app/marketplace` (not modified) | aria-required-children ×4, color-contrast ×5–6 | aria-required-children ×4, color-contrast 0–4 |
| `/app/trust` (not modified) | color-contrast ×3 | color-contrast 0–3 |

Other accessibility results:
- **Touch targets:** 0 controls under 24 px on all 42 screen captures. The dock items are 52 px tall (44 px on desktop).
- **Disclosures:** native `<details>`.
- **Gauge:** `role="img"` with a text alternative.
- **Reduced motion:** gauge transition disabled.
- **Screen readers:** not tested with VoiceOver or TalkBack.

| Performance | Before | After |
|---|---|---|
| CLS (`/app`, wallet, work, apps, account, identity, score, ideas, vault) | 0 | 0 |
| Client JS per route (gzip) | e.g. `/app` 855,335 B | +0.5 to +1.4 KB per route (`/app` 856,225 B) |
| Total static JS (gzip) | 3,145,958 B | 3,148,198 B (+2.2 KB) |
| Dock tap → Work rendered | 97 ms | 89 ms |

## 6. Known limitations and blockers

1. **Real-device testing.** No real iPhone, Android or installed PWA was tested. All results are Chromium emulation. Safe-area insets, the keyboard behaviour and iOS rubber-banding inside the new scroller need on-device verification.
2. **No WebKit.** Back-navigation scroll restoration relies on the Navigation API, with a `popstate` fallback. It is verified in Chromium only.
3. **Live auth and data.** `auth.privy.io` and `explorer-api.walletconnect.com` are blocked here. So balances, the Daily Ideas feature card, active projects and receipts show their unavailable states in screenshots.
   - The cream idea "feature article" styling is covered by CSS and tests but was not rendered with live data.
   - `/app/vault/receipts` performs its own server-side auth check and redirects to sign-in in the harness, the same before and after.
4. **Pull-to-refresh (restored, per founder decision P2-D4).** The browser's own pull-to-refresh needs document scroll, which the app frame removes, so GWAP OS now provides its own: pulling down from the top of a screen reloads the page, as the browser did. It is off while a wallet signature, the keyboard, the action sheet or Search is open, and does not start from form fields. Verified with emulated touch in Chromium only (full pull reloads; short pull, horizontal swipe and pull while scrolled down do not); not tested on a real Android or iOS device.
5. **Account hub** keeps its Phase I layout; it is a settings hub, not a product.

## 7. Founder review requirements

| # | Decision | Default in this branch |
|---|---|---|
| P2-D1 | Action button moved from the bottom centre to the bottom-right of the content region, so it no longer covers centred content | **Approved by founder** |
| P2-D2 | Dock style: solid full-width bar with line icons (per reference images) instead of the floating glass pill | **Approved by founder** |
| P2-D3 | Identity "Share profile" uses the device share sheet, or copies the existing public profile URL | **Approved by founder** |
| P2-D4 | Pull-to-refresh trade-off on Android (limitation 4) | **Not accepted:** pull-to-refresh restored (`app/app/lib/pull-to-refresh.ts`) |
| P2-D5 | Phase I decision D3 (GwapMojis floating promo on Home) | **Removed from GWAP OS** by founder decision; still on the public homepage |

## 8. Acceptance gates

| Gate | Status | Evidence | Remaining |
|---|---|---|---|
| CL2-G01 Bottom navigation visible across authenticated pages | PASS (emulation) | Harness: 21 routes × 2 viewports scrolled to end, dock visible, 1 dock; frame test | Real-device check |
| CL2-G02 Navigation does not obscure content or safe areas | PARTIAL | 0 px overlap on all routes; safe-area padding in CSS | Notched-device and keyboard verification |
| CL2-G03 Every product has a distinct, purpose-driven layout | PASS for the six named products + Vault | Screenshots; `product-experiences.test.mjs` | Founder visual review; remaining surfaces unchanged by design (§2) |
| CL2-G04 Branding and shared design system intact | PASS (emulation) | No new tokens, fonts or deps; screenshots | Founder sign-off |
| CL2-G05 Clear primary objective per screen | PASS for modified screens | One marked primary per hub (tests); screenshots | n/a |
| CL2-G06 All existing functionality accessible | PARTIAL | Preservation matrix and tests; deep links 200 | Live-data flows untested (blocked hosts) |
| CL2-G07 Navigation, auth, wallet and proof security intact | PARTIAL | No security code changed; leave-guard tests pass | Live signing on staging |
| CL2-G08 Mobile, desktop and PWA acceptance | PARTIAL | Chromium mobile and desktop emulation | iOS Safari, installed PWA, Android device |
| CL2-G09 No material accessibility or performance regression | PASS | axe: no new violations; CLS 0; JS +0.1% | Screen-reader pass |
| CL2-G10 No unauthorized merge or deployment | PASS | Draft PR only | n/a |

**Overall: PARTIAL.** Production readiness: **not yet**. Before merging:
- run on-device checks (iPhone Safari, installed PWA, Android Chrome) of the dock, keyboard, safe areas and Back scroll restoration on the Vercel preview with live login;
- P2-D1 to P2-D5 are decided (see the decisions table).

## 9. Rollback

- **Whole change:** revert the PR merge commit. There is no data, schema or configuration impact.
- **Frame only:** remove the `os-app-frame.css` import and the `os-frame-body` / `os-app-frame` markup. The previous floating dock styles are still present underneath.
- **Product layouts:** each product's change is isolated in its own component and module CSS file.
