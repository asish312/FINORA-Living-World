const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const engineSrc = fs.readFileSync(path.join(__dirname, '../../src/transaction-engine/TransactionEngine.gs'), 'utf8');
const archiveSrc = fs.readFileSync(path.join(__dirname, '../../src/transaction-engine/Archive.gs'), 'utf8');

function makeEngineCtx(sheetsMap = {}, props = {}) {
  const ctx = vm.createContext({
    Date, Math, JSON, Object, Array, Number, String, Boolean, RegExp, Error, isFinite, isNaN, parseInt, parseFloat,
    console: { warn() {}, log() {}, error() {} },
    Logger: { log() {} },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (props[k] !== undefined ? props[k] : null),
        setProperty: (k, v) => { props[k] = String(v); },
        getProperties: () => ({ ...props })
      })
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      getUuid: () => 'uuid-' + Math.random().toString(16).slice(2, 10),
      computeDigest: (_alg, s) => {
        const crypto = require('node:crypto');
        return Array.from(crypto.createHash('sha256').update(String(s)).digest());
      },
      formatDate: (d, _tz, fmt) => {
        const iso = new Date(d.getTime() + 330 * 60000).toISOString();
        const day = iso.slice(0, 10);
        if (fmt === 'yyyyMM') return day.slice(0, 7).replace('-', '');
        if (fmt === 'yyyy-MM-dd') return day;
        if (fmt === 'yyyy-MM-dd HH:mm:ss') return day + ' ' + iso.slice(11, 19);
        if (fmt === "yyyy-MM-dd'T'HH:mm:ssXXX") return day + 'T' + iso.slice(11, 19) + '+05:30';
        return day;
      }
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: {
      flush() {},
      openById: () => ({
        getSheetByName: name => sheetsMap[name] || null,
        getSheets: () => Object.values(sheetsMap)
      })
    }
  });
  vm.runInContext(engineSrc, ctx);
  ctx.finoraGetSpreadsheet = () => ({
    getSheetByName: name => sheetsMap[name] || null,
    getSheets: () => Object.values(sheetsMap)
  });
  ctx.finoraGetRequiredSheet = name => {
    if (!sheetsMap[name]) throw new Error('Missing sheet: ' + name);
    return sheetsMap[name];
  };
  return ctx;
}

function makeSheet(name, headers, initialRows = []) {
  const rows = [Array.from(headers), ...initialRows.map(r => Array.from(r))];
  const readCalls = [];
  let maxRows = 500;
  let maxCols = headers.length;
  const ensure = (r, c) => {
    while (rows.length < r) rows.push([]);
    while (rows[r - 1].length < c) rows[r - 1].push('');
  };
  return {
    rows,
    readCalls,
    getName: () => name,
    getLastRow: () => {
      for (let i = rows.length - 1; i >= 0; i--) {
        if (rows[i].some(v => v !== '' && v !== null && v !== undefined)) return i + 1;
      }
      return 0;
    },
    getLastColumn: () => maxCols,
    getMaxRows: () => maxRows,
    getMaxColumns: () => maxCols,
    insertRowsAfter: (_a, n) => { maxRows += n; },
    insertColumnsAfter: (_a, n) => { maxCols += n; },
    getRange: (r, c, n = 1, w = 1) => ({
      getValues: () => {
        readCalls.push([r, c, n, w]);
        return Array.from({ length: n }, (_, i) =>
          Array.from({ length: w }, (_, j) => ((rows[r - 1 + i] || [])[c - 1 + j] ?? ''))
        );
      },
      getValue: () => (rows[r - 1] || [])[c - 1] ?? '',
      getDisplayValues: () => Array.from({ length: n }, (_, i) =>
        Array.from({ length: w }, (_, j) => String((rows[r - 1 + i] || [])[c - 1 + j] ?? ''))
      ),
      getDisplayValue: () => String((rows[r - 1] || [])[c - 1] ?? ''),
      getFormulas: () => Array.from({ length: n }, () => Array(w).fill('')),
      setValue: v => { ensure(r, c); rows[r - 1][c - 1] = v; },
      setValues: vals => {
        vals.forEach((rv, i) => rv.forEach((v, j) => {
          ensure(r + i, c + j);
          rows[r - 1 + i][c - 1 + j] = v;
        }));
      },
      clearContent: () => {
        for (let i = 0; i < n; i++) {
          if (!rows[r - 1 + i]) continue;
          for (let j = 0; j < w; j++) rows[r - 1 + i][c - 1 + j] = '';
        }
      }
    })
  };
}

