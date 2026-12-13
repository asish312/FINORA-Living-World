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
