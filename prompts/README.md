# FINORA Prompt Library

Prompts are grouped by the job they perform. Use them only for the named workflow. The deterministic transaction engine remains authoritative for financial facts.

| Prompt | Used by | Run it when |
|---|---|---|
| [iOS transaction capture](capture/ios-transaction-capture.md) | AI/Text actions inside Apple Shortcuts | Extract a completed event, then classify a purpose only when FINORA supplies a nonempty prompt |
| [Card-payment rules](classification/card-payment-rules.md) | Gemini with the private workbook | Reviewing or configuring deterministic card-settlement rules |
| [Daily transaction verifier](gemini/daily-transaction-verifier.md) | Scheduled Gemini workflow with authorised Gmail/Sheets access | Checking source-to-ledger coverage and reporting exceptions |
| [Spreadsheet repair](gemini/spreadsheet-repair.md) | Gemini with the private workbook | Inspecting formulas, views, labels and dashboard logic |
| [Help-sheet setup](gemini/help-sheet-setup.md) | Gemini with the private workbook | Creating an operator-help sheet |
| [Legacy duplicate mapping](operations/legacy-duplicate-mapping.md) | Gemini with the private workbook | Preparing explicit survivor mappings for a preview-first migration |

Related guides:
- [Getting Started](../docs/getting-started.md)
- [Business Rules](../docs/business-rules.md)
- [Gemini Workbook Guide](../docs/operations/gemini-workbook-guide.md)
- [Ledger Maintenance](../docs/operations/ledger-maintenance.md)

Never paste workbook exports, complete bank messages, full account/card numbers, Script Properties or secrets into a public repository or unapproved AI workflow.
