# Cadence E2E

Production browser regression suite using the Playwright Chromium API. All scenarios use fresh browser contexts and synthetic data. Desktop is 1440×900; mobile is 390×844 with touch. Browser timezone is Asia/Ho_Chi_Minh.

```sh
npm ci
npx playwright install chromium
npm run test:e2e
```

The runner builds the production app, starts its own Vite preview, runs the scenarios sequentially and always stops that preview on success/failure/interruption. It refuses to reuse or kill a pre-existing server. Set `E2E_PORT` to use a free port other than 4173.

After an existing build, a focused run is available:

```sh
node e2e/run.mjs --skip-build --scenario=app-flows
node e2e/run.mjs --help
```

Coverage includes the main desktop/mobile flows, offline reload, parser chips, timer/Pomodoro boundaries, Stretch pause/resume, import rollback/recovery, controlled account isolation, tag editing, settings bounds, scheduled-alert receipts, runtime profiling and production artifacts. The account fixture does not replace real OAuth/Realtime staging acceptance. The desktop keyboard/DnD scenario is intentionally skipped on mobile.

Screenshots, traces, downloaded backups and JSON/log output go only to ignored `test-results/e2e/`. No generated artifacts belong in this directory. The layout capture tool in `tools/` is optional: start a preview on `E2E_PORT`, then run `node e2e/tools/mobile-layout-capture.mjs`.

Engine and SQL regressions remain under `src/**/__tests__/` and run with `npm test`. The old audit-only probes and historical SQL reproduction are not part of this browser runner; their regression replacements are the Wave 1/Wave 2 unit and SQL tests in `src/`.

Mobile geometry, touch, voice, swipe and toast regressions run as part of `npm run test:e2e`; their screenshots and measurements are generated under `test-results/e2e/`. The optional mobile-layout capture tool covers 390×844 and 375×667 in both themes.
