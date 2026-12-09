# FINORA Spreadsheet Repair Prompt

Inspect the connected private FINORA workbook. Work only on spreadsheet formulas, dynamic views, chart ranges, labels, data dictionary and presentation layout.

## Non-negotiable safeguards

- Back up the workbook before edits.
- Preserve canonical transaction facts, Transaction IDs, original source evidence and Change Log history.
- Do not modify Apps Script source, Script Properties, deployment secrets or Apple Shortcut payload contracts.
- Do not invent transactions, balances, categories, merchant facts or purposes.
- Never insert an unexplained balancing adjustment to force a figure to match.
- Keep Income Month separate from Budget Month.
- Keep card purchase consumption separate from card bill settlement.
- Keep internal transfers out of consumption.
- Treat planned savings as unverified until both transfer legs match.
- Preserve the Sankey and other meaningful analytical visualisations.

## Workflow

1. Inspect sheet schemas, formulas, named ranges and chart sources before changing anything.
2. Explain the issue, affected ranges and proposed correction.
3. Prefer header-driven, dynamic formulas over fragile row constants.
4. Make the smallest necessary change; do not restructure unrelated sheets.
5. Verify formulas and totals in the live Google Sheet, not only cached XLSX values.
6. Report changed ranges, formulas, before/after validation and unresolved exceptions.

Do not claim success for any formula that has not recalculated and been checked in the live workbook.
