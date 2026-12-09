# Getting Started

FINORA captures bank SMS/email notifications, extracts transaction facts, reconciles repeat notifications, maintains one canonical ledger event, preserves original evidence and provides financial intelligence through a mobile web application and Google Sheets.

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

The workbook is private and is not included in this repository. Use a protected backup and a synthetic workbook for tests.

## Safe installation order

1. Back up the intended Google Sheet.
2. Copy <code>src/transaction-engine/TransactionEngine.gs</code> into the transaction-engine Apps Script project, replacing the old copy rather than leaving duplicate top-level functions.
3. Configure Script Properties, including <code>SPREADSHEET_ID</code> and any deliberately enabled API secret.
4. Run <code>PFIS_VALIDATE()</code> and <code>PFIS_RUN_ALL_PREFLIGHT_TESTS()</code> in a safe staging project.
5. Copy <code>src/mobile-app/</code> into its separate Apps Script project and add <code>tests/mobile-app/VerificationSuite.gs</code> for verification.
6. Test with a synthetic workbook, including overview, ledger, reviews, accounts, reconciliation, reports and chart interactions.
7. Deploy new Web App versions only after validation.
8. Update the iOS Shortcut endpoint only after the transaction-engine deployment is verified.

Saving Apps Script source does not update an already-versioned Web App deployment. Explicitly deploy a new version after changes.

## Version policy

This repository-organisation pass preserves the current production/parser/schema compatibility contract at v1.0.0. Historical function and API names using the PFIS prefix remain for compatibility.
