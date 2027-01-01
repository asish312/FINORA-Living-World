# FINORA

**See Beyond Your Money.**

A salary arrives. A bill clears. Savings grow. Life happens in between.

FINORA turns everyday bank SMS and email alerts into a calm, evidence-backed financial picture — connected to the four dimensions that actually matter: **Security, Growth, Living, and Giving.** No guilt alerts. No endless spreadsheet babysitting. Just clear answers to *what happened, why it happened, what's coming next,* and *whether your money is supporting the life you want.*

[**Try the interactive demo**](https://asish312.github.io/FINORA-Living-World/) · *Zero sign-in · fictional data · runs in your browser*

## Follow a salary through the month

[![FINORA Overview with the fictional household’s spending and savings dashboard](docs/screenshots/overview.jpg)](https://asish312.github.io/FINORA-Living-World/#home)

A salary of ₹85,000 lands in Example Savings. In this snapshot, **Overview** shows ₹32,300 in expenses. Where did the other ₹52,700 go?

| **Insights** | **Transactions** |
| --- | --- |
| [![Insights shows the flow of income, spending and savings](docs/screenshots/analytics.jpg)](https://asish312.github.io/FINORA-Living-World/#insights) | [![Transactions showing the searchable fictional ledger](docs/screenshots/ledger.jpg)](https://asish312.github.io/FINORA-Living-World/#transactions) |
| Open **Cash Flow River** to see how ₹12,000 went into investments and ₹40,700 remained as surplus. | Search for **Cafe Juniper** in a completed month. Open a payment to see the amount, date and card behind it. |

---

## Walk through your money

The demo lets you explore a fictional ledger. Editing, approvals, AI requests and access to source messages require a private installation.

| View | What you see & why it matters |
|---|---|
| **Overview** | *Your money at a glance.* Readiness ring, safe daily spend, the live **Money Flow Journey** chart (`Income → Categories → Savings & SIPs`), a 7-day spending preview, and your Four Lenses compass. |
| **Insights** | *Understand your money.* Eight analytical lenses — live **Cash Flow River**, **Money Map (Accounts & Merchants)**, **Spending calendar**, **Categories & merchants**, **Financial trends**, **Spending comparison**, **Habits & runway**, and **Wealth & reserve** — plus the **Monthly Cash Bridge**. |
| **Transactions** | *Every rupee, searchable and backed by evidence.* Instant search, filter chips (`Expenses`, `Income`, `SIP / Invest`, `Transfers / Bills`, `✦ Stories`), **Items Awaiting Your Review** (`Approve / Reject / Edit`), **Quiet Spending Detector**, and **Recurring Merchants Detected**. |
| **Accounts** | *Where you stand, where you're going.* Bank balances, credit card utilization rings, **Net Worth Storyline**, **Emergency Runway Meter**, **Household Pulse**, and snapshot logging. |
| **Plan** | *Look ahead before surprises hit.* **Financial Weather Calendar (30 / 60 / 90 days)**, **Pre-Committed Income** vs **True Free Cash**, **5 Life-Shock Stress Tests**, **12-Month Scenario Simulator**, and **90-Day Cash Projection**. |
| **Data Health** | *Trust the numbers.* Ledger Verification Centre surfacing only genuine exceptions (`Confirm / + Rule / Reject`), current cash check, auto-capture rate, and background audit checks. |
| **FINORA Guide** | *Learn how everything connects.* Interactive 5-stage pipeline (`01 Capture → 05 Verify`), prompt library, `"What should I do next?"` cards, and a live `"Try It"` simulator showing how transfers, refunds, and card bills are counted. |
| **Find or ask FINORA** (`Ctrl/⌘ K`) | *Jump anywhere instantly.* Search transactions, tools, and pages across the selected month or all loaded history from one command bar. |

---

## How automatic capture works

**Save first. Ask once when a detail matters.**

An alert arrives for ₹1,120 paid over UPI. FINORA checks the original evidence, links matching SMS and email alerts, applies your Rules and Config, and saves the transaction. When the purpose is unclear, the phone asks one question.

> 💬 ₹1,120 to DEMO PERSON<br>
> What was this UPI payment for?<br>
> Try “taxi fare” or “transfer to brother”.

Say “Taxi to airport” for a purchase or “Transfer to brother” for a transfer. No menu, category picker or second question. A vague answer leaves the payment open. A known merchant may still need a purpose if a trusted rule has not supplied one.

| When | What happens |
|---|---|
| Trusted purpose and category, confirmed internal transfer or confirmed replay | No question |
| Expense missing a purpose, ambiguous outgoing UPI, or unnamed IMPS/NEFT debit of unknown type | Ask once by text or dictation if safe to clarify. |
| Category still needed | The Shortcut can suggest one active spending label. FINORA checks it before updating the original row. |
| Locked phone | Save resolved payments automatically. Defer only a missing answer. |
| Conflicting alerts or possible duplicate | Keep the existing review open. |
| Completed alert with a missing date or amount, or a detected conflict with the alert | Retain the evidence in Source Log for correction. No spending is recorded. |

A UPI debit to an unmatched payee stays outside spending until the alert, your answer or a trusted rule establishes a purchase. The notification omits balances and filters phone numbers and UPI addresses. Its last line tells you what happened.

| Answer or event | Receipt |
|---|---|
| “Taxi to airport” with a valid category | ✅ Expense recorded |
| “Transfer to brother” | ✅ Excluded from spending |
| “Paid a friend” with intent still unclear | 🕓 Saved · Add a purpose later |
| Same alert replayed | 🔁 Already recorded · No new entry |

An independent issue takes priority. For example, **⚠️ Check account mapping** can still appear after you supply a clear purpose.

### Set up the iPhone Shortcut

1. [Update both Apps Script deployments](docs/deployment.md). The ingestion project serves the Shortcut. The separate mobile project displays the ledger.
2. Run [Prompt 1](prompts/capture/ios-transaction-capture.md#prompt-1--extract-one-transaction) on the full alert with **On-Device** or **ChatGPT**, **Output → Text** and **Follow Up** off. [Check the model without writing to the ledger](docs/integrations/ios-shortcut-setup.md#check-the-model-before-sending-a-request). Stop on `IGNORE`. Send other results to `capture`.
3. Count characters in `purposeQuestion`. At zero, show `displayText` and stop. Otherwise ask once. If `classificationPrompt` has more than one character, set `categorySuggestion` to the model response. Otherwise set it to `NO_RELIABLE_CATEGORY`. Send the answer and suggestion to `resolvepurpose`.

The question response has four fields. The final receipt has one. Active categories still come from **Categories**. No additional spreadsheet column, feature flag or category list on the phone is needed. Existing integrations can still call `ingest` for the full response.

**[Follow the exact Shortcut actions and JSON field mappings](docs/integrations/ios-shortcut-setup.md)** · [How unresolved rows and retries work](docs/operations/ingestion-workflow.md)

Use the same private workbook and existing `SPREADSHEET_ID` and `WEB_APP_SECRET`. The engine keeps receipt/capture times as metadata. A date-only alert stays date-only. [Test a UPI debit with and without a visible amount](prompts/capture/ios-transaction-capture.md#additional-checks-outside-the-prompt) before enabling automations. [Archive.gs](src/transaction-engine/Archive.gs) shares the ingestion project's write lock.

---

## Connected ecosystem

Part of one quiet life system — switch worlds anytime from the orbit button:

| World | Focus |
|---|---|
| **[YUTORI](https://github.com/asish312/YUTORI)** | **HOW** — daily evidence, habits, patterns, reflection |
| **[Growing Together](https://github.com/asish312/GrowingTogether)** | **WHY** — family care, memories, shared growth |
| **[FINORA](https://github.com/asish312/FINORA-Living-World)** | **FUEL** — calm money clarity, reserves, evidence-backed ledger |

---

## Run locally or set up your own

```sh
node scripts/build-demo.cjs
python -m http.server 8000 --directory dist/finora-demo
```

Open `http://localhost:8000`. Automated tests:

```sh
node --test tests/transaction-engine/*.test.js tests/mobile-app/*.test.js tests/demo/*.test.cjs
```

Setup & deep reference: [Deployment](docs/deployment.md) · [Philosophy](docs/finora-philosophy.md) · [Accounting model](docs/finance/accounting-model.md) · [Security & privacy](docs/security-and-privacy.md) · [Backlog](TODO.md)

## Publishing the demo

Set [Pages → Source](https://github.com/asish312/FINORA-Living-World/settings/pages) to **GitHub Actions**. Run [Public demo](https://github.com/asish312/FINORA-Living-World/actions/workflows/check-demo.yml) on `main` for the first release. Changes to the demo source trigger future builds.

The workflow checks the build at desktop and phone widths before publishing. It then tests the public URL and saves three screenshots in the `demo-screenshots` artifact. To update this gallery, review the images and copy them into [docs/screenshots](docs/screenshots/).

## License

[GNU GPL-3.0-only](LICENSE). Earlier MIT-licensed releases retain their original permissions; see [previous license notice](LICENSES/previous-MIT.txt). Third-party components retain their own terms.
