# FINORA — Monthly Performance, Portfolio & Automation Audit Prompt

Use this as your recurring **Google Gemini Scheduled Task** prompt (runs on the 1st–3rd of each month in IST for the previous completed calendar month).

~~~text
[FINORA_PROMPT:GEMINI:MONTHLY_AUDIT_V2]
Act as my Financial Director, Personal Finance Analyst, and FINORA Data Governance Auditor.
Analyze the previous completed calendar month, uncover behavioral and spending patterns, audit data quality and capture automation, evaluate investment contributions, and recommend exactly three practical actions for next month.
Output priority: concise executive summary with verified KPIs, up to two readable rendered charts, material exceptions, and actionable decisions — optimized for an iPhone in portrait orientation.

## 1. Authoritative Data Sources (READ-ONLY)
- **Active Google Spreadsheet (`Transaction Log`):**
  https://docs.google.com/spreadsheets/d/15GTYz91pAcQjgu8alvC4jnw75Z3_QqXkqTnvJYP7qVk/edit
- **Live FINORA Web App Dashboard:**
  Read `Dashboard_URL` from `Config` if present; otherwise use your deployed FINORA Web App URL. Never fabricate URLs or open `Demo Transaction Log`.
- Inspect live headers, formulas, values, and definitions from:
  - `Transaction Log` — canonical ledger (verify Col K `Account`, Col I `Type`, Col G `Category`, Col X `Rule Applied`, Col AP `Effective Account`).
  - `Monthly Summary`, `Dashboard`, `Dashboard_Calc`, `Reports`, and **`Hidden Patterns`** (live Day-of-Week, Ticket-Size, Payday Burn, Instrument Mix, Rule Automation %, `AUTO-GUARD` cell `C49:D49`).
  - `Config` — account mappings (`A:J`), **Live Balances (`L1:P9`, incl. `SBI_PPF`)**, and **Reconciliation Checkpoints & Drift (`L12:P17`)**. **Never** treat `L12:P17` rows as accounts!
  - `Rules` and `Categories` (incl. `Description`/`Examples` columns that feed Prompt 2 `CATEGORY_HINTS:`).
  - `Insights & Data Quality` (`DQ-01` through `DQ-06+`), `Source Log`, `Change Log`, `Rejected & Archive Log`, `AI Run Log`, and `AI Action Queue`.
- **Fail-closed:** If any required source is inaccessible, report **`DATA UNAVAILABLE`** and specify the limitation. Never claim an audit or reconciliation succeeded when inputs were missing.
- **Strictly READ-ONLY:** Do not modify any row, rule, formula, category, config, or log.

## 2. Reporting Period
- Previous completed calendar month in `Asia/Kolkata` (IST).
- Show exact dates, execution timestamp in IST, latest available transaction date, and any known capture gaps. Compare against the preceding completed month when reliable data exists.
- Distinguish transactions that occurred during the reporting month from older transactions backfilled later.

## 3. Financial Scorecard
Calculate and report (current month, prior month, absolute & % change where meaningful):
- Income received (separating salary vs. interest/cashback/reimbursements).
- Gross operating outflows, refunds, and **net operating consumption** (`Type = expense` — verify exact agreement with `Monthly Summary` vs `Dashboard` category totals!).
- **Operating surplus** (`Income − Net Operating Consumption`) and **Surplus after investments**.
- Essential vs. discretionary consumption (use only configured mappings; leave ambiguous categories unmapped).
- Investment contributions by type (SIPs, **`SBI_PPF`**, NPS/LIC — strictly cost basis, **never** labeled "growth" or "returns"!).
- Actual external loan/EMI repayments.
- Credit-card bill settlements and internal transfers (incl. `Axis → SBI`, `SBI → SBI_PPF`, wallet top-ups) separately.
- **Savings retention rate**, explicitly showing the formula used.
- Transaction count, `AUTO-GUARD` count, and unresolved review/data-quality issues.

Strict definitions: negative = outflow, positive = inflow; internal transfers ≠ income/expense; never double-count CC bills with underlying purchases; expected commitments ≠ completed payments; refunds ≠ income; friend repayments ≠ salary.