test('secondary receipts set silentReceipt=true and use calm displayText', () => {
  const ctx = makeEngineCtx({
    Categories: makeSheet('Categories', ['Category', 'Active'], [['Miscellaneous', true], ['Food & dining', true]]),
    'Transaction Log': makeSheet('Transaction Log', Array(29).fill('H'), [])
  });
  const tx = {
    transactionId: '202612-106', amount: -40, merchant: 'GAURAV ELECTROVISIO',
    category: 'Miscellaneous', userNotes: '', type: 'expense', bank: 'Axis',
    validationFlag: 'VALID', reviewStatus: 'Approved', ruleApplied: 'DEFAULT_CATEGORY:MISCELLANEOUS',
    sourceCount: 2, sourceTypes: ['SMS', 'EMAIL'], verificationStatus: 'VERIFIED'
  };
  for (const status of ['RECONCILED', 'IDEMPOTENT_REPLAY', 'DUPLICATE_SUPPRESSED']) {
    const res = ctx.finoraBuildIngestResponse(tx, 'req-1', 'EMAIL', status, 'SRC-1');
    assert.equal(res.nextAction, 'SHOW_RECEIPT');
    assert.equal(res.silentReceipt, true, status + ' must set silentReceipt=true');
    const text = ctx.finoraBuildDisplayText(res);
    assert.ok(!/DETAILS STILL NEEDED/i.test(text), status + ' displayText must not ask for details: ' + text);
    assert.ok(/NO ACTION NEEDED/i.test(text), status + ' displayText must indicate no action needed: ' + text);
  }
  const accepted = ctx.finoraBuildIngestResponse(tx, 'req-2', 'SMS', 'ACCEPTED', 'SRC-0');
  assert.notEqual(accepted.silentReceipt, true);
  assert.match(ctx.finoraBuildDisplayText(accepted), /DETAILS NEEDED/i);
});

test('archivedFlag guard protects active DUPLICATE_SUPPRESSED, RESOLVED, and NON_FINANCIAL_IGNORED rows', () => {
  const ctx = makeEngineCtx({
    'Transaction Log': makeSheet('Transaction Log', ['Transaction ID'], [['202612-060'], ['202612-103']]),
    'Source Log': makeSheet('Source Log', Array(22).fill('H'))
  });

  // Active-survivor DUPLICATE_SUPPRESSED with archivedFlag=TRUE must NOT be treated as rejected archive.
  assert.equal(ctx.finoraIsArchivedRejectedSource_({ parseStatus: 'DUPLICATE_SUPPRESSED', archivedFlag: true, linkedTxnId: '202612-060' }), false);
  // Active RESOLVED with archivedFlag=TRUE must NOT be treated as rejected archive.
  assert.equal(ctx.finoraIsArchivedRejectedSource_({ parseStatus: 'RESOLVED', archivedFlag: true, linkedTxnId: '202612-103' }), false);
  // NON_FINANCIAL_IGNORED OTP with archivedFlag=TRUE must NOT be treated as rejected archive.
  assert.equal(ctx.finoraIsArchivedRejectedSource_({ parseStatus: 'NON_FINANCIAL_IGNORED', archivedFlag: true, linkedTxnId: '' }), false);
  // Explicit REJECTED status IS treated as archived/rejected.
  assert.equal(ctx.finoraIsArchivedRejectedSource_({ parseStatus: 'REJECTED', archivedFlag: false, linkedTxnId: '202612-054' }), true);
  // Archived ACCEPTED pointing to missing active row IS treated as archived/rejected.
  assert.equal(ctx.finoraIsArchivedRejectedSource_({ parseStatus: 'ACCEPTED', archivedFlag: true, linkedTxnId: '202612-054' }), true);
  // Archived ACCEPTED pointing to an ACTIVE row is NOT treated as archived/rejected.
  assert.equal(ctx.finoraIsArchivedRejectedSource_({ parseStatus: 'ACCEPTED', archivedFlag: true, linkedTxnId: '202612-060' }), false);
});

