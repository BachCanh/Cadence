# Fix startup database contention

Preserve schema v1.1 and all timer, alarm, recurring, Guest merge and sync invariants.

- [x] Make returning-account seed read-only and share concurrent seed work.
- [x] Restrict runtime/sync write scopes while preserving atomic transitions.
- [x] Suspend UI subscriptions and idle/background work across page lifecycle; preserve active audio ownership.
- [x] Separate local readiness from cloud bootstrap; coalesce sync, remove redundant pulls and bound network requests.
- [x] Add regression coverage; pass TypeScript, production build and all 124 unit/integration tests. Execute all 18 browser groups and document remaining failures and reruns instead of claiming the full suite is green.
- [x] Serve the candidate bundle to the connected phone on the existing origin, repeat the multi-window/background cases and save before/after measurements. Report service-worker/deployment limits explicitly.

No production deployment is included in this task. Phone verification must identify the actual candidate bundle being executed.

Final evidence: `diagnostics/startup-2026-12-08/after-fix/README.md`. The final candidate passed 20/20 phone cases. Layout/voice legacy E2E failures remain outside the startup fix; a mobile FAB obstruction was reproduced on both the pre-fix bundle and candidate. No UI changes were made to hide those failures.
