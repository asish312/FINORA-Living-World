# FINORA Intelligent Workspace
**See Beyond Your Money.** | Approved direction: 2026-12-13

## Purpose
Reduce taps and cognitive load while preserving financial intelligence and the Living World identity. One verified ledger, multiple contextual views. Calm workspace; living, evidence-driven analytics.

## Information architecture
Keep Overview, Accounts, Transactions, Insights, Plan, Data Health, FINORA Guide. Desktop: contextual expandable navigation, configured account shortcuts, page-level scope, consistent toolbar. Mobile: retain five primary bottom destinations, secondary tools on demand, no desktop sidebar squeezed onto phone. Search, privacy, notifications, settings, feedback and Guardian are global services. Reports belong with Insights; diagnostic detail belongs with Data Health.

## Protected contracts
- v1.0.0 API, canonical ledger, workbook schema, ingestion and accounting logic unchanged without explicit migration approval.
- Preserve Sankey, Daily Spending Calendar, Financial Weather, reconciliation, evidence and meaningful analytical charts. Keep existing DOM IDs, routing, back navigation, masking and authorization behavior.
- Preserve four dimensions Security, Growth, Living, Giving; intentional living, no shame or invented scores. Separate verified facts, calculations, estimates, assumptions and AI interpretation.
- Deterministic first. AI optional, read-only evidence-based; independent motion/Guardian controls. No silent financial writes. No new external data transmission.
- Configuration-driven accounts/categories/names; no private data in public demo, feedback, or logs.

## Roadmap
1. Workspace shell: navigation grouping, consistent desktop toolbar, configured account shortcuts and compact mobile controls. Start with isolated, additive changes; do not redesign the financial content.
2. Notification centre and categorized settings: stable IDs, deduplicate, read != resolved, deep links to actual source, quiet routine sync. Persist only with approved storage; distinguish browser-local preferences from cross-device.
3. Widget registry: curated defaults, responsive spans and optional visibility; preserve signature charts. Avoid full drag/drop until default is validated.
4. Account and transaction workspaces: account-scoped activity, desktop table and mobile list, existing authorized edit/review workflows, saved views and calendar drill-down.
5. Intelligence: improve Safe Daily presentation, contextual summaries, watchlists, quick templates and data-driven visual states. No invented historical balance or investment performance.
6. Future connections: statement import and receipts only with validation and user consent. AA feasibility research only; no direct bank access assumed.

## Phase 1 acceptance
- Desktop navigation and toolbar clear at 1024/1280/1440px; mobile at 360/390/430px, no overflow, focus accessible, no duplicate primary controls.
- Every shortcut uses existing handlers or explicit existing route; no fake actions. Account scope and privacy respected, including income hidden; no amounts shown without reliable evidence.
- Preserve main view contents, chart IDs, financial calculations, settings, manual entry, refresh, report, search, history/back, demo read-only policy and Guardian behavior.
- Use small independently testable modules where possible; Apps Script and public demo must use identical assembled source. No new runtime dependencies. Incremental extraction, not a big-bang rewrite.
- Run existing mobile, transaction-engine and demo tests, plus new workspace regressions; inspect real desktop and phone with synthetic data. No deployment/production acceptance claims until observed.

