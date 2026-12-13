# FINORA ingestion operating contract

Current transaction-engine and Shortcut contract.

## Current end-to-end flow

```mermaid
flowchart TD
  A[Bank SMS or email] --> B[Existing iOS Shortcut]
  B --> C[Extract 12 fields and original evidence]
  C --> D[Authenticated ingest request]
  D --> E[Source replay check, parsing, Rules and Config]
  E --> F{Financial event identity}
  F -->|Exact replay| G[Return existing ID]
  F -->|Strong or supported cross-channel match| H[Reconcile existing event]
  F -->|Valid new event| I[Insert canonical record]
  F -->|Ambiguous| J[Record candidate and review]
  F -->|Invalid parse| K[Source-only failure]
  G --> L[Response router]
  H --> L
  I --> L
  J --> L
  K --> L
  L -->|CLASSIFY_CATEGORY| M[Shortcut classifies against allowed categories]
  M -->|Validated update| L
  L -->|ASK_PURPOSE| N[Ask user for factual notes]
  N -->|Validated update| L
  L -->|REVIEW, SHOW_RECEIPT or SHOW_ERROR| O[End or defer]
```

The iOS client captures and extracts facts, sends originalText and the structured payload, and routes the backend response. New clients use twelve pipe-delimited fields; legacy ten-field payloads are still accepted. Pass capturedAt on every capture and receivedAt only when the original notification delivery timestamp is actually available. Use the separate JSON fields rather than relying on metadata inside originalText. The recognized optional envelope marker in the current backend is `MESSAGE:`, not `ORIGINAL MESSAGE:`. No transaction time is invented: date-only alerts can appear at midnight if no trustworthy fallback clock is supplied.

The transaction engine validates authorization, parses and normalizes evidence, checks replay and reconciliation, applies Rules/Config, and records supported updates in Change Log. Source Log holds evidence, processing state and linked Transaction IDs; exact source replay may reuse an existing source row. Same-channel exact reference or exact-time evidence can suppress a duplicate when other checks agree; date-only similarity alone cannot. A same-channel date-only candidate may create a separate active ledger row with DUPLICATE_CANDIDATE. Do not count this as a confirmed distinct purchase or assume current totals exclude it; inspect the applicable reporting scope. User confirmation of a duplicate uses the existing audited archive/resolve workflow, retaining the surviving ID and evidence.

## Category, Purpose and verification are independent

| State | Current owner and behavior |
|---|---|
| Category | Rules and active Categories; automatic Miscellaneous fallback can require Shortcut classification. |
| Purpose / User Notes | Trusted configured rule or user response; missing expense Purpose is normal and does not by itself set Needs Review. A known merchant alone does not establish what was bought. |
| needsEnrichment | True if requiresCategoryClassification OR requiresPurpose. It is a completeness signal, not a command to open an interaction. |
| nextAction | Controls Shortcut routing; category precedes Purpose, serious conflicts and explicit deferred review take priority. Reconciled/replayed/suppressed responses can return SHOW_RECEIPT even with missing enrichment. |
| Needs Review / Review Reason / Validation Flag | Financial integrity or explicit deferred human review; independent of enrichment and Gmail verification. |
| Verified by Gemini (optional existing column) | Independent daily Gmail verification metadata; never a combined cleanliness or processing flag. |

Normal unlocked expenses with missing Purpose should reach ASK_PURPOSE after any required category update. If the phone is locked and the Shortcut sends isReviewNeeded=true, the engine records review intent and returns REVIEW. An already paired/replayed alert does not reopen competing prompts. Blank notes are valid and should not be fabricated. The actual installed Shortcut must implement response routing; the repository documents it but does not contain an exported installed Shortcut.

## Existing independent Gemini workflow

```mermaid
flowchart LR
  A[Existing daily Gemini Task if configured] --> B[Gmail and workbook evidence]
  B --> C[Verified by Gemini]
  B --> D[AI Action Queue proposals]
  D --> E[Existing user-invoked mobile resolver]
  B -.-> F[Optional Purpose Review Queue]
  F --> G[Human approval]
  G --> H[PFIS_APPLY_APPROVED_PURPOSE_SUGGESTIONS]
```

The [daily verifier prompt](../../prompts/gemini/daily-transaction-verifier.md) describes a separately configured Gemini Scheduled Task. It scans bounded recent and outstanding records, corroborates source evidence against Gmail, and proposes corrections via the existing AI Action Queue. Its permitted verification values are blank, Pending Email, Verified (Email), and SMS_ONLY (Checked). Email verification does not certify category, purpose, or overall ledger accuracy. The Task's actual configuration, access, runs and workbook writes are not verified by repository tests.

The mobile adapter exposes PFIS_MOBILE_RESOLVE_AI_ACTION for user-invoked approval/application or dismissal of supported queue proposals. The current implementation explicitly supports ARCHIVE_DUPLICATE and FIELD_UPDATE, not every proposal in the daily prompt (ENRICH_NOTE is a known contract gap; do not assume it is automatically applied). AI Action Queue proposals require an explicit supported resolution; there is no automatic scheduled executor in the current runtime. Optional [Purpose Review Queue](../ai/gemini-purpose-enrichment.md) is a separate approved-only workflow: PFIS_APPLY_APPROVED_PURPOSE_SUGGESTIONS validates and applies approved factual notes, not general AI actions. Automated AI-generated writes remain subject to [release acceptance](release-acceptance.md).

## Deployment checks

Run `PFIS_VALIDATE()` and the synthetic preflight in a safe environment, then deploy a new version of the existing Web App. Validate unlocked and deferred capture, cross-channel matching, and same-channel date-only candidates. Repository tests do not establish live deployment acceptance.
