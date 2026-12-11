# Changelog

## v1.0.0 — Feature freeze and final hardening (2026-12-12)

- README anchors FINORA in the six financial story chapters and four life dimensions. Phase 4 is maintenance and release acceptance; Phase 5 is a future, need-driven direction.
- Protect formula-like untrusted text at selected engine spreadsheet write boundaries without changing input hashes or matching. Preserve intended legacy formulas. Real Sheets round-trip remains a staging requirement.
- Authorize Gemini diagnostic before work; return status only, no private narrative logs. Resolve optional Effective Account by named header instead of guessing the AP column.
- Preserve the parser/schema/API compatibility contract, accounting formulas, visual experience and existing manual workflows. No autonomous financial writes. Production acceptance remains open.

## v1.0.0 — Phases 0–3 read-only source release (2026-12-12)

Compatibility version unchanged. Source release and automated verification only; live acceptance is open.

- **Phase 0 — Ingestion:** mandatory API secret, cross-channel matching, date precision and replay safeguards, review retention, ID allocation, recovery and synthetic schema checks. Public demo workbook is reference-only.
- **Phase 1 — Modernization:** faster-path bootstrap/cache privacy and freshness guards, background history hydration, timing instrumentation, targeted write protections, formula guards and optional quiet Guardian.
- **Phase 2 — Adaptive experience:** transparent glass chrome, right-aligned desktop controls, compact mobile health/sync status, Manrope/Inter/JetBrains Mono, slow session-scoped fading welcome, contextual navigation and evidence disclosure. Guardian free drag, safe bounds, hover glow and home return after inactivity.
- **Phase 3 — Read-only intelligence:** fresh authenticated scoped ledger evidence, strict raw ledger validation, numeric fact catalog, relevant transaction sampling, comparable MTD/category/merchant/daily drivers, risk signals, saved preferences and conditional forecasts. Immediate/15/30-day purchase scenarios; provider-independent intelligence API; Gemini references server facts and allowed IDs; bounded user-question continuity and read-only navigation. Income-hidden mode blocks external AI; model-generated financial edits are suspended.
- **Verification:** [ingestion CI](https://github.com/asish312/FINORA-Living-World/actions/runs/48834024175) and [web-app CI](https://github.com/asish312/FINORA-Living-World/actions/runs/48872386518) passed synthetic suites. Real workbook/provider behavior, browser acceptance, performance and cross-project write safety remain open. See [release acceptance](docs/operations/release-acceptance.md).

## v1.0.0 — Original release baseline (historical)

The following entries describe the earlier baseline, not the current UI or AI contract.

- **FINORA Web & Mobile Experience (`src/mobile-app/Index.html`)**:
  - Added story-first Overview with KPI sparkline strip, **Money Flow Journey** animated particle ribbons, **Financial Health** readiness ring, Key Insights, and collapsible **Panda Brief**.
  - Added full Dark (`#070B14`) & Frosted Light (`#F3F6FB`) theme parity with accessible contrast, `Outfit` + `Plus Jakarta Sans` + `JetBrains Mono` typography, and tabular numerals.
  - Added global **Period**, **Accounting View Mode**, and **Account** filtering across KPI cards, Money Flow Journey, Money Universe, Spending DNA, Sankey, Waterfall, and Trends.
  - Added paginated `Transactions` (`10` default rows/page), calmed `Accounts` cards, and `Data Health` split between urgent fixes (`N fix`) and historical account mapping (`N map`).
  - Added Option A **Panda Companion** with synchronized progressive boot loading (`15% → 100%`), single-icon chat window, `Calm / Curious / Playful / Sleepy` personalities, `Discover / Explore / Lighten Up / Teach Me` actions, and consent-based `PFIS_Context` memory.
  - Hardened mobile portrait responsiveness (`<= 520px` / `<= 420px`) across topbar, 5-tab bottom navigation, floating controls, and toast notifications.
- **Backend & Verification (`src/mobile-app/*.gs`, `tests/mobile-app/`)**:
  - Added companion config/preference sanitization, Script Property locks, formula error (`#REF!`) filtering in account metadata, and urgent-vs-unmapped review separation in `buildDataIntegritySummary_`.
  - Added `companion.test.js` offline automated regression suite alongside `VerificationSuite.gs` and `PreflightTests.gs`.
- **Repository Cleanup & Documentation**:
  - Removed prototype/draft files (`docs/companion-poc.html`, loose root planning file) and consolidated future Living Companion & performance enhancements into the `README.md` roadmap.
  - Added synthetic dark/light/chat/mobile screenshots to `docs/assets/images/` and rewrote `README.md` with an interactive narrative and visual tour.

---

## Earlier Repository Organization & Brand Passes

- Established deterministic transaction engine separation (`src/transaction-engine/`) and mobile web app boundaries (`src/mobile-app/`).
- Documented the FINORA four dimensions, eight permanent life outcomes, six guiding principles, and privacy guardrails.
