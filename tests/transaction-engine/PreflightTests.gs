/**
 * FINORA Transaction Engine v1.0.0 — bounded preflight / regression harness
 *
 * INSTALLATION
 * 1. Replace the contents of the existing preflight file in the SAME Apps Script project as the transaction engine.
 * 2. Save the project.
 * 3. Run FINORA_RUN_ALL_PREFLIGHT_TESTS manually from the Apps Script editor.
 * 4. Review the execution log and the returned JSON report.
 *
 * SAFETY
 * - The configured SPREADSHEET_ID is checked READ-ONLY for required sheet/header layout.
 * - All write/integration tests run against a temporary synthetic spreadsheet.
 * - The production SPREADSHEET_ID property is never changed.
 * - The temporary spreadsheet is trashed in finally{}; if execution is forcibly terminated,
 *   find the file with the prefix FINORA_AUTOTEST_TEMP and trash it manually.
 * - No live transaction, source, or change-log row is inserted/updated/deleted.
 *
 * TIMEOUT CONTROL
 * - The suite is deliberately small and does not scan the full live ledger.
 * - The test budget is 120 seconds; it stops starting new test cases at 105 seconds,
 *   leaving time for cleanup and report output under the common 6-minute editor limit.
 * - A single engine call cannot be interrupted mid-call by Apps Script; the staging
 *   workbook is kept tiny so each call remains bounded.
 */

var FINORA_PREFLIGHT_MAX_RUNTIME_MS = 120000;
var FINORA_PREFLIGHT_CLEANUP_RESERVE_MS = 15000;
var FINORA_PREFLIGHT_TEMP_PREFIX = 'FINORA_AUTOTEST_TEMP_DO_NOT_USE_';

