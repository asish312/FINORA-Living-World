# FINORA

**See Beyond Your Money.**

This world belongs to YUTORI. Use the orbit button in the top bar to switch between the Sun (YUTORI), Earth (Growing Together) and Saturn (FINORA). Change destinations under **Settings → World links**. [Set up links and account restrictions](https://github.com/asish312/YUTORI/blob/main/docs/WORLDS.md).

## Ecosystem map & status (2026-12-21)

| Repo | Role | Status Today |
|---|---|---|
| **[FINORA](https://github.com/asish312/FINORA-Living-World)** | **FUEL** — ledger, budgets, transactions, integrity (`v1.0.0`) | **Frozen behind Gate 0** · Source finalized; staging acceptance open (no runtime edits) |
| **[YUTORI](https://github.com/asish312/YUTORI)** | **HOW** — daily evidence, `First Light` Today, shared `universe/` Galaxy Hub & `tokens.css` | **Active (`main`)** · Links here via Galaxy Hub & `?intent=review` |
| **[GrowingTogether](https://github.com/asish312/GrowingTogether)** | **WHY** — family care, `Life Threads`, `How we grow`, `Ask Lumi` | **Active (`main`)** · Child accounts never receive FINORA links or signals |

**Next steps:** complete [Gate 0 release acceptance](docs/operations/release-acceptance.md) before enabling the redacted owner-only `worldPulse_('finora')` emitter or syncing `YUTORI/universe/tokens.css`.

A salary arrives. A bill clears. Savings grow. Life happens in between.

FINORA connects everyday financial activity to the life you want to build: **Security, Growth, Living and Giving.** It turns bank SMS and email alerts into an evidence-backed ledger, with clear accounting for spending, transfers, debt and investments.

[![Four dimensions, one connected life](docs/assets/images/finora-story.svg)](https://asish312.github.io/FINORA-Living-World/)

[**Explore the live demo**](https://asish312.github.io/FINORA-Living-World/) · [Set up FINORA](docs/deployment.md) · [Roadmap](TODO.md)

## Your financial world

| Workspace | What it reveals |
|---|---|
| Overview | Financial position, readiness and Money Flow Journey (Sankey) |
| Insights | Spending patterns, daily calendar and financial trends |
| Transactions | Search, evidence, review and classification |
| Accounts | Balances, debt, investments and net worth |
| Plan | Financial Weather, commitments and what-if scenarios |
| Data Health | Reconciliation, exceptions and trust |
| Guide | Financial decisions aligned with life priorities |

**Find or ask FINORA** connects the workspaces. Search and calculations are deterministic; optional Gemini intelligence helps interpret risks, trade-offs and evidence. The responsive interface supports privacy masking, optional motion and keyboard navigation.

## How transaction ingestion works

**Capture once. Enrich when necessary. Verify independently.**

```mermaid
flowchart TD
    A[Bank SMS or email] --> B[iPhone Shortcut: extract facts]
    B --> C[Transaction Engine: validate, apply rules and reconcile]
    C --> D[Transaction Log + Source Log]
    C --> E{Backend nextAction}
    E -->|CLASSIFY_CATEGORY| F[Classify category]
    E -->|ASK_PURPOSE| G[Ask user for purpose]
    F -->|Validated update| E
    G -->|Validated update| E
    E -->|REVIEW or receipt| H[Finish or review]
    D -.-> I[Optional daily Gemini verification]
    I --> J[Email verification and correction proposals]
```

- **Category:** Rules first; the Shortcut classifies unresolved categories using the active category list.
- **Purpose:** Ask for missing expense context when requested by the backend, even for recognized merchants without trusted Purpose. Locked-device deferral and integrity conflicts may postpone questions.
- **Duplicates:** Replay and supported matches reuse the existing transaction. Ambiguous date-only same-channel alerts remain review candidates.
- **Verification:** The optional daily Gemini Task checks Gmail evidence and proposes corrections. `Verified by Gemini` tracks email verification, not Category or Purpose completeness. The Transaction Engine itself does not call Gemini.
- **Data Health (real conflicts only):** Data Health surfaces only unresolved conflicts, duplicate candidates, and open `AI Action Queue` proposals (including `INSERT_TXN` with duplicate guards, cross-deduplication of queued `ARCHIVE_DUPLICATE` rows against `Unmapped`, and bulk `Apply Safe` / `Clean Obsolete` / `Dismiss` / approve actions). Rejected and archived records stay passively in **Audit Logs** (searchable on demand or when a cash reconciliation gap appears) rather than requiring manual daily review.

[Ingestion contract](docs/operations/ingestion-workflow.md) · [Shortcut setup](docs/integrations/ios-shortcut-setup.md) · [Daily verification prompt](prompts/gemini/daily-transaction-verifier.md)

## Get started

FINORA uses Google Sheets, two Google Apps Script projects and optional iOS Shortcuts capture. The public demo is read-only and uses fictional data; it requires no private workbook or Gemini key.

- [Deployment](docs/deployment.md) and [workbook reference](files/README.md)
- [Architecture](docs/architecture.md), [accounting](docs/finance/accounting-model.md) and [security](docs/security-and-privacy.md)
- [Experience and keyboard guide](docs/intelligent-simplicity.md)
- [Release acceptance](docs/operations/release-acceptance.md) · [Changelog](CHANGELOG.md) · [Automated checks](https://github.com/asish312/FINORA-Living-World/actions)

To run the fictional demo locally:

~~~sh
node scripts/build-demo.cjs
python -m http.server 8000 --directory dist/finora-demo
~~~

Open http://localhost:8000. See [demo documentation](docs/public-demo.md).

Release contract: **v1.0.0**. Source checks and the public demo do not establish live deployment acceptance. Never commit private financial data or credentials.

## License

[GNU GPL-3.0-only](LICENSE). Earlier MIT-licensed releases retain their original permissions; see [previous license notice](LICENSES/previous-MIT.txt). Third-party components retain their own terms.
