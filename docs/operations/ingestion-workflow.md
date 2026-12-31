# FINORA ingestion operating contract

## One question per new payment

```mermaid
flowchart TD
  A[Bank alert] --> B{One completed event?}
  B -->|No| C[Ignore]
  B -->|Yes| D[Ingest original and 12 fields]
  D --> E{Engine decision}
  E -->|Replay or reconciliation| F[Quiet receipt]
  E -->|Conflict or deferred| G[Review later]
  E -->|Invalid facts| H[Source Log only]
  E -->|Valid new event| I[Save one transaction]
  I --> J{ASK_PURPOSE?}
  J -->|No| F
  J -->|Yes| K[Ask once]
  K --> L[Optional on-device category]
  L --> M[Resolve purpose on original ID]
```

[Shortcut instructions](../integrations/ios-shortcut-setup.md) · [Prompts](../../prompts/capture/ios-transaction-capture.md)

## Capture and replay

The Shortcut sends the original SMS or email body unchanged alongside the extraction. The 12 fields use the original alert's date and clock only. `receivedAt` and `capturedAt` travel separately for audit. A date without a reliable clock stays `DATE_ONLY`. An unknown date or unusable amount goes to Source Log for correction. Explicitly labelled older time fallbacks and ten-field messages remain readable.

The engine checks exact replays and strong reference or supported cross-channel matches before inserting a new event. Amount and date alone cannot prove identity. An ambiguous same-channel event can create a separate candidate for human review. Retry timeouts with identical evidence, extraction and request ID. If the ID is known, read `gettransaction` before retrying.

## Configure expense categories

Existing workbooks work as they are. FINORA reads active labels from **Categories** and excludes reserved or non-spending labels. Keep merchant-specific decisions, type overrides and trusted purposes in **Rules**. Use **Config** for account ownership and mappings.

To restrict expense classification further, append one column named **Allow Expense Classification** after all existing columns on **Categories**. Leave the first two columns and mobile metadata in place. Check only the active spending labels you want offered. Once the header is present, blank or unchecked cells are excluded. Duplicate permission headers or no eligible rows disable category suggestions. The engine reads the current permissions again on the answer POST. Removing the column restores the standard filter. Other category lists, direct rules and manual edits stay independent.

## Purpose, category and verification

- In the 12-field SMS or email format, a UPI debit with explicit type `NA` follows the same provisional path as an unresolved outgoing UPI transfer. A blank or invalid type, an untyped credit or a different untyped rail still requires review. A clear transfer answer can also correct an unmatched UPI expense guess. It cannot override a specific merchant rule.
- Only `ASK_PURPOSE` opens a capture question. A trusted configured purpose can complete an expense. A category-only rule cannot establish the economic intent of an outgoing UPI payment. Confirmed transfers, incoming payments, hard conflicts and secondary alerts never start a second conversation.
- `classificationPrompt` is empty when a category is already firm and there is no payment ambiguity, or no spending label is available. Otherwise the phone uses the returned prompt and answer to propose one exact active category. The engine rejects invalid, inactive, miscellaneous, transfer and non-spending suggestions. No model runs inside Apps Script.
- `resolvepurpose` is an authenticated POST under the same write lock as ingestion. It accepts `transactionId`, `expectedLastUpdatedAt`, `purpose` and an optional `suggestion`. The engine derives permitted changes from the current row. Explicit transfer language beats a contrary label. A clear purchase can be an expense even when its category remains open. A missing label alone cannot establish a transfer.
- The existing Rule Applied column tracks `UPI_INTENT:PENDING` or `UPI_INTENT:TRANSFER`. No schema change is required. An explicit purchase clears the provisional marker. A claim of self-transfer cannot establish ownership. Keep the original amount, merchant, reference, account and source evidence. Record changes in Change Log.
- `needsEnrichment` describes missing information. `needsReview` describes an independent finding. A missing account mapping or payee stays open after a valid answer. `resolvepurpose` ends in a receipt or review, even with unfinished work. Query `getneedsenrichment` with `includeMissingPurpose: true` for deferred answers. Older `update` and `CLASSIFY_CATEGORY` integrations remain available.
- Verification by email is independent of the category, user notes and review status. Human duplicate resolution requires an identified survivor and audited reason. An accepted Shortcut answer cannot approve or archive a transaction.

## Existing independent Gemini workflow

```mermaid
flowchart LR
  A[Existing daily Gemini Task if configured] --> B[Gmail and workbook evidence]
  B --> C[Verified by Gemini]
  B --> D[AI Action Queue proposals]
  D --> E[Existing user-invoked mobile resolver]
  B -.-> F[Optional Purpose Review Queue]
  F --> G[Human approval]
  G --> H[FINORA_APPLY_APPROVED_PURPOSE_SUGGESTIONS]
```

The [daily verifier prompt](../../prompts/gemini/daily-transaction-verifier.md) describes a separately configured Gemini Scheduled Task. It scans bounded recent and outstanding records, corroborates source evidence against Gmail, and proposes corrections via the existing AI Action Queue. Its permitted verification values are blank, Pending Email, Verified (Email), and SMS_ONLY (Checked). Email verification does not certify category, purpose, or overall ledger accuracy. The Task's actual configuration, access, runs and workbook writes are not verified by repository tests.

The mobile adapter exposes FINORA_MOBILE_RESOLVE_AI_ACTION (and FINORA_MOBILE_BULK_RESOLVE_AI_ACTIONS) for user-invoked approval/application or dismissal of supported queue proposals, including ARCHIVE_DUPLICATE, FIELD_UPDATE, INSERT_TXN, and ENRICH_NOTE (only on blank User Notes). AI Action Queue proposals require an explicit supported resolution; there is no automatic scheduled executor in the current runtime. Optional [Purpose Review Queue](../ai/gemini-purpose-enrichment.md) is a separate approved-only workflow: FINORA_APPLY_APPROVED_PURPOSE_SUGGESTIONS validates and applies approved factual notes, not general AI actions. Automated AI-generated writes remain subject to [release acceptance](release-acceptance.md).

## Deployment checks

Run `FINORA_VALIDATE()` and the synthetic preflight in a safe environment, then deploy a new version of the existing Web App. Validate unlocked and deferred capture, cross-channel matching, and same-channel date-only candidates. Repository tests do not establish live deployment acceptance.
