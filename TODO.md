# FINORA — Now & Next

**Role:** **FUEL** — canonical financial ledger, reserves, and ingestion engine (`v1.0.0`).
**Status:** **FEATURE-FROZEN behind Gate 0.** Zero accounting, ledger, schema, or ingestion changes until staging acceptance closes.
**Boundaries:** Two separate Apps Script projects (ingestion + web app) over one private Google Sheet · Preserve `v1.0.0` schema, signed amounts, `Asia/Kolkata` dates, and iOS Shortcut 12-field payload · Never expose amounts, balances, accounts, or secrets across apps or in git.

## Now (what we have)
- Finalized `v1.0.0` ingestion engine (`TransactionEngine.gs`) with token auth, cross-channel matching, replay protection, and automated tests passing in CI.
- Web app (`src/mobile-app/`) with canonical analytics, Sankey Money Flow, daily/weather calendars, keyboard accessibility, and read-only server-grounded intelligence (`PFIS_MOBILE_GET_INTELLIGENCE`).
- `Financial Atmosphere` & `Living Financial Horizon` ambient layer respecting `hideIncome` and reduced motion.
- Cross-repo ecosystem README map pointing to `YUTORI` and `GrowingTogether` (integration deferred).

## Next (Gate 0 acceptance — required before any expansion)
1. **Resolve open accounting blocker** — fix waterfall reconciliation gap contract so live balance minus historical closing is not reported as independent bank reconciliation; complete `hideIncome` payload-level privacy audit.
2. **Run Apps Script staging checks** — back up workbook & deployment, run `PFIS_VALIDATE()`, `PFIS_RUN_ALL_PREFLIGHT_TESTS()`, and `runAllPfisVerificationTests` on an isolated copy.
3. **Verify live devices & AI** — test SMS/email Shortcut ingestion, live `GEMINI_API_KEY` read-only grounding, and desktop/mobile browser acceptance (Chrome/Safari).
4. **After Gate 0 closes (deferred ecosystem link):** emit strictly redacted owner-only `worldPulse_('finora')` (`status: 'calm' | 'watch' | 'review'`, `reviewCount`, `reserveHitDates[]` — zero currency amounts) and allowlisted deep links (`?view=plan` / `?view=review`).
