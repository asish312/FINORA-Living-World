# Deployment Guide

FINORA contains two Apps Script source bundles with separate entry points. Deploy them deliberately; do not combine projects casually.

## 1. Transaction engine

Source:
- `src/transaction-engine/TransactionEngine.gs`
- `tests/transaction-engine/PreflightTests.gs` (verification source)

Procedure:
1. Open the Apps Script project connected to the private workbook.
2. Replace the existing engine source. Do not leave old and new copies side by side; duplicate top-level declarations can break execution.
3. Before deploying this version, configure Script Properties: `SPREADSHEET_ID` and `WEB_APP_SECRET`. Reuse the existing secret if it is strong and private; otherwise generate a random 32-byte secret (for example, 64 hexadecimal characters). Send the matching string `token` in every existing external financial API request, including ingest and update. `PFIS_ALLOW_UNAUTHENTICATED` no longer provides a bypass; remove the obsolete property. A missing secret blocks financial API requests, not editor preflight. Verify the authenticated client on a staging deployment before switching production; do not change the Shortcut workflow or endpoint unnecessarily.
4. Run `PFIS_VALIDATE()`.
5. Run `PFIS_RUN_ALL_PREFLIGHT_TESTS()` in a staging/synthetic environment.
6. Review the report and verify temporary test data cleanup.
7. Deploy as a Web App using the intended access model.
8. Update the iOS Shortcut endpoint only after the deployment is verified.

## 2. Mobile application

Source:
- `src/mobile-app/code.gs`
- `src/mobile-app/MobileDataService.gs`
- `src/mobile-app/AIAdvisor.gs`
- `src/mobile-app/Index.html`
- `tests/mobile-app/VerificationSuite.gs`

Procedure:
1. Open the separate Apps Script project used by the mobile app.
2. Replace the existing files with their matching source files. Keep the HTML filename as `Index` in the Apps Script editor so the template lookup resolves.
3. Confirm spreadsheet access and owner authorisation.
4. Run the mobile verification suite against a synthetic workbook.
5. Check overview, ledger, reviews, account views, reconciliation, reports, AI Advisor and chart interactions.
6. Deploy a new Web App version only after validation.

## Compatibility notes

- Repository paths are not Apps Script runtime modules. Apps Script does not automatically import source from the repository folder hierarchy.
- Existing function names and API actions with the historical PFIS prefix are retained for compatibility.
- This organisational cleanup preserves the production/parser/schema contract at v1.0.0.
- A source commit does not update a deployed Web App version. Deployment is an explicit separate action.
