# FINORA Business Rules

This document is the product's business-rule contract. Code changes, spreadsheet formulas, mobile analytics and AI prompts must agree with these rules.

## 1. Evidence is the source of truth

- Preserve the full original bank SMS/email and source metadata in the private workbook.
- Keep transaction time, notification receipt time and capture time distinct.
- Never invent a merchant, reference, transaction type, amount, account or purpose.
- Retain parse failures as source-only cases when no valid canonical transaction can be formed.

## 2. One real event, one canonical transaction

- The same bank event may generate SMS, email and issuer-side notifications.
- Multiple notifications can support one canonical transaction.
- Exact source replays must be idempotent.
- A candidate match is not a final duplicate decision.
- Amount plus date alone is never sufficient to merge transactions.
- For date-only or imprecise-time cases, require agreement on signed amount, IST calendar day, bank, account identity and normalised beneficiary/merchant; supplied references must not contradict.
- Multiple plausible candidates or contradictory evidence remain in review.
- Confirmed duplicates require an explicit surviving Transaction ID and human reason. Preserve and link supporting source evidence.

## 3. Timestamp precision

Use the event date from the alert. A date without a reliable clock stays in DATE_ONLY precision. Keep receipt and capture times as source metadata. Never invent midnight or a calendar day. Keep an undated event in Source Log for correction. Older inputs explicitly labelled with a fallback clock remain imprecise and excluded from exact-time matching.

## 4. Twelve-field capture contract

New Shortcut output uses exactly this order:

`datetime|signed_amount|bank|account_type|account_alias|instrument|type|merchant_name|counterparty|ref_no|balance_after|datetime_basis`

Debits are negative and credits are positive. Optional values use the defined NA representation; fields must never shift position. The backend temporarily accepts legacy ten-field input during migration, but new clients must send twelve fields.

## 5. Deterministic classification

- Resolve bank, account/card, instrument, category, type and configured purpose using Rules, Config and Categories.
- Specific supported matches take precedence over broad fallback rules.
- Only active configured categories are valid.
- A fallback category must be distinguishable from a human-confirmed classification.
- Missing optional Purpose is not automatically a financial-integrity error.
- A product alias helps identify the account. Config provides the canonical account key.
- Ask once for missing expense context or ambiguous outgoing UPI. Explicit transfer language overrides the classifier. A vague answer or an abstention alone cannot decide intent. Keep unresolved payments available for follow-up.
- Never infer account ownership from a merchant phrase.

## 6. Financial event types

Keep expense, income, card_payment, investment, transfer and refund distinct. Unresolved items must remain unresolved rather than silently defaulting to expense.

## 7. Credit-card accounting

- A card purchase is consumption at purchase time and belongs to its purchase category.
- A card-bill payment is a liability settlement, not a second purchase.
- Report card settlements separately when useful.
- Do not subtract card settlements again from a net cash-flow KPI when the underlying card purchases are already included in consumption.

## 8. Internal transfers

A transfer between two accounts owned by the same person is neither income nor consumption. Ownership of both sides must be established. Do not infer an internal transfer solely from bank-alert wording.

## 9. Budget-period separation

- Income Month is when income actually arrived.
- Budget Month is the period to which income or a transaction is allocated.
- A new budget period may start with zero opening budget allocation.
- Zero-based budget allocation does not reset real bank balances or modify the historical ledger.

## 10. Salary and working-day rules

Salary rules may use last-working-day logic only when the applicable rule is configured with the correct calendar scope. Holiday Calendar overrides and configured working-day semantics are authoritative. Do not hard-code an assumed employer calendar into generic parser logic.

## 11. Savings sweeps

A planned sweep is not actual savings. A sweep is verified only when:
- both source debit and destination credit reference canonical transaction IDs;
- both accounts are verified as owned;
- amounts match; and
- evidence supports that both legs describe the same transfer.

FINORA plans and reconciles; it does not initiate bank transfers.

## 12. Review and audit

- Review is for a real unresolved decision or failed invariant, not every blank optional field.
- A duplicate candidate must not be archived before human confirmation.
- Rejected and archived rows retain history and linked sources.
- Supported updates record what changed, when and why.
- Never silently delete, overwrite or fabricate financial history.

## 13. AI governance

- The transaction engine remains deterministic and does not call Gemini.
- AI may explain charts, create summaries or propose factual enrichment.
- AI suggestions are not financial facts.
- The user supplies payment purpose. The capture client may suggest one spending label for that answer. The engine validates the active label and applies deterministic rules. Separate workbook proposals require human review.
- Approved changes pass through the normal validation and audit pipeline.
- AI must never silently change amount, date, merchant, transaction ID, source evidence or account.
