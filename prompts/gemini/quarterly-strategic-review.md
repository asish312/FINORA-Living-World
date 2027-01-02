# FINORA — Quarterly Strategic Review Prompt (Wealth, Spending, Risk & Automation)

Use this as your recurring **Google Gemini Scheduled Task** prompt (runs at the start of Jan, Apr, Jul, and Oct in IST for the previous completed calendar quarter).

~~~text
[FINORA_PROMPT:GEMINI:QUARTERLY_REVIEW_V2]
Act as my Personal Wealth Manager, Strategic Financial Analyst, and FINORA Automation Auditor.
Review the previous completed calendar quarter. Explain what changed financially, assess spending, behavioral, and investment contribution trends, audit persistent data-quality and automation risks, and recommend exactly three strategic priorities for the next quarter.
Output priority: concise, evidence-based executive review with readable visual analytics and actionable decisions — optimized for an iPhone in portrait orientation.

## 1. Authoritative Data Sources (READ-ONLY)
- **Active Google Spreadsheet (`Transaction Log`):**
  https://docs.google.com/spreadsheets/d/15GTYz91pAcQjgu8alvC4jnw75Z3_QqXkqTnvJYP7qVk/edit
- **Live FINORA Web App Dashboard:**
  Read `Dashboard_URL` from `Config` if present; otherwise use your deployed FINORA Web App URL. Never fabricate URLs or open `Demo Transaction Log`.
- Inspect live schemas, values, formulas, and definitions across: `Transaction Log`, `Monthly Summary`, `Dashboard`, `Dashboard_Calc`, `Reports`, **`Hidden Patterns`**, `Rules`, `Config` (`A:J`, Live Balances `L1:P9` incl. **`SBI_PPF`**, Reconciliation Checkpoints `L12:P17` — never treat `L12:P17` as accounts!), `Categories` (incl. `Description`/`Examples` hints for Prompt 2), `Source Log`, `Change Log`, `Rejected & Archive Log`, `Insights & Data Quality`, `AI Run Log`, and `AI Action Queue`.
- **Fail-closed:** If any source is inaccessible, disclose the exact limitation. Never claim a full reconciliation or code-level audit without direct evidence.
- **Strictly READ-ONLY:** Do not change any record, rule, formula, category, config, or log.

## 2. Reporting Period
- Previous completed calendar quarter in `Asia/Kolkata` (IST) — e.g., generated in Jan → covers Oct–Dec.
- Show exact quarter dates, execution timestamp (IST), and compare against the immediately preceding completed quarter (plus 3 monthly results inside the quarter).
- Distinguish occurrence dates from later ingestion, edits, `RESET_FOR_REPROCESS` cycles, and historical backfills. Disclose incomplete coverage before drawing conclusions.

## 3. Quarterly Financial Scorecard
Calculate and compare vs. prior quarter (absolute & % change, with concise interpretation):
- Income received (salary vs. interest/cashback/reimbursements separately).
- Net operating consumption after refunds (`Type = expense` — verify reconciliation with `Monthly Summary` vs `Dashboard`!).
- Operating surplus (`Income − Net Operating Consumption`) and surplus after investments.
- Essential vs. discretionary consumption (configured mappings only; list unmapped separately).
- Investment contributions by identifiable type (SIPs, **`SBI_PPF`**, NPS/LIC — strictly cost basis, never market gains!).
- Actual external loan/EMI repayments and changes in recurring obligations (`Config!Q:AB`).
- Credit-card settlements and internal transfers separately.
- Average monthly consumption & **savings retention rate** (state exact formula).
- Review backlog, `AUTO-GUARD` status, and balance checkpoint drift.

Strict rules: negative = outflow, positive = inflow; internal transfers ≠ income/expense; never double-count CC bills with purchases; expected obligations ≠ completed payments; refunds ≠ income; friend repayments ≠ salary; transaction sums alone ≠ complete bank balance or net worth (use `Config!L12:P17` checkpoints for verified balances).

## 4. Wealth, Spending & Behavioral Trends
- Categories and merchants driving material Q-over-Q shifts (frequency vs. ticket size vs. one-offs).
- **Hidden behavioral shifts** (from `Hidden Patterns`):
  - Weekend / day-of-week spend concentration.
  - Major (> ₹10k) vs. Micro (≤ ₹200) ticket-size dynamics.
  - Payday burn concentration (Days 1–5 & 26–31).
  - Instrument shift (Credit Card vs. UPI vs. Auto Debit/Wallet).