test('finoraReplayResponse returns ARCHIVED_REPLAY for rejected/archived sources and keeps NON_FINANCIAL_IGNORED distinct', () => {
  const ctx = makeEngineCtx({
    'Transaction Log': makeSheet('Transaction Log', ['Transaction ID'], []),
    'Source Log': makeSheet('Source Log', Array(22).fill('H'))
  });
  const arch = ctx.finoraReplayResponse({ sourceId: 'SRC-R1', parseStatus: 'REJECTED', archivedFlag: true, linkedTxnId: '202612-054' }, 'req-r');
  assert.equal(arch.success, true);
  assert.equal(arch.status, 'ARCHIVED_REPLAY');
  assert.equal(arch.previousStatus, 'REJECTED');
  assert.equal(arch.nextAction, 'SHOW_RECEIPT');
  assert.equal(arch.silentReceipt, true);

  const otp = ctx.finoraReplayResponse({ sourceId: 'SRC-OTP', parseStatus: 'NON_FINANCIAL_IGNORED', archivedFlag: true, linkedTxnId: '' }, 'req-o');
  assert.equal(otp.status, 'NON_FINANCIAL_IGNORED');
  assert.equal(otp.silentReceipt, true);
});

test('finoraGetSourceCache keeps active DUPLICATE_SUPPRESSED rows with archivedFlag=TRUE and excludes other archived rows', () => {
  const srcHeaders = ['Source ID','Received At','Source Type','Sender','Subject','Raw Body','Source Hash','Parser Version','Parse Status','Extracted Amount','Extracted Date','Extracted Date Precision','Extracted Account/Card Identifier','Extracted Merchant','Extracted Reference No','Linked Txn ID','Ingested At','Processing Error','Archived Flag','Notes','Request ID','Batch ID'];
  const srcRow1 = Array(22).fill(''); srcRow1[0] = 'SRC-1'; srcRow1[2] = 'SMS'; srcRow1[8] = 'DUPLICATE_SUPPRESSED'; srcRow1[11] = 'DATETIME'; srcRow1[15] = '202612-060'; srcRow1[18] = true;
  const srcRow2 = Array(22).fill(''); srcRow2[0] = 'SRC-2'; srcRow2[2] = 'EMAIL'; srcRow2[8] = 'ACCEPTED'; srcRow2[11] = 'DATETIME'; srcRow2[15] = '202612-054'; srcRow2[18] = true;
  const ctx = makeEngineCtx({ 'Source Log': makeSheet('Source Log', srcHeaders, [srcRow1, srcRow2]) });
  const cache = ctx.finoraGetSourceCache();
  assert.equal((cache.byTransaction['202612-060'] || []).length, 1, 'active DUPLICATE_SUPPRESSED evidence must remain');
  assert.equal((cache.byTransaction['202612-054'] || []).length, 0, 'archived ACCEPTED source must be excluded');
});