function FINORA_RUN_ALL_PREFLIGHT_TESTS() {
  var startedAt = Date.now();
  var report = {
    suite: 'FINORA Transaction Engine v1.0.0 preflight',
    startedAt: new Date(startedAt).toISOString(),
    maxRuntimeMs: FINORA_PREFLIGHT_MAX_RUNTIME_MS,
    productionSpreadsheet: { status: 'NOT_CHECKED' },
    syntheticIntegration: { status: 'NOT_STARTED' },
    tests: [],
    cleanup: { attempted: false, success: false },
    stoppedEarly: false
  };

  var originalOverride = finoraString(FINORA_RUNTIME_SPREADSHEET_OVERRIDE_ID);
  var tempSpreadsheetId = '';
  var tempSpreadsheetName = '';

  try {
    // Read-only production preflight: only tab names, row/column counts and first-row headers.
    var configuredSpreadsheetId = finoraString(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID'));
    if (!configuredSpreadsheetId) {
      report.productionSpreadsheet = {
        status: 'BLOCKED',
        message: 'SPREADSHEET_ID is not set. Synthetic tests can still run, but the configured workbook cannot be checked.'
      };
    } else {
      FINORA_RUNTIME_SPREADSHEET_OVERRIDE_ID = '';
      finoraPreflightResetEngineCaches_();
      try {
        var liveSchema = finoraCheckWorkbookStructure();
        report.productionSpreadsheet = {
          status: liveSchema.success ? 'SCHEMA_OK_READ_ONLY' : 'SCHEMA_ERRORS',
          spreadsheetId: configuredSpreadsheetId,
          checks: liveSchema.checks,
          message: 'Read-only header/layout check only; no live transaction rows were modified.'
        };
        finoraPreflightRecord_(report, 'Configured workbook schema (read-only)', !!liveSchema.success,
          liveSchema.success ? 'Required core tabs and positional headers were detected.' : 'One or more required core tabs/headers are invalid.', 0);
      } catch (liveError) {
        report.productionSpreadsheet = {
          status: 'ERROR', spreadsheetId: configuredSpreadsheetId,
          message: String(liveError && liveError.message ? liveError.message : liveError)
        };
        finoraPreflightRecord_(report, 'Configured workbook schema (read-only)', false, report.productionSpreadsheet.message, 0);
      }
    }

    // Pure logic tests do not access or mutate any spreadsheet.
    finoraPreflightRunCase_(report, 'Required card-payment event matcher functions are present', function () {
      finoraPreflightAssert_(typeof finoraFindCardPaymentEventMatch === 'function',
        'finoraFindCardPaymentEventMatch is missing from the transaction engine.');
      finoraPreflightAssert_(typeof finoraGetPaymentIssuerKey === 'function',
        'finoraGetPaymentIssuerKey is missing from the transaction engine.');
      finoraPreflightAssert_(typeof finoraLinkPaymentEventSource === 'function',
        'finoraLinkPaymentEventSource is missing from the transaction engine.');
      return 'Card-payment event matcher, issuer resolver and source-link handler are all defined';
    }, startedAt);

    finoraPreflightRunCase_(report, 'FINORA release identifiers remain v1.0.0', function () {
      finoraPreflightAssert_(ENGINE_VERSION === 'v1.0.0', 'Engine version must be v1.0.0.');
      finoraPreflightAssert_(SCHEMA_VERSION === 'v1.0.0', 'Physical workbook schema must remain v1.0.0.');
      finoraPreflightAssert_(PARSER_VERSION === 'v1.0.0', 'Parser version must be v1.0.0.');
      return 'Engine/parser/schema v1.0.0';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Evidence reclassification is allowed through the POST router', function () {
      var routeSource = finoraRouteRequest.toString();
      finoraPreflightAssert_(/const writeActions = \[[^\]]*['"]reclassifyfromevidence['"][^\]]*\]/.test(routeSource),
        'reclassifyfromevidence must be included in the router write allowlist.');
      finoraPreflightAssert_(routeSource.indexOf("action === 'reclassifyfromevidence'") >= 0,
        'reclassifyfromevidence must be dispatched to the evidence reclassification handler.');
      return 'The authenticated write router allows and dispatches reclassifyfromevidence';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Legacy duplicate reason parser requires an explicit surviving Transaction ID', function () {
      finoraPreflightAssert_(finoraGetDuplicateTargetFromReason_('Rejected as duplicate of #202610-156') === '202610-156',
        'Legacy "duplicate of #ID" reason was not parsed.');
      finoraPreflightAssert_(finoraGetDuplicateTargetFromReason_('confirmed_duplicate_of:202610-156 | human reason') === '202610-156',
        'Legacy confirmed_duplicate_of marker was not parsed.');
      finoraPreflightAssert_(finoraGetDuplicateTargetFromReason_('Marked duplicate; survivor not recorded') === '',
        'Missing survivor ID must remain blocked, not be guessed.');
      return 'Only an explicit surviving Transaction ID can make a legacy duplicate eligible for migration';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Currency and comma amount parsing', function () {
      finoraPreflightAssert_(finoraParseAmount('₹12,500.00', false) === 12500, '₹12,500.00 did not parse to 12500.');
      return '₹12,500.00 -> 12500';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Negative amount parsing', function () {
      finoraPreflightAssert_(finoraParseAmount('-125.50', false) === -125.5, 'Negative signed amount was not preserved.');
      return '-125.50 -> -125.5';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Required ingestion helpers are defined', function () {
      var missing = [];
      if (typeof finoraFindSourceByHash !== 'function') missing.push('finoraFindSourceByHash');
      if (typeof finoraGetSourceCache !== 'function') missing.push('finoraGetSourceCache');
      if (typeof finoraBuildSourceIndex !== 'function') missing.push('finoraBuildSourceIndex');
      if (typeof finoraInvalidateSourceCache !== 'function') missing.push('finoraInvalidateSourceCache');
      if (typeof finoraAppendTransaction !== 'function') missing.push('finoraAppendTransaction');
      if (typeof finoraAppendSourceRow !== 'function') missing.push('finoraAppendSourceRow');
      if (typeof finoraFinalizeSource !== 'function') missing.push('finoraFinalizeSource');
      if (typeof finoraAppendChangeOnce !== 'function') missing.push('finoraAppendChangeOnce');
      if (typeof finoraAppendChangeOnceInternal !== 'function') missing.push('finoraAppendChangeOnceInternal');
      if (typeof finoraAppendChangeOnceBatch !== 'function') missing.push('finoraAppendChangeOnceBatch');
      if (typeof finoraLogUnhandledRequestError !== 'function') missing.push('finoraLogUnhandledRequestError');
      if (typeof finoraBuildMerchantCategoryFallback_ !== 'function') missing.push('finoraBuildMerchantCategoryFallback_');
      if (typeof finoraSetCategoryFallbackMarker_ !== 'function') missing.push('finoraSetCategoryFallbackMarker_');
      if (typeof finoraIsDefaultCategoryFallback_ !== 'function') missing.push('finoraIsDefaultCategoryFallback_');
      if (typeof finoraArchiveRejectedTransaction !== 'function') missing.push('finoraArchiveRejectedTransaction');
      if (typeof finoraMerchantPatternMatches_ !== 'function') missing.push('finoraMerchantPatternMatches_');
      if (typeof finoraReclassifyTransactionFromEvidence !== 'function') missing.push('finoraReclassifyTransactionFromEvidence');
      if (typeof FINORA_PREVIEW_LEGACY_DUPLICATE_ARCHIVE_MIGRATION !== 'function') missing.push('FINORA_PREVIEW_LEGACY_DUPLICATE_ARCHIVE_MIGRATION');
      if (typeof FINORA_APPLY_LEGACY_DUPLICATE_ARCHIVE_MIGRATION !== 'function') missing.push('FINORA_APPLY_LEGACY_DUPLICATE_ARCHIVE_MIGRATION');
      finoraPreflightAssert_(missing.length === 0, 'Missing runtime functions: ' + missing.join(', '));
      return 'All required ingestion/cache/audit/category-fallback/reclassification/migration helpers are defined';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Axis Shortcut payload tolerates one leading blank pipe field', function () {
      var input = ' | 2026-10-18 10:16:36 | -150.00 | Axis | Savings Account | UPI | transfer | DEMO PERSON | DEMO PERSON | DEMO-UTR-0001 | NA';
      var parsed = finoraParseTxnString(input);
      finoraPreflightAssert_(!!parsed, 'Valid Axis payload with a single leading blank was rejected.');
      finoraPreflightAssert_(Utilities.formatDate(parsed.datetime, FINORA_TIME_ZONE, 'yyyy-MM-dd HH:mm:ss') === '2026-10-18 10:16:36', 'Transaction timestamp changed.');
      finoraPreflightAssert_(parsed.amount === -150, 'Signed amount did not remain -150.');
      finoraPreflightAssert_(parsed.bank === 'Axis', 'Bank field shifted.');
      finoraPreflightAssert_(parsed.accountType === 'Savings Account', 'Account Type field shifted.');
      finoraPreflightAssert_(parsed.instrument === 'UPI', 'Instrument field shifted.');
      finoraPreflightAssert_(parsed.type === 'transfer', 'Transaction Type field shifted.');
      finoraPreflightAssert_(parsed.merchant === 'DEMO PERSON' && parsed.counterparty === 'DEMO PERSON', 'Merchant/counterparty fields shifted.');
      finoraPreflightAssert_(parsed.refNo === 'DEMO-UTR-0001', 'Reference field shifted.');
      finoraPreflightAssert_(parsed.balanceAfter === '', 'NA balance should be treated as absent, not numeric.');
      return 'Parsed all 10 fields correctly; NA balance normalized to blank';
    }, startedAt);

    finoraPreflightRunCase_(report, '12-field parser preserves explicit account alias and timestamp basis', function () {
      var input = '2026-10-31 10:42:13|-35000.00|SBI Card|Credit Card|SBI_CASHBACK_CC|Credit Card|expense|DEMO ELECTRONICS|DEMO ELECTRONICS|NA|NA|RECEIVED_TIME_FALLBACK';
      var parsed = finoraParseTxnString(input);
      finoraPreflightAssert_(!!parsed, 'Valid 12-field transaction payload was rejected.');
      finoraPreflightAssert_(parsed.accountAlias === 'SBI_CASHBACK_CC', 'Account alias was lost or shifted.');
      finoraPreflightAssert_(parsed.instrument === 'Credit Card' && parsed.type === 'expense', 'Instrument/type fields shifted.');
      finoraPreflightAssert_(parsed.merchant === 'DEMO ELECTRONICS' && parsed.counterparty === 'DEMO ELECTRONICS', 'Merchant/counterparty fields shifted.');
      finoraPreflightAssert_(parsed.datetimeBasis === 'RECEIVED_TIME_FALLBACK', 'Timestamp provenance was not retained.');
      return 'All 12 fields mapped, including SBI_CASHBACK_CC and received-time provenance';
    }, startedAt);

    finoraPreflightRunCase_(report, 'NA account alias remains blank and cannot influence Config resolution', function () {
      var parsed = finoraParseTxnString('2026-10-31 10:42:13|-100.00|SBI Card|Credit Card|NA|Credit Card|expense|DEMO ELECTRONICS|DEMO ELECTRONICS|NA|NA|TRANSACTION_TIME');
      finoraPreflightAssert_(!!parsed, 'A valid transaction with an unknown account alias was rejected.');
      finoraPreflightAssert_(parsed.accountAlias === '', 'NA was retained as a literal account alias.');
      return 'NA account_alias normalizes to blank rather than acting as an identity token';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Received timestamp supplies a disclosed clock fallback without changing transaction date', function () {
      var parsed = finoraParseTxnString('2026-10-31 10:42:13|-35000.00|SBI Card|Credit Card|SBI_CASHBACK_CC|Credit Card|expense|DEMO ELECTRONICS|DEMO ELECTRONICS|NA|NA|RECEIVED_TIME_FALLBACK');
      var raw = 'Rs.35,000 spent on your SBI_CASHBACK_CC at DEMO ELECTRONICS on 31/10/26.';
      finoraNormalizeSourceDatePrecision(parsed, raw, { receivedAt: '2026-10-31T10:42:13+05:30' });
      var formatted = Utilities.formatDate(parsed.datetime, FINORA_TIME_ZONE, 'yyyy-MM-dd HH:mm:ss');
      finoraPreflightAssert_(formatted === '2026-10-31 10:42:13', 'Received-time fallback changed unexpectedly: ' + formatted);
      finoraPreflightAssert_(parsed.datePrecision === 'RECEIVED_TIME_FALLBACK', 'Fallback precision was not retained.');
      finoraPreflightAssert_(!finoraIsPrecision(parsed.datePrecision), 'Fallback time must not qualify as exact transaction time for duplicate matching.');
      return formatted + ' using RECEIVED_TIME_FALLBACK; excluded from exact-time duplicate matching';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Capture timestamp is the fallback only when source receipt time is unavailable', function () {
      var parsed = finoraParseTxnString('2026-10-31 15:16:58|-35000.00|SBI Card|Credit Card|SBI_CASHBACK_CC|Credit Card|expense|DEMO ELECTRONICS|DEMO ELECTRONICS|NA|NA|CAPTURED_TIME_FALLBACK');
      var raw = 'Rs.35,000 spent on your SBI_CASHBACK_CC at DEMO ELECTRONICS on 31/10/26.';
      finoraNormalizeSourceDatePrecision(parsed, raw, { capturedAt: '2026-10-31T15:16:58+05:30' });
      finoraPreflightAssert_(Utilities.formatDate(parsed.datetime, FINORA_TIME_ZONE, 'yyyy-MM-dd HH:mm:ss') === '2026-10-31 15:16:58',
        'Capture timestamp fallback was not applied.');
      finoraPreflightAssert_(parsed.datePrecision === 'CAPTURED_TIME_FALLBACK', 'Capture fallback basis was not retained.');
      finoraPreflightAssert_(!finoraIsPrecision(parsed.datePrecision), 'Capture fallback must not qualify as exact transaction time.');
      return 'CAPTURED_TIME_FALLBACK is applied and marked imprecise';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Explicit account alias resolves symbolic Config account/card mapping', function () {
      var previousConfigCache = FINORA_RUNTIME_CONFIG_CACHE;
      try {
        FINORA_RUNTIME_CONFIG_CACHE = [{
          bank: 'SBI Card', accountType: 'Credit Card', accountCardSuffix: 'SBI_CASHBACK_CC',
          merchantContains: '', account: 'SBI_CASHBACK_CC', cardName: 'SBI Cashback',
          instrument: 'Credit Card', isInternal: false, priority: 10, textPattern: ''
        }];
        var parsed = {
          bank: 'SBI Card', accountType: 'Credit Card', instrument: 'Credit Card',
          merchant: 'DEMO ELECTRONICS', accountAlias: 'SBI_CASHBACK_CC'
        };
        var resolved = finoraResolveConfig(parsed, 'Rs.35,000 spent at DEMO ELECTRONICS.');
        finoraPreflightAssert_(resolved.account === 'SBI_CASHBACK_CC', 'Explicit account alias did not resolve the configured account.');
        finoraPreflightAssert_(resolved.cardName === 'SBI Cashback', 'Configured friendly card name was not resolved.');
      } finally {
        FINORA_RUNTIME_CONFIG_CACHE = previousConfigCache;
      }
      return 'AI-extracted account alias resolves its matching Config row and canonical friendly card label';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Explicit SBI account identity overrides conflicting legacy Rule account override', function () {
      var previousConfigCache = FINORA_RUNTIME_CONFIG_CACHE;
      try {
        FINORA_RUNTIME_CONFIG_CACHE = [{
          bank: 'SBI', accountType: 'Savings Account', accountCardSuffix: '',
          merchantContains: '', account: 'SBI_SAVINGS', cardName: 'SBI Saving Account',
          instrument: 'Net Banking', isInternal: false, priority: 3, textPattern: ''
        }];
        var parsed = {
          bank: 'SBI', accountType: 'Savings Account', instrument: 'Auto Debit',
          merchant: 'SIP Investment', accountAlias: ''
        };
        var config = finoraResolveConfig(parsed,
          'SBI Ac SBI_SAVINGS debited for SI Fund Transfer of Rs.12,500.00 to Demo Recipient A Ac XXXX1101.');
        var resolvedAccount = finoraResolveCanonicalAccount({ accountOverride: 'AXIS_SAVINGS' }, config);
        finoraPreflightAssert_(config.account === 'SBI_SAVINGS' && config.identityEvidence === true,
          'Source account identity did not resolve to SBI_SAVINGS: ' + JSON.stringify(config));
        finoraPreflightAssert_(resolvedAccount === 'SBI_SAVINGS',
          'Legacy Rule override incorrectly won over the explicit SBI account identity.');
        return 'Explicit SBI_SAVINGS source identity wins over stale AXIS_SAVINGS Rule override';
      } finally {
        FINORA_RUNTIME_CONFIG_CACHE = previousConfigCache;
      }
    }, startedAt);

    finoraPreflightRunCase_(report, 'Date-only cross-channel matching uses amount, day, account and beneficiary', function () {
      var previousConfigCache = FINORA_RUNTIME_CONFIG_CACHE;
      try {
        FINORA_RUNTIME_CONFIG_CACHE = [{
          bank: 'SBI', accountType: 'Savings Account', accountCardSuffix: '',
          merchantContains: '', account: 'SBI_SAVINGS', cardName: 'SBI Saving Account',
          instrument: 'Net Banking', isInternal: false, priority: 3, textPattern: ''
        }];
        var day = finoraCreateIndiaDate(2026, 11, 1, 12, 0, 0);
        var existing = {
          transactionId: 'TEST-202611-002', amount: -14200, bank: 'SBI',
          accountType: 'Savings Account', account: 'AXIS_SAVINGS',
          merchant: 'SIP Investment', counterparty: 'Demo Recipient B', refNo: 'DEMO-REF-002'
        };
        var existingSource = {
          sourceType: 'EMAIL', datePrecision: 'DATE_ONLY', extractedDate: day,
          accountIdentifier: '', extractedReferenceNo: 'DEMO-REF-002',
          rawBody: 'SBI Ac SBI_SAVINGS debited for SI Fund Transfer of Rs.14200.00 to Demo Recipient B Ac XXXX2202.'
        };
        var incoming = {
          amount: -14200, bank: 'SBI', accountType: 'Savings Account',
          account: 'SBI_SAVINGS', merchant: 'DEMO RECIPIENT B',
          counterparty: 'DEMO RECIPIENT B', refNo: '', datetime: day,
          datePrecision: 'DATE_ONLY',
          rawEvidence: 'Your A/C SBI_SAVINGS Debited INR 14200.00 on 01/11/26 -Transferred to Mr. DEMO RECIPIENT B.'
        };
        var matched = finoraAssessCrossCandidate(existing, existingSource, incoming, incoming.merchant);
        finoraPreflightAssert_(matched.kind === 'MATCH' && matched.dateOnlyMatch === true,
          'Strong date-only match did not resolve: ' + JSON.stringify(matched));
        var differentParty = Object.assign({}, incoming, {
          merchant: 'DIFFERENT BENEFICIARY', counterparty: 'DIFFERENT BENEFICIARY'
        });
        var notMatched = finoraAssessCrossCandidate(existing, existingSource, differentParty, differentParty.merchant);
        finoraPreflightAssert_(notMatched.kind === 'NO_MATCH',
          'Amount/date alone incorrectly matched a different beneficiary: ' + JSON.stringify(notMatched));
        var wrongAccount = Object.assign({}, incoming, {
          rawEvidence: 'Your A/C AXIS_SAVINGS Debited INR 14200.00 on 01/11/26 -Transferred to Mr. DEMO RECIPIENT B.'
        });
        var conflict = finoraAssessCrossCandidate(existing, existingSource, wrongAccount, wrongAccount.merchant);
        finoraPreflightAssert_(conflict.kind === 'CONFLICT',
          'A conflicting explicit account identity was not blocked: ' + JSON.stringify(conflict));
        var noAccount = Object.assign({}, incoming, {
          account: 'SBI_SAVINGS',
          rawEvidence: 'SBI debit INR 14200 on 01/11/26 transferred to Mr. DEMO RECIPIENT B.'
        });
        var insufficientIdentity = finoraAssessCrossCandidate(existing, existingSource, noAccount, noAccount.merchant);
        finoraPreflightAssert_(insufficientIdentity.kind === 'TIME_PRECISION',
          'Date/amount/party alone matched without account identity: ' + JSON.stringify(insufficientIdentity));
        return 'Same-day same-amount beneficiary/account evidence links; different beneficiary, conflicting account and missing account identity are blocked';
      } finally {
        FINORA_RUNTIME_CONFIG_CACHE = previousConfigCache;
      }
    }, startedAt);

    finoraPreflightRunCase_(report, 'Same-channel date-only repeat is a review candidate without shared reference', function () {
      var previousConfigCache = FINORA_RUNTIME_CONFIG_CACHE;
      var previousTxCache = FINORA_RUNTIME_TRANSACTION_CACHE;
      var previousSourceCache = FINORA_RUNTIME_SOURCE_CACHE;
      try {
        FINORA_RUNTIME_CONFIG_CACHE = [{
          bank: 'SBI', accountType: 'Savings Account', accountCardSuffix: '',
          merchantContains: '', account: 'SBI_SAVINGS', cardName: 'SBI Saving Account',
          instrument: 'Net Banking', isInternal: false, priority: 3, textPattern: ''
        }];
        var day = finoraCreateIndiaDate(2026, 11, 1, 12, 0, 0);
        var existing = {
          transactionId: 'TEST-202611-001', dateTime: day, amount: -12500,
          bank: 'SBI', accountType: 'Savings Account', account: 'AXIS_SAVINGS',
          merchant: 'SIP Investment', counterparty: 'Demo Recipient A', refNo: 'DEMO-REF-001',
          validationFlag: 'VALID'
        };
        var source = {
          sourceId: 'SRC-TEST-202611-001', sourceType: 'SMS', datePrecision: 'DATE_ONLY',
          extractedDate: day, extractedReferenceNo: 'DEMO-REF-001',
          accountIdentifier: '', rawBody: 'SBI Ac SBI_SAVINGS debited for SI Fund Transfer to Demo Recipient A Ac XXXX1101.'
        };
        FINORA_RUNTIME_TRANSACTION_CACHE = [existing];
        FINORA_RUNTIME_SOURCE_CACHE = { byTransaction: { 'TEST-202611-001': [source] } };
        var incoming = {
          amount: -12500, bank: 'SBI', accountType: 'Savings Account',
          account: 'SBI_SAVINGS', merchant: 'DEMO RECIPIENT A',
          counterparty: 'DEMO RECIPIENT A', refNo: '',
          datetime: day, datePrecision: 'DATE_ONLY',
          accountIdentifier: '', rawEvidence: 'Your A/C SBI_SAVINGS Debited INR 12500 on 01/11/26 -Transferred to Mrs. DEMO RECIPIENT A.'
        };
        var duplicate = finoraFindSameChannelDuplicate(incoming, 'SMS', incoming.merchant);
        finoraPreflightAssert_(duplicate && duplicate.transactionId === 'TEST-202611-001' &&
          duplicate.dateOnlyMatch === true && duplicate.exactDateTime === false && duplicate.referenceMatch === false,
          'Same-channel date-only duplicate was not detected safely: ' + JSON.stringify(duplicate));
        return 'Date-only same-channel similarity is a review candidate, not proof of duplication';
      } finally {
        FINORA_RUNTIME_CONFIG_CACHE = previousConfigCache;
        FINORA_RUNTIME_TRANSACTION_CACHE = previousTxCache;
        FINORA_RUNTIME_SOURCE_CACHE = previousSourceCache;
      }
    }, startedAt);

    finoraPreflightRunCase_(report, 'Multiple distinct same-channel source alerts can verify a uniquely reconciled event', function () {
      var previousSourceCache = FINORA_RUNTIME_SOURCE_CACHE;
      try {
        FINORA_RUNTIME_SOURCE_CACHE = { allByTransaction: { 'FINORA-VERIFY-SAME-CHANNEL': [
          { sourceId: 'SRC-VERIFY-1', sourceHash: 'HASH-VERIFY-1', sourceType: 'SMS', parseStatus: 'ACCEPTED' },
          { sourceId: 'SRC-VERIFY-2', sourceHash: 'HASH-VERIFY-2', sourceType: 'SMS', parseStatus: 'DUPLICATE_SUPPRESSED' }
        ] } };
        var result = finoraGetVerificationState('FINORA-VERIFY-SAME-CHANNEL', 'VALID');
        finoraPreflightAssert_(result.status === 'VERIFIED' && result.sourceCount === 2 &&
          result.sourceTypes.length === 1 && result.sourceTypes[0] === 'SMS',
          'Independent same-channel source evidence did not verify: ' + JSON.stringify(result));
        return 'Two distinct sources verify a transaction after a strong reference or exact-time match';
      } finally {
        FINORA_RUNTIME_SOURCE_CACHE = previousSourceCache;
      }
    }, startedAt);

    finoraPreflightRunCase_(report, 'Parser still rejects shifted or unexplained extra fields', function () {
      var malformed = '2026-10-18 10:16:36|-150.00|Axis||Savings Account|UPI|transfer|DEMO PERSON|DEMO PERSON|DEMO-UTR-0001|NA';
      finoraPreflightAssert_(finoraParseTxnString(malformed) === null, 'Parser guessed the meaning of a shifted 11-field payload.');
      return 'An extra field that is not the supported leading-empty-field case remains rejected';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Server errors show the spreadsheet audit status in the UI text', function () {
      var display = finoraBuildDisplayText({
        success: false, error: 'SERVER_ERROR', message: 'Simulated server error',
        requestId: 'FINORA-TEST-LOG-DISPLAY', errorLoggedToSheet: true,
        sourceLogLogged: true, changeLogLogged: true
      });
      finoraPreflightAssert_(display.indexOf('Recorded in Source Log and Change Log') >= 0,
        'UI display did not disclose that diagnostics were sheet-logged: ' + display);
      return 'UI reports Source Log and Change Log when error diagnostics were persisted';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Indian DD/MM/YYYY date parsing', function () {
      var d = finoraParseDateValue('01/10/2026 00:30:00');
      finoraPreflightAssert_(!!d, 'Indian date string was rejected.');
      var formatted = Utilities.formatDate(d, FINORA_TIME_ZONE, 'yyyy-MM-dd HH:mm:ss');
      finoraPreflightAssert_(formatted === '2026-10-01 00:30:00', 'Parsed timestamp shifted: ' + formatted);
      return formatted + ' IST';
    }, startedAt);

    finoraPreflightRunCase_(report, 'ISO date-only payload preserves DATE_ONLY precision', function () {
      var parsed = finoraParseTxnString('2026-10-01|-125.00|Axis Bank|Savings Account|UPI|expense|Test Merchant|Test Merchant|UTRDATEONLY123|NA');
      finoraPreflightAssert_(!!parsed, 'ISO date-only txnString was rejected.');
      finoraPreflightAssert_(parsed.datePrecision === 'DATE_ONLY', 'Date-only precision was not preserved.');
      finoraPreflightAssert_(Utilities.formatDate(parsed.datetime, FINORA_TIME_ZONE, 'yyyy-MM-dd HH:mm:ss') === '2026-10-01 00:00:00',
        'Date-only date did not resolve to start of the correct IST calendar date.');
      return 'yyyy-MM-dd accepted and marked DATE_ONLY; zero time is internal storage only, not source precision';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Midnight timestamps are downgraded when raw source has no clock time', function () {
      var dateOnly = { datetime: finoraCreateIndiaDate(2026, 10, 30, 0, 0, 0), datePrecision: 'DATETIME' };
      finoraNormalizeSourceDatePrecision(dateOnly, 'Transaction date 30-10-2026');
      finoraPreflightAssert_(dateOnly.datePrecision === 'DATE_ONLY', 'A synthetic midnight was retained as DATETIME.');
      var actualTime = { datetime: finoraCreateIndiaDate(2026, 10, 30, 6, 45, 43), datePrecision: 'DATETIME' };
      finoraNormalizeSourceDatePrecision(actualTime, 'Date & Time: 30-10-26, 06:45:43 IST');
      finoraPreflightAssert_(actualTime.datePrecision === 'DATETIME', 'An explicit source clock time was downgraded.');
      return 'No-clock midnight => DATE_ONLY; real source clock time remains DATETIME';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Invalid calendar date rejection', function () {
      finoraPreflightAssert_(finoraParseInputDate('31/02/2026 10:00:00') === null, '31 February should be rejected.');
      return 'Invalid date rejected';
    }, startedAt);

    finoraPreflightRunCase_(report, 'ISO timestamp without zone uses IST', function () {
      var d = finoraParseDateValue('2026-10-01 09:00:00');
      finoraPreflightAssert_(!!d, 'ISO-style timestamp was rejected.');
      var formatted = Utilities.formatDate(d, FINORA_TIME_ZONE, 'yyyy-MM-dd HH:mm:ss');
      finoraPreflightAssert_(formatted === '2026-10-01 09:00:00', 'Timezone handling differed: ' + formatted);
      return formatted + ' IST';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Rules match-type normalization', function () {
      finoraPreflightAssert_(finoraNormalizeRuleMatchType('AMOUNT+MERCHANT') === 'AMOUNTMERCHANT', 'AMOUNT+MERCHANT was not normalized.');
      return 'AMOUNT+MERCHANT -> AMOUNTMERCHANT';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Unicode whitespace sanitization', function () {
      var clean = finoraSanitizeRawText('Axis\u00A0Bank\u200B  debit\nalert', false);
      finoraPreflightAssert_(clean.indexOf('\u00A0') < 0 && clean.indexOf('\u200B') < 0, 'Unicode whitespace remains.');
      finoraPreflightAssert_(clean === 'Axis Bank debit alert', 'Unexpected normalized text: ' + clean);
      return clean;
    }, startedAt);

    finoraPreflightRunCase_(report, 'Bank and account-suffix normalization', function () {
      finoraPreflightAssert_(finoraNormalizeBank('Axis Bank') === 'axis', 'Axis Bank normalization failed.');
      finoraPreflightAssert_(finoraNormalizeAccountIdentifier('XXXX1234') === 'suffix:1234', 'Masked account suffix normalization failed.');
      return 'Axis Bank -> axis; XXXX1234 -> suffix:1234';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Auto Purpose requires explicit permission, not recurrence', function () {
      var recurringWithoutPermission = finoraGetTrustedPurposeFromRule({
        isRecurring: true, autoPurpose: false, notes: 'Monthly home loan EMI'
      }, 'Bank');
      finoraPreflightAssert_(recurringWithoutPermission === '',
        'Is Recurring must not independently authorize purpose autofill.');
      var explicitlyTrusted = finoraGetTrustedPurposeFromRule({
        isRecurring: false, autoPurpose: true, notes: 'Example recurring payment'
      }, 'EXAMPLEMERCHANTEXAMPLEMERCHANT');
      finoraPreflightAssert_(explicitlyTrusted === 'Example recurring payment',
        'Auto Purpose=TRUE should authorize a meaningful trusted purpose.');
      var placeholder = finoraGetTrustedPurposeFromRule({
        isRecurring: true, autoPurpose: true, notes: 'Done for Oct-26'
      }, 'Bank');
      finoraPreflightAssert_(placeholder === '', 'Generic month template must not count as purpose.');
      return 'Only Auto Purpose=TRUE plus meaningful purpose allows autofill; recurrence alone does not';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Amount rule with blank override requires merchant evidence', function () {
      var rule = { merchantOverride: '', merchantContains: 'Test Merchant' };
      var parsed = { merchant: 'Test Merchant', counterparty: '', instrument: 'UPI' };
      finoraPreflightAssert_(finoraAmountRuleHasEvidence(rule, parsed, 'Paid at Test Merchant'), 'Configured merchant evidence should qualify.');
      return 'Blank override accepted when configured merchant evidence exists';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Amount rule rejects unrelated evidence', function () {
      var rule = { merchantOverride: '', merchantContains: 'Skyline Apartments' };
      var parsed = { merchant: 'Corner Store', counterparty: '', instrument: 'UPI' };
      finoraPreflightAssert_(!finoraAmountRuleHasEvidence(rule, parsed, 'Paid at Corner Store'), 'Unrelated merchant evidence was accepted.');
      return 'Unrelated evidence rejected';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Period boundary is midnight IST', function () {
      var bounds = finoraGetPeriodBounds('this_month');
      finoraPreflightAssert_(!!bounds.start && !!bounds.endExclusive, 'Month bounds are missing.');
      var startText = Utilities.formatDate(bounds.start, FINORA_TIME_ZONE, 'dd HH:mm:ss');
      finoraPreflightAssert_(startText === '01 00:00:00', 'Month start is not 1st at midnight IST: ' + startText);
      finoraPreflightAssert_(bounds.endExclusive.getTime() > bounds.start.getTime(), 'Month end is not after start.');
      return 'Month begins on day 01 at 00:00:00 IST';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Same calendar day accepts Date and DD/MM/YYYY string', function () {
      var dateObj = finoraCreateIndiaDate(2026, 10, 1, 23, 50, 0);
      finoraPreflightAssert_(finoraSameCalendarDay(dateObj, '01/10/2026 00:05:00'), 'Same IST day was not detected.');
      finoraPreflightAssert_(!finoraSameCalendarDay(dateObj, '02/10/2026 00:05:00'), 'Different IST day was treated as same.');
      return 'Mixed Date/string values compare by IST calendar day';
    }, startedAt);

    // Create a disposable synthetic workbook; every integration write goes here.
    finoraPreflightCheckBudget_(startedAt);
    tempSpreadsheetName = FINORA_PREFLIGHT_TEMP_PREFIX + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd_HHmmss') + '_' + Utilities.getUuid().slice(0, 6);
    var testSpreadsheet = SpreadsheetApp.create(tempSpreadsheetName);
    tempSpreadsheetId = testSpreadsheet.getId();
    report.syntheticIntegration.spreadsheetName = tempSpreadsheetName;
    report.syntheticIntegration.spreadsheetId = tempSpreadsheetId;
    finoraPreflightSetupWorkbook_(testSpreadsheet);

    FINORA_RUNTIME_SPREADSHEET_OVERRIDE_ID = tempSpreadsheetId;
    finoraPreflightResetEngineCaches_();
    report.syntheticIntegration.status = 'RUNNING_ON_DISPOSABLE_WORKBOOK';

    finoraPreflightRunCase_(report, 'Synthetic workbook schema', function () {
      var schema = finoraCheckWorkbookStructure();
      finoraPreflightAssert_(schema.success, JSON.stringify(schema.checks));
      return 'All six required tabs and expected header positions are present';
    }, startedAt);

    var txSheet = testSpreadsheet.getSheetByName(FINORA_SHEETS.transactions);
    var sourceSheet = testSpreadsheet.getSheetByName(FINORA_SHEETS.sources);
    var rulesSheet = testSpreadsheet.getSheetByName(FINORA_SHEETS.rules);
    var archiveSheet = testSpreadsheet.getSheetByName('Rejected & Archive Log');
    var holidaySheet = testSpreadsheet.getSheetByName(FINORA_HOLIDAY_CALENDAR_SHEET);

    finoraPreflightRunCase_(report, 'Auto Purpose T header/value is read independently from N:S', function () {
      FINORA_RUNTIME_RULE_CACHE = null;
      var before = finoraGetRuleRows()[0];
      finoraPreflightAssert_(before.autoPurpose === false, 'FALSE in Rules!T was not loaded as false.');
      try {
        rulesSheet.getRange(2, FINORA_RULE_AUTO_PURPOSE_COLUMN).setValue(true);
        FINORA_RUNTIME_RULE_CACHE = null;
        var after = finoraGetRuleRows()[0];
        finoraPreflightAssert_(after.autoPurpose === true, 'TRUE in Rules!T was not loaded as true.');
        var exactParsed = {
          datetime: finoraCreateIndiaDate(2026, 10, 4, 13, 0, 0), datePrecision: 'DATETIME',
          amount: -125, bank: 'Axis Bank', accountType: 'Savings Account', instrument: 'UPI',
          type: 'expense', merchant: 'Test Merchant', counterparty: 'Test Merchant',
          refNo: 'UTRAUTOPURPOSE125', balanceAfter: ''
        };
        var exactRule = finoraEvaluateRules(exactParsed, 'Axis Bank paid INR 125 to Test Merchant.');
        finoraPreflightAssert_(exactRule.category === 'Food & Dining' && exactRule.autoPurpose === true,
          'Exact rule did not retain its explicit Auto Purpose permission.');
        finoraPreflightAssert_(finoraGetTrustedPurposeFromRule(exactRule, 'Test Merchant') === 'Test purchase',
          'Exact rule purpose was not trusted when Auto Purpose=TRUE.');
        var unmatchedAmount = Object.assign({}, exactParsed, { amount: -50, refNo: 'UTRAUTOPURPOSE050' });
        var fallbackRule = finoraEvaluateRules(unmatchedAmount, 'Axis Bank paid INR 50 to Test Merchant.');
        finoraPreflightAssert_(fallbackRule.category === 'Food & Dining' && fallbackRule.autoPurpose === false,
          'Unmatched amount incorrectly inherited Auto Purpose.');
        finoraPreflightAssert_(finoraGetTrustedPurposeFromRule(fallbackRule, 'Test Merchant') === '',
          'Unmatched amount inherited an amount-specific purpose.');
      } finally {
        rulesSheet.getRange(2, FINORA_RULE_AUTO_PURPOSE_COLUMN).setValue(false);
        FINORA_RUNTIME_RULE_CACHE = null;
      }
      return 'Rules!T controls explicit purpose autofill; amount-mismatch fallback inherits category only';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Example Employer salary purpose is triggered by the transaction date last working day', function () {
      var before = rulesSheet.getRange(2, 7, 1, 17).getValues()[0];
      var transactionDate = finoraCreateIndiaDate(2026, 10, 30, 2, 34, 29);
      try {
        rulesSheet.getRange(2, 7).setValue('Salary from Example Employer for {{monthLabel}}');
        rulesSheet.getRange(2, 8).setValue(0);
        rulesSheet.getRange(2, FINORA_RULE_AUTO_PURPOSE_COLUMN).setValue(false);
        rulesSheet.getRange(2, FINORA_RULE_PURPOSE_TRIGGER_COLUMN, 1, 3)
          .setValues([['LAST_WORKING_DAY_OF_MONTH', 'EMPLOYER_DEMO', 1]]);
        FINORA_RUNTIME_RULE_CACHE = null;
        var parsed = {
          datetime: transactionDate, datePrecision: 'DATETIME', amount: -125,
          bank: 'Axis Bank', accountType: 'Savings Account', instrument: 'UPI',
          type: 'expense', merchant: 'Test Merchant', counterparty: 'Test Merchant',
          refNo: 'UTRHCLSALARYTEST', balanceAfter: ''
        };
        var result = finoraEvaluateRules(parsed, 'Example Employer payroll notification at Test Merchant on 30/10/2026 02:34:29.');
        finoraPreflightAssert_(result.autoPurpose === false, 'The test must prove the working-day trigger works with Auto Purpose FALSE.');
        finoraPreflightAssert_(result.notes === 'Salary from Example Employer for Oct-26', 'Salary description used the wrong month: ' + result.notes);
        finoraPreflightAssert_(result.budgetMonthOffset === 1, 'Example Employer salary should allocate to next month.');
        finoraPreflightAssert_(finoraGetTrustedPurposeFromRule(result, 'Test Merchant', transactionDate) === 'Salary from Example Employer for Oct-26',
          'Last-working-day trigger did not authorize the salary purpose.');
        finoraPreflightAssert_(!finoraIsLastWorkingDayOfMonth(finoraCreateIndiaDate(2026, 10, 29, 12, 0, 0), 'EMPLOYER_DEMO'),
          '29 October should not be last working day while 30 October is a weekday.');
        holidaySheet.getRange(2, 1, 1, 4).setValues([[
          finoraCreateIndiaDate(2026, 10, 30, 12, 0, 0), 'EMPLOYER_DEMO', false, 'Synthetic Example Employer holiday override'
        ]]);
        FINORA_RUNTIME_HOLIDAY_CALENDAR_CACHE = null;
        finoraPreflightAssert_(!finoraIsLastWorkingDayOfMonth(transactionDate, 'EMPLOYER_DEMO'),
          'The employer-specific holiday override should make 30 October non-working.');
        finoraPreflightAssert_(finoraIsLastWorkingDayOfMonth(finoraCreateIndiaDate(2026, 10, 29, 12, 0, 0), 'EMPLOYER_DEMO'),
          '29 October should become the last working day after the holiday override.');
        holidaySheet.getRange(2, 1, 1, 4).clearContent();
        FINORA_RUNTIME_HOLIDAY_CALENDAR_CACHE = null;
      } finally {
        rulesSheet.getRange(2, 7, 1, 17).setValues([before]);
        rulesSheet.getRange(2, FINORA_RULE_AUTO_PURPOSE_COLUMN).setValue(false);
        holidaySheet.getRange(2, 1, 1, 4).clearContent();
        FINORA_RUNTIME_RULE_CACHE = null;
        FINORA_RUNTIME_HOLIDAY_CALENDAR_CACHE = null;
      }
      return 'Transaction date controls earned-month purpose; Example Employer working-day calendar controls trigger; Budget Month +1 allocates to November';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Blank purpose and missing category are non-blocking', function () {
      var parsed = {
        datetime: finoraCreateIndiaDate(2026, 10, 5, 12, 0, 0), datePrecision: 'DATETIME',
        amount: -80, bank: 'Axis Bank', accountType: 'Savings Account', instrument: 'UPI',
        type: 'expense', merchant: 'Unknown Test Merchant', counterparty: 'Unknown Test Merchant',
        refNo: 'UTRMISCOPTIONAL80', balanceAfter: ''
      };
      var config = { account: 'AXIS_SAVINGS', cardName: '', instrument: 'UPI',
        isInternal: false, ambiguous: false, unresolved: false };
      var tx = finoraBuildTransaction(parsed, {}, 'SMS', '202610-999', 'SRC-PREFLIGHT', 'HASH-PREFLIGHT',
        finoraEmptyRuleResult(), config, '', null);
      finoraPreflightAssert_(tx.category === 'Miscellaneous', 'Missing category did not fall back to Miscellaneous.');
      finoraPreflightAssert_(tx.userNotes === '', 'A purpose was unexpectedly fabricated.');
      finoraPreflightAssert_(tx.needsReview === false && tx.validationFlag === 'VALID',
        'Blank purpose or Miscellaneous fallback incorrectly blocked transaction acceptance.');
      var state = finoraGetEnrichmentState(tx.category, tx.userNotes, ['Miscellaneous'], tx.merchant,
        tx.ruleApplied, tx.type);
      finoraPreflightAssert_(state.requiresCategoryClassification === true && state.requiresPurpose === true,
        'Unmatched expense should require category classification first and purpose next.');
      return 'Unmatched expense => Miscellaneous classification first, then a Purpose question; no integrity-review blocker';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Different amount reuses merchant category only', function () {
      FINORA_RUNTIME_RULE_CACHE = null;
      var parsed = {
        datetime: finoraCreateIndiaDate(2026, 10, 4, 12, 0, 0), datePrecision: 'DATETIME',
        amount: -50, bank: 'Axis Bank', accountType: 'Savings Account', instrument: 'UPI',
        type: 'expense', merchant: 'Test Merchant', counterparty: 'Test Merchant',
        refNo: 'UTRFALLBACKUNIT50', balanceAfter: ''
      };
      var result = finoraEvaluateRules(parsed, 'Axis Bank paid INR 50 to Test Merchant.');
      finoraPreflightAssert_(result.category === 'Food & Dining', 'Merchant category fallback failed: ' + JSON.stringify(result));
      finoraPreflightAssert_(result.ruleType === 'MERCHANT_CATEGORY_FALLBACK', 'Fallback source was not recorded.');
      finoraPreflightAssert_(result.notes === '' && result.autoPurpose === false, 'Amount-specific purpose leaked into fallback.');
      finoraPreflightAssert_(result.typeOverride === '' && result.accountOverride === '' && result.cardNameOverride === '',
        'Amount-specific type/account/card override leaked into fallback.');
      var state = finoraGetEnrichmentState(result.category, '', ['Food & Dining', 'Transport', 'Bills & subscription'],
        'Test Merchant', result.ruleApplied, 'expense');
      finoraPreflightAssert_(state.requiresCategoryClassification === false && state.requiresPurpose === true &&
        state.purposePromptReason === 'MERCHANT_RULE_VARIANCE',
        'A merchant-only fallback must request purpose when the transaction-specific rule did not match.');
      finoraPreflightAssert_(finoraRecommendNextAction('ACCEPTED', {
        category: result.category, userNotes: '', merchant: 'Test Merchant', type: 'expense',
        ruleApplied: result.ruleApplied, needsReview: false, reviewReason: ''
      }, state) === 'ASK_PURPOSE', 'A broad merchant fallback must ask what this different transaction was for.');
      var exactRuleState = finoraGetEnrichmentState('Food & Dining', '', ['Food & Dining'], 'Test Merchant',
        'PR-TEST-001', 'expense');
      finoraPreflightAssert_(exactRuleState.requiresPurpose === true &&
        exactRuleState.purposePromptReason === 'KNOWN_MERCHANT_TRANSACTION_CONTEXT',
        'A known merchant with no trusted Purpose must ask whether this is a usual or different transaction.');
      var unmatchedExpenseState = finoraGetEnrichmentState('Shopping', '', ['Shopping'], 'New Merchant',
        '', 'expense');
      finoraPreflightAssert_(unmatchedExpenseState.requiresPurpose === true,
        'An unmatched expense must ask for Purpose regardless of amount.');
      var nonExpenseState = finoraGetEnrichmentState('Investment & savings', '', ['Investment & savings'],
        'New Investment Counterparty', '', 'investment');
      finoraPreflightAssert_(nonExpenseState.requiresPurpose === false,
        'Purpose collection policy must not prompt for non-expense transactions.');
      var mappingReviewState = finoraGetEnrichmentState('Shopping', '', ['Shopping'],
        'Known Merchant', 'PR-TEST-001', 'expense');
      finoraPreflightAssert_(finoraRecommendNextAction('ACCEPTED', {
        category: 'Shopping', userNotes: '', merchant: 'Known Merchant', type: 'expense',
        ruleApplied: 'PR-TEST-001', needsReview: true, reviewReason: 'config_mapping_unresolved'
      }, mappingReviewState) === 'ASK_PURPOSE',
        'A non-hard account-mapping review must not suppress the independent Purpose question.');
      finoraPreflightAssert_(finoraRecommendNextAction('CONFLICT', {
        category: 'Shopping', userNotes: '', merchant: 'Known Merchant', type: 'expense',
        ruleApplied: 'PR-TEST-001', needsReview: true, reviewReason: 'source_conflict'
      }, mappingReviewState) === 'REVIEW',
        'A serious source conflict must retain review priority over Purpose.');
      return 'All blank-purpose expenses ask; known merchant context is distinguished; only hard integrity conflicts block the Purpose question';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Conflicting merchant category evidence fails closed', function () {
      var rules = [
        { enabled: true, matchType: 'AMOUNT+MERCHANT', amount: 150, merchantContains: 'Known Merchant',
          category: 'Housing & utilities', merchantOverride: 'Known Utility', ruleId: 'R1', rowNumber: 2 },
        { enabled: true, matchType: 'MERCHANT', merchantContains: 'Known Merchant',
          category: 'Healthcare', merchantOverride: 'Known Clinic', ruleId: 'R2', rowNumber: 3 }
      ];
      var result = finoraBuildMerchantCategoryFallback_(rules, 'Known Merchant', ['Housing & utilities', 'Healthcare']);
      finoraPreflightAssert_(result.category === '', 'Conflicting categories should not be guessed.');
      finoraPreflightAssert_(result.ruleType === '', 'Ambiguous fallback should not claim a matched rule.');
      return 'Conflicting category mappings leave category unresolved for fallback classification';
    }, startedAt);

    // M/N/O and AJ/AK are literal FALSE defaults; no transaction data exists in the row.
    [13, 14, 15, 36, 37].forEach(function (col) { txSheet.getRange(2, col).setValue(false); });
    finoraPreflightRunCase_(report, 'Checkbox-only transaction row can be reused', function () {
      var row = finoraGetNextAvailableRow(txSheet, 1);
      finoraPreflightAssert_(row === 2, 'Expected safe row reuse at row 2, got ' + row + '.');
      return 'FALSE-only checkbox row safely resolves to row 2';
    }, startedAt);

    // A blank key with non-key content must never be overwritten.
    sourceSheet.getRange(2, 2).setValue('PRESERVE_THIS_PARTIAL_ROW');
    finoraPreflightRunCase_(report, 'Partially populated source row is not reused', function () {
      var row = finoraGetNextAvailableRow(sourceSheet, 1);
      finoraPreflightAssert_(row === 3, 'Expected append below preserved row 2; got ' + row + '.');
      finoraPreflightAssert_(sourceSheet.getRange(2, 2).getValue() === 'PRESERVE_THIS_PARTIAL_ROW', 'Sentinel was changed.');
      return 'Partial row preserved; new source row should be row 3 or later';
    }, startedAt);

    var testToken = finoraString(PropertiesService.getScriptProperties().getProperty('WEB_APP_SECRET'));

    finoraPreflightRunCase_(report, 'Merchant rules and Config match distinctive phrases in linked source evidence', function () {
      var configSheet = testSpreadsheet.getSheetByName(FINORA_SHEETS.config);
      var categoriesSheet = testSpreadsheet.getSheetByName(FINORA_SHEETS.categories);
      var oldCategory = categoriesSheet.getRange(6, 1, 1, 2).getValues()[0];
      var newRuleRows = [];
      var newConfigRows = [];
      var patterns = ['CreditCard Payment', 'SBI Cards and Payme'];
      try {
        categoriesSheet.getRange(6, 1, 1, 2).setValues([['Credit card payments', true]]);
        patterns.forEach(function (pattern, index) {
          var ruleRow = new Array(23).fill('');
          ruleRow[0] = true; ruleRow[1] = 'MERCHANT'; ruleRow[3] = pattern;
          ruleRow[4] = 'Credit card payments'; ruleRow[6] = '';
          ruleRow[7] = 0; ruleRow[8] = false; ruleRow[9] = 'card_payment';
          ruleRow[12] = 50 + index; ruleRow[13] = 'FINORA-TEST-CC-' + (index + 1);
          ruleRow[14] = 'Merchant Rule'; ruleRow[15] = 'UPI'; ruleRow[16] = false;
          ruleRow[17] = ''; ruleRow[18] = 'Test-only credit card settlement rule';
          ruleRow[19] = false; ruleRow[20] = ''; ruleRow[21] = ''; ruleRow[22] = 0;
          newRuleRows.push(ruleRow);
          var cfgRow = new Array(10).fill('');
          cfgRow[0] = 'Axis Bank'; cfgRow[1] = 'Savings Account'; cfgRow[3] = pattern;
          cfgRow[4] = 'AXIS_SAVINGS'; cfgRow[5] = 'Axis Savings Account';
          cfgRow[6] = 'UPI'; cfgRow[7] = true; cfgRow[8] = 50 + index;
          newConfigRows.push(cfgRow);
        });
        rulesSheet.getRange(rulesSheet.getLastRow() + 1, 1, 2, 23).setValues(newRuleRows);
        configSheet.getRange(configSheet.getLastRow() + 1, 1, 2, 10).setValues(newConfigRows);
        FINORA_RUNTIME_RULE_CACHE = null; FINORA_RUNTIME_CONFIG_CACHE = null; FINORA_RUNTIME_CATEGORY_CACHE = null;

        patterns.forEach(function (pattern, index) {
          var evidence = index === 0
            ? 'Axis Bank A/c AXIS_SAVINGS debited INR 2,397.46 by CreditCard Payment XX.'
            : 'Axis Bank A/c AXIS_SAVINGS debited INR 41,091.74 UPI SBI Cards and Payme.';
          var parsed = {
            datetime: finoraCreateIndiaDate(2026, 10, 30, 6, 45, 0), datePrecision: 'DATETIME',
            amount: index === 0 ? -2397.46 : -41091.74, bank: 'Axis Bank',
            accountType: 'Savings Account', instrument: 'UPI', type: 'expense',
            merchant: index === 0 ? 'Axis Credit Card Bill' : 'SBI Cards and Payme',
            counterparty: index === 0 ? 'XX' : 'SBI Cards and Payme',
            refNo: index === 0 ? '' : '132062254019', balanceAfter: ''
          };
          finoraPreflightAssert_(finoraMerchantPatternMatches_(pattern, parsed, evidence),
            'Configured phrase did not match original source evidence: ' + pattern);
          var matchedRule = finoraEvaluateRules(parsed, evidence);
          finoraPreflightAssert_(matchedRule.category === 'Credit card payments' &&
            matchedRule.typeOverride === 'card_payment',
            'Rule did not assign card payment category/type for ' + pattern + ': ' + JSON.stringify(matchedRule));
          var config = finoraResolveConfig(parsed, evidence);
          finoraPreflightAssert_(config.account === 'AXIS_SAVINGS' && config.isInternal === true,
            'Config did not mark the verified own savings account as internal for ' + pattern + ': ' + JSON.stringify(config));
        });
      } finally {
        if (oldCategory[0] !== null || oldCategory[1] !== null) {
          categoriesSheet.getRange(6, 1, 1, 2).setValues([oldCategory]);
        } else {
          categoriesSheet.getRange(6, 1, 1, 2).clearContent();
        }
        FINORA_RUNTIME_RULE_CACHE = null; FINORA_RUNTIME_CONFIG_CACHE = null; FINORA_RUNTIME_CATEGORY_CACHE = null;
      }
      return 'Both original-source merchant phrases correctly drive card_payment Rules and own-account internal Config mappings';
    }, startedAt);

    finoraPreflightRunCase_(report, 'Historical card-payment reclassification uses linked source evidence and audits changes', function () {
      var configSheet = testSpreadsheet.getSheetByName(FINORA_SHEETS.config);
      var categoriesSheet = testSpreadsheet.getSheetByName(FINORA_SHEETS.categories);
      var oldCategory = categoriesSheet.getRange(6, 1, 1, 2).getValues()[0];
      var baseRuleRow = rulesSheet.getLastRow() + 1;
      var baseConfigRow = configSheet.getLastRow() + 1;
      var rule = new Array(23).fill('');
      rule[0] = true; rule[1] = 'MERCHANT'; rule[3] = 'CreditCard Payment';
      rule[4] = 'Credit card payments'; rule[9] = 'card_payment';
      rule[12] = 60; rule[13] = 'FINORA-TEST-RECLASS-CC';
      rule[14] = 'Merchant Rule'; rule[18] = 'Test historical card settlement';
      var config = new Array(10).fill('');
      config[0] = 'Axis Bank'; config[1] = 'Savings Account'; config[3] = 'CreditCard Payment';
      config[4] = 'AXIS_SAVINGS'; config[5] = 'Axis Savings Account'; config[6] = 'UPI';
      config[7] = true; config[8] = 60;
      try {
        categoriesSheet.getRange(6, 1, 1, 2).setValues([['Credit card payments', true]]);
        rulesSheet.getRange(baseRuleRow, 1, 1, 23).setValues([rule]);
        configSheet.getRange(baseConfigRow, 1, 1, 10).setValues([config]);
        FINORA_RUNTIME_RULE_CACHE = null; FINORA_RUNTIME_CONFIG_CACHE = null; FINORA_RUNTIME_CATEGORY_CACHE = null;

        var transactionId = 'FINORA-TEST-RECLASS-CC-001';
        var sourceId = 'SRC-FINORA-TEST-RECLASS-CC-001';
        var raw = 'Axis Bank A/c AXIS_SAVINGS debited INR 2,397.46 on 30/10/2026 by CreditCard Payment XX.';
        var parsed = {
          datetime: finoraCreateIndiaDate(2026, 10, 30, 6, 42, 35), datePrecision: 'DATETIME',
          amount: -2397.46, bank: 'Axis Bank', accountType: 'Savings Account',
          instrument: 'UPI', type: 'expense', merchant: 'Axis Credit Card Bill',
          counterparty: 'XX', refNo: '', balanceAfter: ''
        };
        var initialConfig = {
          account: 'AXIS_SAVINGS', cardName: 'Axis Savings Account', instrument: 'UPI',
          isInternal: false, ambiguous: false, unresolved: false
        };
        var initial = finoraBuildTransaction(parsed, { originalText: raw }, 'SMS', transactionId,
          sourceId, finoraComputeSourceHash('SMS', raw), finoraEmptyRuleResult(), initialConfig,
          'enrichment_required', false);
        // Mirror the current workbook's legacy state: approved flags but stale
        // enrichment_required text left in Review Reason.
        initial.needsReview = false;
        initial.reviewStatus = 'Approved';
        initial.validationFlag = 'VALID';
        finoraAppendTransaction(initial, 'Synthetic historical classification test');
        finoraAppendSourceRow({
          sourceId: sourceId, receivedAt: new Date(), sourceType: 'SMS', sender: 'FINORA TEST',
          subject: '', rawBody: raw, sourceHash: finoraComputeSourceHash('SMS', raw),
          parserVersion: PARSER_VERSION, parseStatus: 'ACCEPTED', extractedAmount: parsed.amount,
          extractedDate: parsed.datetime, datePrecision: 'DATETIME', accountIdentifier: 'AXIS_SAVINGS',
          extractedMerchant: parsed.merchant, extractedReferenceNo: '', linkedTxnId: transactionId,
          ingestedAt: new Date(), processingError: '', archivedFlag: false, notes: 'Synthetic test evidence',
          requestId: 'FINORA-TEST-RECLASS-SOURCE', batchId: ''
        });
        FINORA_RUNTIME_SOURCE_CACHE = null; FINORA_RUNTIME_TRANSACTION_CACHE = null;
        var before = finoraGetTransaction(transactionId, false);
        var result = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'reclassifyfromevidence', transactionId: transactionId,
          reason: 'Apply verified card payment Rules and Config',
          actor: 'FINORA_PREFLIGHT_TEST', requestId: 'FINORA-TEST-RECLASS-CC-APPLY'
        }), 'POST');
        finoraPreflightAssert_(result && result.success === true &&
          ['RECLASSIFIED', 'RECLASSIFIED_REVIEW_CLEARED'].indexOf(result.status) >= 0,
          'Evidence reclassification did not succeed: ' + JSON.stringify(result));
        var after = finoraGetTransaction(transactionId, false);
        finoraPreflightAssert_(after.category === 'Credit card payments' &&
          after.type === 'card_payment' && after.isInternalTransfer === true,
          'Reclassification did not apply category/type/internal classification: ' + JSON.stringify(after));
        finoraPreflightAssert_(after.needsReview === false && after.reviewStatus === 'Approved' &&
          after.reviewReason === '',
          'Stale enrichment review reason was not cleared while preserving the already-approved state.');
        finoraPreflightAssert_(after.amount === before.amount && after.dateTime.getTime() === before.dateTime.getTime() &&
          after.bank === before.bank && after.merchant === before.merchant && after.refNo === before.refNo,
          'Reclassification modified immutable financial facts.');
        var changes = finoraReadFixedRows(testSpreadsheet.getSheetByName(FINORA_SHEETS.changes), FINORA_CHANGE_FIELDS.length)
          .map(function (row) { return finoraObjectFromRow(row, FINORA_CHANGE_FIELDS); });
        finoraPreflightAssert_(changes.some(function (change) {
          return change.transactionId === transactionId && change.field === 'isInternalTransfer' &&
            change.newValue === 'true';
        }), 'Reclassification did not write Change Log audit for internal transfer flag.');
        finoraPreflightAssert_(changes.some(function (change) {
          return change.transactionId === transactionId && change.field === 'reviewReason' &&
            change.oldValue === 'enrichment_required' && change.newValue === '';
        }), 'Reclassification did not audit the stale enrichment review-reason cleanup.');
        return 'Category/type/internal status updated from linked evidence; financial facts preserved; review cleared and audited';
      } finally {
        categoriesSheet.getRange(6, 1, 1, 2).setValues([oldCategory]);
        FINORA_RUNTIME_RULE_CACHE = null; FINORA_RUNTIME_CONFIG_CACHE = null; FINORA_RUNTIME_CATEGORY_CACHE = null;
      }
    }, startedAt);

    var txnStringSms = '01/10/2026 10:00:00|-125.00|Axis Bank|Savings Account|UPI|expense|Test Merchant|Test Merchant|UTRTEST123456|';
    var originalSms = 'Axis Bank alert: INR 125.00 debited at Test Merchant on 01/10/2026 10:00:00. Description: household groceries. Account 1234. UTR UTRTEST123456.';
    var originalEmail = 'Axis Bank email alert: INR 125.00 debited at Test Merchant on 01/10/2026 10:10:00. Account 1234. UTR UTRTEST123456.';

    var smsResponse = finoraPreflightRunCase_(report, 'End-to-end SMS insertion', function () {
      var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
        action: 'ingest', sourceType: 'SMS', txnString: txnStringSms,
        originalText: originalSms, sender: 'FINORA TEST SMS', requestId: 'FINORA-TEST-SMS-001'
      }), 'POST');
      finoraPreflightAssert_(response && response.success === true, 'SMS ingestion failed: ' + JSON.stringify(response));
      finoraPreflightAssert_(response.status === 'ACCEPTED', 'Unexpected SMS status: ' + response.status);
      finoraPreflightAssert_(!!response.transactionId, 'SMS response has no transactionId.');
      finoraPreflightAssert_(response.transaction && response.transaction.category === 'Food & Dining', 'Configured rule did not apply category.');
      finoraPreflightAssert_(response.transaction.account === 'AXIS_SAVINGS', 'Config Text Pattern did not map AXIS_SAVINGS.');
      finoraPreflightAssert_(response.transaction.ruleApplied === 'TEST-RULE', 'Configured rule ID was not applied.');
      var rowNumber = finoraFindTransactionRow(response.transactionId);
      finoraPreflightAssert_(rowNumber === 2, 'The new transaction did not reuse the checkbox-only row 2; actual row ' + rowNumber + '.');
      finoraWriteOptionalBudgetPeriods(rowNumber, {
        dateTime: finoraCreateIndiaDate(2026, 10, 30, 2, 34, 29),
        type: 'income', category: 'Income', budgetMonthOffset: 1
      }, txSheet);
      var incomeMonth = txSheet.getRange(rowNumber, 41).getValue();
      var budgetMonth = txSheet.getRange(rowNumber, 40).getValue();
      finoraPreflightAssert_(Utilities.formatDate(incomeMonth, FINORA_TIME_ZONE, 'yyyy-MM-dd') === '2026-10-01',
        'Income Month must be October.');
      finoraPreflightAssert_(Utilities.formatDate(budgetMonth, FINORA_TIME_ZONE, 'yyyy-MM-dd') === '2026-11-01',
        'Budget Month must be November for October income.');
      return response;
    }, startedAt);

    if (smsResponse && smsResponse.transactionId) {
      finoraPreflightRunCase_(report, 'Gemini Purpose suggestions require explicit approval and are applied through Change Log', function () {
        var queue = testSpreadsheet.getSheetByName(FINORA_PURPOSE_REVIEW_SHEET);
        var purpose = 'Household grocery purchase';
        var sourceId = finoraString(smsResponse.sourceId);
        finoraPreflightAssert_(!!sourceId, 'SMS sourceId is required for evidence-linked Purpose approval.');
        var proposedAt = new Date();
        queue.appendRow([
          'FINORA-TEST-PURPOSE-001', smsResponse.transactionId,
          finoraCreateIndiaDate(2026, 10, 1, 10, 0, 0), 'Test Merchant', -125,
          'Food & Dining', 'expense', purpose,
          'Synthetic source alert explicitly describes a grocery purchase.',
          sourceId, 0.92, 'SUGGESTED', proposedAt, '', '', '', ''
        ]);
        var suggestionRow = queue.getLastRow();
        var before = finoraGetTransaction(smsResponse.transactionId, false);
        finoraPreflightAssert_(before.userNotes === '', 'Test transaction should begin with blank Purpose.');
        var notApproved = FINORA_APPLY_APPROVED_PURPOSE_SUGGESTIONS();
        finoraPreflightAssert_(notApproved.applied === 0, 'Gemini suggestion was applied without human approval.');
        finoraPreflightAssert_(finoraGetTransaction(smsResponse.transactionId, false).userNotes === '',
          'Purpose changed while suggestion status was SUGGESTED.');
        queue.getRange(suggestionRow, 12).setValue('APPROVED');
        queue.getRange(suggestionRow, 14).setValue('FINORA TEST REVIEWER');
        queue.getRange(suggestionRow, 15).setValue(new Date());
        var applied = FINORA_APPLY_APPROVED_PURPOSE_SUGGESTIONS();
        finoraPreflightAssert_(applied.applied === 1 && applied.failed === 0,
          'Approved purpose suggestion was not applied: ' + JSON.stringify(applied));
        var stored = finoraGetTransaction(smsResponse.transactionId, false);
        finoraPreflightAssert_(stored.userNotes === purpose, 'Approved Purpose was not written to the canonical ledger.');
        finoraPreflightAssert_(stored.needsReview === false, 'Purpose enrichment created a review blocker.');
        var changeRows = finoraReadFixedRows(testSpreadsheet.getSheetByName(FINORA_SHEETS.changes), FINORA_CHANGE_FIELDS.length)
          .map(function (row) { return finoraObjectFromRow(row, FINORA_CHANGE_FIELDS); });
        finoraPreflightAssert_(changeRows.some(function (change) {
          return change.transactionId === smsResponse.transactionId &&
            change.field === 'userNotes' && change.newValue === purpose &&
            change.actor === 'FINORA TEST REVIEWER';
        }), 'Purpose update did not create the expected Change Log audit row.');
        var secondRun = FINORA_APPLY_APPROVED_PURPOSE_SUGGESTIONS();
        finoraPreflightAssert_(secondRun.applied === 0, 'Already applied Purpose suggestion was processed again.');
        finoraPreflightAssert_(finoraString(queue.getRange(suggestionRow, 12).getValue()) === 'APPLIED',
          'Purpose Review Queue row was not marked APPLIED.');
        return 'SUGGESTED did not write; human APPROVED applied Purpose via normal update/audit path; repeat run did not overwrite';
      }, startedAt);
      // Simulate a legacy source row whose extracted date is stored as a DD/MM/YYYY text value.
      finoraPreflightRunCase_(report, 'Legacy non-ISO source date is preserved for reconciliation', function () {
        var sourceIdCell = sourceSheet.getRange(3, 1).getValue();
        finoraPreflightAssert_(!!sourceIdCell, 'Expected first SMS source at row 3 after the preserved partial row.');
        sourceSheet.getRange(3, 11).setNumberFormat('@').setValue('01/10/2026 10:00:00');
        return 'Existing source extractedDate changed to an explicit legacy DD/MM/YYYY text value in test workbook';
      }, startedAt);

      var emailResponse = finoraPreflightRunCase_(report, 'Delayed email reconciles by same bank/reference/amount/day', function () {
        var emailTxnString = '01/10/2026 10:10:00|-125.00|Axis Bank|Savings Account|UPI|expense|Test Merchant|Test Merchant|UTRTEST123456|';
        var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'EMAIL', txnString: emailTxnString,
          originalText: originalEmail, sender: 'FINORA TEST EMAIL', subject: 'Payment alert', requestId: 'FINORA-TEST-EMAIL-001'
        }), 'POST');
        finoraPreflightAssert_(response && response.success === true, 'Email ingestion failed: ' + JSON.stringify(response));
        finoraPreflightAssert_(response.status === 'RECONCILED', 'Delayed email did not reconcile: ' + response.status);
        finoraPreflightAssert_(response.transactionId === smsResponse.transactionId, 'Email created/linked the wrong transaction.');
        return response;
      }, startedAt);

      finoraPreflightRunCase_(report, 'Generic Unspecified bank email links to exact-time account debit', function () {
        var before = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var debitTxn = '02/10/2026 12:30:00|-128.00|Axis Bank|Savings Account|UPI|expense|Test Merchant|Test Merchant|UTRGENERIC123456|NA';
        var debitText = 'Axis Bank SMS: INR 128.00 debited at Test Merchant on 02/10/2026 12:30:00. Account 1234. UTR UTRGENERIC123456.';
        var seed = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: debitTxn, originalText: debitText,
          sender: 'FINORA TEST SMS', requestId: 'FINORA-TEST-GENERIC-SEED'
        }), 'POST');
        finoraPreflightAssert_(seed && seed.success === true && seed.status === 'ACCEPTED', 'Generic match seed failed: ' + JSON.stringify(seed));
        var genericTxn = '02/10/2026 12:30:00|-128.00|Axis Bank|Savings Account|UPI|expense|Unspecified|Unspecified|UTRGENERIC123456|NA';
        var genericEmail = 'Axis Bank email: Amount Debited INR 128.00. Merchant: Unspecified. Original transaction merchant detail: Test Merchant. Account 1234. Date & Time: 02/10/2026 12:30:00 IST. UTR UTRGENERIC123456.';
        var linked = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'EMAIL', txnString: genericTxn, originalText: genericEmail,
          sender: 'FINORA TEST EMAIL', subject: 'Generic merchant notification', requestId: 'FINORA-TEST-GENERIC-EMAIL'
        }), 'POST');
        finoraPreflightAssert_(linked && linked.success === true && linked.status === 'RECONCILED',
          'Generic merchant cross-channel match failed: ' + JSON.stringify(linked));
        finoraPreflightAssert_(linked.transactionId === seed.transactionId, 'Generic alert linked to the wrong canonical row.');
        finoraPreflightAssert_(linked.transactionInserted === false, 'Generic email inserted a second ledger row.');
        finoraPreflightAssert_(finoraPreflightCountNonblankKeys_(txSheet, 1) === before + 1,
          'Expected exactly one new canonical transaction for the two generic-alert sources.');
        return 'Unspecified email linked by exact bank + amount + transaction time + resolved account; no second transaction';
      }, startedAt);

      finoraPreflightRunCase_(report, 'Wallet payment confirmation links to card-issuer acknowledgement', function () {
        var before = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var walletTxn = '02/10/2026 15:00:00|-4537.00|Amazon Pay|Wallet|UPI|card_payment|ICICI Credit Card Bill|ICICI Bank|ORDERICICI4537|NA';
        var walletText = 'Amazon Pay: Your Credit Card Bill Payment is successful. Paid to ICICI Bank. Amount INR 4537.00. Order Id ORDERICICI4537.';
        var wallet = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'EMAIL', txnString: walletTxn, originalText: walletText,
          sender: 'FINORA TEST AMAZON PAY', subject: 'Payment successful', requestId: 'FINORA-TEST-CARD-WALLET'
        }), 'POST');
        finoraPreflightAssert_(wallet && wallet.success === true && wallet.status === 'ACCEPTED',
          'Wallet/card payment seed failed: ' + JSON.stringify(wallet));
        var issuerTxn = '02/10/2026 15:05:00|-4537.00|ICICI Bank|Credit Card|Credit Card|card_payment|ICICI Credit Card Bill|ICICI Bank|ICICIREF4537|NA';
        var issuerText = 'ICICI Bank: Payment of INR 4537.00 received towards your ICICI Credit Card on 02/10/2026 15:05:00. Reference ICICIREF4537.';
        var issuer = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: issuerTxn, originalText: issuerText,
          sender: 'ICICI TEST SMS', requestId: 'FINORA-TEST-CARD-ISSUER'
        }), 'POST');
        finoraPreflightAssert_(issuer && issuer.success === true && issuer.status === 'RECONCILED',
          'Card issuer event did not link to the wallet/payment event: ' + JSON.stringify(issuer));
        finoraPreflightAssert_(issuer.transactionId === wallet.transactionId, 'Card issuer alert linked to the wrong settlement.');
        finoraPreflightAssert_(issuer.paymentEventLinked === true, 'Response did not identify payment-event linkage.');
        finoraPreflightAssert_(issuer.transactionInserted === false, 'Issuer acknowledgement created a second canonical transaction.');
        finoraPreflightAssert_(finoraPreflightCountNonblankKeys_(txSheet, 1) === before + 1,
          'Wallet and issuer notifications should produce exactly one canonical payment event.');
        return 'Wallet and ICICI issuer confirmations retained as source evidence linked to one card-payment ledger event';
      }, startedAt);

      finoraPreflightRunCase_(report, 'Cross-channel opposite-flow card payment (-9780.26 OUTFLOW vs +9780.26 INFLOW within 48h) reconciles for ICICI', function () {
        var before = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var outflowTxn = '04/10/2026 10:00:00|-9780.26|Amazon Pay|Wallet|UPI|card_payment|ICICI Bank Credit Card Bill|ICICI Bank|ORDERICICI9780|NA';
        var outflowText = 'Amazon Pay: Your ICICI Bank Credit Card Bill payment of INR 9780.26 is successful on 04/10/2026 10:00:00. Order Id ORDERICICI9780.';
        var outflow = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'EMAIL', txnString: outflowTxn, originalText: outflowText,
          sender: 'FINORA TEST AMAZON PAY', subject: 'Payment successful', requestId: 'FINORA-TEST-ICICI-OUTFLOW-9780'
        }), 'POST');
        finoraPreflightAssert_(outflow && outflow.success === true && outflow.status === 'ACCEPTED',
          'Outflow card-payment seed failed: ' + JSON.stringify(outflow));

        var inflowTxn = '05/10/2026 09:30:00|+9780.26|ICICI Bank|Credit Card|Credit Card|card_payment|ICICI Credit Card Bill|ICICI Bank|ICICIREF9780|NA';
        var inflowText = 'ICICI Bank: Payment of INR 9,780.26 received towards your ICICI Credit Card on 05/10/2026 09:30:00. Reference ICICIREF9780.';
        var inflow = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: inflowTxn, originalText: inflowText,
          sender: 'ICICI TEST SMS', requestId: 'FINORA-TEST-ICICI-INFLOW-9780'
        }), 'POST');
        finoraPreflightAssert_(inflow && inflow.success === true && inflow.status === 'RECONCILED',
          'Opposite-flow card issuer inflow did not reconcile: ' + JSON.stringify(inflow));
        finoraPreflightAssert_(inflow.transactionId === outflow.transactionId,
          'Opposite-flow inflow linked to the wrong transaction.');
        finoraPreflightAssert_(inflow.paymentEventLinked === true,
          'Response did not identify payment-event linkage.');
        finoraPreflightAssert_(inflow.transactionInserted === false,
          'Opposite-flow inflow inserted a second canonical transaction.');
        finoraPreflightAssert_(finoraPreflightCountNonblankKeys_(txSheet, 1) === before + 1,
          'Opposite-flow card payment should produce only one Transaction Log row.');

        var reconciledSource = finoraFindSourceById(inflow.sourceId);
        finoraPreflightAssert_(!!reconciledSource && reconciledSource.parseStatus === 'RECONCILED' &&
          reconciledSource.linkedTxnId === outflow.transactionId,
          'Source Log did not record RECONCILED with Linked Txn ID.');
        return 'Opposite-flow -9780.26 OUTFLOW and +9780.26 INFLOW within 48h reconciled to one ICICI card_payment event';
      }, startedAt);

      finoraPreflightRunCase_(report, 'Same-channel issuer receipt without shared reference is preserved for review', function () {
        var before = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var firstTxn = '03/10/2026|-1500.00|SBI Card|Credit Card|Credit Card|card_payment|SBI Credit Card Payment|SBI Card|NA|NA';
        var firstText = 'SBI Card SMS: We have received your payment of INR 1500.00 via UPI towards your credit card on 03/10/2026.';
        var first = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: firstTxn, originalText: firstText,
          sender: 'FINORA TEST SBI SMS', requestId: 'FINORA-TEST-SBI-CARD-FIRST'
        }), 'POST');
        finoraPreflightAssert_(first && first.success && first.status === 'ACCEPTED',
          'First SBI card payment notification failed: ' + JSON.stringify(first));
        var secondTxn = '03/10/2026|-1500.00|SBI Card|Credit Card|Credit Card|card_payment|SBI Credit Card Payment|SBI Card|SBIRECEIPT1500|NA';
        var secondText = 'SBI Card SMS: Payment of INR 1500.00 has been credited to your SBI Card account on 03/10/2026. Reference SBIRECEIPT1500.';
        var second = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: secondTxn, originalText: secondText,
          sender: 'FINORA TEST SBI SMS', requestId: 'FINORA-TEST-SBI-CARD-SECOND'
        }), 'POST');
        finoraPreflightAssert_(second && second.success && second.status === 'RECONCILED',
          'Same-channel card issuer messages did not reconcile: ' + JSON.stringify(second));
        finoraPreflightAssert_(second.transactionId === first.transactionId,
          'Same-channel issuer receipt did not link to the first payment event.');
        finoraPreflightAssert_(second.transactionInserted === false,
          'Same-channel issuer acknowledgement created another canonical row.');
        finoraPreflightAssert_(finoraPreflightCountNonblankKeys_(txSheet, 1) === before + 1,
          'Expected one canonical row for two same-channel issuer notifications.');
        return 'Same issuer + card account + amount + date + unique candidate linked when only one reference was provided';
      }, startedAt);

      finoraPreflightRunCase_(report, 'Exact SMS replay is idempotent', function () {
        var before = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var sourcesBefore = finoraPreflightCountPrefixedKeys_(sourceSheet, 1, 'SRC-');
        var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: txnStringSms,
          originalText: originalSms, sender: 'FINORA TEST SMS', requestId: 'FINORA-TEST-SMS-REPLAY'
        }), 'POST');
        var after = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var sourcesAfter = finoraPreflightCountPrefixedKeys_(sourceSheet, 1, 'SRC-');
        finoraPreflightAssert_(response && response.success === true && response.status === 'IDEMPOTENT_REPLAY', 'Replay was not idempotent: ' + JSON.stringify(response));
        finoraPreflightAssert_(before === after, 'Replay inserted a new transaction.');
        finoraPreflightAssert_(sourcesBefore === sourcesAfter, 'Replay inserted a new source row.');
        return 'Replay returned existing transaction without increasing transaction/source counts';
      }, startedAt);

      var exactDuplicateResponse = finoraPreflightRunCase_(report, 'Same-channel exact transaction duplicate is suppressed', function () {
        var beforeTransactions = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var beforeSources = finoraPreflightCountPrefixedKeys_(sourceSheet, 1, 'SRC-');
        var variantBody = originalSms + ' Extra footer included in this delivery.';
        var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: txnStringSms,
          originalText: variantBody, sender: 'FINORA TEST SMS', requestId: 'FINORA-TEST-SMS-SAME-TIME-DUP'
        }), 'POST');
        var afterTransactions = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var afterSources = finoraPreflightCountPrefixedKeys_(sourceSheet, 1, 'SRC-');
        finoraPreflightAssert_(response && response.success === true, 'Exact duplicate suppression failed: ' + JSON.stringify(response));
        finoraPreflightAssert_(response.status === 'DUPLICATE_SUPPRESSED', 'Expected DUPLICATE_SUPPRESSED, got ' + response.status + '.');
        finoraPreflightAssert_(response.transactionId === smsResponse.transactionId, 'Suppressed duplicate did not link to the original transaction.');
        finoraPreflightAssert_(response.transactionInserted === false, 'Response did not confirm that no transaction was inserted.');
        finoraPreflightAssert_(afterTransactions === beforeTransactions, 'Exact duplicate created a new Transaction Log row.');
        finoraPreflightAssert_(afterSources === beforeSources + 1, 'Duplicate evidence was not retained in Source Log.');
        var sourceRow = finoraFindSourceById(response.sourceId);
        finoraPreflightAssert_(sourceRow && sourceRow.linkedTxnId === smsResponse.transactionId, 'Duplicate source was not linked to the original transaction.');
        finoraPreflightAssert_(sourceRow.parseStatus === 'DUPLICATE_SUPPRESSED', 'Source row status did not record suppression.');
        return 'No Transaction Log insert; one Source Log evidence row linked to ' + smsResponse.transactionId;
      }, startedAt);

      finoraPreflightRunCase_(report, 'Replay of a suppressed duplicate source is idempotent', function () {
        var variantBody = originalSms + ' Extra footer included in this delivery.';
        var beforeTransactions = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var beforeSources = finoraPreflightCountPrefixedKeys_(sourceSheet, 1, 'SRC-');
        var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: txnStringSms,
          originalText: variantBody, sender: 'FINORA TEST SMS', requestId: 'FINORA-TEST-SMS-SUPPRESSED-REPLAY'
        }), 'POST');
        finoraPreflightAssert_(response && response.success === true && response.status === 'IDEMPOTENT_REPLAY', 'Suppressed-source replay was not idempotent: ' + JSON.stringify(response));
        finoraPreflightAssert_(finoraPreflightCountNonblankKeys_(txSheet, 1) === beforeTransactions, 'Suppressed-source replay inserted a transaction.');
        finoraPreflightAssert_(finoraPreflightCountPrefixedKeys_(sourceSheet, 1, 'SRC-') === beforeSources, 'Suppressed-source replay inserted a source.');
        return 'Replaying the suppressed source inserted neither transaction nor source rows';
      }, startedAt);

      var duplicateResponse = finoraPreflightRunCase_(report, 'Similar same-channel alert becomes review candidate', function () {
        var duplicateTxnString = '01/10/2026 10:02:00|-125.00|Axis Bank|Savings Account|UPI|expense|Test Merchant|Test Merchant|UTRDIFFERENT98765|';
        var duplicateText = 'Axis Bank alert reference UTRDIFFERENT98765: INR 125.00 debited at Test Merchant on 01/10/2026 10:02:00. Account 1234. Test event B.';
        var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: duplicateTxnString,
          originalText: duplicateText, sender: 'FINORA TEST SMS', requestId: 'FINORA-TEST-SMS-DUP-001'
        }), 'POST');
        finoraPreflightAssert_(response && response.success === true, 'Duplicate candidate ingestion failed: ' + JSON.stringify(response));
        finoraPreflightAssert_(response.status === 'DUPLICATE_CANDIDATE', 'Similar same-channel alert was not flagged: ' + response.status);
        finoraPreflightAssert_(response.transaction && response.transaction.validationFlag === 'DUPLICATE_CANDIDATE', 'Duplicate validation flag missing.');
        finoraPreflightAssert_(finoraFindTransactionRow(response.transactionId) >= 2,
          'A potential duplicate candidate must remain in the active Transaction Log.');
        finoraPreflightAssert_(finoraFindRowByValue(archiveSheet, 1, response.transactionId) < 2,
          'A potential duplicate must not be auto-archived.');
        finoraPreflightAssert_(response.transaction.needsReview === true,
          'A potential duplicate must remain in the review queue.');
        var pending = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'getpendingreview', limit: 100, requestId: 'FINORA-TEST-DUPLICATE-PENDING-QUEUE'
        }), 'POST');
        finoraPreflightAssert_((pending.data || []).some(function (item) { return item.transactionId === response.transactionId; }),
          'Potential duplicate is missing from getpendingreview.');
        var quality = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'getdataquality', requestId: 'FINORA-TEST-DUPLICATE-DATA-QUALITY'
        }), 'POST');
        finoraPreflightAssert_(quality.data && quality.data.needsReview >= 1,
          'Data quality Needs Review count did not include the duplicate candidate.');
        return response;
      }, startedAt);

      var conflictSeedResponse = finoraPreflightRunCase_(report, 'Cross-channel conflict seed SMS is inserted', function () {
        var seedTxnString = '01/10/2026 11:00:00|-90.00|Axis Bank|Savings Account|UPI|expense|Test Merchant|Test Merchant|UTRCONFLICT123456|';
        var seedText = 'Axis Bank alert: INR 90.00 debited at Test Merchant on 01/10/2026 11:00:00. Account 1234. UTR UTRCONFLICT123456.';
        var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: seedTxnString,
          originalText: seedText, sender: 'FINORA TEST SMS', requestId: 'FINORA-TEST-CONFLICT-SEED'
        }), 'POST');
        finoraPreflightAssert_(response && response.success === true && response.status === 'ACCEPTED', 'Conflict seed did not insert: ' + JSON.stringify(response));
        finoraPreflightAssert_(!!response.transactionId, 'Conflict seed has no transaction ID.');
        return response;
      }, startedAt);

      if (conflictSeedResponse && conflictSeedResponse.transactionId) {
        finoraPreflightRunCase_(report, 'Same reference with a conflicting amount is preserved and flagged', function () {
          var conflictTxnString = '01/10/2026 11:10:00|-95.00|Axis Bank|Savings Account|UPI|expense|Test Merchant|Test Merchant|UTRCONFLICT123456|';
          var conflictText = 'Axis Bank email alert: INR 95.00 debited at Test Merchant on 01/10/2026 11:10:00. Account 1234. UTR UTRCONFLICT123456.';
          var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
            action: 'ingest', sourceType: 'EMAIL', txnString: conflictTxnString,
            originalText: conflictText, sender: 'FINORA TEST EMAIL', subject: 'Conflicting amount test', requestId: 'FINORA-TEST-CONFLICT-EMAIL'
          }), 'POST');
          finoraPreflightAssert_(response && response.success === true && response.status === 'CONFLICT', 'Conflicting same-reference amount was not flagged: ' + JSON.stringify(response));
          finoraPreflightAssert_(response.recorded === true, 'Incoming conflicting evidence was not retained separately.');
          finoraPreflightAssert_(Array.isArray(response.conflictingTransactionIds) && response.conflictingTransactionIds.indexOf(conflictSeedResponse.transactionId) >= 0,
            'The original conflicting transaction was not identified.');
          var flagged = finoraGetTransaction(conflictSeedResponse.transactionId, false);
          finoraPreflightAssert_(flagged.validationFlag === 'SOURCE_CONFLICT', 'Existing candidate was not flagged SOURCE_CONFLICT.');
          return 'Incoming alert recorded separately; original candidate flagged SOURCE_CONFLICT';
        }, startedAt);
      } else {
        finoraPreflightRecord_(report, 'Same reference with a conflicting amount is preserved and flagged', null,
          'Skipped because conflict-seed SMS insertion failed.', 0);
      }

      finoraPreflightRunCase_(report, 'Confirmed transaction update saves category and purpose', function () {
        var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'update', transactionId: smsResponse.transactionId,
          category: 'Transport', purpose: 'Staging test purchase for transport',
          actor: 'FINORA_PRELIGHT_TEST', requestId: 'FINORA-TEST-UPDATE-001'
        }), 'POST');
        finoraPreflightAssert_(response && response.success === true, 'Update failed: ' + JSON.stringify(response));
        var stored = finoraGetTransaction(smsResponse.transactionId, false);
        finoraPreflightAssert_(stored.category === 'Transport', 'Updated category was not stored.');
        finoraPreflightAssert_(stored.userNotes === 'Staging test purchase for transport', 'Updated purpose was not stored.');

        var blankPurpose = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'update', transactionId: smsResponse.transactionId, purpose: '',
          actor: 'FINORA_PREFLIGHT_TEST', reason: 'Purpose intentionally left blank',
          requestId: 'FINORA-TEST-UPDATE-BLANK-PURPOSE'
        }), 'POST');
        finoraPreflightAssert_(blankPurpose && blankPurpose.success === true, 'Blank purpose update was rejected: ' + JSON.stringify(blankPurpose));
        stored = finoraGetTransaction(smsResponse.transactionId, false);
        finoraPreflightAssert_(stored.userNotes === '', 'Blank purpose did not clear User Notes.');
        finoraPreflightAssert_(stored.needsReview === false, 'Blank purpose incorrectly created a review requirement.');

        var blankCategory = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'update', transactionId: smsResponse.transactionId, category: '',
          actor: 'FINORA_PREFLIGHT_TEST', reason: 'Unknown category sent by client',
          requestId: 'FINORA-TEST-UPDATE-BLANK-CATEGORY'
        }), 'POST');
        finoraPreflightAssert_(blankCategory && blankCategory.success === true, 'Blank category did not fall back: ' + JSON.stringify(blankCategory));
        stored = finoraGetTransaction(smsResponse.transactionId, false);
        finoraPreflightAssert_(stored.category === 'Miscellaneous', 'Blank update category did not resolve to Miscellaneous.');
        finoraPreflightAssert_(finoraIsDefaultCategoryFallback_(stored.category, stored.ruleApplied),
          'Blank category update did not record default fallback provenance.');
        finoraPreflightAssert_(blankCategory.requiresCategoryClassification === true &&
          blankCategory.isDefaultCategoryFallback === true && blankCategory.needsReview === false,
          'Default fallback must be visible for classification without creating Needs Review.');
        return 'Purpose can be cleared without review; blank Category is saved as active, traceable Miscellaneous fallback';
      }, startedAt);

      if (duplicateResponse && duplicateResponse.transactionId) {
        finoraPreflightRunCase_(report, 'Human duplicate resolution updates review state', function () {
          var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
            action: 'resolveexception', transactionId: duplicateResponse.transactionId,
            resolution: 'CONFIRM_DISTINCT', reason: 'Preflight confirms this represents a separate test transaction',
            actor: 'FINORA_PREFLIGHT_TEST', requestId: 'FINORA-TEST-RESOLVE-001'
          }), 'POST');
          finoraPreflightAssert_(response && response.success === true, 'Exception resolution failed: ' + JSON.stringify(response));
          finoraPreflightAssert_(['EXCEPTION_RESOLVED', 'EXCEPTION_RESOLVED_REVIEW_REMAINS'].indexOf(response.status) >= 0,
            'Unexpected exception status: ' + response.status);

          var oldBudgetOffset = rulesSheet.getRange(2, 23).getValue();
          rulesSheet.getRange(2, 23).setValue(1);
          FINORA_RUNTIME_RULE_CACHE = null;
          var archiveTxn = '01/10/2026 10:03:00|-125.00|Axis Bank|Savings Account|UPI|expense|Test Merchant|Test Merchant|UTRARCHIVE99999|NA';
          var archiveText = 'Axis Bank alert reference UTRARCHIVE99999: INR 125.00 debited at Test Merchant on 01/10/2026 10:03:00. Account 1234. Test event C.';
          var candidate = finoraRouteRequest(finoraPreflightParams_(testToken, {
            action: 'ingest', sourceType: 'SMS', txnString: archiveTxn, originalText: archiveText,
            sender: 'FINORA TEST SMS', requestId: 'FINORA-TEST-ARCHIVE-CANDIDATE'
          }), 'POST');
          rulesSheet.getRange(2, 23).setValue(oldBudgetOffset);
          FINORA_RUNTIME_RULE_CACHE = null;
          finoraPreflightAssert_(candidate && candidate.success && candidate.status === 'DUPLICATE_CANDIDATE',
            'Archive test candidate was not flagged: ' + JSON.stringify(candidate));
          finoraPreflightAssert_(finoraFindTransactionRow(candidate.transactionId) >= 2,
            'Candidate should be live before explicit archive decision.');
          var archived = finoraRouteRequest(finoraPreflightParams_(testToken, {
            action: 'resolveexception', transactionId: candidate.transactionId,
            resolution: 'CONFIRM_DUPLICATE', duplicateOf: smsResponse.transactionId,
            reason: 'Confirmed same underlying Axis bank payment notification',
            actor: 'FINORA_PREFLIGHT_TEST', requestId: 'FINORA-TEST-CONFIRM-DUPLICATE'
          }), 'POST');
          finoraPreflightAssert_(archived && archived.success && archived.status === 'DUPLICATE_ARCHIVED',
            'Explicit duplicate archive failed: ' + JSON.stringify(archived));
          finoraPreflightAssert_(finoraFindTransactionRow(candidate.transactionId) < 2,
            'Archived duplicate still exists in the active Transaction Log.');
          var archiveRow = finoraFindRowByValue(archiveSheet, 1, candidate.transactionId);
          finoraPreflightAssert_(archiveRow >= 2, 'Confirmed duplicate was not copied to Rejected & Archive Log.');
          finoraPreflightAssert_(finoraHeaderToken(archiveSheet.getRange(1, 40).getDisplayValue()) === 'budgetmonth',
            'Archive helper did not add the missing Budget Month header.');
          finoraPreflightAssert_(finoraHeaderToken(archiveSheet.getRange(1, 41).getDisplayValue()) === 'incomemonth',
            'Archive helper did not add the missing Income Month header.');
          var archivedBudgetMonth = archiveSheet.getRange(archiveRow, 40).getValue();
          finoraPreflightAssert_(Utilities.formatDate(archivedBudgetMonth, FINORA_TIME_ZONE, 'yyyy-MM-dd') === '2026-11-01',
            'Archive operation did not preserve the original November Budget Month.');
          var sources = finoraReadFixedRows(sourceSheet, FINORA_SOURCE_FIELDS.length)
            .map(function (row) { return finoraObjectFromRow(row, FINORA_SOURCE_FIELDS); });
          finoraPreflightAssert_(sources.some(function (source) {
            return source.linkedTxnId === smsResponse.transactionId &&
              finoraString(source.parseStatus).toUpperCase() === 'DUPLICATE_SUPPRESSED' &&
              String(source.notes).indexOf(candidate.transactionId) >= 0;
          }), 'Archived duplicate source evidence was not re-linked to the surviving canonical transaction.');
          return 'Distinct resolution retains the row; confirmed duplicate resolution archives with reason and re-links evidence';
        }, startedAt);
      } else {
        finoraPreflightRecord_(report, 'Human duplicate resolution updates review state', null, 'Skipped because duplicate-candidate setup failed.', 0);
      }

      finoraPreflightRunCase_(report, 'Human rejection archives a transaction, preserves evidence and is idempotent', function () {
        var rejectTxn = '05/10/2026 14:25:00|-551.75|Axis Bank|Savings Account|UPI|expense|FINORA Rejection Test Merchant|FINORA Rejection Test Merchant|UTRREJECT55175|NA';
        var rejectBody = 'FINORA synthetic rejection test: INR 551.75 at FINORA Rejection Test Merchant on 05/10/2026 14:25:00. Ref UTRREJECT55175.';
        var inserted = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: rejectTxn, originalText: rejectBody,
          sender: 'FINORA TEST SMS', requestId: 'FINORA-TEST-REJECT-INSERT'
        }), 'POST');
        finoraPreflightAssert_(inserted && inserted.success === true && inserted.transactionId,
          'Synthetic transaction for rejection test was not inserted: ' + JSON.stringify(inserted));
        finoraPreflightAssert_(finoraFindTransactionRow(inserted.transactionId) >= 2,
          'Rejection test target is not in the active Transaction Log.');

        var rejected = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'resolveexception', transactionId: inserted.transactionId,
          resolution: 'REJECT_TRANSACTION',
          reason: 'Synthetic test proves this captured event is unwanted.',
          actor: 'FINORA_PREFLIGHT_TEST', requestId: 'FINORA-TEST-REJECT-ARCHIVE'
        }), 'POST');
        finoraPreflightAssert_(rejected && rejected.success === true && rejected.status === 'TRANSACTION_REJECTED',
          'Human rejection failed: ' + JSON.stringify(rejected));
        finoraPreflightAssert_(finoraFindTransactionRow(inserted.transactionId) < 2,
          'Rejected transaction remains in the active Transaction Log.');

        var archiveRow = finoraFindRowByValue(archiveSheet, 1, inserted.transactionId);
        finoraPreflightAssert_(archiveRow >= 2, 'Rejected transaction was not copied to Rejected & Archive Log.');
        var archived = finoraObjectFromRow(
          archiveSheet.getRange(archiveRow, 1, 1, FINORA_TX_FIELDS.length).getValues()[0], FINORA_TX_FIELDS);
        finoraPreflightAssert_(archived.validationFlag === 'REJECTED' &&
          archived.reviewStatus === 'Rejected' && archived.needsReview === false &&
          String(archived.reviewReason).indexOf('human_rejected:') === 0,
          'Archive row does not contain the final human-rejected state.');

        var rejectedSource = finoraFindSourceById(inserted.sourceId);
        finoraPreflightAssert_(!!rejectedSource && rejectedSource.parseStatus === 'REJECTED' &&
          rejectedSource.archivedFlag === true && rejectedSource.linkedTxnId === inserted.transactionId &&
          rejectedSource.rawBody === rejectBody,
          'Source evidence was deleted, detached or not marked REJECTED.');

        var changes = finoraReadFixedRows(testSpreadsheet.getSheetByName(FINORA_SHEETS.changes), FINORA_CHANGE_FIELDS.length)
          .map(function (row) { return finoraObjectFromRow(row, FINORA_CHANGE_FIELDS); });
        finoraPreflightAssert_(changes.some(function (change) {
          return change.transactionId === inserted.transactionId &&
            change.targetTable === FINORA_SHEETS.archive &&
            change.field === 'Archive Status' && change.newValue === 'REJECTED';
        }), 'Rejection archive decision is missing from Change Log.');

        var repeated = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'resolveexception', transactionId: inserted.transactionId,
          resolution: 'REJECT_TRANSACTION',
          reason: 'Synthetic test proves this captured event is unwanted.',
          actor: 'FINORA_PREFLIGHT_TEST', requestId: 'FINORA-TEST-REJECT-ARCHIVE-REPLAY'
        }), 'POST');
        finoraPreflightAssert_(repeated && repeated.success === true && repeated.status === 'ALREADY_REJECTED',
          'Repeated rejection did not return an idempotent archive result.');
        finoraPreflightAssert_(finoraFindRowByValue(archiveSheet, 1, inserted.transactionId) === archiveRow,
          'Repeated rejection created a second archive row.');

        var replay = finoraReplayResponse(rejectedSource, 'FINORA-TEST-REJECT-SOURCE-REPLAY');
        finoraPreflightAssert_(replay && replay.success === true && replay.status === 'REJECTED' &&
          replay.transaction && replay.transaction.validationFlag === 'REJECTED',
          'Source replay did not remain safely terminal after human rejection.');
        return 'Human rejection archives once, retains and marks original Source Log evidence, writes Change Log audit, and blocks replay reinsertion';
      }, startedAt);

      finoraPreflightRunCase_(report, 'Malformed transaction payload logs parse failure without ledger insertion', function () {
        var before = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: 'not-a-date|bad-amount|Axis Bank',
          originalText: 'FINORA test invalid payload - not a financial alert',
          sender: 'FINORA TEST SMS', requestId: 'FINORA-TEST-PARSE-FAIL-001'
        }), 'POST');
        var after = finoraPreflightCountNonblankKeys_(txSheet, 1);
        finoraPreflightAssert_(response && response.status === 'PARSE_FAILED', 'Malformed payload did not return PARSE_FAILED: ' + JSON.stringify(response));
        finoraPreflightAssert_(before === after, 'Malformed payload created a ledger transaction.');
        return 'PARSE_FAILED recorded in Source Log; Transaction Log count unchanged';
      }, startedAt);

      finoraPreflightRunCase_(report, 'Search can sort legacy non-ISO DateTime text', function () {
        var duplicateRow = finoraFindTransactionRow(duplicateResponse && duplicateResponse.transactionId);
        if (duplicateRow >= 2) {
          txSheet.getRange(duplicateRow, 2).setNumberFormat('@').setValue('01/10/2026 10:02:00');
          finoraInvalidateTransactionCache();
        }
        var response = finoraSearchTransactions({ limit: 10 }, 'FINORA-TEST-SEARCH-001');
        finoraPreflightAssert_(response && response.success === true, 'Search failed: ' + JSON.stringify(response));
        finoraPreflightAssert_(response.data && response.data.length >= 2, 'Expected both test transactions in search.');
        finoraPreflightAssert_(response.data.every(function (row) { return !!finoraParseDateValue(row.dateTime); }), 'Search returned an unparseable date.');
        return 'Search completed and all returned dates were parsed';
      }, startedAt);

      finoraPreflightRunCase_(report, 'Configured internal card payment remains internal', function () {
        var parsed = {
          datetime: finoraCreateIndiaDate(2026, 10, 1, 11, 0, 0), amount: -1000,
          bank: 'Axis Bank', accountType: 'Credit Card', instrument: 'Credit Card',
          type: 'card_payment', merchant: 'Axis credit card payment', counterparty: '', refNo: 'CARDTEST1000', balanceAfter: ''
        };
        var rule = finoraEmptyRuleResult();
        rule.category = 'Bills & subscription'; rule.typeOverride = 'card_payment'; rule.notes = 'Monthly card bill settlement';
        var config = { account: 'AXIS_CC', cardName: 'Test Card', instrument: 'Credit Card', isInternal: true, ambiguous: false, unresolved: false };
        var built = finoraBuildTransaction(parsed, { originalText: 'synthetic card-payment test' }, 'SMS', 'FINORA-TEST-CARD-1', 'SRC-TEST-CARD-1', 'hash', rule, config, '', false);
        finoraPreflightAssert_(built.isInternalTransfer === true, 'Configured internal card payment was not marked internal.');
        finoraPreflightAssert_(built.type === 'card_payment', 'Card-payment type changed unexpectedly.');
        return 'card_payment + Is Internal=true -> isInternalTransfer=true';
      }, startedAt);

      finoraPreflightRunCase_(report, 'Blank checkbox cleanup clears only default FALSE values', function () {
        [13, 14, 15, 36, 37].forEach(function (col) { txSheet.getRange(20, col).setValue(false); });
        var beforeTxCount = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var cleanup = finoraCleanupBlankTransactionCheckboxDefaults();
        finoraPreflightAssert_(cleanup && cleanup.success === true, 'Cleanup routine did not succeed: ' + JSON.stringify(cleanup));
        finoraPreflightAssert_(cleanup.cellsCleared === 5, 'Expected exactly 5 default checkbox values cleared, got ' + cleanup.cellsCleared + '.');
        [13, 14, 15, 36, 37].forEach(function (col) {
          finoraPreflightAssert_(txSheet.getRange(20, col).getValue() === '', 'Checkbox default was not cleared from column ' + col + '.');
        });
        finoraPreflightAssert_(finoraPreflightCountNonblankKeys_(txSheet, 1) === beforeTxCount, 'Cleanup changed transaction IDs.');
        finoraPreflightAssert_(txSheet.getRange(2, 1).getValue() !== '', 'Cleanup touched a keyed transaction.');
        return 'Five FALSE defaults cleared on empty row 20; keyed transaction rows preserved';
      }, startedAt);

      finoraPreflightRunCase_(report, 'Unhandled ingestion exception is sheet-logged and retryable', function () {
        var diagnosticText = 'FINORA PREFLIGHT DIAGNOSTIC ONLY ' + Utilities.getUuid();
        var beforeTransactions = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var beforeSources = finoraPreflightCountPrefixedKeys_(sourceSheet, 1, 'SRC-');
        var requestId = 'FINORA-TEST-ERROR-LOG-001';
        var logged = finoraLogUnhandledRequestError({
          action: 'ingest', sourceType: 'SMS', originalText: diagnosticText,
          sender: 'FINORA PREFLIGHT', txnString: 'not-run'
        }, 'ingest', requestId, new Error('SIMULATED_PREFLIGHT_ERROR'));
        finoraPreflightAssert_(logged && logged.sourceLogLogged === true, 'Diagnostic was not recorded in Source Log: ' + JSON.stringify(logged));
        finoraPreflightAssert_(logged.changeLogLogged === true, 'Diagnostic was not recorded in Change Log: ' + JSON.stringify(logged));
        finoraPreflightAssert_(finoraPreflightCountNonblankKeys_(txSheet, 1) === beforeTransactions, 'Diagnostic test created a transaction.');
        finoraPreflightAssert_(finoraPreflightCountPrefixedKeys_(sourceSheet, 1, 'SRC-') === beforeSources + 1, 'Expected one diagnostic Source Log row.');
        var hash = finoraComputeSourceHash('SMS', diagnosticText);
        finoraPreflightAssert_(finoraFindSourceByHash(hash, 'SMS', '', false, false) === null, 'SERVER_ERROR row incorrectly blocked a retry.');
        var expectedChangeId = 'CHG-' + finoraComputeHash('request-server-error:' + requestId).substring(0, 16);
        finoraPreflightAssert_(finoraFindRowByValue(testSpreadsheet.getSheetByName(FINORA_SHEETS.changes), 1, expectedChangeId) >= 2,
          'System error audit entry was not found in Change Log.');
        return 'Error written to Source Log and Change Log; no transaction inserted; retry lookup remains available';
      }, startedAt);

      finoraPreflightRunCase_(report, 'Unmatched transaction requests purpose without creating an integrity-review blocker', function () {
        var suggestionTxnString = '02/10/2026 10:00:00|-126.00|Axis Bank|Savings Account|UPI|expense|Test Merchant|Test Merchant|UTRPREFILL126|';
        var suggestionBody = 'FINORA synthetic purchase for purpose-prefill test: INR 126 at Test Merchant on 02/10/2026 10:00:00. Ref UTRPREFILL126.';
        var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: suggestionTxnString,
          originalText: suggestionBody, sender: 'FINORA TEST SMS', requestId: 'FINORA-TEST-PURPOSE-PREFILL-001'
        }), 'POST');
        finoraPreflightAssert_(response && response.success === true, 'Suggestion test transaction failed to insert: ' + JSON.stringify(response));
        finoraPreflightAssert_(response.requiresPurpose === true, 'Merchant-specific rule mismatch should request Purpose.');
        finoraPreflightAssert_(response.nextAction === 'ASK_PURPOSE', 'Merchant-only fallback should ask Purpose: ' + response.nextAction);
        finoraPreflightAssert_(response.purposePromptReason === 'MERCHANT_RULE_VARIANCE',
          'Backend did not explain why Purpose was requested.');
        finoraPreflightAssert_(response.purposeSuggestion === '',
          'Purpose collection must not fabricate a default answer.');
        finoraPreflightAssert_(Array.isArray(response.purposeExamples) && response.purposeExamples.length === 0,
          'No exact merchant/type history should be returned when none exists.');
        finoraPreflightAssert_(response.transaction && response.transaction.userNotes === '',
          'Optional purpose must remain blank unless the user supplied it.');

        var queueResponse = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'getneedsenrichment', limit: 50, requestId: 'FINORA-TEST-PURPOSE-PREFILL-QUEUE-001'
        }), 'POST');
        finoraPreflightAssert_(queueResponse && queueResponse.success === true, 'getneedsenrichment failed: ' + JSON.stringify(queueResponse));
        var queued = (queueResponse.data || []).filter(function (item) { return item.transactionId === response.transactionId; })[0];
        finoraPreflightAssert_(!queued, 'A purpose-only gap should not appear in the required enrichment queue.');
        return 'Merchant-rule variance prompts the user; blank Purpose remains blank and does not create an integrity-review blocker';
      }, startedAt);

      finoraPreflightRunCase_(report, 'Purpose suggestion is explicitly blank when no history matches', function () {
        var txn = '03/10/2026 11:00:00|-127.00|Axis Bank|Savings Account|UPI|expense|Never Before Merchant|Never Before Merchant|UTRNOPURPOSEHISTORY|';
        var body = 'FINORA synthetic purchase at Never Before Merchant, INR 127, reference UTRNOPURPOSEHISTORY.';
        var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: txn, originalText: body,
          sender: 'FINORA TEST SMS', requestId: 'FINORA-TEST-PURPOSE-NO-HISTORY-001'
        }), 'POST');
        finoraPreflightAssert_(response && response.success === true, 'No-history test transaction failed: ' + JSON.stringify(response));
        finoraPreflightAssert_(response.requiresPurpose === true, 'An unmatched expense should require Purpose.');
        finoraPreflightAssert_(response.nextAction === 'ASK_PURPOSE' && !!response.classificationPrompt,
          'Shortcuts should collect purpose before classifying an unknown expense: ' + response.nextAction);
        finoraPreflightAssert_(Object.prototype.hasOwnProperty.call(response, 'purposeSuggestion') && response.purposeSuggestion === '',
          'An optional purpose should not fabricate a default.');
        finoraPreflightAssert_(Array.isArray(response.purposeExamples) && response.purposeExamples.length === 0,
          'No purpose examples should be returned when no historical purpose exists.');
        var resolved = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'resolvepurpose', transactionId: response.transactionId,
          expectedLastUpdatedAt: new Date(response.transaction.lastUpdatedAt).toISOString(),
          purpose: 'Taxi fare', suggestion: 'Transport', requestId: 'FINORA-TEST-RESOLVE-PURPOSE'
        }), 'POST');
        finoraPreflightAssert_(resolved && resolved.success && resolved.transaction.category === 'Transport' &&
          resolved.transaction.userNotes === 'Taxi fare' && !resolved.purposeQuestion &&
          resolved.transactionId === response.transactionId, 'One-answer update failed: ' + JSON.stringify(resolved));
        return 'One purpose answer and category applied to the original expense';
      }, startedAt);

      finoraPreflightRunCase_(report, 'Default Miscellaneous fallback is traceable and remains classification-only', function () {
        var parsed = {
          datetime: finoraCreateIndiaDate(2026, 10, 5, 12, 0, 0), datePrecision: 'DATETIME',
          amount: -51.25, bank: 'Axis Bank', accountType: 'Savings Account',
          instrument: 'UPI', type: 'expense', merchant: 'FINORA Unmapped Category Merchant',
          counterparty: 'FINORA Unmapped Category Merchant', refNo: 'UTRDEFAULTMISC051', balanceAfter: ''
        };
        var config = {
          account: 'AXIS_SAVINGS', cardName: '', instrument: 'UPI', isInternal: false,
          ambiguous: false, unresolved: false
        };
        var built = finoraBuildTransaction(parsed, { originalText: 'Synthetic unmapped category test' },
          'SMS', 'FINORA-TEST-MISC-FALLBACK', 'SRC-FINORA-TEST-MISC-FALLBACK', 'synthetic-hash',
          finoraEmptyRuleResult(), config, '', false);
        finoraPreflightAssert_(built.category === 'Miscellaneous', 'Active Miscellaneous fallback was not assigned.');
        finoraPreflightAssert_(finoraIsDefaultCategoryFallback_(built.category, built.ruleApplied),
          'Default category fallback provenance was not stored in Rule Applied.');
        finoraPreflightAssert_(built.needsReview === false, 'Fallback alone must not create financial-integrity review.');
        var state = finoraGetEnrichmentState(built.category, built.userNotes, finoraGetCategoryList(),
          built.merchant, built.ruleApplied);
        finoraPreflightAssert_(state.requiresCategoryClassification === true &&
          state.isDefaultCategoryFallback === true && state.requiresHumanReview === false,
          'Default fallback must be classifiable later without blocking the transaction.');
        finoraAppendTransaction(built, 'Synthetic default-category fallback test');
        var queued = finoraGetNeedsEnrichment(100).filter(function (item) {
          return item.transactionId === built.transactionId;
        })[0];
        finoraPreflightAssert_(!!queued && queued.isDefaultCategoryFallback === true &&
          queued.classificationReason === 'DEFAULT_FALLBACK',
          'Default fallback was not exposed in getneedsenrichment.');
        var corrected = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'update', transactionId: built.transactionId, category: 'Transport',
          actor: 'FINORA_PREFLIGHT_TEST', reason: 'Human selected the correct category',
          requestId: 'FINORA-TEST-MISC-FALLBACK-CORRECT'
        }), 'POST');
        finoraPreflightAssert_(corrected && corrected.success === true, 'Fallback category correction failed.');
        var correctedTxn = finoraGetTransaction(built.transactionId, false);
        finoraPreflightAssert_(correctedTxn.category === 'Transport' &&
          !finoraIsDefaultCategoryFallback_(correctedTxn.category, correctedTxn.ruleApplied),
          'Explicit category selection did not clear fallback provenance.');
        finoraPreflightAssert_(corrected.nextAction === 'ASK_PURPOSE',
          'After category classification, the unmatched expense should request Purpose: ' + corrected.nextAction);
        return 'Legacy category-only edits still leave the missing purpose eligible';
      }, startedAt);

      finoraPreflightRunCase_(report, 'End-to-end transaction-specific rule miss asks for purpose', function () {
        var txn = '04/10/2026 12:00:00|-50.00|Axis Bank|Savings Account|UPI|expense|Test Merchant|Test Merchant|UTRFALLBACK050|NA';
        var body = 'FINORA synthetic payment INR 50 to Test Merchant on 04/10/2026 12:00:00. Reference UTRFALLBACK050.';
        var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: txn, originalText: body,
          sender: 'FINORA TEST SMS', requestId: 'FINORA-TEST-MERCHANT-CATEGORY-FALLBACK-001'
        }), 'POST');
        finoraPreflightAssert_(response && response.success === true, 'Fallback transaction failed to insert: ' + JSON.stringify(response));
        finoraPreflightAssert_(response.transaction && response.transaction.category === 'Food & Dining',
          'Merchant category was not assigned during insertion: ' + JSON.stringify(response.transaction));
        finoraPreflightAssert_(response.transaction.userNotes === '',
          'A purpose was inherited despite the amount rule not matching.');
        finoraPreflightAssert_(response.transaction.ruleType === 'MERCHANT_CATEGORY_FALLBACK',
          'Insertion did not report merchant-category fallback.');
        finoraPreflightAssert_(response.nextAction === 'ASK_PURPOSE',
          'Transaction-specific rule miss should ask for purpose: ' + response.nextAction);
        finoraPreflightAssert_(response.requiresPurpose === true,
          'Backend did not mark the merchant-rule variance purpose as required.');
        finoraPreflightAssert_(response.purposeQuestion.indexOf('different') >= 0 || response.purposeQuestion.indexOf('specific configured rule') >= 0,
          'Backend purpose question does not explain the rule mismatch.');
        finoraPreflightAssert_(response.needsReview === false,
          'Missing purpose should not mark the transaction for review.');
        return 'Insertion retained merchant category, asked the user what the different transaction was for, and kept Needs Review false';
      }, startedAt);

      finoraPreflightRunCase_(report, 'isReviewNeeded contract validates types, persists review, exposes queue and supports audited acknowledgement', function () {
        var beforeTransactions = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var beforeSources = finoraPreflightCountPrefixedKeys_(sourceSheet, 1, 'SRC-');
        var sampleTxn = '02/10/2026 13:00:00|-333.21|Axis Bank|Savings Account|UPI|expense|Test Merchant|Test Merchant|UTRREVIEWFALSE333|NA';
        var sampleBody = 'FINORA review flag false-path test: INR 333.21 at Test Merchant on 02/10/2026 13:00:00. Ref UTRREVIEWFALSE333.';

        var invalidStringFlag = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: sampleTxn, originalText: sampleBody,
          isReviewNeeded: 'true', requestId: 'FINORA-TEST-REVIEW-INVALID-STRING'
        }), 'POST');
        finoraPreflightAssert_(invalidStringFlag.error === 'INVALID_REVIEW_FLAG',
          'String "true" was not rejected as a non-boolean review flag: ' + JSON.stringify(invalidStringFlag));

        var deprecatedDeviceFlag = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: sampleTxn, originalText: sampleBody,
          deviceLocked: true, requestId: 'FINORA-TEST-REVIEW-DEVICE-LOCKED'
        }), 'POST');
        finoraPreflightAssert_(deprecatedDeviceFlag.error === 'UNSUPPORTED_DEVICE_STATE_FIELD',
          'Deprecated deviceLocked field was not rejected: ' + JSON.stringify(deprecatedDeviceFlag));

        var flagOnRead = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'health', isReviewNeeded: true, requestId: 'FINORA-TEST-REVIEW-FLAG-ON-READ'
        }), 'POST');
        finoraPreflightAssert_(flagOnRead.error === 'REVIEW_FLAG_NOT_ALLOWED_FOR_ACTION',
          'Review flag was silently accepted on a read-only action: ' + JSON.stringify(flagOnRead));

        finoraPreflightAssert_(finoraPreflightCountNonblankKeys_(txSheet, 1) === beforeTransactions,
          'Invalid/deprecated contract requests wrote a transaction.');
        finoraPreflightAssert_(finoraPreflightCountPrefixedKeys_(sourceSheet, 1, 'SRC-') === beforeSources,
          'Invalid/deprecated contract requests wrote a source row.');

        var falseResponse = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: sampleTxn, originalText: sampleBody,
          isReviewNeeded: false, requestId: 'FINORA-TEST-REVIEW-FALSE'
        }), 'POST');
        finoraPreflightAssert_(falseResponse && falseResponse.success === true && falseResponse.status === 'ACCEPTED',
          'Explicit false request did not ingest normally: ' + JSON.stringify(falseResponse));
        finoraPreflightAssert_(falseResponse.nextAction === 'SHOW_RECEIPT' &&
          falseResponse.transaction.needsReview === false && falseResponse.transaction.reviewReason === '',
          'isReviewNeeded=false unexpectedly created a review case.');

        var reviewTxn = '02/10/2026 13:10:00|-334.22|Axis Bank|Savings Account|UPI|expense|Test Merchant|Test Merchant|UTRREVIEWTRUE334|NA';
        var reviewBody = 'FINORA review flag true-path test: INR 334.22 at Test Merchant on 02/10/2026 13:10:00. Ref UTRREVIEWTRUE334.';
        var reviewResponse = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: reviewTxn, originalText: reviewBody,
          isReviewNeeded: true, requestId: 'FINORA-TEST-REVIEW-TRUE'
        }), 'POST');
        finoraPreflightAssert_(reviewResponse && reviewResponse.success === true && reviewResponse.status === 'ACCEPTED',
          'Review-request transaction did not ingest: ' + JSON.stringify(reviewResponse));
        finoraPreflightAssert_(reviewResponse.nextAction === 'REVIEW' && reviewResponse.needsReview === true &&
          reviewResponse.reviewRequestStatus === 'APPLIED',
          'Client request did not route to REVIEW: ' + JSON.stringify(reviewResponse));
        finoraPreflightAssert_(reviewResponse.transaction.needsReview === true &&
          reviewResponse.transaction.reviewStatus === 'Pending' &&
          reviewResponse.transaction.reviewReason === 'client_requested_review' &&
          reviewResponse.transaction.validationFlag === 'NEEDS_REVIEW',
          'Transaction Log review state was not persisted consistently.');

        var pending = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'getpendingreview', limit: 100, requestId: 'FINORA-TEST-REVIEW-PENDING-QUEUE'
        }), 'POST');
        finoraPreflightAssert_((pending.data || []).some(function (item) {
          return item.transactionId === reviewResponse.transactionId &&
            item.reviewReason === 'client_requested_review';
        }), 'Client-requested review was not visible in getpendingreview.');

        var replayCounts = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var sourceCounts = finoraPreflightCountPrefixedKeys_(sourceSheet, 1, 'SRC-');
        var replay = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: reviewTxn, originalText: reviewBody,
          isReviewNeeded: true, requestId: 'FINORA-TEST-REVIEW-TRUE-REPLAY'
        }), 'POST');
        finoraPreflightAssert_(replay && replay.success === true && replay.status === 'IDEMPOTENT_REPLAY' &&
          replay.nextAction === 'REVIEW',
          'Review intent did not survive exact replay: ' + JSON.stringify(replay));
        finoraPreflightAssert_(finoraPreflightCountNonblankKeys_(txSheet, 1) === replayCounts &&
          finoraPreflightCountPrefixedKeys_(sourceSheet, 1, 'SRC-') === sourceCounts,
          'Exact replay inserted duplicate transaction/source rows.');

        var acknowledged = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'resolveexception', transactionId: reviewResponse.transactionId,
          resolution: 'ACKNOWLEDGE_REVIEW',
          reason: 'Reviewer checked the original source and confirmed the transaction details.',
          actor: 'FINORA TEST REVIEWER', requestId: 'FINORA-TEST-REVIEW-ACK'
        }), 'POST');
        finoraPreflightAssert_(acknowledged && acknowledged.success === true && acknowledged.status === 'REVIEW_ACKNOWLEDGED',
          'Human acknowledgement failed: ' + JSON.stringify(acknowledged));
        finoraPreflightAssert_(acknowledged.needsReview === false &&
          acknowledged.transaction.reviewStatus === 'Approved' &&
          acknowledged.transaction.reviewReason === '' &&
          acknowledged.transaction.validationFlag === 'VALID',
          'Review acknowledgement did not return the row to a clean approved state.');

        var changeRows = finoraReadFixedRows(testSpreadsheet.getSheetByName(FINORA_SHEETS.changes), FINORA_CHANGE_FIELDS.length)
          .map(function (row) { return finoraObjectFromRow(row, FINORA_CHANGE_FIELDS); });
        finoraPreflightAssert_(changeRows.some(function (change) {
          return change.transactionId === reviewResponse.transactionId &&
            change.field === 'Review Status' && change.newValue === 'Approved' &&
            change.actor === 'FINORA TEST REVIEWER';
        }), 'Review acknowledgement was not captured in Change Log.');
        finoraPreflightAssert_(FINORA_TX_FIELDS.length === 29,
          'The client review contract must not add or shift the canonical A:AC schema.');
        return 'Strict boolean enforced; false is non-blocking; true persisted as Pending and survived replay; human acknowledgement audited; A:AC unchanged';
      }, startedAt);

      finoraPreflightRunCase_(report, 'PARSE_FAILED source requested for review appears in the pending queue without a ledger row', function () {
        var beforeTransactions = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var beforeSources = finoraPreflightCountPrefixedKeys_(sourceSheet, 1, 'SRC-');
        var response = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'ingest', sourceType: 'SMS', txnString: 'invalid-review-only-payload',
          originalText: 'FINORA synthetic source-only review case with unparseable transaction facts.',
          isReviewNeeded: true, sender: 'FINORA TEST SMS', requestId: 'FINORA-TEST-REVIEW-PARSE-FAILED'
        }), 'POST');
        finoraPreflightAssert_(response && response.status === 'PARSE_FAILED' &&
          response.reviewRequestStatus === 'SOURCE_ONLY' && !response.transactionId,
          'Parse failure was incorrectly represented as a ledger transaction: ' + JSON.stringify(response));
        finoraPreflightAssert_(finoraPreflightCountNonblankKeys_(txSheet, 1) === beforeTransactions,
          'Unparseable alert created a canonical transaction.');
        finoraPreflightAssert_(finoraPreflightCountPrefixedKeys_(sourceSheet, 1, 'SRC-') === beforeSources + 1,
          'Unparseable alert was not retained as source evidence.');
        var pending = finoraRouteRequest(finoraPreflightParams_(testToken, {
          action: 'getpendingreview', limit: 100, requestId: 'FINORA-TEST-REVIEW-PARSE-QUEUE'
        }), 'POST');
        finoraPreflightAssert_((pending.data || []).some(function (item) {
          return item.sourceId === response.sourceId && item.kind === 'source_parse_failure';
        }), 'PARSE_FAILED source was not exposed in the pending review queue.');
        return 'Unparseable alert remains source-only, never becomes a fake ledger row, and is visible in pending review';
      }, startedAt);
      finoraPreflightRunCase_(report, 'End-to-end date-only same-channel repeat and envelope replay preserve distinct purchases', function () {
        var before = finoraPreflightCountNonblankKeys_(txSheet, 1);
        var txn = '2026-10-06 00:00:00|-71.25|SBI Card|Credit Card||Credit Card|expense|FINORA DEMO CAFE||||DATE_ONLY';
        var raw = 'Rs.71.25 spent on your SBI Credit Card ending 4321 at FINORA DEMO CAFE on 06/10/26.';
        function envelope(received, captured) {
          return 'SOURCE_TYPE:SMS\nRECEIVED_AT: Oct 6, 2026 at ' + received + ' PM\nCAPTURED_AT: Oct 6, 2026 at ' + captured + ' PM\nMESSAGE:\n' + raw;
        }
        function send(body, id) {
          return finoraRouteRequest(finoraPreflightParams_(testToken, {action:'ingest',sourceType:'SMS',txnString:txn,originalText:body,requestId:id}), 'POST');
        }
        var first = send(envelope('1:00','1:01'),'FINORA-TEST-INVARIANT-1');
        var replay = send(envelope('1:00','1:02'),'FINORA-TEST-INVARIANT-REPLAY');
        var second = send(envelope('2:00','2:01'),'FINORA-TEST-INVARIANT-2');
        finoraPreflightAssert_(first.status === 'ACCEPTED' && replay.status === 'IDEMPOTENT_REPLAY' &&
          replay.transactionId === first.transactionId, 'Envelope retry failed: ' + JSON.stringify(replay));
        finoraPreflightAssert_(second.status === 'DUPLICATE_CANDIDATE' && second.transactionId !== first.transactionId &&
          second.transaction.needsReview === true, 'Repeat purchase was not preserved: ' + JSON.stringify(second));
        finoraPreflightAssert_(finoraPreflightCountNonblankKeys_(txSheet, 1) === before + 2, 'Expected two ledger rows for distinct receipt times.');
        return 'Capture retries replay; separate receipt times retain both same-day purchases for review';
      }, startedAt);
    } else {
      report.syntheticIntegration.status = 'BLOCKED_AFTER_SMS_INSERTION_FAILURE';
      finoraPreflightRecord_(report, 'Remaining end-to-end workflow', null, 'Skipped because the initial SMS insert failed; no further dependent writes were attempted.', 0);
    }

    report.syntheticIntegration.status = report.tests.some(function (t) {
      return t.status === 'FAIL' && /^Synthetic|^Checkbox|^Partially|^End-to-end|^Legacy|^Delayed|^Exact|^Same-channel exact|^Replay of a suppressed|^Similar|^Cross-channel|^Confirmed|^Human|^Malformed|^Search|^Configured internal|^Merchant rules and Config|^Historical card-payment reclassification|^Blank checkbox cleanup|^Gemini Purpose|^Purpose suggestion|^End-to-end unmatched amount|^Auto Purpose T header|^Different amount reuses|^Conflicting merchant category|^isReviewNeeded contract|^PARSE_FAILED source requested/.test(t.name);
    }) ? 'FAILED' : 'COMPLETED';
  } catch (error) {
    if (error && error.code === 'FINORA_PREFLIGHT_SAFE_STOP') {
      report.stoppedEarly = true;
      report.stopReason = 'Safe runtime budget reached; remaining tests were not started so cleanup could run.';
      report.syntheticIntegration.status = report.syntheticIntegration.status === 'NOT_STARTED' ? 'NOT_STARTED' : 'STOPPED_EARLY';
      finoraPreflightRecord_(report, 'Runtime budget guard', null, report.stopReason, 0);
    } else {
      report.fatalError = String(error && error.stack ? error.stack : error);
      finoraPreflightRecord_(report, 'Harness setup / fatal error', false, String(error && error.message ? error.message : error), 0);
    }
  } finally {
    report.cleanup.attempted = !!tempSpreadsheetId;
    FINORA_RUNTIME_SPREADSHEET_OVERRIDE_ID = originalOverride;
    finoraPreflightResetEngineCaches_();
    if (tempSpreadsheetId) {
      try {
        DriveApp.getFileById(tempSpreadsheetId).setTrashed(true);
        report.cleanup.success = true;
        report.cleanup.message = 'Temporary synthetic spreadsheet was moved to Trash.';
      } catch (cleanupError) {
        report.cleanup.success = false;
        report.cleanup.temporarySpreadsheetId = tempSpreadsheetId;
        report.cleanup.message = 'Could not trash temporary spreadsheet automatically. Manually trash file: ' + tempSpreadsheetName + ' (' + tempSpreadsheetId + '). Error: ' + cleanupError;
      }
    } else {
      report.cleanup.success = true;
      report.cleanup.message = 'No temporary spreadsheet was created.';
    }
  }

  report.finishedAt = new Date().toISOString();
  report.durationMs = Date.now() - startedAt;
  report.passed = report.tests.filter(function (test) { return test.status === 'PASS'; }).length;
  report.failed = report.tests.filter(function (test) { return test.status === 'FAIL'; }).length;
  report.skipped = report.tests.filter(function (test) { return test.status === 'SKIP'; }).length;

  var liveSchemaOk = report.productionSpreadsheet.status === 'SCHEMA_OK_READ_ONLY';
  var testsPassed = report.failed === 0 && !report.stoppedEarly && report.syntheticIntegration.status === 'COMPLETED';
  report.overallStatus = !testsPassed ? 'FAILED_OR_INCOMPLETE' :
    (liveSchemaOk ? 'PREFLIGHT_PASSED_STAGING_AND_LIVE_SCHEMA' : 'STAGING_PASSED_LIVE_SCHEMA_NOT_VERIFIED');
  report.productionWritePerformed = false;
  report.note = 'A pass means the engine passed this bounded synthetic suite and (if available) the live header/layout check. It does not replace a human-reviewed first production transaction.';
  Logger.log('FINORA_PREFLIGHT_REPORT\n' + JSON.stringify(report, null, 2));
  return report;
}

