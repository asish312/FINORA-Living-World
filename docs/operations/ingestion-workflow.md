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
  I --> J{Question returned?}
  J -->|No| F
  J -->|Yes| K[Ask once]
  K --> L[Optional category suggestion]
  L --> M[Resolve purpose on original ID]
```

[Shortcut instructions](../integrations/ios-shortcut-setup.md) · [Prompts](../../prompts/capture/ios-transaction-capture.md)

## Capture and replay

The Shortcut sends the original SMS or email body unchanged alongside the extraction. The 12 fields use the original alert's date and clock only. `receivedAt` and `capturedAt` travel separately for audit. A date without a reliable clock stays `DATE_ONLY`. An unknown date or unusable amount goes to Source Log for correction. Explicitly labelled older time fallbacks and ten-field messages remain readable.

The engine checks exact replays and strong reference or supported cross-channel matches before inserting a new event. Amount and date alone cannot prove identity. An ambiguous same-channel event can create a separate candidate for human review. Retry timeouts with identical evidence, extraction and request ID. If the ID is known, read `gettransaction` before retrying.

### Before a ledger insert

For SMS and email, FINORA checks for explicit failed, declined or pending status and compares a clear transaction amount and direction with the extraction. A contradiction stays in Source Log for correction. A corrected retry can create the transaction once. If no single amount is clearly tied to the transaction, FINORA skips the amount comparison. It never infers the amount from the balance. An older positive issuer acknowledgement can link to a matching card settlement debit but cannot create a standalone payment.

FINORA also compares the extracted date, clock time and reference with recognizable values in the alert. For supported UPI P2A and P2M descriptors it checks the merchant against the named payee. References are text, including leading zeros. A detected contradiction goes to Source Log before matching. These checks cannot verify facts absent from the alert or reliably choose between several dates.

## What the phone needs

The first POST uses `capture`. It runs the same authenticated ingestion pipeline as `ingest`. The phone receives only the fields used in the current step.

| Response | Fields | Shortcut behaviour |
|---|---|---|
| One question | `purposeQuestion`, `classificationPrompt`, `transactionId`, `expectedLastUpdatedAt` | Ask once. A blank model prompt skips classification. The ID and unchanged timestamp protect against updating the wrong row or overwriting a later edit. |
| No question | Empty `purposeQuestion`, `displayText` | Notify and stop. |
| Answer to `resolvepurpose` | `displayText` | Notify and stop, including on failure. |

The engine builds `displayText` from existing fields without a model call. A standard receipt shows the signed amount and payee, the category or pending purpose and payment method, then the outcome or next action. An account, payee or date issue takes priority over a success message. Unresolved intent stays outside spending even when `needsReview` is false. A replay or matched second alert gets a short acknowledgement.

For `capture`, a locked phone sets `isReviewNeeded` to true. Only an unanswered question needs to be deferred. Resolved transactions stay resolved and independent review reasons remain open. The detailed `ingest` and `reprocesssource` actions still treat true as an explicit human review request.

No new columns or settings are required. Existing **Categories** and **Active** values determine available labels. Reserved and non-spending labels are excluded. **Rules** controls merchant matches, type overrides and trusted purposes. **Config** controls account mapping. The answer POST checks the current active list again.

Detailed clients can still call `ingest` or `gettransaction`. The full record retains evidence, duplicate detection, accounting and review information. Neither the category array nor the original alert is repeated in the Shortcut response. Approved history suggestions are skipped on the compact route.

## Purpose, category and verification

- An unmatched outgoing UPI debit with no clear purchase evidence uses the same provisional transfer state for `NA`, `transfer` and `expense` guesses. Its cash outflow is recorded immediately and consumption waits for supporting evidence. A clear transfer answer can correct an unmatched UPI expense guess. It cannot override a specific merchant rule.
- An unnamed outgoing IMPS or NEFT debit with unknown type can also ask once. Source conflicts, duplicate flags and provisional validation block that question. An answer can resolve the type while leaving payee review open. Other untyped rails and untyped credits require review.
- Only the internal `ASK_PURPOSE` decision produces a nonempty `purposeQuestion`. A trusted configured purpose can complete an expense. A category-only rule cannot establish the economic intent of an outgoing UPI payment. Confirmed transfers, incoming payments, hard conflicts and secondary alerts never start a second conversation.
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