test('finoraDataIntegritySummary separates archivedSourceLinks from brokenSourceLinks', () => {
  const txHeaders = Array(29).fill('H'); txHeaders[0] = 'Transaction ID';
  const srcHeaders = Array(22).fill('H'); srcHeaders[0] = 'Source ID'; srcHeaders[8] = 'Parse Status'; srcHeaders[15] = 'Linked Txn ID'; srcHeaders[18] = 'Archived Flag';
  const s1 = Array(22).fill(''); s1[0] = 'S1'; s1[8] = 'ACCEPTED'; s1[15] = 'ARCH-1'; s1[18] = false; // in archive -> archivedSourceLinks
  const s2 = Array(22).fill(''); s2[0] = 'S2'; s2[8] = 'ACCEPTED'; s2[15] = 'LOST-1'; s2[18] = false; // missing everywhere -> brokenSourceLinks
  const s3 = Array(22).fill(''); s3[0] = 'S3'; s3[8] = 'REJECTED'; s3[15] = 'LOST-2'; s3[18] = true;  // rejected -> archivedSourceLinks
  const ctx = makeEngineCtx({
    'Transaction Log': makeSheet('Transaction Log', txHeaders, [['LIVE-1']]),
    'Rejected & Archive Log': makeSheet('Rejected & Archive Log', txHeaders, [['ARCH-1']]),
    'Source Log': makeSheet('Source Log', srcHeaders, [s1, s2, s3])
  });
  const summary = ctx.finoraDataIntegritySummary();
  assert.equal(summary.archivedSourceLinks, 2);
  assert.equal(summary.brokenSourceLinks, 1);
  assert.equal(summary.warnings.length, 1);
  assert.match(summary.warnings[0], /missing transactions: 1/);
});

test('Change Log ID cache reads column A only once per request across multiple appends', () => {
  const chgSheet = makeSheet('Change Log', Array(10).fill('H'), [['CHG-existing']]);
  const ctx = makeEngineCtx({ 'Change Log': chgSheet });
  vm.runInContext('FINORA_RUNTIME_CHANGE_IDS_CACHE = null;', ctx);
  ctx.finoraAppendChangeOnce('evt-1', { transactionId: 'T1', field: 'Created', newValue: 'T1' });
  const readsAfterFirst = chgSheet.readCalls.length;
  ctx.finoraAppendChangeOnce('evt-1', { transactionId: 'T1', field: 'Created', newValue: 'T1' }); // duplicate skipped: ZERO reads!
  assert.equal(chgSheet.readCalls.length, readsAfterFirst, 'Duplicate event must hit cache with zero sheet reads');
  ctx.finoraAppendChangeOnce('evt-2', { transactionId: 'T1', field: 'userNotes', newValue: 'coffee' });
  const readsAfterSecond = chgSheet.readCalls.length;
  ctx.finoraAppendChangeOnceBatch([
    { eventKey: 'evt-1', change: { transactionId: 'T1', field: 'Created' } },
    { eventKey: 'evt-2', change: { transactionId: 'T1', field: 'userNotes' } }
  ]);
  assert.equal(chgSheet.readCalls.length, readsAfterSecond, 'All-duplicate batch must hit cache with zero sheet reads');
  ctx.finoraAppendChangeOnceBatch([
    { eventKey: 'evt-2', change: { transactionId: 'T1', field: 'userNotes' } },
    { eventKey: 'evt-3', change: { transactionId: 'T1', field: 'category', newValue: 'Food' } }
  ]);
  assert.equal(chgSheet.getLastRow(), 5, 'Header + existing + 3 unique events');
});