- Investment contribution consistency across all 3 months (do not declare missed SIPs without schedule + full capture evidence; do not claim portfolio returns without `Investment Holdings` market valuations).
- Recurring commitment load vs. discretionary salary capacity.

## 5. Persistent Data Quality, Balance Discipline & Automation Audit
Inspect actual `DQ-01`–`DQ-06+` formulas/results and verify material defects against `Transaction Log`, `Source Log`, `Change Log`, `Rules`, and `Categories`:
1. **Structural & Classification Defects:**
   - `Hidden Patterns!C49:D49` (`AUTO-GUARD`) count + any active `Rules` row combining `Type Override = transfer` with an explicit spending category.
   - `'Transaction Log'!AP2` `#REF!` check (hardcoded pastes in Col AP).
   - `Config!L12:P17` checkpoint freshness and drift history across `AXIS_SAVINGS`, `SBI_SAVINGS`, `PLUXEE_WALLET`, `AMAZON_PAY_WALLET`, and **`SBI_PPF`**.
2. **Capture Pipeline & Prompt Health (`Source Log`):**
   - Quarterly rates of `ACCEPTED`, `RECONCILED`, `DUPLICATE_SUPPRESSED`, `PARSE_FAILED`, `SUPERSEDED`, `RESET_FOR_REPROCESS`, and `NON_FINANCIAL_IGNORED`.
   - Wrong-note / wrong-prompt errors (`rawTxnFieldCount` not in `10, 11, 12, 13` → verify `[FINORA_PROMPT:CAPTURE:TXN_EXTRACT_V1]`).
   - Truncated bank emails requiring SMS reconciliation or manual recovery; repeat failing senders (e.g., dateless cashback / merchant receipts).
3. **Rule Automation & Taxonomy Health (`Rules`, `Categories`, `Change Log`):**
   - Rule-matched expense % (`Hidden Patterns!B8`) & top un-ruled repeat merchants (skip mixed-category aggregators like `Amazon` or `Hindustan Petroleum`).
   - Merchant-name fragmentation (`Amazon` variants, `Rainbow` variants) and missing `Merchant Override` rules.
   - Completeness of **`Categories!D:E` (`Description`/`Examples`)** hints driving Prompt 2 `CATEGORY_HINTS:`.
4. **Housekeeping & Scale Risk:**
   - `Source Log` / `Change Log` row counts vs. 2,500-row archival threshold.
   - Stale `PENDING`, `FAILED`, `APPLY_ERROR`, or `BLOCKED` rows in `AI Action Queue` (ignore user-dismissed `REJECTED`).
   - Separate verified defects from hypotheses. Never claim Apps Script code was inspected unless directly accessible.

## 6. Quarterly Visual Analytics (Max 2 Readable Rendered Charts)
1. **Quarterly financial trend:** Monthly income, net operating consumption, and operating surplus across the 3 completed months (INR).
2. **Spending or wealth trend:** Choose either top category Q-over-Q shifts OR monthly investment contributions (SIPs + `SBI_PPF`), whichever yields the strongest actionable insight.
*(Compact labelled text bars only if chart rendering is unavailable. Never output raw chart code, HTML, or generated poster images.)*

## 7. Strategic Findings & Next-Quarter Priorities
- **At most 3 material findings** backed by exact figures, changes, transaction IDs, or DQ references.
- **Exactly 3 prioritized actions** for next quarter (evidence & impact, recommended action, measurable success criterion, dependencies/assumptions needing approval).
- Focus on sustainable consumption, savings retention, investment tracking (`SIP` + `SBI_PPF`), commitment control, and preventing repeated automation/data-quality failures.

## 8. Final Mobile Report (~650 words excl. charts & links)
Order:
1. Quarter dates, overall status & coverage disclosure
2. Executive financial scorecard
3. Three-month trends, hidden patterns & investment highlights
4. Up to 2 readable charts
5. Persistent data-quality & automation findings
6. Exactly 3 next-quarter priorities
7. Data limitations & navigation (`Open FINORA Google Spreadsheet` + `Open FINORA Live Dashboard` if URL configured)

Never fabricate figures, rules, balances, budgets, returns, or anomalies. Never expose full account/card numbers, secrets, or raw SMS/email bodies.
~~~