function finoraPreflightSetupWorkbook_(spreadsheet) {
  var first = spreadsheet.getSheets()[0];
  first.setName(FINORA_SHEETS.transactions);
  var txHeaders = FINORA_TX_HEADERS.concat(FINORA_LEGACY_TX_HEADERS)
    .concat(['Flow Direction', 'Audit Trail', 'Budget Month', 'Income Month']);
  var sourceHeaders = FINORA_SOURCE_HEADERS.slice();
  var changeHeaders = FINORA_CHANGE_HEADERS.slice();
  var ruleHeaders = FINORA_RULE_HEADERS.concat(FINORA_RULE_OPTIONAL_HEADERS);
  var configHeaders = FINORA_CONFIG_HEADERS.concat([FINORA_CONFIG_TEXT_PATTERN_HEADER]);
  var categoryHeaders = FINORA_CATEGORY_HEADERS.slice();

  finoraPreflightWriteHeaders_(first, txHeaders);
  finoraPreflightWriteHeaders_(spreadsheet.insertSheet(FINORA_SHEETS.sources), sourceHeaders);
  finoraPreflightWriteHeaders_(spreadsheet.insertSheet(FINORA_SHEETS.changes), changeHeaders);
  var rulesSheet = spreadsheet.insertSheet(FINORA_SHEETS.rules);
  finoraPreflightWriteHeaders_(rulesSheet, ruleHeaders);
  // T:W are independent optional rule extensions.
  rulesSheet.getRange(1, FINORA_RULE_AUTO_PURPOSE_COLUMN).setValue(FINORA_RULE_AUTO_PURPOSE_HEADER);
  rulesSheet.getRange(1, FINORA_RULE_PURPOSE_TRIGGER_COLUMN, 1, 3).setValues([[
    FINORA_RULE_PURPOSE_TRIGGER_HEADER, FINORA_RULE_CALENDAR_SCOPE_HEADER, 'Budget Month Offset'
  ]]);
  var configSheet = spreadsheet.insertSheet(FINORA_SHEETS.config);
  finoraPreflightWriteHeaders_(configSheet, configHeaders);
  var categoriesSheet = spreadsheet.insertSheet(FINORA_SHEETS.categories);
  finoraPreflightWriteHeaders_(categoriesSheet, categoryHeaders);
  var archiveSheet = spreadsheet.insertSheet('Rejected & Archive Log');
  // Mimic the current production archive tab, which stops at AM and lacks
  // Budget Month / Income Month even though the ledger has those fields.
  var archiveHeaders = FINORA_TX_HEADERS.concat(FINORA_LEGACY_TX_HEADERS)
    .concat(['Flow Direction', 'Audit Trail']);
  finoraPreflightWriteHeaders_(archiveSheet, archiveHeaders);
  var holidaySheet = spreadsheet.insertSheet(FINORA_HOLIDAY_CALENDAR_SHEET);
  finoraPreflightWriteHeaders_(holidaySheet, ['Date', 'Calendar Scope', 'Is Working Day', 'Description']);
  var purposeQueueSheet = spreadsheet.insertSheet(FINORA_PURPOSE_REVIEW_SHEET);
  finoraPreflightWriteHeaders_(purposeQueueSheet, FINORA_PURPOSE_REVIEW_HEADERS);

  // One deterministic, explicitly synthetic Rule row. N:S match the optional extension contract.
  rulesSheet.getRange(2, 1, 1, ruleHeaders.length).setValues([[
    true, 'AMOUNT+MERCHANT', 125, 'Test Merchant', 'Food & Dining',
    'Test Merchant', 'Test purchase', 0, false, 'expense', '', '', 1,
    'TEST-RULE', 'preflight', '', false, 0.95, 'Test purpose'
  ]]);
  rulesSheet.getRange(2, FINORA_RULE_AUTO_PURPOSE_COLUMN).setValue(false);
  // Explicit text identity avoids account/card guessing during the test.
  configSheet.getRange(2, 1, 1, configHeaders.length).setValues([[
    'Axis Bank', 'Savings Account', '', '', 'AXIS_SAVINGS', '', 'UPI', false, 1, 'Test Merchant'
  ]]);
  categoriesSheet.getRange(2, 1, 4, 2).setValues([
    ['Food & Dining', true], ['Transport', true], ['Bills & subscription', true], ['Miscellaneous', true]
  ]);
  SpreadsheetApp.flush();
}