test('Archive.gs dry-run and apply enforce 7-day cooldown, catch VALID | Rejected - Duplicate, flag sources, and stamp Archived At', () => {
  const txHeaders = [
    'Transaction ID','DateTime','Amount','Bank','Account Type','Merchant','Category',
    'User Notes','Type','Instrument','Account','Card Name','Is Recurring',
    'Is Internal Transfer','Needs Review','Counterparty','Ref No','Balance After',
    'Schema Version','Review Status','Review Reason','Reviewed By','Reviewed At',
    'Rule Applied','Rule Type','Category Confidence','Validation Flag','Created At','Last Updated At'
  ];
  const archHeaders = txHeaders.concat(['Archived At']);
  const srcHeaders = Array(22).fill('H');
  srcHeaders[0] = 'Source ID'; srcHeaders[8] = 'Parse Status'; srcHeaders[15] = 'Linked Txn ID'; srcHeaders[18] = 'Archived Flag'; srcHeaders[19] = 'Notes';

  // Row 1: VALID | Rejected - Duplicate, 5 days old (cooldown!)
  const rCooldown = Array(29).fill(''); rCooldown[0] = '202612-088'; rCooldown[19] = 'Rejected - Duplicate'; rCooldown[21] = 'owner@example.com'; rCooldown[22] = '2026-12-24T01:04:52+05:30'; rCooldown[26] = 'VALID';
  // Row 2: VALID | Rejected - Duplicate, 10 days old (ELIGIBLE!)
  const rEligible = Array(29).fill(''); rEligible[0] = '202612-050'; rEligible[19] = 'Rejected - Duplicate'; rEligible[21] = 'owner@example.com'; rEligible[22] = '2026-12-19T01:00:00+05:30'; rEligible[26] = 'VALID';
  // Row 3: Missing Reviewed By (held!)
  const rMissing = Array(29).fill(''); rMissing[0] = '202612-040'; rMissing[19] = 'Rejected'; rMissing[22] = '2026-12-01T01:00:00+05:30'; rMissing[26] = 'REJECTED';

  const sElig = Array(22).fill(''); sElig[0] = 'SRC-50'; sElig[8] = 'ACCEPTED'; sElig[15] = '202612-050'; sElig[18] = false;
  const sSup = Array(22).fill(''); sSup[0] = 'SRC-50-OLD'; sSup[8] = 'SUPERSEDED'; sSup[15] = '202612-050'; sSup[18] = false;

  const sheets = {
    'Transaction Log': makeSheet('Transaction Log', txHeaders, [rCooldown, rEligible, rMissing]),
    'Rejected & Archive Log': makeSheet('Rejected & Archive Log', archHeaders, []),
    'Source Log': makeSheet('Source Log', srcHeaders, [sElig, sSup]),
    'Change Log': makeSheet('Change Log', Array(10).fill('H'), [])
  };
  const ctx = makeEngineCtx(sheets, { SPREADSHEET_ID: 'sheet-123' });
  vm.runInContext(archiveSrc, ctx);

  const now = new Date('2026-12-29T15:00:00+05:30');
  const dry = ctx.finoraRunWeeklyArchive_({ dryRun: true, now });
  assert.equal(dry.eligibleCount, 1);
  assert.deepEqual(Array.from(dry.eligibleIds), ['202612-050']);
  assert.equal(dry.heldCooldownCount, 1);
  assert.equal(dry.heldMissingAuditCount, 1);
  assert.equal(sheets['Rejected & Archive Log'].getLastRow(), 1, 'Dry run must not write');

  const live = ctx.finoraRunWeeklyArchive_({ dryRun: false, now });
  assert.equal(live.archivedCount, 1);
  assert.equal(live.sourcesFlaggedCount, 1);
  assert.equal(live.clearedRowsCount, 1);
  assert.equal(sheets['Rejected & Archive Log'].rows[1][0], '202612-050');
  assert.ok(sheets['Rejected & Archive Log'].rows[1][29], 'Archived At must be populated');
  assert.equal(sheets['Source Log'].rows[1][8], 'REJECTED');
  assert.equal(sheets['Source Log'].rows[1][18], true);
  assert.equal(sheets['Source Log'].rows[2][8], 'SUPERSEDED', 'SUPERSEDED source must stay untouched');
  assert.equal(sheets['Transaction Log'].rows[2][0], '', 'Cleared active row');
  assert.equal(sheets['Transaction Log'].rows[1][0], '202612-088', 'Cooldown row untouched');
});

