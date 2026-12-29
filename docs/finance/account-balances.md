# Account Balances and Reconciliation

FINORA reports ledger-derived positions from a verified opening baseline plus signed activity since an explicit anchor date.

| Field | Purpose |
|---|---|
| Account Code | Canonical key used by the transaction ledger |
| Baseline Balance | Externally verified opening amount |
| Anchor Date | Date the baseline was verified |
| Net Ledger Activity | Signed eligible transactions since the anchor |
| Ledger-derived Balance | Baseline plus net activity |
| External Balance | Independently observed bank/wallet balance |
| Reconciliation Difference | External balance less ledger-derived balance |

Rules:
- Never invent or tune a baseline to force a dashboard number to match.
- Never hide an unexplained balancing adjustment inside a formula.
- Investigate missing transactions, duplicate records, wrong account mappings and timing differences against source evidence.
- Keep documented adjustments separate from raw ledger activity until resolved.
- A negative ledger-derived position is not automatically a verified negative bank balance.
- Do not sum repeated summary rows or parallel LIVE representations.
- Verify formulas in the live Google Sheet; XLSX exports may contain cached values or unsupported formula wrappers.

The engine's account-resolution Config area is separate from the spreadsheet's baseline/live-balance reporting matrix. Keep these contracts independent.