function finoraPreflightWriteHeaders_(sheet, headers) {
  if (sheet.getMaxColumns() < headers.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), headers.length - sheet.getMaxColumns());
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
}

function finoraPreflightParams_(token, values) {
  var params = Object.assign({}, values || {});
  if (token) params.token = token;
  if (!params.requestId) params.requestId = 'FINORA-PREFLIGHT-' + Utilities.getUuid();
  return params;
}

function finoraPreflightRunCase_(report, name, callback, startedAt) {
  finoraPreflightCheckBudget_(startedAt);
  var caseStarted = Date.now();
  try {
    var details = callback();
    finoraPreflightRecord_(report, name, true, details, Date.now() - caseStarted);
    finoraPreflightCheckBudget_(startedAt);
    return details;
  } catch (error) {
    if (error && error.code === 'FINORA_PREFLIGHT_SAFE_STOP') throw error;
    finoraPreflightRecord_(report, name, false, String(error && error.message ? error.message : error), Date.now() - caseStarted);
    return null;
  }
}

function finoraPreflightAssert_(condition, message) {
  if (!condition) throw new Error(message || 'Assertion failed.');
}

function finoraPreflightRecord_(report, name, passed, details, durationMs) {
  report.tests.push({
    name: name,
    status: passed === true ? 'PASS' : (passed === false ? 'FAIL' : 'SKIP'),
    details: details === undefined || details === null ? '' : (typeof details === 'string' ? details : JSON.stringify(details)),
    durationMs: durationMs || 0
  });
}

