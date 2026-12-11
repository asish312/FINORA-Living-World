# FINORA Living World

<p align="left">
  <strong>See Beyond Your Money.</strong><br>
  <sub>Understand the past. Navigate the present. Anticipate the future. Live with intention.</sub>
</p>

<p align="center">
  <img src="docs/assets/images/finora-story.svg" alt="FINORA connects everyday money moments to Security, Growth, Living and Giving, and the life outcomes those dimensions support." width="100%">
</p>

<p align="center">
  <a href="#act-i-the-story-inside-your-ledger">Story</a> ·
  <a href="#see-finora-in-action">Live App Tour</a> ·
  <a href="#four-dimensions-one-connected-life">Philosophy</a> ·
  <a href="#architecture-and-trust-boundaries">Architecture</a> ·
  <a href="#release-status--roadmap">Release Status</a> ·
  <a href="#quick-start--verification">Quick Start</a>
</p>

---

**Project resources:** [Live project TODO & handover](TODO.md) · [Demo Transaction Log — Google Sheets](https://docs.google.com/spreadsheets/d/1hqta4MgdaTUduJVlqZs2WXzzZZw6JvsYiFGTBceKO0g/edit?usp=sharing) · [Reference workbook guide](files/README.md)

**Release contract: v1.0.0** · Feature-frozen, maintenance-first · [Automated verification](https://github.com/asish312/FINORA-Living-World/actions) · [Release acceptance](docs/operations/release-acceptance.md)

> Source development and synthetic regression checks are not production certification. Live acceptance remains open; see [TODO.md](TODO.md).

## Act I: The Story Inside Your Ledger

A salary lands on the first of the month.  
Rent clears two days later. A card bill settles last month's groceries. An index SIP runs quietly in the background. You transfer money between two of your own bank accounts, pick up dinner with family, and set aside savings for an upcoming trip.

Most expense trackers flatten all of that into noisy red and green totals — counting a credit-card settlement as second spending, treating an internal transfer like income, or nagging you for buying coffee.

**FINORA reads the whole story instead:**
1. **Capture the Truth** — Bank SMS/email notifications arrive via iOS Shortcuts and are checked against `Rules`, `Config`, and `Categories`, preserving raw source evidence and audit logs.
2. **Keep the Math Honest** — Consumption, investments/SIPs, internal self-transfers, and credit-card settlements stay strictly separated to avoid double-counting financial events.
3. **See What Comes Next** — Look ahead 30/60/90 days across confirmed commitments, safe daily spend runway, financial weather dips, and 5-shock stress tests.
4. **Stay Human** — Connect your cash flow to four balanced life dimensions (**Security**, **Growth**, **Living**, **Giving**) with **FINORA Guardian**, a quiet optional companion that connects deterministic financial evidence to AI interpretation.

---

## Act II: Six Chapters, One Financial Life

Your month is not a collection of disconnected charts. FINORA connects six questions into one financial story:

| Chapter | The question | How FINORA helps |
|---|---|---|
| **The Outcome** | What actually happened? | Income, consumption, debt service, investment and retained cash; the Money Flow Journey connects the pieces. |
| **The Drivers** | Why did it happen? | Comparable spending windows, categories, merchants, daily rhythm and one-off events. |
| **The Position** | Where do I stand? | Account positions, credit obligations, liquidity and wealth progression. |
| **The Future** | What might happen next? | Financial Weather, commitments, Safe Daily and conditional forecasts. |
| **The Action** | What deserves my attention? | Prioritized review, decision scenarios, intentional living and read-only AI guidance. |
| **The Proof** | How do I know? | Ledger references, calculation basis, reconciliation, coverage, freshness and explicit uncertainty. |

The interface follows a quiet principle: **show what matters, reveal details when needed, and let the numbers speak.** The optional Guardian is an entry point to intelligence, not a decoration competing for attention.

## See FINORA in Action

> *The existing synthetic demo screenshots illustrate the product's visual direction, not the exact latest Phase 2/3 rendering. The private workbook and credentials must never be published.*

### 1. Executive Overview — Dark & Light Themes
Follow your month through a compact financial header, optional Financial Brief, core KPIs, live **Money Flow Journey**, and **Financial Health**. A personalized arrival fades away without taking permanent screen space. Evidence and calculation details remain available on demand.

<table>
  <tr>
    <td width="50%">
      <p align="center"><strong>Obsidian Deep Space (Dark)</strong></p>
      <img src="docs/assets/images/finora-overview-dark.png" alt="FINORA Desktop Overview in Dark Theme" width="100%">
    </td>
    <td width="50%">
      <p align="center"><strong>Frosted Daylight (Light)</strong></p>
      <img src="docs/assets/images/finora-overview-light.png" alt="FINORA Desktop Overview in Light Theme" width="100%">
    </td>
  </tr>
</table>

### 2. Meet Panda & Mobile-First Design
Ask natural questions with bounded server evidence and clickable ledger citations, explore **Discover / Explore / Lighten Up / Teach Me**, or manage reviews on your phone. The Guardian docks beside quick-add, can be dragged freely within safe bounds, glows on hover and returns home after inactivity.

<table>
  <tr>
    <td width="64%">
      <p align="center"><strong>Interactive Panda Chat &amp; Guided Prompts</strong></p>
      <img src="docs/assets/images/finora-panda-chat.png" alt="FINORA Interactive Panda Assistant Window" width="100%">
    </td>
    <td width="36%">
      <p align="center"><strong>Mobile Viewport (5-Tab Shell + Urgent Badges)</strong></p>
      <img src="docs/assets/images/finora-mobile.png" alt="FINORA Mobile Responsive Overview" width="100%">
    </td>
  </tr>
</table>

<details>
<summary><strong>Explore visual walkthroughs: Flow Charts, Spending Patterns, Budget Sweeps &amp; Data Quality</strong></summary>
<br>

| Financial Flow &amp; Performance | Spending Patterns &amp; Heatmap |
|---|---|
| ![Financial Performance](docs/assets/images/pfis-demo-financial-performance.svg) | ![Spending Patterns](docs/assets/images/pfis-demo-spending-patterns.svg) |

| Planned vs Verified Budget Sweeps | Ledger Verification &amp; Data Health |
|---|---|
| ![Budget Sweep](docs/assets/images/pfis-demo-budget-sweep.svg) | ![Data Quality](docs/assets/images/pfis-demo-data-quality.svg) |

| Rule Configuration Journey |
|---|
| ![Configuration Journey](docs/assets/images/pfis-configuration-journey.svg) |

</details>

---

## Four Dimensions. One Connected Life.

Money is a tool for a balanced life — not a high score built by cutting everything enjoyable to zero. FINORA organizes choices across four non-competing dimensions:

| Dimension | What It Protects or Unlocks |
|---|---|
| **Security** | Essential bills, liquid reserves, reconciliation clarity, and multi-month runway against surprises. |
| **Growth** | SIPs, systematic wealth building, and compounding toward future freedom of choice. |
| **Living** | Intentional room for family, health, home, travel, and everyday enjoyment (*Empty Box Philosophy*). |
| **Giving** | Planned generosity and family support — funded on purpose rather than treated as "leakage". |

<details>
<summary><strong>Read the 6 Guiding Principles &amp; Non-Negotiable Guardrails</strong></summary>

1. **Every Rupee Has a Purpose** — Know what money supports; avoid autopilot spending without guilt.
2. **Finish What You Start** — Surface urgent reconciliation gaps, candidate duplicates, and unlinked entries so loose ends actually close (`Transactions` review highlights & `Data Health`).
3. **Two or Three Financial Priorities** — Keep all 8 long-term life outcomes visible while actively focusing on 2–3 quarterly priorities.
4. **The Financial Thumbs-Up Jar** — Recognize smart habits and positive decisions, not just account size.
5. **The Empty Box Philosophy** — Explicitly fund shared experiences, health, and generosity before calling the rest "leftover".
6. **Recover, Don't Regret** — Separate one-off spikes from baseline pace and adjust calmly without shaming.

**Non-negotiable:** FINORA never shames users, never sets zero-spend goals, never auto-labels discretionary purchases as "impulsive" behind your back, and never lets AI silently mutate amounts, dates, merchants, or source evidence.

</details>

---

## Key Capabilities in v1.0.0

- **Overview & Account-Filtered Lens** — Global switcher across **Period**, **Accounting View Mode** (`Budget Month`, `DateTime IST`, `Income Month`), and **Account** dynamically recalculates KPI cards, Money Flow ribbons, Category breakdowns, and Trends.
- **Insights Tab** — Full interactive **Cash Flow River (Sankey)** + **Money Universe** graph, **Spending Donut & Treemap**, **Merchant Constellation**, **Daily Spending Pulse Calendar**, **Category × Day Matrix**, **Salary Burn-Down**, and **Monthly Cash Bridge Waterfall**.
- **Transactions** — Paginated ledger (`10/20/50/100` rows per page), inline purpose tagging, search, filters, and prominent review queue highlighting (`Approve` / `Reject` / audit history).
- **Accounts & Net Worth** — Calm account intelligence cards, credit card utilization & settlement tracking, planned-vs-verified savings sweeps, **Net Worth Storyline**, and **Household Pulse**.
- **Plan & Decision Theatre** — 90-day Cash Projection, Major Bill Dip alerts, 12-Month Scenario Simulator sliders, Decision Trade-Off Queue, and 5-Shock Financial Stress Test.
- **Data Health (`Verification Centre`)** — Separates urgent fixes (`urgentActionableCount`: source conflicts, duplicates, parse failures, pending reviews, reconciliation variances) from optional historical account-mapping cleanup.
- **Adaptive Experience** — Manrope/Inter/JetBrains Mono typography, transparent glass chrome, compact mobile Data Health state, right-aligned desktop actions, session-scoped slow welcome, optional motion and progressive disclosure.
- **FINORA Guardian** — Optional event-driven companion beside `+`, free drag, viewport protection, hover glow and inactivity return. Guided exploration and user-controlled preferences remain available.
- **Agentic Intelligence** — Fresh server-owned financial evidence, comparable period analysis, category/merchant/daily drivers, risk signals, configured forecast estimates, hypothetical purchase decisions and read-only navigation. Gemini is optional.

---

## Architecture and Trust Boundaries

```mermaid
flowchart LR
  A[Bank SMS / Email] --> B[iOS Shortcut]
  B --> C[Transaction Engine]
  C --> D[Rules + Config + Categories]
  C --> E[Canonical Ledger]
  C --> F[Source Evidence + Change Log]
  C --> G[Human Review Queue]
  E --> H[Private Google Sheets]
  F --> H
  G --> H
  H --> I[Mobile Data Service]
  I --> J[FINORA Web / Mobile App]
  J --> K[Interactive Analytics & Planning]
  I --> M[Scoped Evidence and Fact Catalog]
  M --> N[Deterministic Intelligence API]
  M --> L[Optional Gemini Interpretation]
  N --> J
  L --> J
```

| Layer | File(s) | Responsibility |
|---|---|---|
| **Ingestion & Accounting Engine** | [TransactionEngine.gs](src/transaction-engine/TransactionEngine.gs) | Deterministic SMS/email parsing, deduplication, rules engine, card settlement pairing, and audit logging. |
| **Web App Backend & API** | [code.gs](src/mobile-app/code.gs), [MobileDataService.gs](src/mobile-app/MobileDataService.gs) | Session ticket auth, period analytics, trajectories, forecasts, stress tests, and ledger CRUD endpoints. |
| **Optional AI & Context** | [AIAdvisor.gs](src/mobile-app/AIAdvisor.gs) | Optional Gemini integration (`PFIS_AI_ENABLED` / `GEMINI_API_KEY`) grounded in server-owned ledger evidence, calculated facts and explicitly labelled saved preferences; no model-generated financial writes. |
| **Frontend Application** | [Index.html](src/mobile-app/Index.html) | Responsive dark/light web & mobile UI, ECharts visualizations, synchronized loader, and Panda companion. |
| **Verification Suites** | [companion.test.js](tests/mobile-app/companion.test.js), [VerificationSuite.gs](tests/mobile-app/VerificationSuite.gs), [PreflightTests.gs](tests/transaction-engine/PreflightTests.gs) | Automated JS syntax, backend parser, DOM/state regression checks, and Apps Script preflight suites. |

See [Architecture](docs/architecture.md), [Accounting Model](docs/finance/accounting-model.md), [Business Rules](docs/business-rules.md), and [Deployment Guide](docs/deployment.md) for deep technical details.

---

## Intelligence with evidence, not invented numbers

FINORA separates five kinds of information: recorded ledger facts, calculated metrics, forecast estimates, user preferences/assumptions and AI interpretation.

| Capability | Current behavior |
|---|---|
| Investigate | Explicit period, accounting mode and account; up to 50 evidence rows ranked by relevance, recency and amount for AI requests. |
| Understand | Category, merchant and daily drivers; comparable previous-period spending and review signals. |
| Anticipate | Conditional cash-flow forecasts, upcoming commitments, Safe Daily and operating-buffer estimates from existing builders. |
| Decide | Hypothetical purchase now or after 15/30 days, compared within a fixed 30-day forecast horizon. |
| Explain | Gemini references server fact keys; the server renders their values and rejects unknown references, unsupported numeric digits and out-of-scope citations. |
| Guide | Allowlisted read-only navigation; same-scope user-question continuity and saved financial priorities. |
| Operate without AI | Authenticated deterministic intelligence API; local analytics remain useful. |

The five authenticated intelligence operations are documented in [Architecture](docs/architecture.md). Forecasts require eligible current-period all-account INR data and sufficient configuration. Exact portfolio/health-specific AI grounding is not complete. Server income privacy disables external AI; visual masking alone is not provider privacy. Model-generated edit proposals are suspended pending write-safety acceptance. Citation/number checks do not guarantee narrative correctness.

## Quick Start & Verification

**Sample workbook:** [Demo Transaction Log — Google Sheets reference](https://docs.google.com/spreadsheets/d/1hqta4MgdaTUduJVlqZs2WXzzZZw6JvsYiFGTBceKO0g/edit?usp=sharing). This owner-provided synthetic reference is for inspecting the expected sheet layout and example workflow only. It is not the production ledger, a runtime dependency, or an automated test fixture. The versioned engine schema and synthetic preflight tests remain authoritative. Make your own private copy for experiments; never point production `SPREADSHEET_ID` at the shared reference.

### 1. Clone & Run Local Automated Checks (Zero Google Sheet Required)
```bash
git clone https://github.com/asish312/FINORA-Living-World.git
cd FINORA-Living-World
node --test tests/transaction-engine/*.test.js
node tests/mobile-app/companion.test.js
```
Run with Node.js 22, matching repository CI. Covers synthetic ingestion/authentication, accounting, UI behavior, strict evidence reads, mocked Gemini, fact references, forecast gating and scenario arithmetic. No live workbook or Gemini key is required for these checks.

### 2. Deploy to Google Apps Script
1. Open the standalone Apps Script project bound/connected to your private FINORA Google Sheet ([Deployment Guide](docs/deployment.md)).
2. Copy `src/mobile-app/code.gs`, `MobileDataService.gs`, `AIAdvisor.gs`, and `Index.html` into the Mobile Web App Apps Script project (and keep `TransactionEngine.gs` in the ingestion script project).
3. Run `runAllPfisVerificationTests()` inside Apps Script ([VerificationSuite.gs](tests/mobile-app/VerificationSuite.gs)) before creating a new Web App deployment.
4. *(Optional)* Set `GEMINI_API_KEY` in Script Properties and enable `PFIS_AI_ENABLED`. `PFIS_HIDE_INCOME` blocks external AI; `PFIS_MASK_DEFAULT` is display masking. Deploy matching source files together and follow the [release acceptance checklist](docs/operations/release-acceptance.md).

---

## Release Status & Roadmap

| Phase | Source status | Remaining acceptance |
|---|---|---|
| 0 — Reliable ingestion | Feature-frozen; synthetic ingestion CI passed | Private workbook and Shortcut smoke tests |
| 1 — Web app modernization | Security, cache, write safeguards and loading improvements committed | Real Sheets behavior, latency, accounting parity and cross-project write safety |
| 2 — Intelligent minimalism | Adaptive UI source frozen | Actual phone/laptop rendering, interaction and accessibility |
| 3A–D — Evidence, investigation, prediction and decisions | Read-only core implemented and regression tested | Live provider/ledger validation; advanced historical and portfolio grounding |
| 3E — Controlled actions | Read-only guidance available; AI-generated writes restricted | Atomicity/idempotency and human-approved write contract |
| 4 — Production excellence | Maintenance mode; targeted hardening and acceptance | Measured integrity, performance, diagnostics, resilience and maintainability |
| 5 — Financial companion evolution | Future direction only; not scheduled | Demonstrated user need, consent, evidence and write-safety prerequisites |

### Phase 4 — keep FINORA dependable

Validate accounting and security, measure performance, diagnose real failures, evaluate intelligence accuracy, and improve recovery and maintainability when actual usage exposes a need. No speculative refactors or visual redesign.

### Phase 5 — evolve only when it earns its place

Proactive insights, consent-based financial working memory, bounded multi-step investigation, prepared human-approved actions and personal financial learning are potential extensions, not promised capabilities. Do not enable autonomous writes or payments. No new phase begins merely because a roadmap exists.

**The development project is feature-frozen. FINORA is meant to be lived with, not endlessly rebuilt.** Fix reproducible correctness, privacy, security, performance or usability issues; add capabilities only when a concrete need warrants the cost. Keep v1.0.0 compatibility. Production rollout still requires the owner to complete the [release acceptance gates](docs/operations/release-acceptance.md). See [Living TODO](TODO.md) and [Changelog](CHANGELOG.md).

---

## Privacy and Repository Boundaries

- Your live Google Sheets workbook stays completely private and must never be committed to Git.
- Never commit bank exports, `.xlsx`/`.csv` files, `.clasp.json`, Script Properties, deployment URLs, or API tokens. [.gitignore](.gitignore) is a guardrail, not a secret scanner.
- Public compatibility contract preserves **v1.0.0** backend API names and `PFIS` action prefixes ([CHANGELOG.md](CHANGELOG.md), [Security & Privacy](docs/security-and-privacy.md)).

---

<p align="center">
  <strong>FINORA v1.0.0 · See Beyond Your Money.</strong><br>
  <sub>Capture the facts. Understand the story. Choose what comes next.</sub>
</p>