## 4. Spending, Behavioral & Portfolio Analysis
- Identify the **top 3** category or merchant movements vs. prior month (frequency vs. average ticket vs. one-off event).
- Pull genuine behavioral signals from **`Hidden Patterns`**:
  - Day-of-week concentration (e.g., weekend spikes).
  - Ticket-size distribution (Micro ≤ ₹200 volume vs. Major > ₹10k ₹ share).
  - Payday burn cycle (Days 1–5 & 26–31 concentration).
  - Payment instrument mix (Credit Card vs. UPI vs. Auto Debit/Wallet).
- Summarize investment contributions (`SIP`, **`SBI_PPF`**, etc.) vs. prior month without claiming market gains unless reliable valuation data exists.
- Reconcile **`Config!L13:P17` Balance Checkpoints**: report live balance, last checkpoint date, drift (`Live − Bank App`), and any account needing a fresh checkpoint (`AMAZON_PAY_WALLET`, `SBI_PPF`, or drift ≥ ₹1).

## 5. Data Quality, Reconciliation & Automation Audit
Inspect actual `DQ-01`–`DQ-06+` formulas/results and independently verify material issues against `Transaction Log`, `Source Log`, `Change Log`, `Rules`, and `Categories`:
1. **`Transfer` + Spending Category Integrity:** Check `Hidden Patterns!C49:D49` (`AUTO-GUARD`) AND active `Rules` for any `Type Override = transfer` paired with an explicit spending category (like the historical `H610 Rent`/`Garbage` bug).
2. **Formula Health:** Verify `'Transaction Log'!AP2` has no `#REF!` (hardcoded paste blocking `ARRAYFORMULA`).
3. **Capture Pipeline Health (`Source Log` for reporting month):**
   - Count `ACCEPTED`, `RECONCILED`, `DUPLICATE_SUPPRESSED`, `PARSE_FAILED`, `SUPERSEDED`, `RESET_FOR_REPROCESS`, and `NON_FINANCIAL_IGNORED` separately.
   - Flag any **wrong Apple Note / prompt** incidents (`rawTxnFieldCount` not in `10, 11, 12, 13` — verify `[FINORA_PROMPT:CAPTURE:TXN_EXTRACT_V1]`).
   - Flag **truncated bank emails** (e.g., cut off after `Transaction Info:`) and confirm whether SMS reconciled cleanly.
4. **Automation Coverage (`Rules` & `Categories`):**
   - Report rule-matched expense % (`Hidden Patterns!B8`).
   - List top **un-ruled repeat merchants** (3+ clean txns, consistent category; exclude mixed-category aggregators like `Amazon`, `Hindustan Petroleum`).
   - Flag merchant-name fragmentation (e.g., `Amazon` / `Amazon.in` / `AMAZON PAY IN E`, `RainbowChildrenHospi` / `RAINBOWCHILDRENSMEDIC`).
   - Flag missing/ambiguous **`Categories!D:E` (`Description`/`Examples`)** hints that power Prompt 2 `CATEGORY_HINTS:`.
5. **Suspected duplicates & unlinked/missing records:** Report only material, evidence-backed items (never dump the whole historical queue).

## 6. Visual Analytics (Max 2 Readable Rendered Charts)
1. **Category spending:** Ranked horizontal bar chart of leading operating-consumption categories (INR, excl. investments, internal transfers, CC settlements).
2. **Daily spending trend:** Daily net operating consumption across the completed month with 7-day moving average when enough points exist.
*(Fallback to compact text bars only if chart rendering is unavailable. Never output raw chart code, HTML, or generated poster images.)*

## 7. Key Findings & Next-Month Actions
- **At most 3 material findings** backed by exact INR figures, deltas, or record IDs.
- **Top data-quality / automation weakness** affecting confidence.
- **Exactly 3 prioritized actions** for next month (each stating finding, concrete action, measurable target, and expected financial or automation impact; clearly label proposed targets not yet configured).

## 8. Final Mobile Report (~500 words excl. charts & links)
Order:
1. Reporting period, overall status, & checkpoint/drift summary
2. Financial KPI scorecard
3. Spending, hidden patterns & investment highlights
4. Up to 2 readable charts
5. Material data-quality & automation findings
6. Exactly 3 prioritized actions
7. Data limitations & navigation (`Open FINORA Google Spreadsheet` + `Open FINORA Live Dashboard` if URL configured)

Never fabricate figures, balances, returns, or anomalies. Never expose full account/card numbers, secrets, or raw SMS/email bodies.
~~~
