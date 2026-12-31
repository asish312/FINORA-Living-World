# FINORA · iPhone Shortcut setup

Use one Shortcut named **FINORA – Process Transaction** for SMS and email. A valid new event is saved first. An eligible unknown payment gets one text question. No Purchase/Transfer menu or category picker is needed.

## 1. Update the two deployments

1. In the ingestion Apps Script project replace [TransactionEngine.gs](../../src/transaction-engine/TransactionEngine.gs) and [Archive.gs](../../src/transaction-engine/Archive.gs) together. Update [PreflightTests.gs](../../tests/transaction-engine/PreflightTests.gs) if installed. Retain `SPREADSHEET_ID` and `WEB_APP_SECRET`. Use the same private workbook and schema.
2. In the separate mobile project replace [code.gs](../../src/mobile-app/code.gs), [MobileDataService.gs](../../src/mobile-app/MobileDataService.gs), [AIAdvisor.gs](../../src/mobile-app/AIAdvisor.gs) and [Index.html](../../src/mobile-app/Index.html) together. Update [VerificationSuite.gs](../../tests/mobile-app/VerificationSuite.gs) if installed.
3. Follow [deployment and verification](../deployment.md). Edit each existing web app deployment and choose a new version. Use the **ingestion** `/exec` URL below. Retain the existing URL if the deployment ID stays the same.
4. Rename the existing Shortcut **FINORA – Process Transaction**. Check that both automations target it. Keep capture and the first POST. Replace the old response-handling section, including payee confirmation, Purchase/Transfer, `skipAI`, `newType`, `effectiveType`, the old classifier call and the old update. Keep only one active automation per source.

Optional [expense category permissions](../operations/ingestion-workflow.md#configure-expense-categories) live on the Categories sheet. No list is maintained on the phone.

## 2. Capture the alert

1. Pass `SMS` or `EMAIL` as `sourceType` and the unmodified message body as `originalText`. Keep sender and subject separately when available.
2. Add **Use Model → On-Device** with [Prompt 1](../../prompts/capture/ios-transaction-capture.md#prompt-1--extract-one-transaction). Use the original alert as the Magic Variable. Use Text output and turn Follow Up off. Name its result `txnString`.
3. If `txnString` is `IGNORE`, **Stop This Shortcut**. Otherwise keep it intact. The engine validates the field count and values.
4. Add **Get Contents of URL** for the ingestion `/exec`. Set **Method → POST** and **Request Body → JSON**. Set the following fields. Use the actual Magic Variables for dynamic values.

| Key | JSON type | Value |
|---|---|---|
| `action` | Text | `ingest` |
| `token` | Text | Existing private web app secret |
| `sourceType` | Text | `SMS` or `EMAIL` |
| `txnString` | Text | Prompt 1 result |
| `originalText` | Text | Original body without the prompt wrapper |
| `isReviewNeeded` | Boolean | **Get Device Is Locked** result |
| `capturedAt` | Text | Current Date formatted as ISO 8601 with offset, for audit only |
| `receivedAt` | Text | Actual delivery timestamp if available, otherwise omit |
| `sender`, `subject` | Text | Source metadata if available |
| `requestId` | Text | Optional stable ID for a retry |

Name the result `Ingest`. Use **Get Dictionary from Input** first if the response is text. Do not pass the secret into either model.

## 3. Replace the menu with one question

1. Use **Get Dictionary Value** on `Ingest` for `nextAction` and `displayText`. For a missing or invalid response, stop with an error.
2. **If** `nextAction` **is not** `ASK_PURPOSE`, show `displayText` using **Show Notification** with Play Sound off, then **Stop This Shortcut**. End If. This covers receipts, duplicates, locked review, errors and category-only work. Never interact just because `needsEnrichment` is true.
3. Read `purposeQuestion`, `classificationPrompt`, `transactionId` and `transaction.lastUpdatedAt` from `Ingest`. For the last value, get `transaction` then get `lastUpdatedAt` from that dictionary. Keep the original ISO string including milliseconds. Do not reformat it as a date.
4. Add **Ask for Input → Text**. Set Prompt to `purposeQuestion`. Leave Default Answer empty. Rename **Provided Input** to `Purpose`. If it has no value, stop. Cancellation also leaves the original row saved.
5. **If** `classificationPrompt` **has any value**, add **Use Model → On-Device** with Follow Up off and Text output. Insert the two Magic Variables on the first line below. Type the closing tag on the second line.

~~~text
[classificationPrompt] [Purpose]
</data>
~~~

6. Under **Otherwise** use a **Text** action containing `NO_RELIABLE_CATEGORY`. End If. Rename **If Result** to `Suggestion`. This keeps the model optional. To run without Apple classification, use the sentinel as `Suggestion` for every answer.
7. Add a second **Get Contents of URL** to the same ingestion `/exec`. Use **POST → JSON** with exactly these six Text fields.

| Key | Value |
|---|---|
| `action` | `resolvepurpose` |
| `token` | Same secret as the first POST |
| `transactionId` | `Ingest → transactionId` |
| `expectedLastUpdatedAt` | `Ingest → transaction → lastUpdatedAt` |
| `purpose` | `Purpose` from Ask for Input |
| `suggestion` | `Suggestion` from If Result |

8. Read `displayText` from the **second** response, show it as a notification, then stop. Do not loop. Keep notification previews private. An invalid or stale reply needs a fresh read of the transaction, never a forced overwrite.

## 4. Test before enabling automations

Use a synthetic staging workbook and distinct references for each new event. Test with an unlocked iPhone first.

| Test | Expected result |
|---|---|
| Unknown UPI debit (type `NA` or `transfer`), answer “Taxi to airport” | One question, one existing row becomes an expense. An active Transportation suggestion supplies the category. |
| Answer “Transfer to brother” | Transfer, no consumption, no internal ownership inferred. |
| Answer “Paid a friend” or cancel | No fabricated category or expense. The item stays available for follow-up. |
| Configured purpose and category | Receipt without a question. |
| Same SMS replayed or paired email received | No second question or extra row on a confirmed match. |
| Phone locked or conflicting source | No question. Review stays open. |
| Date without a clock, even with receipt metadata | `DATE_ONLY`. Missing date instead produces a source-only failure. |

A hard failure in **Use Model** may stop iOS before the second POST. The transaction remains saved, but an answer that never reached FINORA cannot be recovered from Sheets. Use `getneedsenrichment` with `includeMissingPurpose: true` for unfinished rows. Separate account and payee reviews survive purpose updates.

See [Apple's model action](https://support.apple.com/guide/shortcuts/use-apple-intelligence-in-shortcuts-tpg3vrvwmclv/ios) and the [operating contract](../operations/ingestion-workflow.md).
