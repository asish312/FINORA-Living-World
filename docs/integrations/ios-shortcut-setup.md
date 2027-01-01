# FINORA · iPhone Shortcut setup

Use the same capture shortcut for SMS and email. It can run directly or receive the alert from your existing SMS and email shortcuts. A valid new event is saved first. An eligible unknown payment gets one text question. No Purchase/Transfer menu or category picker is needed.

If your deployed engine already supports `capture` and `resolvepurpose`, updating Prompt 1 and the model settings requires no redeployment. [Test the model in isolation](#check-the-model-before-sending-a-request) before changing the rest of your shortcut.

## 1. Update the two deployments

1. In the ingestion Apps Script project replace [TransactionEngine.gs](../../src/transaction-engine/TransactionEngine.gs) and [Archive.gs](../../src/transaction-engine/Archive.gs) together. Update [PreflightTests.gs](../../tests/transaction-engine/PreflightTests.gs) if installed. Retain `SPREADSHEET_ID` and `WEB_APP_SECRET`. Use the same private workbook and schema.
2. In the separate mobile project replace [code.gs](../../src/mobile-app/code.gs), [MobileDataService.gs](../../src/mobile-app/MobileDataService.gs), [AIAdvisor.gs](../../src/mobile-app/AIAdvisor.gs) and [Index.html](../../src/mobile-app/Index.html) together. Update [VerificationSuite.gs](../../tests/mobile-app/VerificationSuite.gs) if installed.
3. Follow [deployment and verification](../deployment.md). Edit each existing web app deployment and choose a new version. Use the **ingestion** `/exec` URL below. Retain the existing URL if the deployment ID stays the same.
4. Keep your existing **FINORA - Capture** shortcut and its callers. Use **Show Notification → Title → FINORA** with **Play Sound** off. Keep your first POST and change its action to `capture`. Replace the old response-handling section, including payee confirmation, Purchase/Transfer, `skipAI`, `newType`, `effectiveType`, the old classifier call and the old update. Keep only one active automation per source.

## 2. Capture the alert

1. Pass `SMS` or `EMAIL` as `sourceType` and the unmodified message body as `originalText`. Keep sender and subject separately when available.
2. Add **Use Model → On-Device** (or **ChatGPT** with **Follow Up / Continuous Chat** turned **off** so prior transactions never leak into the next run) with [Prompt 1](../../prompts/capture/ios-transaction-capture.md#prompt-1--extract-one-transaction). Use the original alert as the Magic Variable. Use Text output and turn Follow Up off. Name its result `txnString`.
   - If the incoming message `body` is empty, show a notification (`No message received`) and **Stop This Shortcut** — never put a manual **Ask for Text** fallback at the start of the live automation.
3. If `txnString` is `IGNORE`, **Stop This Shortcut**. Otherwise keep it intact. The engine validates the field count and values.
4. Add **Get Contents of URL** for the ingestion `/exec`. Set **Method → POST** and **Request Body → JSON**. Set the following fields. Use the actual Magic Variables for dynamic values.

| Key | JSON type | Value |
|---|---|---|
| `action` | Text | `capture` |
| `token` | Text | Existing private web app secret |
| `sourceType` | Text | `SMS` or `EMAIL` |
| `txnString` | Text | Prompt 1 result |
| `originalText` | Text | Original body without the prompt wrapper |
| `isReviewNeeded` | Boolean | **Get Device Is Locked** result. For `capture`, this defers a question only if one is needed. |

Keep existing `sender`, `subject`, `receivedAt`, `capturedAt` or stable retry `requestId` values if available. These are optional. Do not fabricate missing dates. Name the result `Capture`. Use **Get Dictionary from Input** first if the response is text. Keep the secret out of both model prompts.

### Check the model before sending a request

If **Use Model** reports an unexpected response format that Shortcuts cannot decode, that action failed before its output reached the first POST. The message alone does not identify the cause. A replacement prompt cannot repair a failing model connection.

1. In **FINORA - Capture**, expand **Use Model**. Tap **Automatic → Text** in the Output row. Choose **On-Device** and turn **Follow Up** off. FINORA expects plain text even though the later HTTP request uses JSON.
2. To test without a ledger write, create a temporary shortcut with just **Use Model → Show Result**. Use those same settings and the literal prompt `Return only the word IGNORE`. If this also fails, troubleshoot the model action before editing the bank prompt or API.
3. Test [Prompt 1](../../prompts/capture/ios-transaction-capture.md#prompt-1--extract-one-transaction) with the [separate UPI sample](../../prompts/capture/ios-transaction-capture.md#additional-checks-outside-the-prompt). Replace the placeholder with the input only. Compare all 12 fields, then repeat with the debit amount removed. Keep both tests disconnected from the API.
4. For a Notes template, save only the first prompt block in one uniquely named note. In **Find Notes**, match that note by name and limit the result to one. Use **Get Text** from that note. In **Replace Text**, find the literal `[Variable_rawmessage]` **including brackets**, turn **Regular Expression** off and replace it with the full body variable. Pass **Updated Text** to **Use Model**. Pass the untouched body as `originalText`. For an inline prompt, skip Notes and replacement actions.

Never put the token in a model prompt. Test with synthetic data and keep real alerts out of debug output.

## 3. Replace the menu with one question

Prompt 1 extracts facts. The backend saves a valid new payment and checks its rules. **Ask for Input** collects the purpose when requested. Prompt 2 can then suggest a category using that answer. Keep the user question in the Shortcut, outside both model prompts.

1. Use **Get Dictionary Value** on `Capture` for `purposeQuestion`. Stop on a missing or invalid response.
2. Add **Count → Characters** on `purposeQuestion`. **If** `Count` **is 0** (more reliable in iOS Shortcuts than `does not have any value`, which can misbehave on JSON `""`), get `displayText` from `Capture`, use **Show Notification** with **Title → FINORA** and **Play Sound** off (fall back to `Couldn't reach FINORA — check connection.` if `displayText` is empty), then **Stop This Shortcut**. End If. The server handles receipts, duplicates, locked review and errors.
3. Read `classificationPrompt`, `transactionId` and `expectedLastUpdatedAt` directly from `Capture`. Keep the last value as the original ISO text including milliseconds. No nested dictionary or date formatting is needed.
4. Add **Ask for Input → Text**. Set Prompt to `purposeQuestion`. Leave Default Answer empty and Allow Multiple Lines off. Rename **Provided Input** to `Purpose`. If it has no value, stop. Cancellation also leaves the original row saved.
5. Add **Count → Characters** on `classificationPrompt` (never **Count Items**, which returns `1` for any single string). **If** `Count` **is greater than 1** (do not add `purposeQuestion has any value` with `Any`, or empty prompts will call the model), add **Use Model → On-Device** (or **ChatGPT**) with **Follow Up / Continuous Chat** off and Text output. Insert the two Magic Variables on the first line below. Type the closing tag on the second line.

~~~text
[classificationPrompt] [Purpose]
</data>
~~~

   Inside the **If** branch, explicitly add **Set Variable `categorySuggestion` to `Response`** (do not rely on **If Result**, which can return the prompt `Text` instead of the model output in iOS Shortcuts).
6. Under **Otherwise** use a **Text** action containing `NO_RELIABLE_CATEGORY` followed by **Set Variable `categorySuggestion` to `Text`**. End If. This keeps the model optional. To run without classification, use the sentinel as `categorySuggestion` for every answer.
7. Add a second **Get Contents of URL** to the same ingestion `/exec`. Use **POST → JSON** with exactly these six Text fields.

| Key | Value |
|---|---|
| `action` | `resolvepurpose` |
| `token` | Same secret as the first POST |
| `transactionId` | `Capture → transactionId` |
| `expectedLastUpdatedAt` | `Capture → expectedLastUpdatedAt` |
| `purpose` | `Purpose` from Ask for Input |
| `suggestion` | `categorySuggestion` variable |

8. Read `displayText` from the **second** response, show it as a notification, then stop. Do not loop. Keep notification previews private. An invalid or stale reply needs a fresh read of the transaction, never a forced overwrite.

## 4. Test before enabling automations

Use a synthetic staging workbook and distinct references for each new event. Test with an unlocked iPhone first.

| Test | Expected result |
|---|---|
| Unnamed outgoing `IMPS` / `NEFT` debit (`type: NA`, no payee name) | Asks once (`What was this IMPS debit for?`). Explicit transfer replies resolve to `transfer` / `Transfers`; spending replies resolve to `expense` + validated category while preserving payee review. Locked phone defers cleanly to `REVIEW`. |
| Unmatched UPI debit (type `NA`, `transfer` or an unsupported `expense` guess), answer “Taxi to airport” | One question, one existing row becomes an expense. An active Transportation suggestion supplies the category. |
| Answer “Transfer to brother” | Transfer, no consumption, no internal ownership inferred. |
| Answer “Paid a friend” or cancel | No fabricated category or expense. The item stays available for follow-up. |
| Configured purpose and category | Receipt without a question. |
| Same SMS replayed or paired email received | No second question or extra row on a confirmed match. |
| Phone locked, trusted category and purpose | No question or new review. |
| Phone locked, unresolved payment | No question. Defer the answer and preserve independent reviews. |
| Failed payment, contradictory amount or reversed debit sign | Check Source Log. No new transaction. |
| Completed debit with an unreadable amount and a visible balance | Field 2 is `NA`. The alert goes to Source Log for correction. |
| Failed payment followed by a completed refund | Record the positive refund once using its own date. A promised refund alone returns `IGNORE`. |
| Phone number or UPI address as payee | The compact receipt hides it and omits any balance. |
| Conflicting source | Preserve the conflict for review. |
| Date without a clock, even with receipt metadata | `DATE_ONLY`. Missing date instead produces a source-only failure. |

A failure in the category model after a successful capture may stop iOS before the second POST. The transaction remains saved, but an answer that never reached FINORA cannot be recovered from Sheets. Use `getneedsenrichment` with `includeMissingPurpose: true` for unfinished rows. Separate account and payee reviews survive purpose updates.

See [Apple's model action](https://support.apple.com/guide/shortcuts/use-apple-intelligence-in-shortcuts-tpg3vrvwmclv/ios) and the [operating contract](../operations/ingestion-workflow.md).
