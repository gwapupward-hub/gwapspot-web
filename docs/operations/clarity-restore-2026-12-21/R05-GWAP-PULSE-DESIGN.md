# R-05 GWAP Pulse — internal monitoring (DESIGN ONLY; nothing activated)
Reuses Vercel cron, `/api/health`, Redis. No new paid service or production job without authorization.

| Target | Probe (every 5 min, 5 s timeout) | Healthy |
|---|---|---|
| Public gateway | `/` → 200 | yes |
| GWAP OS / auth | app `/api/health` | status ok, `authentication.reason=ready`, storage reachable |
| GNS resolver | `{GNS_API_URL}/resolve/<fixed synthetic name>` | 200 JSON with boolean `found` |
| GwapScore | intel health route | 200 |
| PPV | `/api/ppv/readiness` | ok |
| Database | intel health / Redis ping | reachable |

Severity: SEV1 GNS or GwapScore down; SEV2 OS/auth degraded; SEV3 slow >3 s. Alert after 2 consecutive failures (~10 min); recovery = 2 consecutive passes. Channel: founder to choose. This design would have flagged the 2026-11-30 outage ~10 min after it began.
Privacy: log only {target, status, latency, timestamp}; synthetic subject only; no wallet/name/IP; internal route behind a secret header, not linked from UI; no customer-facing change.
Implementation and cron enablement need authorization (check cron limits).
