# FINORA — Release acceptance (v1.0.0)

Source release: Phases 0–3 read-only core, final targeted hardening. Feature development is closed; Phase 4 is issue-driven maintenance. Production acceptance is **open**. Use this checklist with [TODO.md](../../TODO.md), [Deployment](../deployment.md) and the [Phase 1 verification guide](phase1-web-app-verification.md). Record actual results in TODO, not in duplicate checklists. No test should touch the production ledger without explicit owner approval.

## Gate 1 — Source and staging

- Verify the latest runtime/test diff and the two CI suites. Run Node.js 22: `node --test tests/transaction-engine/*.test.js` and `node tests/mobile-app/companion.test.js`.
- Back up the private workbook and both deployed Apps Script versions. Create an isolated synthetic staging workbook and two separate script projects. Do not use the public demo as a runtime datastore.
- Configure secrets and owner access using Deployment. Never disclose real IDs, tokens, endpoints or workbook rows in reports.
- Run `PFIS_VALIDATE()`, isolated `PFIS_RUN_ALL_PREFLIGHT_TESTS()`, and mobile `runAllPfisVerificationTests()`. Confirm cleanup and record any skipped cases.

## Gate 2 — Ingestion and accounting

- Check canonical headers, signed amounts, currency, date precision, Budget Month/Income Month and historical rows. Test authentic SMS/email capture and replay, paired sources, distinct repeats, review and wrong/missing token rejection.
- Compare ledger, accounts and all three accounting modes against expected synthetic totals; exclude rejected/ambiguous rows and avoid double-counting card payments/transfers.
- Test permitted manual edits, review/archive/restore, formula protection, literal strings (including original evidence beginning with =, ensuring exact value round-trip and no executable formula), queue replay and stale expected values. Verify optional Effective Account is recognized by header and unrelated extension metadata does not override the account. Separate script locks do not protect cross-project writes; durable idempotency, partial-write recovery and coordinated writes remain open.

## Gate 3 — Experience

- On actual desktop and phone, test supported themes, privacy masking, reduced motion, keyboard and scroll, overview, filters, back navigation, reports, Sankey, daily and weather calendars.
- Check slow session welcome disappears without layout shift, mobile compact status retains sync/error visibility, right-aligned desktop toolbar, Guardian home beside quick-add, free drag, edge safety, hover and idle return. Verify idle return does not move an active/hovered assistant.
- Verify cache timestamps and refresh after in-place changes; measure cold/warm initial KPI time, full-history hydration, payload size, and read/write latency. Do not infer speed improvements from CI.

## Gate 4 — Intelligence

- Verify authorized fresh scoped ledger reads; malformed header/amount/date, duplicate IDs, mixed currencies, missing data and cross-account/period citations fail safely. Validate actual sheet headers before enabling AI.
- Exercise all five intelligence RPCs documented in Architecture. Test category/merchant/daily drivers, equivalent MTD comparison, review signals and saved preferences against synthetic expected results.
- Confirm forecast gating for all-account current INR scope with suitable Config/card data. Compare forecast assumptions and milestones to existing Plan calculations; independently calculate immediate/15/30-day purchase cases over the same 30-day horizon. Projections are estimates.
- Verify the owner-only Gemini diagnostic returns status without private narrative or credentials. Test actual Gemini output (not just mocks): correct numeric fact references, unknown keys, unreferenced digits, out-of-scope IDs, malicious ledger text, provider errors, missing key, AI disabled, latency and fallback. Check qualitative claims separately; membership in evidence does not establish every conclusion.
- Confirm hide-income blocks provider calls and restricts deterministic output; display masking is distinct. Test privacy/period/account changes while a response is pending. No prior AI claims or browser financial snapshots should be sent to the provider.
- Verify model-generated financial edits remain suspended; read-only handoffs and existing manual actions remain available.

## Gate 5 — Deployment and rollback

Deploy matching mobile source files together after acceptance. Keep ingestion frozen unless its own validated changes need deployment. Use explicit new Apps Script Web App versions; GitHub commits do not deploy them. Record commit SHA, deployment date, test results, open issues and owner approval without secrets in TODO. Roll back to the prior deployed version if a regression occurs; a code rollback does not undo ledger writes. Restore data only with an approved reconciliation/recovery procedure.

**Stop feature expansion until the above results are recorded.** Fully grounded historical/portfolio/health-specific analysis and controlled AI-prepared writes are deferred, not part of a certified release.
