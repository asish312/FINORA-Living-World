# FINORA Living World

**See Beyond Your Money.**  
Understand your money. Make informed decisions. Live with intention.

[![FINORA — four dimensions, one connected life](docs/assets/images/finora-story.svg)](https://asish312.github.io/FINORA-Living-World/)

**[Explore interactive demo](https://asish312.github.io/FINORA-Living-World/)** · [Get started](docs/deployment.md) · [How it works](docs/architecture.md) · [Project status](TODO.md)

> The public demo uses an entirely fictional ledger and FINORA's real interface and accounting builders. It is read-only; no Google account, private workbook or Gemini key is needed. The link becomes available when GitHub Pages is enabled and its deployment succeeds.

## A financial story, not another spreadsheet

A salary arrives. A bill clears. Savings grow. Life happens in between.

FINORA turns bank SMS and email alerts into a verified financial ledger, then connects each rupee to your financial position and the life you want to build. A card settlement is not a second purchase, and a transfer between your own accounts is not new income.

## Explore your financial world

Choose a chapter to open it directly in the interactive demo.

| | What you can discover |
|---|---|
| [**Overview**](https://asish312.github.io/FINORA-Living-World/#home) | Your readiness, spending capacity and next important action. |
| [**Insights**](https://asish312.github.io/FINORA-Living-World/#insights) | Follow the Money Flow Journey (Sankey), spending patterns and daily rhythm. |
| [**Transactions**](https://asish312.github.io/FINORA-Living-World/#transactions) | Search the ledger, inspect individual records and see review items. |
| [**Accounts**](https://asish312.github.io/FINORA-Living-World/#accounts) | Understand balances, credit cards, investments and net worth. |
| [**Plan**](https://asish312.github.io/FINORA-Living-World/#plan) | Explore Financial Weather, upcoming obligations and what-if scenarios. |
| [**Data Health**](https://asish312.github.io/FINORA-Living-World/#health) | Understand the evidence, reconciliation and unresolved exceptions. |
| [**Guide**](https://asish312.github.io/FINORA-Living-World/#guide) | Connect financial decisions to your personal priorities. |

FINORA is responsive on phone and laptop, with universal search, compact mobile controls, a morning brief, financial checkup, light and dark themes, privacy masking and optional motion. [Explore the new financial tools](docs/intelligent-simplicity.md). The private installation also supports an optional AI companion grounded in financial evidence.

## Four dimensions. One connected life.

**Security** protects your stability. **Growth** builds future freedom. **Living** makes room for meaningful experiences. **Giving** supports intentional generosity.

Money is a tool for a balanced life, not a score to maximize at the expense of everything else.

## Make it yours

FINORA runs on your own Google Sheets and two Google Apps Script projects. iOS Shortcuts can capture bank SMS and email alerts. Gemini is optional; core calculations do not require AI.

1. Review the [deployment guide](docs/deployment.md) and [accounting model](docs/finance/accounting-model.md).
2. Inspect the [synthetic workbook reference](files/README.md).
3. Follow the [release acceptance checklist](docs/operations/release-acceptance.md) before using a real ledger.

To run the public demo locally without Google:

~~~sh
node scripts/build-demo.cjs
python -m http.server 8000 --directory dist/finora-demo
~~~

Open http://localhost:8000. See [demo documentation](docs/public-demo.md) for the build and safety boundaries.

## Under the hood

- [Product & engineering reference](docs/product-reference.md)
- [Architecture](docs/architecture.md) · [Accounting model](docs/finance/accounting-model.md) · [Security](docs/security-and-privacy.md)
- [Development checklist](TODO.md) · [Changelog](CHANGELOG.md) · [Automated checks](https://github.com/asish312/FINORA-Living-World/actions)

**Release contract: v1.0.0.** The accounting and ingestion contract remains maintenance-first; staging and live acceptance are still required. The public demo is not production certification. Never commit private financial data or deployment secrets.

[GNU GPL-3.0](LICENSE)

## License

Current project releases are licensed under [GNU GPL-3.0-only](LICENSE). Earlier MIT-licensed releases retain their original permissions; their copyright and permission notice is preserved in [LICENSES/previous-MIT.txt](LICENSES/previous-MIT.txt). Separately licensed third-party components retain their own terms.
