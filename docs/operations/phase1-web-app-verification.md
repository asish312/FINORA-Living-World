# Phase 1 — web app modernization verification

Scope: existing web app only. Preserve v1.0.0 and the separate ingestion project.

## Audit map
- code.gs: owner auth, session issuance, HTML template.
- MobileDataService.gs: auth, fast/full/section reads, transaction/account/review writes, workbook readers, classification and audit logs.
- AIAdvisor.gs: context, briefs, chat, chart explanation; AI enable guard and API key on server.
- Index.html: global filters, desktop/mobile shell, renderers, cache, companion and ECharts.
- Tests: companion.test.js, VerificationSuite.gs; ingestion tests remain separate.

## Acceptance gates (not yet verified)
1. Run repository CI, node tests/mobile-app/companion.test.js and existing ingestion tests. Run runAllFinoraVerificationTests() against isolated synthetic workbook. Never run write tests on production.
2. Verify owner-only deployment and ticket rejection before workbook access. Test all AI endpoints disabled, all income privacy and source evidence paths. Mask is display-only; assess whether stricter server redaction is required.
3. Compare accounting for rejected, provisional, duplicate, refunds, card settlements, transfers, investments, three period modes, date precision. Inspect ledger search and all chart denominators. Do not change formulas to make sample numbers match.
4. Test queue replay with a different request ID, missing target, archived target, stale old value, invalid field and formula target. Confirm permitted card/account mapping with explicit evidence. Check cross-project concurrency, formula preservation, durable idempotency and partial-write recovery; current script locks are NOT shared between projects. Treat these as open P0 risks until resolved.
5. Measure cold/warm API elapsedMs, browser time to visible KPIs and full hydration, payload sizes, post-write refresh. Compare before/after using same synthetic dataset. Test explicit refresh and cache timestamps, in-place sheet edits, source changes and privacy toggles. Tail signatures are not a proof of arbitrary external edits. Cache TTL remains bounded; use manual refresh for immediate re-read.
6. Test 320/375/390/430 px mobile and 1024/1440 desktop, all themes/moods, motion off and reduced motion, Panda drag/reset, settings, Sankey, daily and weather calendars, dialogs, filter changes, privacy and back navigation.
7. Deploy matched code.gs, Index.html, MobileDataService.gs, AIAdvisor.gs only to staging web app. Back up existing version and workbook. Roll back by selecting previous deployment version if any regression. Record SHA, test output, measured performance, outstanding issues in TODO.md; do not mark phase complete merely from syntax checks.

## Follow-up write safeguards
Transaction edits use optimistic touched-cell preflight and contiguous changed-cell writes rather than replaying an entire stale row. Verify formula protection and literal-text escaping with real Sheets; an external ingestion write between preflight and mutation is still possible, and multiple changed-cell blocks are not atomic. Post-write analytics release the local write lock after flush/receipt; measure concurrent requests. Queue confirmation must not resolve ambiguous source evidence. Verify no unwanted effects on archive/restore or user-approved edits.
