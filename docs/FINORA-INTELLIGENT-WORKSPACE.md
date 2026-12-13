# FINORA Intelligent Workspace
**See Beyond Your Money.** | Approved direction: 2026-12-13

## Purpose
Reduce taps and cognitive load while preserving financial intelligence and the Living World identity. One verified ledger, multiple contextual views. Calm workspace; living, evidence-driven analytics.

## Reference decisions
- [MoneyMatter](https://moneymatter.app/transactions): expandable navigation, account quick access, global toolbar, notifications, modular dashboard and desktop ledger.
- [Notion Finance Tracker](https://www.notion.com/templates/finance-tracker-by-ritesh): saved views and progressive disclosure, not parallel databases or manual-first entry.
- [Moneycontrol AA](https://www.moneycontrolpay.com/account-aggregator/): connection visibility and provenance; regulated AA connectivity is research only.
- [Spendee](https://www.spendee.com/in/): accessible spending capacity, optional category watchlists, automated capture.
- [Dribbble](https://dribbble.com/tags/finance-tracker): typography, spacing, purposeful visual motion; no copying of assets or branding.
- [Realbyte Money Manager](https://apps.apple.com/us/app/money-manager-expense-budget/id560481810): calendar drill-down, quick entry and account-specific activity.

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
- [ ] Phase 1B CI, mobile/desktop visual acceptance and further shell refinements as needed.
- [ ] Desktop/mobile visual acceptance and owner review.
- [ ] Phase 2 and subsequent phases (not started).

Reference: [Product reference](product-reference.md), [Mobile experience](mobile-experience.md), [Intelligent simplicity](intelligent-simplicity.md), [Release acceptance](operations/release-acceptance.md).

## Phase 2–6 implementation log (2026-12-13)

- Phase 2: grouped read-only notifications with session acknowledgement, filters, sync-failure status, public feedback link without attached data, categorized existing settings.
- Phase 3: optional overview widget visibility, browser-local fixed boolean preferences, protected Money Flow/calendar, available spending estimate and attention panel. No drag-and-drop or invented scores.
- Phase 4: responsive desktop table, mobile Money Moments fallback, existing bulk mode, merchant/amount ordering (amount ordering disabled for masked or mixed-currency data), five browser-local type/scope saved views, account detail disclosure and existing calendar drill-down. Account details remain a drawer, not a new route.
- Phase 5: session category watchlist (gross consumption, currencies separated), last successful manual entry setup reuse (session only; explicit apply and submit), data-dependent attention border; existing optional Gemini, Guardian and motion retained. No autonomous writes or invented life scores.
- Phase 6: Data Connections read-only view; normalized CSV validation and duplicate-within-file preview entirely in browser; no ledger comparison, bank-format parsing or write. Receipt OCR, statement ingestion, persistent cross-device notifications/watchlists and direct AA connectivity remain deferred.
- Workspace source: `src/mobile-app/workspace/Workspace.js`. Run `node scripts/sync-workspace.cjs` to update its embedded copy in Index.html; `--check` and regression tests detect drift. Deploy assembled Index only, not the source module as a separate Apps Script runtime file.
- Phase 1B and subsequent web/demo checks passed at 3b5ab20, dcd3c7b and 95e5ca6. Expanded suite and device acceptance pending. No production deployment or merge yet.

### Connectivity boundaries
India AA requires consent and eligible regulated FIU participation; no API access or licensing assumed. See [RBI 2025 AA Directions](https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12936) and [DFS AA framework](https://www.financialservices.gov.in/account-aggregator-framework). A future adapter must validate format, preserve immutable source evidence, assign deterministic source IDs, reconcile duplicates against the canonical ledger, support dry-run review and invoke existing authenticated ingestion only after explicit approval. Receipt OCR must be opt-in, redact sensitive content, label extracted values as candidates and never silently post transactions. Do not upload private financial data to the public demo or GitHub.
