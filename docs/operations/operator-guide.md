# FINORA Operator Guide

This guide describes the safe interaction model for operating the private workbook. Adapt it to the actual workbook schema before giving another person access.

## Common tasks

| Task | Required input | Expected behaviour |
|---|---|---|
| Add transaction | Complete original notification and source type | Validate, check idempotency, submit through authenticated ingest API |
| Find transaction | Canonical Transaction ID | Read transaction, linked sources, review state and audit history |
| Correct classification | Transaction ID, field, supported value and reason | Validate against active Categories/Rules and write through authenticated update API |
| Reclassify from evidence | Transaction ID and linked source | Use only supported evidence-based reclassification route |
| Inspect anomalies | Period or open-case scope | Read-only review of duplicates, source conflicts, parse failures and classification gaps |
| Resolve duplicate | Duplicate ID, surviving ID, original evidence and human reason | Require explicit human approval; archive and relink sources with audit |
| Reject incorrect event | Transaction ID, original evidence and human reason | Require explicit human decision; preserve the record in archive |
| Reprocess source | Source ID and corrected structured payload | Retry using retained original source; preserve evidence history |

## Operating safeguards

- Use the authenticated Apps Script API for canonical ledger writes.
- Do not manually append/delete Transaction Log, Source Log or Change Log rows.
- Keep the twelve-field extraction contract for new Shortcut submissions.
- Do not infer a transaction time where only a date is known.
- Never mark amount/date-only similarity as a confirmed duplicate.
- Keep card settlement separate from purchase consumption.
- Treat planned savings as unverified until both transfer legs reconcile.
- Do not let an AI prompt claim a write it did not actually perform.

## Read-only first

Start with inspection. The authenticated read-only intelligence endpoints can return scoped ledger evidence, calculated facts, spending drivers and conditional forecast/scenario estimates. The optional AI uses those facts and read-only navigation; model-generated edit proposals are suspended. Explain evidence and limitations, then direct the owner to the existing manual workflow when a change is needed. See [Architecture](../architecture.md).

## Human decisions

Confirmation, rejection, duplicate archive and exception resolution are human decisions. An assistant may prepare the request, but must not claim it was applied until the backend confirms success.

## Private information

Use canonical IDs in internal workflows. Mask IDs, bank references and account information in exported reports or shared screenshots. Never put complete source messages or account/card numbers into public documentation.
