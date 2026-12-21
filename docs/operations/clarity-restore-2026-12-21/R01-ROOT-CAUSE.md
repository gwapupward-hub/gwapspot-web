# R-01 Root Cause — GNS and GwapScore 503 (2026-12-21)

**Status: root cause CONFIRMED (read-only Render API). Remediation: BLOCKED on workspace owner (billing).**

## Finding
Every Render resource in workspace **"My Workspace"** (`tea-d624j6coud1c7399o4hg`) has `suspended: suspended, suspenders: ["billing"]`, all stamped within ~1.2 s at **2026-11-30 22:44:18–19 UTC** — one account-level billing suspension, not a code or deploy fault.

| Resource | Id | Role | State |
|---|---|---|---|
| gns-backend | srv-d7iudpegvqtc739g4n9g (python, root `backend`, repo GNS-decent-deploy) | GNS resolver `gns-backend-zh4o.onrender.com` (default of `GNS_API_URL`) | suspended/billing |
| gwap-intel | srv-d7o552jrjlhs73asqgl0 (docker, root `wallet-intelligence`) | GwapScore upstream (default of `GWAP_INTEL_API_URL`) | suspended/billing |
| GNS-decent-deploy | srv-d7o4e2n7f7vs7385l470 (branch `conflict_270426_1216`) | stray duplicate of wallet-intelligence | suspended/billing |
| gwap-intel-db | dpg-d9ice2vavr4c73aj8c5g-a (Postgres 18, basic_256mb, 5 GB) | DB behind intel | suspended/billing |
| occo-web / occo-api | both workspaces | out of scope | not inspected |

Common cause: yes. Database connectivity: untestable while suspended.

## Timeline (UTC)
- 2026-10-24 last deploys of both services (live).
- 2026-11-30 22:44:18 all four resources suspended (billing).
- Since then: lookups degrade honestly (503 / "unavailable").
- 2026-12-21 re-probe: name lookup 503; wallet lookup 200 with identity+score `unavailable`. Vercel side healthy (`/api/health` ok, auth configured, Redis reachable, commit 18ad5c1).

## Not verifiable
Why billing failed; logs (none since suspension); Postgres retention for suspended instances — **verify with Render promptly; data-retention limits may apply.** Other repos (GNS-decent-deploy, GwapScore) not cloned (session scope); only deploy metadata read. No secrets or env vars read; nothing resumed or changed.

## Proposed remediation (needs Founder / billing owner)
1. Clear Render billing (owner action in dashboard).
2. Resume in order: `gwap-intel-db` → `gns-backend` → `gwap-intel`; leave `GNS-decent-deploy` suspended pending decision.
3. Verify per R02-QUALIFICATION.md and `scripts/clarity-journeys.mjs`.
**Rollback:** re-suspend the services in the dashboard; no configuration changes involved.
**Risk:** free-plan cold starts (30–60 s) may exceed lookup budgets; unknown DB contents; repeat suspension if billing is unresolved.
**Authorization request #1:** resume gns-backend, gwap-intel, gwap-intel-db after billing is cleared. Not yet given.
Longer term: free-plan instances for production identity are a single point of failure (paid always-on needs approval; not activated).
