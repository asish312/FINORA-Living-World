# Security and Privacy

FINORA handles private financial data. The public repository should contain source code, documentation and verified synthetic examples only.

## Never commit

- Google Sheets workbook exports or transaction logs.
- Bank SMS/email bodies, statements or screenshots.
- Full account/card numbers, UTR/RRN values or personal identifiers.
- Apps Script Script Properties, API tokens, Web App secrets or credentials.
- Shortcut exports that contain endpoints or credentials.

The repository ignores workbook/export formats and local deployment configuration. Ignore rules do not remove files already tracked; inspect the Git tree before each public release.

## Git history warning

Removing a sensitive file from the latest branch snapshot does not erase it from earlier commits. If a previously committed workbook or export contains private data, treat the old Git object as potentially public. A history rewrite and rotation of exposed credentials/identifiers may still be required. Do not assume deleting the current file is sufficient.

## Apps Script deployment

- Transaction ingestion and the mobile app have separate entry points and should retain their own deployment/authorisation boundaries.
- The mobile entry point includes an owner-access check and issues a session ticket for subsequent calls.
- The documented mobile deployment model is execute as owner and accessible only to the owner.
- Store workbook IDs and secrets in Script Properties, not source files.
- Restrict Web App access to the narrowest audience the integration supports.
- Protect any shared secret embedded in an automation client.

## Evidence and AI boundaries

- Preserve raw source evidence only in the private workbook.
- Provide AI only the minimum context necessary.
- AI-generated enrichment remains a proposal until a human approves it.
- Do not expose raw bank messages or full identifiers in mobile summaries, logs or public examples.
- Keep financial changes in the deterministic validation and audit path.

## Release checks

1. Verify repository examples are synthetic.
2. Verify the private workbook is not tracked.
3. Check Script Properties and local configuration are not committed.
4. Verify owner authorisation and session handling.
5. Run relevant synthetic tests.
6. Inspect logs and error messages for source-text or identifier leakage.
