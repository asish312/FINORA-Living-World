# Changelog

## v1.0.0 — First Production Release & Executive Minimal Companion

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
