# R-02 Service restoration qualification

**Status: NOT TESTED — services suspended; no isolated environment provisioned (no unauthorized infrastructure). No mocks used as acceptance evidence.**

After authorized resume, each item is PASS/FAIL with hosted evidence:
1. Name lookup of a known registered name → 200, `available:false`, `owner` equals the independently checked on-chain owner (devnet RPC).
2. Unregistered name → `available:true`; invalid name → 400.
3. Wallet lookup of that owner → `identity.status:"found"` with matching name (ownership attribution).
4. GwapScore: real score or explicit `unavailable`/no evidence; missing evidence never shown as 0 or neutral (GWAP-REPUTATION-001); social dimension primary.
5. Timeouts: route budgets 7.5 s identity / 12 s score; free-instance cold start may exceed them → expect first request `unavailable` then bounded UI recovery. Record cold-start time; a breach is a finding.
6. Rate limit 20/min/subject returns 429 + Retry-After.
7. Auth boundary: unauthenticated `/app` → sign-in; lookups request no wallet signature.
8. Re-run `BASE_URL=https://www.gwapspot.com node scripts/clarity-journeys.mjs`; failed journeys never count toward 300 s.
Code: no change needed for the outage. Upstream URLs are env-configurable (`GNS_API_URL`, `GWAP_INTEL_API_URL`); a replacement host is a Vercel env change (needs authorization).