## Progress
- [x] Direction approved; specification recorded.
- [x] Phase 1A: desktop navigation groups, toolbar, account shortcuts and privacy-aware regression tests; web app and public demo checks passed on commit `451b8af`.
- [x] Phase 1B: active-page expandable subnavigation for six workspaces (24 existing destinations), ledger quick views, card history, empty-state handling and regression coverage. Mobile bottom navigation remains unchanged.
- [x] Phase 1B automated verification.
- [x] Phases 2–5 core workspace implementation and automated verification.
- [x] Phase 6 local CSV validation preview and connection-status view; live integrations deferred.
- [x] Final workspace regression and public demo build checks passed on commit `ef83499`.
- [ ] Complete desktop and phone acceptance. The fictional overview loaded without page errors or horizontal overflow in Chromium at 360, 390, 430, 1024, 1280 and 1440 pixels. Physical devices and full keyboard flows still need verification.
- [x] The [public demo workflow](https://github.com/asish312/FINORA-Living-World/actions/runs/51757757484) passed on main at `135b908`.
- [ ] Validate and deploy the private Apps Script mobile application with rollback available.

Reference: [Product reference](product-reference.md), [Mobile experience](mobile-experience.md), [Intelligent simplicity](intelligent-simplicity.md), [Release acceptance](operations/release-acceptance.md).

## Phase 2–6 implementation log (2026-12-13)

- Phase 2: grouped read-only notifications with session acknowledgement, filters, sync-failure status, public feedback link without attached data, categorized existing settings.
- Phase 3: optional overview widget visibility, browser-local fixed boolean preferences, protected Money Flow/calendar, available spending estimate and attention panel. No drag-and-drop or invented scores.
- Phase 4: responsive desktop table, mobile Money Moments fallback, existing bulk mode, merchant/amount ordering (amount ordering disabled for masked or mixed-currency data), five browser-local type/scope saved views, account detail disclosure and existing calendar drill-down. Account details remain a drawer, not a new route.
- Phase 5: session category watchlist (gross consumption, currencies separated), last successful manual entry setup reuse (session only; explicit apply and submit), data-dependent attention border; existing optional Gemini, Guardian and motion retained. No autonomous writes or invented life scores.
- Phase 6: Data Connections read-only view; normalized CSV validation and duplicate-within-file preview entirely in browser; no ledger comparison, bank-format parsing or write. Receipt OCR, statement ingestion, persistent cross-device notifications/watchlists and direct AA connectivity remain deferred.
- Workspace source: `src/mobile-app/workspace/Workspace.js`. Run `node scripts/sync-workspace.cjs` to update its embedded copy in Index.html; `--check` and regression tests detect drift. Deploy assembled Index only, not the source module as a separate Apps Script runtime file.
- Phase 1B and subsequent web/demo checks passed at 3b5ab20, dcd3c7b and 95e5ca6. Expanded regression suite and public demo build passed on `ef83499`. Device acceptance remains pending. No production deployment or merge yet.

### Connectivity boundaries
India AA requires consent and eligible regulated FIU participation; no API access or licensing assumed. A future adapter must validate format, preserve immutable source evidence, assign deterministic source IDs, reconcile duplicates against the canonical ledger, support dry-run review and invoke existing authenticated ingestion only after explicit approval. Receipt OCR must be opt-in, redact sensitive content, label extracted values as candidates and never silently post transactions. Do not upload private financial data to the public demo or GitHub.

## Release sequence
1. Run the existing regression suites and source synchronization check on the release candidate.
2. Validate the synthetic-data demo at 360, 390, 430, 1024, 1280 and 1440 px; verify routing, privacy, read-only demo behavior, notifications, settings, tables, protected charts, AI-off and motion-off operation. Fix blockers before merge.
3. Merge the approved candidate into main and verify the public demo build and deployment. Do not publish private financial data.
4. Use the existing private Apps Script deployment process with matched source files and a synthetic workbook; verify authorisation and ingestion compatibility without changing the transaction engine. Retain the previous deployment for rollback.
5. Review actual usage and only then prioritize deferred capabilities. No further feature expansion is required for this release.

## Responsive workspace refinement (2026-12-13)

- One user-facing assistant identity: FINORA Assistant. Existing character assets, configuration keys and internal function names are retained for compatibility; no second assistant product.
- Overview begins with current financial position, existing Money Flow and calendar; detailed story is available on demand. No fabricated sparkline when history is insufficient; hide KPI deltas and sparklines in amount-mask mode.
- Insights has seven focused views rather than a single long list. Existing chart destinations and underlying data remain intact. Category spending comparison uses loaded all-account period aggregates, respects selected accounting mode and period, and is unavailable for incomplete history or account scope.
- Account details use a responsive wide two-column workspace on desktop and stack on mobile, with concise activity and a direct ledger link. Global add uses the existing manual-entry action. No new financial writes, workbook migration or backend calculations.
- Track outstanding private release work in [Gate 0](../TODO.md).

## Experience refinement

- Attention centre prioritizes pending verifier confirmation, urgent ledger review and actual synchronization/forecast risk. Nearby scheduled commitments use a configurable browser-local 0/1/3/7-day reminder window; other information is quiet. Acknowledgement never resolves an action. Balance differences are separate diagnostics.
- Symbolic four-dimension assembly uses real response events instead of timed percentage claims, respects reduced motion and avoids fabricated sparkline placeholders. Warm refresh retains previous snapshot until the response; history-dependent Overview extras update in place.
- Scrollable sidebar interior with fixed footer and independently collapsed account groups; themed thin scrollbars. Single interactive desktop Add transaction action; mobile FAB retained. Account shortcuts and evidence disclosure refined; direct account overview precedes security analysis. Optional quick-start uses existing routes.
- No backend, ledger, sheet, or accounting contract changes. Browser/device acceptance remains necessary; no claim of market leadership.
