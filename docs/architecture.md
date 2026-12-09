# FINORA Architecture

## Product architecture

FINORA has two distinct Apps Script execution surfaces:

1. **Transaction processing backend** — accepts captured bank notifications, validates and reconciles them, writes the canonical ledger and preserves evidence/audit history.
2. **Mobile financial workspace** — reads the private workbook through its own Apps Script adapter and presents financial intelligence, operations and AI-assisted explanations.

Google Sheets remains the private financial data store. iOS Shortcuts is the capture client. Gemini is optional and is not in the deterministic transaction-engine request path.

~~~mermaid
flowchart TD
  A[Bank SMS / Email] --> B[iOS Shortcut]
  B --> C[Structured extraction]
  C --> D[Transaction Engine Web App]
  D --> E[Validate and normalise]
  E --> F[Rules + Config + Categories]
  F --> G{Evidence reconciliation}
  G -->|Exact replay or supported match| H[Link source to existing event]
  G -->|New valid event| I[Canonical Transaction Log]
  G -->|Ambiguous or invalid| J[Review / source-only case]
  H --> K[Source Log]
  I --> K
  J --> K
  I --> L[Change Log]
  K --> M[Private Google Sheets workbook]
  L --> M
  M --> N[Mobile Apps Script adapter]
  N --> O[FINORA mobile web app]
  O --> P[Insights and planning]
  O --> Q[AI Advisor - optional]
~~~

## Components

| Component | Responsibility | Source |
|---|---|---|
| Transaction engine | Parsing, validation, matching, Rules/Config resolution, ledger writes, source evidence, review, audit and analytics API | `src/transaction-engine/TransactionEngine.gs` |
| Transaction preflight tests | Schema checks and synthetic integration/regression scenarios | `tests/transaction-engine/PreflightTests.gs` |
| Mobile entry point | Serves the HTML app, checks owner access and issues session tickets | `src/mobile-app/code.gs` |
| Mobile data service | Workbook reads/writes, accounting aggregation, analytics payloads and transaction operations | `src/mobile-app/MobileDataService.gs` |
| Mobile UI | Responsive interface, charts, interactions and workflows | `src/mobile-app/Index.html` |
| AI Advisor | Optional briefs, chart explanations and question/answer workflow | `src/mobile-app/AIAdvisor.gs` |
| Mobile verification | Accounting, privacy, CRUD and adapter checks | `tests/mobile-app/VerificationSuite.gs` |

## Data responsibilities

- Transaction Log is the canonical event ledger.
- Source Log preserves each original notification and its processing state.
- Change Log captures supported modifications.
- Rejected & Archive Log retains final rejected and confirmed duplicate records.
- Rules, Config and Categories provide deterministic resolution inputs.
- Review Queue represents unresolved decisions.
- Purpose Review Queue is optional enrichment; it is not a financial-integrity queue.

## Runtime boundaries

The transaction engine and mobile application have separate entry points and deployments. Keep them separate unless a deliberate integration change resolves their entry-point and authorisation contracts.

The engine is deterministic. It does not call Gemini. The AI Advisor is a separate mobile-app capability. AI suggestions do not become financial facts without human approval and normal validation/audit.

## Repository boundary

Repository folders organise source control; they do not imply that Google Apps Script automatically imports nested folders. Copy each source bundle into its corresponding Apps Script project while retaining the required editor filenames and top-level functions.