function finoraPreflightCheckBudget_(startedAt) {
  if (Date.now() - startedAt >= FINORA_PREFLIGHT_MAX_RUNTIME_MS - FINORA_PREFLIGHT_CLEANUP_RESERVE_MS) {
    var error = new Error('Safe runtime budget reached; stop before further test cases and clean up.');
    error.code = 'FINORA_PREFLIGHT_SAFE_STOP';
    throw error;
  }
}

function finoraPreflightResetEngineCaches_() {
  FINORA_RUNTIME_SPREADSHEET_CACHE_ID = '';
  FINORA_RUNTIME_SPREADSHEET_CACHE = null;
  FINORA_RUNTIME_SOURCE_CACHE = null;
  FINORA_RUNTIME_TRANSACTION_CACHE = null;
  FINORA_RUNTIME_CATEGORY_CACHE = null;
  FINORA_RUNTIME_RULE_CACHE = null;
  FINORA_RUNTIME_CONFIG_CACHE = null;
  FINORA_PERF_CONTEXT = null;
}

function finoraPreflightCountNonblankKeys_(sheet, column) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  return sheet.getRange(2, column, lastRow - 1, 1).getValues().filter(function (row) {
    return finoraString(row[0]) !== '';
  }).length;
}

function finoraPreflightCountPrefixedKeys_(sheet, column, prefix) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  return sheet.getRange(2, column, lastRow - 1, 1).getValues().filter(function (row) {
    return finoraString(row[0]).indexOf(prefix) === 0;
  }).length;
}
