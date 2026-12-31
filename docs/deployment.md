# Deployment Guide

FINORA contains two Apps Script source bundles with separate entry points. Deploy them deliberately; do not combine projects casually.

## 1. Transaction engine

Source:
- `src/transaction-engine/TransactionEngine.gs`
- `src/transaction-engine/Archive.gs`
- `tests/transaction-engine/PreflightTests.gs` (verification source)

Procedure:
1. Open the Apps Script project connected to the private workbook.
2. Replace the existing engine source. Do not leave old and new copies side by side; duplicate top-level declarations can break execution.
3. Before deploying this version, configure Script Properties: `SPREADSHEET_ID` and `WEB_APP_SECRET`. Reuse the existing secret if it is strong and private; otherwise generate a random 32-byte secret (for example, 64 hexadecimal characters). Send the matching string `token` in every existing external financial API request, including ingest and update. `FINORA_ALLOW_UNAUTHENTICATED` no longer provides a bypass; remove the obsolete property. A missing secret blocks financial API requests, not editor preflight. Verify the authenticated client on a staging deployment before switching production; do not change the Shortcut workflow or endpoint unnecessarily.
4. Run `FINORA_VALIDATE()`.
5. Run `FINORA_RUN_ALL_PREFLIGHT_TESTS()` in a staging/synthetic environment.
6. Review the report and verify temporary test data cleanup.
7. Deploy as a Web App using the intended access model.
8. Update the iOS Shortcut endpoint only after the deployment is verified.

## 2. Mobile application

Source:
- `src/mobile-app/code.gs`
- `src/mobile-app/MobileDataService.gs`
- `src/mobile-app/AIAdvisor.gs`
- `src/mobile-app/Index.html`
- `src/mobile-app/appsscript.json` (manifest pinned to `USER_DEPLOYING` / `MYSELF`)
- `tests/mobile-app/VerificationSuite.gs`

Procedure:
1. Open the separate Apps Script project used by the mobile app.
2. Replace the existing files with their matching source files. Keep the HTML filename as `Index` in the Apps Script editor so the template lookup resolves.
3. Confirm spreadsheet access and owner authorisation.
4. Run the mobile verification suite against a synthetic workbook.
5. Check overview, ledger, reviews, account views, reconciliation, reports, Guardian docking and chart interactions. Use the [release acceptance checklist](operations/release-acceptance.md) for full device, integrity and AI tests. Optional Gemini uses server-held `GEMINI_API_KEY` with `FINORA_AI_ENABLED`; `FINORA_HIDE_INCOME` blocks external calls. Validate actual strict intelligence headers and configured forecasts on staging.
6. Deploy a new Web App version only after validation. Keep all four mobile source files matched, record the deployed commit/version and retain the previous deployment for rollback. Do not redeploy the ingestion project solely for a mobile change.

## Compatibility notes

- Repository paths are not Apps Script runtime modules. Apps Script does not automatically import source from the repository folder hierarchy.
- Replace all scripts in each project together, including Archive.gs and any installed verification files. Reload mobile browser tabs after publishing the new versions. Repoint any custom triggers or third-party callers that reference renamed functions. The weekly archive handler name is unchanged.
- Current names use `FINORA_`, `finora` and `Finora`. Older Script Properties, the previous context tab and existing browser preferences remain readable. Updated values use the FINORA namespace. New property names take precedence. Keep a single context tab. You may rename the existing one to `FINORA_Context` after upgrading both projects.
- Keep `SPREADSHEET_ID` and `WEB_APP_SECRET` unchanged. Monthly numbering checks the old and new counters, live ledger and archive. No historical ledger rewrite is needed.
- Update [FINORA – Process Transaction](integrations/ios-shortcut-setup.md) after deploying the engine. Use `capture` for the compact first response. Existing detailed `ingest` and `update` calls remain available. The new single-reply action is `resolvepurpose`.
- v1.0.0 preserves the engine/parser/schema compatibility contract. Verify the updated capture flow on staging before production use.
- A source commit does not update a deployed Web App version. Deployment is an explicit separate action.
