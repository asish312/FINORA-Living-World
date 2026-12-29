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

**Capture once. Ask only when needed. Verify independently.**

```mermaid
flowchart TD
    A[Bank SMS or email] --> B[iPhone Shortcut extracts 12 fields]
    B --> C[Transaction Engine validates, applies Rules & reconciles]
    C --> D[Transaction Log + Source Log + Change Log]
    C --> E{Backend nextAction}
    E -->|CLASSIFY_CATEGORY| F[Pick active category & re-route]
    E -->|ASK_PURPOSE| G[Ask user for short factual reason]
    E -->|SHOW_RECEIPT| H[Silent banner on secondary alert or receipt]
    E -->|REVIEW / SHOW_ERROR| I[Flag for calm human review]
```

### Build the iOS Shortcut from scratch

The iPhone Shortcut is a thin capture-and-routing client. All deterministic matching, deduplication, Rules/Config mapping, ledger writes, and auditing live in [TransactionEngine.gs](src/transaction-engine/TransactionEngine.gs).

1. **Prerequisites**
   - A private copy of the FINORA Google Sheet with tabs: `Transaction Log` (`A:AQ`), `Source Log` (`A:V`), `Change Log` (`A:J`), `Rules` (`A:V`), `Config` (`A:J`), `Categories` (`A:B`), and `Rejected & Archive Log` (`A:AR`, with `AR = Archived At`).
   - Deploy `src/transaction-engine/TransactionEngine.gs` and `src/transaction-engine/Archive.gs` together in **one** Apps Script project with Script Properties `SPREADSHEET_ID` and `WEB_APP_SECRET`. (Sharing one project ensures the weekly archive trigger and live SMS/email ingestion share the same `LockService` lock.)
   - Copy the versioned Web App `/exec` URL.
2. **Inputs (two iOS Automations or Share Sheet)**
   - **Message / SMS trigger:** `sourceType = "SMS"`, full message as `originalText`, `receivedAt` (only when the trigger exposes true delivery time).
   - **Email trigger:** `sourceType = "EMAIL"`, `sender`, `subject`, full body as `originalText`, `receivedAt` (when available).
   - Always pass `capturedAt` = **Current Date** (ISO 8601 with `+05:30`) and **Get Device Is Locked** as JSON Boolean `isReviewNeeded`.
3. **Shortcut flow (`PFIS - Process Transaction`)**
   1. Run **Prompt 1** from [ios-transaction-capture.md](prompts/capture/ios-transaction-capture.md) on the raw message. Output is either `IGNORE` (stop immediately) or 12 pipe-separated fields:
      `datetime | signed_amount | bank | account_type | account_alias | instrument | type | merchant_name | counterparty | ref_no | balance_after | datetime_basis`
   2. `POST` JSON to `/exec` with `Content-Type: application/json` and keys: `action: "ingest"`, `token` (`WEB_APP_SECRET`), `sourceType`, `txnString`, `originalText`, `sender`, `subject`, `receivedAt`, `capturedAt`, `requestId` (UUID), `isReviewNeeded`.
   3. Read `nextAction`, `status` (save as `txnStatus`), `silentReceipt`, `displayText`, `transactionId`, `allowedCategories`, `purposeQuestion`, and `purposeSuggestion`.
   4. Route on `nextAction`:
      - **`SHOW_RECEIPT`:** If `silentReceipt` is `true` **or** `txnStatus` is `RECONCILED`, `DUPLICATE_SUPPRESSED`, `IDEMPOTENT_REPLAY`, `ARCHIVED_REPLAY`, or `NON_FINANCIAL_IGNORED` → use **Show Notification** (passive banner only — never a modal alert that steals focus from an open SMS typing prompt) and stop. Otherwise show `displayText` and stop.
      - **`CLASSIFY_CATEGORY`:** Run **Prompt 2** from [ios-transaction-capture.md](prompts/capture/ios-transaction-capture.md), require an exact case-sensitive match in `allowedCategories`, `POST` `{ action: "update", token, transactionId, category, actor: "user", reason: "shortcut_category_classification" }`, then re-route on the updated response's `nextAction`.
      - **`ASK_PURPOSE`:** Prompt the user with `purposeQuestion` (default: `purposeSuggestion`). If blank/cancelled, stop safely — the row is already saved and purpose can be added later in the web app. Otherwise `POST` `{ action: "update", token, transactionId, purpose, actor: "user", reason: "shortcut_enrichment" }` and show `displayText`.
      - **`REVIEW` / `SHOW_ERROR`:** Show `displayText` and stop (never auto-approve, archive, or delete).
4. **Timeout & privacy rules**
   - On HTTP timeout, retry the exact same `txnString`, `originalText`, and `requestId` — source hashing guarantees idempotency.
   - Never place `WEB_APP_SECRET`, full card numbers, or raw bank alerts in notifications or AI prompts.
5. **Weekly cleanup (optional)**
   - Run `archiveRejectedTransactionsDryRun()` then `installWeeklyArchiveTrigger()` from [Archive.gs](src/transaction-engine/Archive.gs) (Sunday 02:00 IST, 7-day cooldown, `Source Log` flagging, `Change Log` auditing).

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
