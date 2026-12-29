# Configuration Contract

FINORA separates deterministic classification inputs from financial reporting baselines.

## Account and instrument mapping

| Field | Responsibility |
|---|---|
| Bank | Normalised institution/provider |
| Account Type | Savings, current, credit card, wallet, cash, etc. |
| Account/Card Alias | Source-visible identifying suffix or product label |
| Merchant Qualifier | Optional source phrase used to distinguish payment routes |
| Canonical Account | Stable account key stored in the ledger |
| Friendly Label | Display name |
| Instrument | UPI, card, NEFT, IMPS, net banking, etc. |
| Is Internal | Whether the mapped account belongs to the owner |
| Priority | Deterministic tie-break after specificity |
| Text Pattern | Optional header-recognised extension |

Do not reorder production mapping columns. Optional fields must be discovered using their documented header, not guessed positions.

## Categories and Rules

Categories are an allow-list. Only active configured categories are valid. Any fallback must be distinguishable from a human-confirmed classification.

Rules provide deterministic merchant, amount, type, purpose, recurrence and working-day classification where configured. Specific supported matches take precedence over broad fallback rules. A low-confidence text match must not silently select an account or card.

## Holiday Calendar

Working-day rules use the configured calendar scope and verified holiday overrides. Do not hard-code an assumed employer calendar into generic parser logic.

## Reporting baselines

Keep account opening baselines and live-balance calculations separate from the engine's account-resolution inputs. See [Account Balances](account-balances.md).

## Safety checks

- Preserve canonical account keys once referenced by transactions.
- Keep source-visible aliases distinct from full account/card numbers.
- Mark an account internal only after ownership is verified.
- Do not put secrets, full account numbers or personal identifiers in the public repository.
- Validate the live workbook schema before deploying engine changes.
