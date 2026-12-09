# Financial Accounting Model

FINORA separates purchases, cash movement, credit-card settlements, investments and account positions. The goal is to prevent double-counting and avoid presenting unlike measures as interchangeable.

## Transaction facts

The canonical transaction ledger is the fact source. Debits/outflows are negative; credits/inflows are positive. Use validated transaction type, category, account and internal-transfer metadata. Do not infer accounting treatment from merchant text alone.

## Core measures

| Measure | Meaning |
|---|---|
| Actual Income | Eligible positive cash inflows in the selected period |
| Net Consumption | Eligible operating purchase/consumption outflows |
| Investments | Eligible investment contributions |
| Card Settlements | Payments against card liabilities, reported separately |
| Net Cash Flow | Actual Income less Net Consumption less Investments |
| Other Genuine Outflows | Separately defined outflows outside the current operating KPI |
| Budget Income | Income assigned to a budget period, not necessarily received in that calendar month |

The current formula contract is:

```
Net Cash Flow = Actual Income - Net Consumption - Investments
```

Card settlements are excluded from this formula when the underlying card purchases are already counted in consumption. Do not silently change the KPI by adding or subtracting other outflows; document the scope first.

## Event treatment

| Event | Accounting treatment |
|---|---|
| Credit-card purchase | Consumption at purchase time, under the purchase category |
| Credit-card bill payment | Liability settlement, not a second purchase |
| Investment/SIP | Investment allocation, separate from ordinary consumption |
| Transfer between owned accounts | Neither income nor consumption |
| Refund/cashback | Separate inflow treatment; do not silently net unrelated purchases |
| Loan/debt service | Separate measure unless the KPI explicitly includes it |
| Planned savings sweep | Intention only, not actual savings |
| Verified savings sweep | Transfer supported by matching debit and credit ledger legs |

## Budget periods

Income Month records when income actually arrived. Budget Month records the period to which it is allocated. A new budget period may start with zero allocated budget; this does not reset actual bank balances or rewrite history.

## Savings verification

A sweep is verified only when both source debit and destination credit reference canonical transactions, both accounts are verified as owned, amounts match and evidence shows the same transfer. FINORA plans and reconciles transfers; it does not initiate bank transfers.

## Integrity requirements

- Count each canonical Transaction ID once.
- Exclude unresolved, rejected and confirmed duplicate records from verified KPIs as defined by the workbook contract.
- Do not count both legs of an internal transfer as consumption.
- Keep cash inflow separate from budget allocation.
- Keep ledger-derived positions distinct from independently verified available balances.
- Document every KPI's formula, scope and exclusions.
