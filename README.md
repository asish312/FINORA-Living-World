# FINORA

<p align="left">
  <strong>See Beyond Your Money.</strong><br>
  <sub>Not just where every rupee went — what it protects, grows, unlocks, and makes possible.</sub>
</p>

<p align="center">
  <img src="docs/assets/images/finora-story.svg" alt="FINORA connects everyday money moments to Security, Growth, Living and Giving, and the life outcomes those dimensions support." width="100%">
</p>

<p align="center">
  <a href="#act-i-the-story-inside-your-ledger">Story</a> ·
  <a href="#see-finora-in-action">Live App Tour</a> ·
  <a href="#four-dimensions-one-connected-life">Philosophy</a> ·
  <a href="#architecture-and-trust-boundaries">Architecture</a> ·
  <a href="#future-enhancements--roadmap">Roadmap</a> ·
  <a href="#quick-start--verification">Quick Start</a>
</p>

---

**Project resources:** [Live project TODO & handover](TODO.md) · [Demo Transaction Log — Google Sheets](https://docs.google.com/spreadsheets/d/1hqta4MgdaTUduJVlqZs2WXzzZZw6JvsYiFGTBceKO0g/edit?usp=sharing) · [Reference workbook guide](files/README.md)

## Act I: The Story Inside Your Ledger

A salary lands on the first of the month.  
Rent clears two days later. A card bill settles last month's groceries. An index SIP runs quietly in the background. You transfer money between two of your own bank accounts, pick up dinner with family, and set aside savings for an upcoming trip.

Most expense trackers flatten all of that into noisy red and green totals — counting a credit-card settlement as second spending, treating an internal transfer like income, or nagging you for buying coffee.

**FINORA reads the whole story instead:**
1. **Capture the Truth** — Bank SMS/email notifications arrive via iOS Shortcuts and are checked against `Rules`, `Config`, and `Categories`, preserving raw source evidence and audit logs.
2. **Keep the Math Honest** — Consumption, investments/SIPs, internal self-transfers, and credit-card settlements stay strictly separated so zero rupees are double-counted.
3. **See What Comes Next** — Look ahead 30/60/90 days across confirmed commitments, safe daily spend runway, financial weather dips, and 5-shock stress tests.
4. **Stay Human** — Connect your cash flow to four balanced life dimensions (**Security**, **Growth**, **Living**, **Giving**) with **Panda**, a quiet context-aware companion grounded strictly in your verified ledger.

---

## See FINORA in Action

> *All screenshots below use strictly synthetic sample figures (`Employer Payroll`, `Apex Primary Savings`, `Crest Reserve Savings`, `Apt 4B Rent`). No personal accounts, workbooks, or credentials appear anywhere in this repository.*

### 1. Executive Overview — Dark & Light Themes
Follow your month in 15 seconds: AI narrative brief (*Panda Brief*), 4 KPI sparkline cards, live **Money Flow Journey** with animated particle streams, **Financial Health** readiness ring, and an always-reachable docked **Panda** assistant.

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
Ask natural questions with clickable ledger transaction citations, switch Panda's mood preset (`Calm`, `Curious`, `Playful`, `Sleepy`), explore **Discover / Explore / Lighten Up / Teach Me** cards, or manage reviews cleanly on your phone.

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
- **Panda Companion (Option A — Executive Minimal)** — Clean bottom-right dock beside `+`, synchronized progressive skeleton loading (`15% → 100%`), chat window with guided human-like auto-typing triggers from **FINORA Guide**, and optional consent-based preferences in `PFIS_Context`.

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
  J --> L[Optional Panda / Gemini Advisor]
```

| Layer | File(s) | Responsibility |
|---|---|---|
| **Ingestion & Accounting Engine** | [TransactionEngine.gs](src/transaction-engine/TransactionEngine.gs) | Deterministic SMS/email parsing, deduplication, rules engine, card settlement pairing, and audit logging. |
| **Web App Backend & API** | [code.gs](src/mobile-app/code.gs), [MobileDataService.gs](src/mobile-app/MobileDataService.gs) | Session ticket auth, period analytics, trajectories, forecasts, stress tests, and ledger CRUD endpoints. |
| **Optional AI & Context** | [AIAdvisor.gs](src/mobile-app/AIAdvisor.gs) | Optional Gemini integration (`PFIS_AI_ENABLED` / `GEMINI_API_KEY`) grounded in verified ledger snapshots & `PFIS_Context`. |
| **Frontend Application** | [Index.html](src/mobile-app/Index.html) | Responsive dark/light web & mobile UI, ECharts visualizations, synchronized loader, and Panda companion. |
| **Verification Suites** | [companion.test.js](tests/mobile-app/companion.test.js), [VerificationSuite.gs](tests/mobile-app/VerificationSuite.gs), [PreflightTests.gs](tests/transaction-engine/PreflightTests.gs) | Automated JS syntax, backend parser, DOM/state regression checks, and Apps Script preflight suites. |

See [Architecture](docs/architecture.md), [Accounting Model](docs/finance/accounting-model.md), [Business Rules](docs/business-rules.md), and [Deployment Guide](docs/deployment.md) for deep technical details.

---

## Quick Start & Verification

**Sample workbook:** [Demo Transaction Log — Google Sheets reference](https://docs.google.com/spreadsheets/d/1hqta4MgdaTUduJVlqZs2WXzzZZw6JvsYiFGTBceKO0g/edit?usp=sharing). This owner-provided synthetic reference is for inspecting the expected sheet layout and example workflow only. It is not the production ledger, a runtime dependency, or an automated test fixture. The versioned engine schema and synthetic preflight tests remain authoritative. Make your own private copy for experiments; never point production `SPREADSHEET_ID` at the shared reference.

### 1. Clone & Run Local Automated Checks (Zero Google Sheet Required)
```bash
git clone https://github.com/asish312/finora-beyond-money.git
cd finora-beyond-money
node tests/mobile-app/companion.test.js
```
Validates Apps Script template syntax across `.gs`/`.html`, backend companion config/clamping/preference parsers, account-filtered analytics, theme contrasts, and UI regression guards.

### 2. Deploy to Google Apps Script
1. Open the standalone Apps Script project bound/connected to your private FINORA Google Sheet ([Deployment Guide](docs/deployment.md)).
2. Copy `src/mobile-app/code.gs`, `MobileDataService.gs`, `AIAdvisor.gs`, and `Index.html` into the Mobile Web App Apps Script project (and keep `TransactionEngine.gs` in the ingestion script project).
3. Run `runAllPfisVerificationTests()` inside Apps Script ([VerificationSuite.gs](tests/mobile-app/VerificationSuite.gs)) before creating a new Web App deployment.
4. *(Optional)* Set `GEMINI_API_KEY` in Script Properties to enable live narrative briefs and conversational Panda answers. Toggle privacy/AI anytime via `PFIS_HIDE_INCOME`, `PFIS_MASK_DEFAULT`, and `PFIS_AI_ENABLED`.

---

## Future Enhancements & Roadmap

Planned enhancements for post-`v1.0.0` releases:

- **FINORA Living Companion (Expanded Studio & Runtime)**:
  - **Modular Rive / Micro-Scene Pack**: Optional downloadable character animations and subtle ambient particle themes with battery/reduced-motion auto-throttling.
  - **Proactive Financial Milestones**: Gentle celebration beats synced to verified emergency-buffer milestones, debt payoff completion, and multi-month consistency streaks.
  - **Guided Voice & Interactive Walkthroughs**: Expanded step-by-step interactive tutorials inside **FINORA Guide** for reconciliation and priority planning.
- **Performance & Bundle Modularization**:
  - **Lazy Section Loading**: Compute only the active `(period, viewMode)` during `PFIS_MOBILE_GET_BOOTSTRAP` and fetch alternate view modes / deeper Insights projections on demand via `PFIS_MOBILE_GET_SECTION` for faster initial cold starts.
  - **Apps Script HTML Partials**: Split `Index.html` styles, ECharts helpers, and companion scripts into dedicated Apps Script `HtmlService` partials (`Styles.html`, `Charts.html`, `Companion.html`).

---

## Privacy and Repository Boundaries

- Your live Google Sheets workbook stays completely private and must never be committed to Git.
- Never commit bank exports, `.xlsx`/`.csv` files, `.clasp.json`, Script Properties, deployment URLs, or API tokens (enforced in [.gitignore](.gitignore)).
- Public compatibility contract preserves **v1.0.0** backend API names and `PFIS` action prefixes ([CHANGELOG.md](CHANGELOG.md), [Security & Privacy](docs/security-and-privacy.md)).

---

<p align="center">
  <strong>FINORA v1.0.0 · See Beyond Your Money.</strong><br>
  <sub>Capture the facts. Understand the story. Choose what comes next.</sub>
</p>
