# Ledger Maintenance Runbook

This guide describes safe, evidence-driven maintenance. Run procedures only against the owner's private workbook.

## Canonical data responsibilities

- Transaction Log: active canonical financial events.
- Source Log: original notification evidence, hashes, parsing states and transaction links.
- Change Log: history for supported changes.
- Rejected & Archive Log: final confirmed duplicates and explicitly rejected transactions.
- Rules and Config: deterministic classification and account mappings.
- Review Queue: unresolved decisions requiring a person.

A source-only parse failure has no canonical transaction and must not be archived as if it were a transaction.

## Duplicate confirmation

A candidate match is not a final duplicate decision. Before confirming:
1. Compare the original source evidence.
2. Verify account identity, signed amount, event date/time precision and merchant/counterparty.
3. Compare reference numbers when supplied.
4. Determine whether alerts describe one event or separate events.
5. Identify the surviving canonical Transaction ID explicitly.
6. Record a human reason.

Amount plus date alone is never sufficient. Ambiguous cases remain in review.

## Preview-first archive migration

For historical rows already explicitly marked as confirmed duplicates:
1. Run the read-only preview function.
2. Require an explicit survivor ID.
3. Confirm the survivor exists and is not rejected, archived, conflicted or a duplicate.
4. Review every eligible and blocked result.
5. Apply only after the preview is correct.
6. Verify the full row is archived, linked sources point to the survivor, Change Log records the operation and only then the active row is cleared.
7. Re-run preview and verify idempotency.

Never use this workflow for merely suspicious or unresolved rows.

## Evidence-based reclassification

Use linked original source evidence plus current Rules/Config. Reclassification may update supported classification or mapping fields; it must not rewrite amount, date, merchant facts or transaction identity. Preview first and verify the Change Log.

## Source recovery and replay

- Retry the exact original payload after a transport timeout.
- Do not modify fields to force a retry.
- Preserve original source text and source identity.
- Reprocess a parse failure from retained evidence.
- Do not create a transaction when minimum financial facts cannot be established.

## Post-maintenance checks

Run engine validation and synthetic preflight tests. Check source links, duplicate/conflict/parse states, Change Log entries and affected accounting totals in the live workbook. Do not deploy until validation passes.
