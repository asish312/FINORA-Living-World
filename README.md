# FINORA

**See Beyond Your Money.**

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

**Capture once. Enrich when necessary. Verify independently.** The live ingestion path is deterministic after Shortcut extraction; no additional Gemini API call is made for each ledger insertion.

```mermaid
flowchart TD
    A[Bank SMS or email] --> B[iPhone Shortcut: extract structured facts]
    B --> C[Transaction Engine: validate and reconcile]
    C --> D[Rules, Config and Categories]
    D --> E{New event or existing evidence?}
    E -->|New valid event| F[Transaction Log: canonical record]
    E -->|Replay or supported match| G[Reuse existing Transaction ID]
    E -->|Uncertain identity| H[Review candidate]
    F --> I{Backend nextAction}
    G --> I
    H --> I
    I -->|CLASSIFY_CATEGORY| J[Shortcut classification]
    J -->|Validated update| I
    I -->|ASK_PURPOSE| K[Ask user and save answer]
    K -->|Validated update| I
    I -->|REVIEW or SHOW_RECEIPT| L[Review or receipt]
    F -.-> M[Existing optional daily Gemini Scheduled Task]
    M --> N[Email verification and evidence-backed proposals]
    N --> O[Verified by Gemini or existing AI Action Queue]
```

- **Category:** apply Rules first. An unmatched category may fall back to Miscellaneous and request classification. A known category does not mean the expense Purpose is complete.
- **Purpose:** ask for missing expense context when the backend returns `ASK_PURPOSE`, including recognized merchants unless trusted Rules or existing notes already supply it. No amount threshold. Locked-device deferral and hard integrity conflicts can postpone enrichment; reconciled/replayed evidence does not open a competing prompt.
- **Duplicates:** exact replays reuse the existing record; strong references and supported timestamp or cross-channel evidence can reconcile. SBI/SBI Card credit-card aliases and supported date-only alert variants are handled. Similar same-channel date-only notifications without an exact clock or shared reference remain review candidates, not automatically discarded purchases.
- **Evidence:** Source Log preserves incoming evidence and links; Change Log records supported changes; Transaction Log holds active canonical records. A duplicate candidate may still have its own active row until resolved. A fallback receipt/capture clock is not an actual bank transaction time.

### Independent daily verification and the plan

The existing [Gemini Scheduled Task prompt](prompts/gemini/daily-transaction-verifier.md) is optional and separately configured by the owner. It checks Gmail evidence and can propose corrections; it is not a Gemini API call from the Transaction Engine. `Verified by Gemini` retains its email-verification meaning: blank, `Pending Email`, `Verified (Email)`, or `SMS_ONLY (Checked)`. Category/Purpose completeness and integrity review remain separate.

**Agreed scope:** keep the current Shortcut and deterministic engine, reuse Rules and the existing daily verification workflow, and review its effectiveness before adding more automation. No additional Gemini API integration, per-transaction AI verification, 15-minute trigger, new mandatory sheet or UI change is planned now. The proposed `FINORA_RUN_LEDGER_INTELLIGENCE` function is not implemented. An automatic executor for AI Action Queue is deferred; the mobile adapter has a user-invoked resolver, and the optional Purpose Review Queue has a separate approved-only application function. Do not treat a queued proposal as an executed correction.

See the [ingestion operating contract](docs/operations/ingestion-workflow.md) for the current behavior, safety boundaries, known limitations and deferred plan.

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
