# FINORA — Backlog

Everything needed for everyday use is built and running. This file tracks optional future scalability and live setup checks only.

## Setup checklist (for a private workbook)

- [ ] Copy `src/transaction-engine/TransactionEngine.gs` and `src/transaction-engine/Archive.gs` into the Transaction Engine Apps Script project (set `SPREADSHEET_ID` and `WEB_APP_SECRET`) and deploy a new version on the existing `/exec` URL.
- [ ] Copy `src/mobile-app/MobileDataService.gs` into the Web App Apps Script project and deploy a new version.
- [ ] Run `FINORA_VALIDATE()`, `archiveRejectedTransactionsDryRun()`, and `installWeeklyArchiveTrigger()` (Sundays 02:00 IST) from the Apps Script editor.
- [ ] Update `FINORA - Process Transaction` Shortcut to read `silentReceipt` and use **Show Notification** on secondary receipts (`RECONCILED`, `DUPLICATE_SUPPRESSED`, `IDEMPOTENT_REPLAY`, `ARCHIVED_REPLAY`).
- [ ] Take a yearly read-only Drive backup snapshot (e.g., `FINORA Backup — 2026 Year-End`).

## Backlog (future scalability)

- [ ] Yearly cold-archive workbook for `Change Log` and `Source Log` once `Change Log` grows past ~10,000–15,000 rows.
- [ ] Redacted owner-only pulse signal (`status`, `reviewCount`, `reserveHitDates[]` — zero currency amounts) linking to YUTORI.
- [ ] Live device verification for `GEMINI_API_KEY` read-only grounding and mobile Safari/Chrome polish.

## Tests & demo build

```sh
node --test tests/transaction-engine/*.test.js tests/mobile-app/*.test.js tests/demo/*.test.cjs
node scripts/build-demo.cjs
```
