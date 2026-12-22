# Operation CLARITY — RESTORE · Evidence register
Historical evidence preserved: `../clarity-final-mile-2026-12-21/REPORT.md`.

| Gate | Status | Evidence |
|---|---|---|
| FM-00 prod commit | PARTIAL | #356 squash-merged as `18ad5c1`; production serves it (`/api/health`). Not merged/deployed by this session. `427f9fd` is historical. GNS/GwapScore/PPV repo commits unverified (scope) |
| Local baseline rerun | PASS | lint 0 err/22 warn, tsc, 661/661 tests; audit 46 (1c/25h/20m) |
| R-01 root cause | PASS (diagnosis) | R01-ROOT-CAUSE.md — Render billing suspension 2026-11-30 |
| Service restoration | BLOCKED | billing + authorization #1 |
| R-02 qualification | NOT TESTED | R02 |
| R-03 security | PARTIAL | matrix + Next 16.5.1 provenance PASS; transitive reachability NOT TESTED; nothing applied |
| R-04 degradation | PASS (code), wording PENDING | R04; 661 tests pass |
| R-05 Pulse | NOT TESTED (design) | R05 |
| R-06 resume FINAL MILE | BLOCKED | needs restoration, iPhone, auth credentials, PPV scope |

Founder decisions: (1) clear Render billing and authorize resume db → gns-backend → gwap-intel (rollback: suspend); (2) check Postgres retention urgently; (3) approve Next 16.5.1 as separate PR; (4) GwapScore early-access wording; (5) authorize Pulse and alert channel; (6) keep/delete stray GNS-decent-deploy. Release: **HOLD**.