test('date_far_from_received_at guard catches truncated year-only dates during ingest', () => {
  const txHeaders = [
    'Transaction ID','DateTime','Amount','Bank','Account Type','Merchant','Category',
    'User Notes','Type','Instrument','Account','Card Name','Is Recurring',
    'Is Internal Transfer','Needs Review','Counterparty','Ref No','Balance After',
    'Schema Version','Review Status','Review Reason','Reviewed By','Reviewed At',
    'Rule Applied','Rule Type','Category Confidence','Validation Flag','Created At','Last Updated At'
  ];
  const srcHeaders = ['Source ID','Received At','Source Type','Sender','Subject','Raw Body','Source Hash','Parser Version','Parse Status','Extracted Amount','Extracted Date','Extracted Date Precision','Extracted Account/Card Identifier','Extracted Merchant','Extracted Reference No','Linked Txn ID','Ingested At','Processing Error','Archived Flag','Notes','Request ID','Batch ID'];
  const sheets = {
    'Transaction Log': makeSheet('Transaction Log', txHeaders, []),
    'Source Log': makeSheet('Source Log', srcHeaders, []),
    'Change Log': makeSheet('Change Log', Array(10).fill('H'), []),
    'Rules': makeSheet('Rules', ['Enabled','Match Type','Amount','Merchant Contains','Category','Merchant Override','Notes Template','Month Offset','Is Recurring','Type Override','Account Override','Card Name Override','Priority'], []),
    'Config': makeSheet('Config', ['Bank','Account Type','Account/Card Suffix','Merchant Contains','Account','Card Name','Instrument','Is Internal','Priority'], []),
    'Categories': makeSheet('Categories', ['Category','Active'], [['Miscellaneous', true], ['Food & dining', true]])
  };
  const ctx = makeEngineCtx(sheets, { SPREADSHEET_ID: 'sheet-date' });
  const res = ctx.finoraIngestSource({
    sourceType: 'EMAIL',
    txnString: '2026-01-01|-4028.00|Other|Credit Card|NA|Credit Card|expense|Swiggy|Swiggy|NA|NA|DATE_ONLY',
    originalText: 'Swiggy Dineout order Order Time and Date: 2026',
    receivedAt: '2026-12-27T15:14:10+05:30'
  }, 'req-date-1');
  assert.equal(res.success, true);
  assert.equal(res.transaction.reviewReason, 'date_far_from_received_at');
  assert.equal(res.transaction.needsReview, true);

  const okRes = ctx.finoraIngestSource({
    sourceType: 'EMAIL',
    txnString: '2026-01-01|-120.00|Axis|Savings Account|NA|UPI|expense|Cafe|Cafe|NA|NA|DATE_ONLY',
    originalText: 'Axis debit Rs 120 on 01/01/26 at Cafe',
    receivedAt: '2026-01-02T10:00:00+05:30'
  }, 'req-date-2');
  assert.equal(okRes.success, true);
  assert.notEqual(okRes.transaction.reviewReason, 'date_far_from_received_at');
});

test('Archive.gs refuses to overwrite a mismatched archive ID collision', () => {
  const txHeaders = [
    'Transaction ID','DateTime','Amount','Bank','Account Type','Merchant','Category',
    'User Notes','Type','Instrument','Account','Card Name','Is Recurring',
    'Is Internal Transfer','Needs Review','Counterparty','Ref No','Balance After',
    'Schema Version','Review Status','Review Reason','Reviewed By','Reviewed At',
    'Rule Applied','Rule Type','Category Confidence','Validation Flag','Created At','Last Updated At'
  ];
  const rDup = Array(29).fill(''); rDup[0] = '202612-099'; rDup[19] = 'Rejected - Duplicate'; rDup[21] = 'owner@example.com'; rDup[22] = '2026-12-01T00:00:00+05:30'; rDup[26] = 'DUPLICATE_REJECTED';
  const rColl = Array(29).fill(''); rColl[0] = '202612-099'; rColl[19] = 'Approved'; rColl[26] = 'VALID';
  const sheets = {
    'Transaction Log': makeSheet('Transaction Log', txHeaders, [rDup]),
    'Rejected & Archive Log': makeSheet('Rejected & Archive Log', txHeaders.concat(['Archived At']), [rColl]),
    'Source Log': makeSheet('Source Log', Array(22).fill('H'), []),
    'Change Log': makeSheet('Change Log', Array(10).fill('H'), [])
  };
  const ctx = makeEngineCtx(sheets, { SPREADSHEET_ID: 'sheet-coll' });
  vm.runInContext(archiveSrc, ctx);
  const res = ctx.finoraRunWeeklyArchive_({ dryRun: false, now: new Date('2026-12-29T15:00:00+05:30') });
  assert.equal(res.eligibleCount, 0);
  assert.equal(res.collisionCount, 1);
  assert.equal(res.clearedRowsCount, 0);
  assert.equal(sheets['Rejected & Archive Log'].rows[1][19], 'Approved', 'Colliding row must not be overwritten');
});
