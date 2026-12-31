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
  N --> R[Scoped intelligence evidence and deterministic fact catalog]
  R --> Q[AI Advisor - optional]
  R --> O
  Q --> O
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

The engine is deterministic. It does not call Gemini. The AI Advisor is a separate mobile-app capability. Ledger facts and calculated metrics originate from server-owned evidence; forecasts remain estimates. Model-generated financial edits are suspended until write safety and production acceptance gates pass. Manual workflows are unchanged.

## Agentic intelligence contract (Phase 3)

All intelligence RPCs require owner authorization and a valid session ticket. The financial scope is an explicit reporting period, accounting mode (datetime, budget_month or income_month), and optional exact account code. Client totals, transaction rows, chart values and previous AI claims are never authoritative.

| RPC | Purpose |
|---|---|
| `FINORA_MOBILE_INVESTIGATE_LEDGER` | Bounded ledger evidence and accounting totals, independent of Gemini. Optional limit (1–50). |
| `FINORA_MOBILE_GET_INTELLIGENCE` | Provider-independent richer fact catalog, comparable period, category/merchant/daily drivers, review signals, user preferences and conditional forecasts. Optional positive numeric purchaseAmount is a hypothetical INR cash outlay, never a payment. |
| `FINORA_MOBILE_GET_AI_BRIEF` | Optional narrative interpreting the server fact catalog and prioritized evidence. |
| `FINORA_MOBILE_ASK_AI` | Scoped questions, bounded recent user-question continuity (intent only), numeric fact references and allowlisted read-only navigation. |
| `FINORA_MOBILE_EXPLAIN_CHART` | Scoped interpretation for supported chart topics; unsupported data falls back to existing local chart explanation. |

The evidence response includes a unique observation ID and time, scope, coverage, bounded evidence records and deterministic metrics. Strict intelligence reads validate required headers, raw amount/date, row identity and duplicate IDs. This is a fresh observation, not an atomic cross-project snapshot. Mixed currencies and degraded/ambiguous ledger reads withhold combined totals.

Gemini can refer to numeric facts using `[[fact:current.netConsumption]]` and other keys supplied by the server. The server renders the actual label, value, unit and estimate/assumption designation; unknown fact references and bare digits/currency in generated prose are rejected. Transaction citations must belong to the supplied evidence. Neither citation membership nor placeholder validation proves all prose claims or reasoning.

Forecasts and purchase scenarios are available only for current-period, all-account, INR-only data with required Config balances, card reconciliation and commitments available. Existing forecast/runway builders are reused; hypothetical purchase now or after 15/30 days compares the same 30-day horizon, not a guaranteed outcome. Config-derived values and projections are not live bank data. The provider-independent endpoint works with AI disabled; income-hidden sessions receive only restricted ledger evidence, and external AI requests are blocked in this mode. No new triggers, dependencies, schema changes or financial write tools are introduced.

Production rollout remains gated by actual workbook schema/data checks, owner session and privacy tests, configured forecast and model response validation, latency, device acceptance and cross-project write safety. Deploy matching MobileDataService.gs, AIAdvisor.gs and Index.html together.

## Repository boundary

Repository folders organise source control; they do not imply that Google Apps Script automatically imports nested folders. Copy each source bundle into its corresponding Apps Script project while retaining the required editor filenames and top-level functions.
