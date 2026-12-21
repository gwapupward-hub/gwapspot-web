# R-04 Degradation review (recovery navigation from #356)
- Auto-recovery of unavailable wallet identity: already bounded (fixed delays, aborted on new lookup/unmount). Unchanged.
- Manual "Try again": added 8 s cooldown (retry-storm guard); server limit 20/min remains backstop. Not shown for validation errors.
- "Continue in GWAP OS" (`/app` → sign-in): added note that identity/reputation lookups are unavailable; no success implied. No identity/score/proof is shown when upstream fails (verified live: "Unavailable").
- Accessibility: ≥44 px targets, inside `aria-live`, disabled state labelled.
- Wording for founder approval: "GwapScore is in early access. Scores appear only when verified evidence is available; when a service is unavailable we show 'Unavailable', never a score." Also relabel ecosystem GwapScore status "Live" → "Early access" (not changed).
- Wallet "unavailable" result has no manual retry (auto-retry only); left minimal.
