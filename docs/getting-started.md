# Getting Started

FINORA captures bank SMS/email notifications, extracts transaction facts, reconciles repeat notifications, maintains one canonical ledger event, preserves original evidence and provides financial intelligence through a mobile web application and Google Sheets.

## Project continuity

Read the root [TODO.md](../TODO.md) before starting a new development session. Current focus is staged release acceptance; see [release checklist](operations/release-acceptance.md) before further feature changes. Use the [reference workbook guide](../files/README.md) to inspect the synthetic Google Sheet. Do not use the public sample as a production datastore.

## Read in this order

1. [FINORA Philosophy](finora-philosophy.md)
2. [Mobile Experience](mobile-experience.md)
3. [Architecture](architecture.md)
4. [Business Rules](business-rules.md)
5. [Accounting Model](finance/accounting-model.md)
6. [Configuration](finance/configuration.md)
7. [Deployment](deployment.md)
8. [iOS Shortcut Setup](integrations/ios-shortcut-setup.md)
9. [Ledger Maintenance](operations/ledger-maintenance.md)
10. [Operator Guide](operations/operator-guide.md)
11. [Gemini Workbook Guide](operations/gemini-workbook-guide.md)

## Repository map

- <code>src/transaction-engine/</code>: production ingestion, validation, reconciliation and ledger engine.
- <code>src/mobile-app/</code>: mobile web app, data adapter and AI Advisor.
- <code>tests/transaction-engine/</code>: synthetic backend preflight suite.
- <code>tests/mobile-app/</code>: mobile security, accounting and workflow verification.
- <code>docs/</code>: architecture, business rules, finance, integration, deployment and operations.
- <code>prompts/</code>: reusable capture, classification and Gemini prompts.

## Workbook requirements

The engine expects the core Transaction Log, Source Log, Change Log, Rules, Config and Categories sheets with their established schemas. Preserve the canonical Transaction Log column order. Do not add columns without a deliberate schema migration and matching code/test/documentation changes.

The production workbook is private and is not included in this repository. For structure and synthetic examples, see the [Demo Transaction Log reference Google Sheet](https://docs.google.com/spreadsheets/d/1hqta4MgdaTUduJVlqZs2WXzzZZw6JvsYiFGTBceKO0g/edit?usp=sharing). The reference is optional and mutable; do not use it as a production workbook or as a substitute for the versioned code schema and isolated preflight tests. Use a protected backup and a private synthetic workbook for testing. Keep shared reference data synthetic and access view-only.

The v1.0.0 physical contract is Transaction Log A:AC (optional AD:AM auxiliary fields and existing AN:AQ extensions), Source Log A:V, Change Log A:J, Rules A:M (optional N:W), Config A:I (optional J Text Pattern), Categories A:B (additional metadata is workbook-owned), and Rejected & Archive Log with the established transaction layout. Preserve physical positions, formulas, and existing workbook-owned extensions. `FINORA_VALIDATE()` checks the configured workbook and `FINORA_RUN_ALL_PREFLIGHT_TESTS()` exercises an isolated synthetic workbook; neither requires the shared reference URL.

## Safe installation order

1. Back up the intended Google Sheet.
2. Copy <code>src/transaction-engine/TransactionEngine.gs</code> into the transaction-engine Apps Script project, replacing the old copy rather than leaving duplicate top-level functions.
3. Configure Script Properties, including <code>SPREADSHEET_ID</code> and mandatory private <code>WEB_APP_SECRET</code> for ingestion financial requests.
4. Run <code>FINORA_VALIDATE()</code> and <code>FINORA_RUN_ALL_PREFLIGHT_TESTS()</code> in a safe staging project.
5. Copy <code>src/mobile-app/</code> into its separate Apps Script project and add <code>tests/mobile-app/VerificationSuite.gs</code> for verification.
6. Test with a synthetic workbook, including overview, ledger, reviews, accounts, reconciliation, reports and chart interactions.
7. Deploy new Web App versions only after validation.
8. Update the iOS Shortcut endpoint only after the transaction-engine deployment is verified.

Saving Apps Script source does not update an already-versioned Web App deployment. Explicitly deploy a new version after changes.

## Version policy

The ledger schema is unchanged. Replace both script bundles and update the [iPhone Shortcut](integrations/ios-shortcut-setup.md). The mobile functions now use the FINORA namespace. See [upgrade notes](deployment.md#compatibility-notes) before deployment.
