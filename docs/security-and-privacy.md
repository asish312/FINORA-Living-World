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
- The mobile entry point includes an owner-access check (`FN-AUTH-01` through `FN-AUTH-05`) and issues a session ticket for subsequent calls.
- Optional `FINORA_ALLOWED_EMAILS` in Script Properties is strictly validated as comma-separated Google account emails; invalid, unreadable, or blank active identities fail closed.
- Unauthorized `doGet` visits are routed via the shared `worldUnauthorizedPage_()` helper (synced from `YUTORI/universe/access.gs`) to `UNAUTH_REDIRECT_URL` (or legacy `FINORA_UNAUTH_REDIRECT_URL`, HTTPS only, defaulting to `https://finora.hello-ishavipanda.workers.dev/`) without exposing internal details or unauthorized emails. Never set `UNAUTH_REDIRECT_URL` to a Cloudflare Worker URL that redirects back into this same Apps Script deployment (it will loop).
- Optional `FINORA_ACCESS_LOG=TRUE` records authorized web-app opens in the `FINORA_ACCESS_LOG` sheet tab (locked, formula-sanitized, capped at 2,000 rows).
- The documented mobile deployment model is execute as owner and accessible only to the owner (pinned in `src/mobile-app/appsscript.json`).
- Store workbook IDs and secrets in Script Properties, not source files.
- Restrict Web App access to the narrowest audience the integration supports.
- Protect any shared secret embedded in an automation client.

## Evidence and AI boundaries

- Preserve raw source evidence only in the private workbook. New Source Log rows keep a separate extraction snippet (up to 500 characters) only for parse failures, conflicts and duplicate candidates. Confirmed duplicates and ordinary captures skip this extra copy. Existing rows are unchanged.
- Compact receipts omit balances and filter UPI addresses, phone numbers and masked identifiers. Amount, readable merchant, category and account labels can still appear, so keep notification previews private.
- Provide AI only the minimum context necessary.
- Web-app Gemini uses bounded server-owned evidence, calculated fact references, scoped transaction IDs, limited saved preferences and recent user questions. Browser-supplied financial snapshots, prior AI claims and raw bank messages are not authoritative inputs.
- AI-enabled requests may transmit selected private ledger amounts, merchants, categories, account codes, preferences and questions to the configured Gemini provider. Enable only with informed consent; do not enter secrets into chat or stored preferences.
- Server-side `FINORA_HIDE_INCOME` blocks external AI calls and restricts the independent intelligence response. Display mask (`FINORA_MASK_DEFAULT`) is not a server/provider privacy control.
- Unknown numeric fact references and out-of-scope citations are rejected, but this does not verify every qualitative claim.
- Model-generated financial edits in the web app are suspended. Existing manual workflows and separately configured enrichment queues retain their explicit human-review requirements; no automatic approval.
- Do not expose raw bank messages or full identifiers in mobile summaries, logs or public examples.
- Keep financial changes in the deterministic validation and audit path.

## Release checks

1. Verify repository examples are synthetic.
2. Verify the private workbook is not tracked.
3. Check Script Properties and local configuration are not committed.
4. Verify owner authorisation and session handling.
5. Run relevant synthetic tests.
6. Inspect logs and error messages for source-text or identifier leakage.
7. Test stale privacy/scope changes during AI calls and cross-project concurrency. Separate Apps Script locks do not establish atomic writes. See [release acceptance](operations/release-acceptance.md).
