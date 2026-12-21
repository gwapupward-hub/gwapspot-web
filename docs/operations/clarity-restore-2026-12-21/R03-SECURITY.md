# R-03 Security reconciliation (baseline `npm audit` 2026-12-21: 46 = 1 critical, 25 high, 20 moderate)

Per-package table: `vulnerability-matrix.md` (from `npm audit --json` + `npm ls --omit=dev`; 38 of 46 are in the production tree — presence is not reachability). Dispositions in that table are my classifications from advisory text and code search, for founder review.

## Next.js 16.5.1
- npm: `next@16.5.1`, integrity `sha512-xGxfPz9+…hCHw==`, published by GitHub Actions, SLSA v1 provenance attestation present, modified 2026-12-20.
- Fixes all 7 moderate advisories in 16.0–16.4.4.
- Applicability: `use cache`/`unstable_cache`/cacheComponents none; Edge routes none; self-hosted forwarding N/A (Vercel); image-optimization SVG bypass — `next/image` used, no `images` config → low.
- Lockfile adds `@next/safe-image-optimization*` 0.0.5 (CLEAN SLATE recorded MIT, no install scripts; needs review). Regression risk low; candidate `cs04` passed lint/tsc/tests/build. **Ready for approval; NOT applied; kept out of this PR.**

## Limits
Transitive Privy/Reown/WalletConnect/viem/ws/zod highs: reachability NOT individually analyzed; fixes need upstream releases. cross-spawn (critical) is Windows-only; #349 merge-ready. Hono: no imports in app code. @solana/web3.js fix is a major migration. Dev-only: eslint/typescript-eslint/minimatch chain. No dependency changed.
