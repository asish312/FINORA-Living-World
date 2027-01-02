/**
 * FINORA Cash Flow Intelligence & CRUD Server Adapter (v1.0.0 — FINORA Production Release · Preserved Data Contract & Verified Accounting)
 *
 * - Single-batch workbook reads with header-first + exact positional fallback mapping.
 * - Flexible header normalization (ignores casing, punctuation, underscores) & aliases.
 * - Strict server-side FINORA accounting rules (no double-counting).
 * - Supports DateTime (Col B, Asia/Kolkata), Budget Month (Col AN), and Income Month (Col AO).
 * - Owner authorization + CacheService session-ticket validation.
 * - LockService concurrency safety, Request ID idempotency, and Source/Change/Archive audit logs.
 */

const FINORA_TIMEZONE = 'Asia/Kolkata';
// Read-only compatibility for previously deployed settings and context tabs.
// Never copy secrets, change permissions, or seed defaults over older choices.
const FINORA_LEGACY_PROPERTY_PREFIX = 'PFIS_';
function finoraSetting_(props, key) {
  const value = props.getProperty(key);
  if (value != null || key.indexOf('FINORA_') !== 0) return value;
  return props.getProperty(FINORA_LEGACY_PROPERTY_PREFIX + key.slice(7));
}

function finoraContextSheet_(ss) {
  return ss.getSheetByName(FINORA_SHEET_NAMES.finoraContext) ||
    ss.getSheetByName(FINORA_LEGACY_PROPERTY_PREFIX + 'Context');
}

const FINORA_SCRIPT_DEFAULTS = Object.freeze({
  FINORA_HIDE_INCOME: 'FALSE',
  FINORA_MASK_DEFAULT: 'TRUE',
  FINORA_AI_ENABLED: 'TRUE',
  FINORA_COMPANION_ENABLED: 'TRUE',
  FINORA_ACCESS_LOG: 'FALSE',
  FINORA_GEMINI_MODEL: 'gemini-2.5-flash',
  FINORA_TARGET_OP_PCT: '40',
  FINORA_TARGET_SIP_PCT: '15',
  FINORA_TARGET_DEBT_PCT: '25',
  FINORA_TARGET_RETENTION_PCT: '35',
  FINORA_SMALL_TXN_THRESHOLD: '500',
  FINORA_UNUSUAL_MULTIPLIER: '2.2',
  FINORA_UNUSUAL_MIN_AMT: '5000',
  FINORA_MIN_OPERATING_BUFFER: '15000',
  FINORA_SAVINGS_GOAL_AMOUNT: '0',
  FINORA_SAVINGS_GOAL_LABEL: 'Emergency & Wealth Reserve Target'
});

/**
 * Editor helper: seeds missing non-empty default flags into Script Properties.
 * Never overwrites existing values, never writes empty strings (rejected by Project Settings),
 * and never touches Sheet IDs, allowlists, tokens, API keys, or URLs.
 */
function initFinoraDefaultProperties() {
  assertOwnerAccess_();
  const store = PropertiesService.getScriptProperties();
  const existing = store.getProperties();
  const seeded = [];
  const kept = [];
  const skippedEmpty = [];
  Object.keys(FINORA_SCRIPT_DEFAULTS).forEach(function (key) {
    const raw = existing[key] == null ? existing[FINORA_LEGACY_PROPERTY_PREFIX + key.slice(7)] : existing[key];
    if (raw === null || raw === undefined || String(raw).trim() === '') {
      const value = String(FINORA_SCRIPT_DEFAULTS[key]).trim();
      if (!value) {
        skippedEmpty.push(key);
        return;
      }
      store.setProperty(key, value);
      seeded.push(key);
    } else {
      kept.push(key);
    }
  });
  console.log(JSON.stringify({ seededCount: seeded.length, seeded: seeded, keptCount: kept.length, skippedEmpty: skippedEmpty }));
  return { seeded: seeded, kept: kept, skippedEmpty: skippedEmpty };
}
const FINORA_MAX_LIMIT = 50;
const FINORA_TICKET_TTL_SEC = 21600; // 6 hours
const FINORA_IDEMPOTENCY_TTL_SEC = 600; // 10 minutes
const FINORA_DEFAULT_UNAUTH_REDIRECT_URL = 'https://finora.hello-ishavipanda.workers.dev/';
const FINORA_ACCESS_LOG_SHEET = 'FINORA_ACCESS_LOG';
const FINORA_ACCESS_LOG_MAX_ROWS = 2000;

const FINORA_ALLOWED_SECTIONS = {
  spend: true,
  trends: true,
  accounts: true,
  review: true,
  search: true
};

const FINORA_ALLOWED_TXN_TYPES = {
  expense: true,
  income: true,
  refund: true,
  investment: true,
  card_payment: true,
  transfer: true
};

const FINORA_ALLOWED_REVIEW_STATUSES = {
  APPROVED: 'Approved',
  PENDING: 'Pending',
  RESOLVED: 'Approved',
  REJECTED_ARCHIVED: 'Rejected - Duplicate',
  'REJECTED - DUPLICATE': 'Rejected - Duplicate',
  REJECTED: 'Rejected',
  OK: 'Approved'
};

const FINORA_ALLOWED_VALIDATION_FLAGS = {
  VALID: true,
  NEEDS_REVIEW: true,
  PROVISIONAL: true,
  DUPLICATE_CANDIDATE: true,
  SOURCE_CONFLICT: true,
  DUPLICATE: true,
  DUPLICATE_REJECTED: true,
  REJECTED: true
};

function finoraNormalizeMerchant(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/[\s\u00A0]+/g, ' ').trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function finoraResolveReviewTriplet_(state) {
  if (typeof state === 'string') {
    const token = String(state || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (token === 'APPROVED' || token === 'VALID' || token === 'RESOLVED' || token === 'OK') {
      return { needsReview: false, reviewStatus: 'Approved', validationFlag: 'VALID' };
    }
    if (token === 'REJECTED_DUPLICATE' || token === 'DUPLICATE_REJECTED' || token === 'REJECTED___DUPLICATE') {
      return { needsReview: false, reviewStatus: 'Rejected - Duplicate', validationFlag: 'DUPLICATE_REJECTED' };
    }
    if (token === 'REJECTED') {
      return { needsReview: false, reviewStatus: 'Rejected', validationFlag: 'REJECTED' };
    }
    return { needsReview: true, reviewStatus: 'Pending', validationFlag: (token && token !== 'PENDING') ? token : 'NEEDS_REVIEW' };
  }
  const opts = state && typeof state === 'object' ? state : {};
  const statusToken = String(opts.state || opts.status || opts.reviewStatus || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  const flagToken = String(opts.flag || opts.validationFlag || '').trim().toUpperCase();
  if (statusToken === 'REJECTED_DUPLICATE' || statusToken === 'DUPLICATE_REJECTED' || statusToken === 'REJECTED___DUPLICATE' || flagToken === 'DUPLICATE_REJECTED') {
    return {
      needsReview: false,
      reviewStatus: String(opts.reviewStatus || '').trim() || 'Rejected - Duplicate',
      validationFlag: flagToken || 'DUPLICATE_REJECTED'
    };
  }
  if (statusToken === 'REJECTED' || flagToken === 'REJECTED') {
    return {
      needsReview: false,
      reviewStatus: String(opts.reviewStatus || '').trim() || 'Rejected',
      validationFlag: flagToken || 'REJECTED'
    };
  }
  if (statusToken === 'APPROVED' || statusToken === 'VALID' || statusToken === 'RESOLVED' || statusToken === 'OK' || opts.needsReview === false) {
    return { needsReview: false, reviewStatus: 'Approved', validationFlag: 'VALID' };
  }
  return {
    needsReview: true,
    reviewStatus: 'Pending',
    validationFlag: flagToken || 'NEEDS_REVIEW'
  };
}

function isCleanReviewRow_(rowObj) {
  if (!rowObj) return false;
  const revUp = String(rowObj.reviewStatus || '').trim().toUpperCase();
  const flagUp = String(rowObj.validationFlag || '').trim().toUpperCase();
  return revUp === 'APPROVED' && !parseBool_(rowObj.needsReview) && flagUp === 'VALID';
}

/**
 * Centralized review-state writer: always writes Col 15 (Needs Review),
 * Col 20 (Review Status), and Col 27 (Validation Flag) together.
 */
function finoraSyncReviewState_(sheet, rowNumber, state, opts) {
  const triplet = finoraResolveReviewTriplet_(state);
  const o = opts && typeof opts === 'object' ? opts : null;
  if (o && Array.isArray(o.row)) {
    const applyCol = (colIdx, val) => {
      if (colIdx < 0 || colIdx >= o.row.length) return;
      o.row[colIdx] = val;
      if (o.modifiedCols) o.modifiedCols[colIdx] = true;
    };
    applyCol(o.cNeeds !== undefined ? o.cNeeds : 14, triplet.needsReview);
    applyCol(o.cRev !== undefined ? o.cRev : 19, triplet.reviewStatus);
    applyCol(o.cFlag !== undefined ? o.cFlag : 26, triplet.validationFlag);
    return triplet;
  }
  if (sheet && rowNumber >= 2) {
    sheet.getRange(rowNumber, 15).setValue(triplet.needsReview);
    sheet.getRange(rowNumber, 20).setValue(triplet.reviewStatus);
    sheet.getRange(rowNumber, 27).setValue(triplet.validationFlag);
  }
  return triplet;
}

function syncMerchantCleanedInRow_(row, txIdx, colCount, setRowCell, rawMerchant, rowFormulas) {
  const cClean = findCol_(txIdx, ['merchant cleaned'], 34, colCount);
  if (cClean === -1 || (rowFormulas && rowFormulas[cClean])) return '';
  const cleaned = finoraNormalizeMerchant(rawMerchant);
  if (!cleaned) return '';
  const oldClean = String(row[cClean] || '').trim();
  if (oldClean !== cleaned) {
    setRowCell(cClean, cleaned);
  }
  return cleaned;
}

function selfHealApprovedReviewRows_(ss, txSheet, txValues, txIdx, actor, clientReqId, warnings) {
  if (!txSheet || !Array.isArray(txValues) || txValues.length < 2) return 0;
  const colCount = txValues[0].length;
  const cId = findCol_(txIdx, ['transaction id', 'txn id', 'id'], 0, colCount);
  const cMerch = findCol_(txIdx, ['merchant'], 5, colCount);
  const cNeeds = findCol_(txIdx, ['needs review'], 14, colCount);
  const cRev = findCol_(txIdx, ['review status'], 19, colCount);
  const cFlag = findCol_(txIdx, ['validation flag'], 26, colCount);
  const cUpd = findCol_(txIdx, ['last updated at'], 28, colCount);
  const cClean = findCol_(txIdx, ['merchant cleaned'], 34, colCount);
  if (cNeeds === -1 || cRev === -1 || cFlag === -1) return 0;

  const driftedRows = [];
  for (let r = 1; r < txValues.length; r++) {
    const orig = txValues[r];
    if (!orig || orig.every(c => c === '' || c === null)) continue;
    const revUp = String(orig[cRev] || '').trim().toUpperCase();
    const flagUp = String(orig[cFlag] || '').trim().toUpperCase();
    const needsRev = parseBool_(orig[cNeeds]);
    if (revUp === 'APPROVED' && !needsRev && flagUp === 'NEEDS_REVIEW') {
      driftedRows.push(r);
    }
  }
  if (!driftedRows.length) return 0;

  const nowIso = Utilities.formatDate(new Date(), FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
  const changeItems = [];
  let healed = 0;

  for (let i = 0; i < driftedRows.length; i++) {
    const r = driftedRows[i];
    const orig = txValues[r];
    const row = orig.slice();
    const rowNum = r + 1;
    let rowFormulas = null;
    try { rowFormulas = txSheet.getRange(rowNum, 1, 1, colCount).getFormulas()[0]; } catch (e) { rowFormulas = null; }
    const modifiedCols = {};
    const setCell = (colIdx, val) => {
      if (colIdx < 0 || colIdx >= colCount) return;
      row[colIdx] = val;
      modifiedCols[colIdx] = true;
    };
    finoraSyncReviewState_(txSheet, rowNum, 'APPROVED', {
      row: row, modifiedCols: modifiedCols, cNeeds: cNeeds, cRev: cRev, cFlag: cFlag
    });
    let merchSynced = false;
    if (cMerch !== -1 && cClean !== -1 && (!rowFormulas || !rowFormulas[cClean])) {
      const expectedClean = finoraNormalizeMerchant(row[cMerch]);
      if (expectedClean && String(row[cClean] || '').trim() !== expectedClean) {
        setCell(cClean, expectedClean);
        merchSynced = true;
      }
    }
    if (cUpd !== -1 && (!rowFormulas || !rowFormulas[cUpd])) setCell(cUpd, nowIso);
    writeChangedTxnCells_(txSheet, rowNum, orig, row, modifiedCols, cId);
    txValues[r] = row;
    healed++;
    const tid = cId !== -1 ? String(row[cId] || '').trim() : ('ROW-' + rowNum);
    changeItems.push({
      txnId: tid,
      targetTable: FINORA_SHEET_NAMES.transactions,
      actor: actor || 'system_reconciliation',
      field: 'Validation Flag',
      oldValue: 'NEEDS_REVIEW',
      newValue: 'VALID',
      reason: 'Self-heal: synced Validation Flag to VALID for Approved / Needs Review=false row' +
        (merchSynced ? ' and synced Merchant Cleaned.' : '.'),
      requestId: clientReqId || ''
    });
  }
  if (changeItems.length) {
    appendChangeLogRows_(ss, changeItems, warnings);
  }
  return healed;
}

const FINORA_SHEET_NAMES = {
  transactions: 'Transaction Log',
  sources: 'Source Log',
  changeLog: 'Change Log',
  monthlySummary: 'Monthly Summary',
  dashboardCalc: 'Dashboard_Calc',
  dashboard: 'Dashboard',
  categories: 'Categories',
  rules: 'Rules',
  config: 'Config',
  cardRecon: 'Card Reconciliation Log',
  rejectedArchive: 'Rejected & Archive Log',
  savingsSweep: 'Savings Sweep Log',
  holidayCalendar: 'Holiday Calendar',
  finoraContext: 'FINORA_Context',
  aiActionQueue: 'AI Action Queue',
  aiRunLog: 'AI Run Log',
  investmentHoldings: 'Investment Holdings'
};

// ============================================================================
// Authorization & Session Ticket Security
// ============================================================================

/**
 * Verifies that the active user matches the deploying owner (or allowlist).
 *
 * @throws {Error} If an unauthorized user attempts to access the ledger.
 */
/**
 * Structured production logger (never logs secrets, session tickets, or raw SMS/email bodies).
 */
function finoraLog_(level, fnName, reqId, message, meta) {
  try {
    const entry = {
      ts: Utilities.formatDate(new Date(), FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX"),
      level: String(level || 'INFO').toUpperCase(),
      fn: fnName || 'FINORA_MOBILE',
      reqId: reqId || '',
      msg: String(message || '').slice(0, 300)
    };
    if (meta && typeof meta === 'object') entry.meta = meta;
    const line = 'FINORA_MOBILE ' + JSON.stringify(entry);
    if (entry.level === 'ERROR') console.error(line);
    else if (entry.level === 'WARN') console.warn(line);
    else console.log(line);
  } catch (e) {
    // Logging must never throw.
  }
}

function finoraAuthError_(code, detail, meta) {
  finoraLog_('ERROR', 'assertOwnerAccess_', 'auth', '[' + code + '] ' + detail, meta);
  const err = new Error('Unauthorized: [' + code + '] ' + detail);
  err.authCode = code;
  err.isAuthError = true;
  return err;
}

/**
 * Reads FINORA_ALLOWED_EMAILS live from Script Properties and validates syntax.
 * Absent/blank keeps FINORA in strict owner-only mode (active === effective).
 * Invalid or unreadable non-empty values fail closed.
 */
function getAllowedEmailsPolicy_(props) {
  let raw = null;
  try {
    raw = finoraSetting_(props, 'FINORA_ALLOWED_EMAILS');
  } catch (e) {
    return {
      valid: false,
      restricted: true,
      users: [],
      issue: 'Unable to read FINORA_ALLOWED_EMAILS from Script Properties.'
    };
  }
  const parsed = parseWorldEmails_(raw);
  return {
    valid: parsed.valid,
    restricted: parsed.restricted,
    users: parsed.users,
    issue: parsed.valid ? '' : 'FINORA_ALLOWED_EMAILS requires valid comma-separated Google account emails in Script Properties.'
  };
}

/**
 * Returns the validated HTTPS URL used to route unauthorized web-app visitors.
 * Defaults to the configured public FINORA URL.
 */
function getUnauthRedirectUrl_() {
  let legacyFallback = FINORA_DEFAULT_UNAUTH_REDIRECT_URL;
  try {
    const legacy = String(finoraSetting_(PropertiesService.getScriptProperties(), 'FINORA_UNAUTH_REDIRECT_URL') || '').trim();
    if (legacy && /^https:\/\/[^\s"'<>`]+$/i.test(legacy)) legacyFallback = legacy;
  } catch (e) {}
  return worldUnauthRedirectUrl_(legacyFallback) || FINORA_DEFAULT_UNAUTH_REDIRECT_URL;
}

function assertOwnerAccess_() {
  if (typeof Session === 'undefined') return null;

  let props = null;
  try {
    props = PropertiesService.getScriptProperties();
  } catch (e) {
    throw finoraAuthError_('FN-AUTH-01', 'Script Properties could not be read for authorization.', {});
  }

  const policy = getAllowedEmailsPolicy_(props);
  if (!policy.valid) {
    throw finoraAuthError_('FN-AUTH-01', 'FINORA_ALLOWED_EMAILS is invalid or unavailable. ' + policy.issue, {
      issue: policy.issue
    });
  }

  requireWorldAccess_();

  let effective = '';
  let active = '';
  try {
    effective = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  } catch (e) {
    effective = '';
  }
  try {
    active = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  } catch (e) {
    active = '';
  }

  if (!active) {
    throw finoraAuthError_(
      'FN-AUTH-02',
      'Unable to verify active Google account. Ensure Web App access is restricted to "Only myself".',
      { hasEffective: Boolean(effective), restricted: policy.restricted }
    );
  }
  if (policy.restricted) {
    if (policy.users.indexOf(active) === -1 && (!effective || active !== effective)) {
      throw finoraAuthError_('FN-AUTH-03', 'Account is not in FINORA_ALLOWED_EMAILS.', {
        activeDomain: active.split('@')[1] || '',
        allowedCount: policy.users.length
      });
    }
    return { email: active, role: effective && active === effective ? 'owner' : 'allowed' };
  }
  if (!effective || active !== effective) {
    throw finoraAuthError_('FN-AUTH-04', 'This FINORA ledger is restricted to the workbook owner.', {
      activeDomain: active.split('@')[1] || '',
      hasEffective: Boolean(effective)
    });
  }
  return { email: active, role: 'owner' };
}

function sanitizeAccessLogCell_(value) {
  const str = String(value === null || value === undefined ? '' : value).trim();
  return /^[=+\-@]/.test(str) ? "'" + str : str;
}

/**
 * Opt-in audit log for authorized web-app opens (enabled only when FINORA_ACCESS_LOG=TRUE).
 * Never throws so logging issues cannot block authorized access.
 */
function logAuthorizedAccess_(accessInfo) {
  let lock = null;
  try {
    if (typeof PropertiesService === 'undefined' || typeof LockService === 'undefined') return false;
    const enabled = parseBoolSetting_(
      PropertiesService.getScriptProperties().getProperty('FINORA_ACCESS_LOG'),
      parseBoolSetting_(FINORA_SCRIPT_DEFAULTS.FINORA_ACCESS_LOG, false)
    );
    if (!enabled) return false;
    lock = LockService.getScriptLock();
    if (!lock.tryLock(500)) return false;
    const book = openFinoraSpreadsheet_();
    const sheet = book.getSheetByName(FINORA_ACCESS_LOG_SHEET) || book.insertSheet(FINORA_ACCESS_LOG_SHEET);
    const header = ['Opened at', 'Google account', 'Access', 'Event'];
    if (!sheet.getLastRow()) {
      sheet.appendRow(header);
    } else if (sheet.getRange(1, 1, 1, 4).getValues()[0].join('|') !== header.join('|')) {
      return false;
    }
    const email = accessInfo && accessInfo.email ? accessInfo.email : 'Unavailable';
    const role = accessInfo && accessInfo.role ? accessInfo.role : 'authorized';
    sheet.appendRow([new Date(), sanitizeAccessLogCell_(email), sanitizeAccessLogCell_(role), 'App opened']);
    if (sheet.getLastRow() > FINORA_ACCESS_LOG_MAX_ROWS + 1) {
      sheet.deleteRows(2, sheet.getLastRow() - (FINORA_ACCESS_LOG_MAX_ROWS + 1));
    }
    SpreadsheetApp.flush();
    return true;
  } catch (e) {
    finoraLog_('WARN', 'logAuthorizedAccess_', 'auth', 'Access log unavailable.');
    return false;
  } finally {
    if (lock && typeof lock.hasLock === 'function' && lock.hasLock()) lock.releaseLock();
  }
}

/**
 * Issues a short-lived cryptographic session ticket for client-to-server calls.
 *
 * @returns {string} Session ticket token.
 */
function issueSessionTicket_() {
  const token = Utilities.getUuid();
  CacheService.getUserCache().put('finora_ticket_' + token, '1', FINORA_TICKET_TTL_SEC);
  return token;
}

/**
 * Validates both owner identity and the session ticket on every RPC call.
 *
 * @param {Object} req - Incoming request payload.
 * @throws {Error} If authorization or ticket validation fails.
 */
function verifyRequestAuth_(req) {
  assertOwnerAccess_();
  const ticket = req && req.sessionTicket ? String(req.sessionTicket).trim() : '';
  if (!ticket) {
    throw new Error('Missing session ticket. Please reload the app.');
  }
  const cached = CacheService.getUserCache().get('finora_ticket_' + ticket);
  if (!cached) {
    throw new Error('Session expired. Please reload the page to refresh your session.');
  }
}

// ============================================================================
// Primary Web App Endpoints (Read & Single-Load Bootstrap)
// ============================================================================

const FINORA_FAST_CACHE_PREFIX = 'finora_fast_boot_v3_';
const FINORA_FAST_CACHE_TTL_SEC = 300;
const FINORA_CACHE_EPOCH_KEY = 'finora_boot_epoch_v1';

function getMobileCacheEpoch_() {
  try {
    const val = CacheService.getUserCache().get(FINORA_CACHE_EPOCH_KEY);
    return val ? String(val) : '0';
  } catch (e) {
    return '0';
  }
}

function bumpMobileCacheEpoch_() {
  try {
    CacheService.getUserCache().put(FINORA_CACHE_EPOCH_KEY, String(Date.now()), 21600);
  } catch (e) {}
}

function getSheetTailSignature_(sheet) {
  if (!sheet) return '0';
  try {
    const lr = sheet.getLastRow();
    if (lr < 1) return '0';
    const sample = sheet.getRange(lr, 1, 1, Math.min(3, Math.max(1, sheet.getLastColumn()))).getValues()[0];
    return lr + ':' + sample.map(v => String(v instanceof Date ? v.getTime() : (v || '')).slice(0, 18)).join('|');
  } catch (e) {
    return 'err';
  }
}

function computeFastBootstrapCacheKey_(ss, period, viewMode, hideIncome, privacy) {
  const txnSig = getSheetTailSignature_(ss.getSheetByName(FINORA_SHEET_NAMES.transactions));
  const chgSig = getSheetTailSignature_(ss.getSheetByName(FINORA_SHEET_NAMES.changeLog));
  const cfgSig = getSheetTailSignature_(ss.getSheetByName(FINORA_SHEET_NAMES.config));
  const srcSig = getSheetTailSignature_(ss.getSheetByName(FINORA_SHEET_NAMES.sources));
  const cardReconSig = getSheetTailSignature_(ss.getSheetByName(FINORA_SHEET_NAMES.cardRecon));
  const aqSig = getSheetTailSignature_(ss.getSheetByName(FINORA_SHEET_NAMES.aiActionQueue));
  const raw = [
    'cash-check-v3', ss.getId(), getMobileCacheEpoch_(),
    period || 'cur',
    viewMode || 'budget_month',
    hideIncome ? '1' : '0',
    privacy ? JSON.stringify(privacy) : '',
    txnSig,
    chgSig,
    cfgSig,
    srcSig,
    cardReconSig,
    aqSig
  ].join('~');
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, raw);
  const hex = bytes.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('').slice(0, 20);
  return FINORA_FAST_CACHE_PREFIX + hex;
}

function readChunkedFastCache_(cacheKey) {
  try {
    const cache = CacheService.getUserCache();
    const countRaw = cache.get(cacheKey + '_n');
    const count = parseInt(countRaw, 10);
    if (!count || count < 1 || count > 24) return null;
    const keys = [];
    for (let i = 0; i < count; i++) keys.push(cacheKey + '_' + i);
    const parts = cache.getAll(keys);
    let json = '';
    for (let i = 0; i < count; i++) {
      if (typeof parts[keys[i]] !== 'string') return null;
      json += parts[keys[i]];
    }
    return JSON.parse(json);
  } catch (e) {
    return null;
  }
}

function writeChunkedFastCache_(cacheKey, dataObj) {
  try {
    const json = JSON.stringify(dataObj);
    // CacheService limits UTF-8 bytes, not UTF-16 code units. Reserve headroom for Unicode.
    const chunkSize = 30000;
    const count = Math.ceil(json.length / chunkSize);
    if (!count || count > 24) return false;
    const batch = {};
    batch[cacheKey + '_n'] = String(count);
    for (let i = 0; i < count; i++) {
      batch[cacheKey + '_' + i] = json.slice(i * chunkSize, (i + 1) * chunkSize);
    }
    CacheService.getUserCache().putAll(batch, FINORA_FAST_CACHE_TTL_SEC);
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * Fast Phase-1 Overview endpoint: returns ONLY the active period & viewMode plus
 * Overview wealth/forecast/integrity/AI-queue summaries and recent transactions,
 * backed by sheet-signature-validated CacheService chunks so repeat opens load quickly.
 *
 * @param {Object} request - { sessionTicket, period, viewMode }.
 * @returns {Object} Standard FINORA JSON-safe response envelope.
 */
function FINORA_MOBILE_GET_OVERVIEW_FAST(request) {
  const started = Date.now();
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const viewMode = normalizeViewMode_(req.viewMode);
    const privacy = getMobilePrivacySettings_();
    const ss = openFinoraSpreadsheet_();
    const currentPeriod = getCurrentPeriodKolkata_();
    const requestedPeriod = normalizePeriod_(req.period) || currentPeriod;
    const cacheKey = computeFastBootstrapCacheKey_(ss, requestedPeriod, viewMode, privacy.hideIncome, privacy);
    const cachedData = req.forceRefresh ? null : readChunkedFastCache_(cacheKey);
    if (cachedData && cachedData.data && cachedData.snapshotAt) {
      const resp = buildResponse_(true, 200, cachedData.data, reqId, cachedData.warnings || [], null);
      resp.meta.snapshotAt = cachedData.snapshotAt;
      resp.meta.elapsedMs = Date.now() - started;
      resp.meta.cacheHit = true;
      resp.meta.fastOverview = true;
      return resp;
    }

    const data = buildBootstrapPayload_(ss, req, viewMode, privacy, requestedPeriod, currentPeriod, warnings, { fastOverviewOnly: true });
    const resp = buildResponse_(true, 200, data, reqId, warnings, null);
    resp.meta.snapshotAt = resp.meta.generatedAt;
    // Do not cache degraded reads as trustworthy snapshots.
    if (!warnings.length) writeChunkedFastCache_(cacheKey, {data:data,snapshotAt:resp.meta.snapshotAt,warnings:[]});
    resp.meta.elapsedMs = Date.now() - started;
    resp.meta.cacheHit = false;
    resp.meta.fastOverview = true;
    return resp;
  } catch (err) {
    console.error('FINORA_MOBILE_GET_OVERVIEW_FAST [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 500, null, reqId, warnings, safeErrorMessage_(err));
  }
}

/**
 * Optional Apps Script time-driven pre-warmer (e.g. every 10-15 min) so first open hits warm CacheService.
 */
function FINORA_MOBILE_PREWARM_CACHE() {
  const warnings = [];
  const ss = openFinoraSpreadsheet_();
  const viewMode = 'budget_month';
  const privacy = getMobilePrivacySettings_();
  const currentPeriod = getCurrentPeriodKolkata_();
  const cacheKey = computeFastBootstrapCacheKey_(ss, currentPeriod, viewMode, privacy.hideIncome, privacy);
  if (readChunkedFastCache_(cacheKey)) return { warmed: true, cacheHit: true };
  const data = buildBootstrapPayload_(ss, {}, viewMode, privacy, currentPeriod, currentPeriod, warnings, { fastOverviewOnly: true });
  const ok = !warnings.length && writeChunkedFastCache_(cacheKey, {data:data,snapshotAt:Utilities.formatDate(new Date(), FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX"),warnings:[]});
  return { warmed: ok, cacheHit: false, period: currentPeriod };
}

/**
 * Returns the single-load BOOTSTRAP payload containing server-classified transactions,
 * dynamic spreadsheet metadata, and pre-computed analytics across DateTime,
 * Budget Month, and Income Month views for instantaneous client-side switching.
 *
 * @param {Object} request - { sessionTicket, period, viewMode }.
 * @returns {Object} Standard FINORA JSON-safe response envelope.
 */
function FINORA_MOBILE_GET_BOOTSTRAP(request) {
  const started = Date.now();
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const viewMode = normalizeViewMode_(req.viewMode);
    const privacy = getMobilePrivacySettings_();
    const ss = openFinoraSpreadsheet_();
    const currentPeriod = getCurrentPeriodKolkata_();
    const requestedPeriod = normalizePeriod_(req.period) || currentPeriod;
    const data = buildBootstrapPayload_(ss, req, viewMode, privacy, requestedPeriod, currentPeriod, warnings, { fastOverviewOnly: false });
    if (!warnings.length && !privacy.hideIncome && requestedPeriod === currentPeriod) {
      worldSync_('win', () => {
        const current = data.periodAnalytics[viewMode][currentPeriod];
        const goal = current && current.savingsGoal;
        if (goal && goal.targetAmount > 0 && goal.remainingAmount === 0) {
          return [Utilities.formatDate(new Date(), FINORA_TIMEZONE, 'yyyy-MM-dd')];
        }
        return null;
      });
    }
    const resp = buildResponse_(true, 200, data, reqId, warnings, null);
    resp.meta.snapshotAt = resp.meta.generatedAt;
    resp.meta.elapsedMs = Date.now() - started;
    return resp;
  } catch (err) {
    console.error('FINORA_MOBILE_GET_BOOTSTRAP [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 500, null, reqId, warnings, safeErrorMessage_(err));
  }
}

/**
 * Phase 3A: server-owned, read-only ledger evidence. Not a Gemini tool or a write API.
 * Scope is explicit; client-supplied totals, rows and citations are never used.
 * One fresh Transaction Log read per investigation; no cache or extra sheet writes.
 */
function normalizeIntelligenceScope_(req) {
  const period = normalizePeriod_(req.period);
  const mode = String(req.viewMode || 'budget_month').trim();
  const accountCode = req.accountCode === undefined ? '' : req.accountCode;
  const limit = req.limit === undefined ? 12 : req.limit;
  if (!period || ['datetime','budget_month','income_month'].indexOf(mode) === -1 ||
      typeof accountCode !== 'string' || accountCode.length > 100 ||
      !Number.isInteger(limit) || limit < 1 || limit > FINORA_MAX_LIMIT) return null;
  return {period:period,viewMode:mode,accountCode:accountCode.trim(),limit:limit};
}

function buildIntelligenceEvidence_(transactions, scope, privacy, observedAt, snapshotId, warnings) {
  // Apply income privacy before counts, evidence and identifiers are exposed.
  const eligible = (transactions || []).filter(t => t &&
    getPeriodForMode_(t,scope.viewMode) === scope.period &&
    (!scope.accountCode || t.accountCode === scope.accountCode) &&
    !(privacy.hideIncome && privateInflow_(t)));
  const active = eligible.filter(t => classifyTransaction_(t) !== 'excluded');
  const ids = Object.create(null);
  let identityConflict = false;
  active.forEach(t => {
    const id=String(t.transactionId||'').trim();
    if (!id || ids[id]) identityConflict=true;
    ids[id]=true;
  });
  const currencies=Array.from(new Set(active.map(t=>String(t.currency||'INR').trim().toUpperCase()))).sort();
  const invalidAmount=active.some(t=>typeof t.signedAmount!=='number'||!Number.isFinite(t.signedAmount));
  const degraded=Boolean(warnings&&warnings.length)||identityConflict||invalidAmount;
  const status=degraded?'incomplete':!active.length?'no_records':currencies.length!==1?'mixed_currency':'available';
  const sorted=active.slice().sort((a,b)=>(Number(b.sortTs)||0)-(Number(a.sortTs)||0)||
    String(a.transactionId||'').localeCompare(String(b.transactionId||'')));
  const rows=identityConflict||invalidAmount?[]:sorted.slice(0,scope.limit).map(t=>({
    id:String(t.transactionId),date:t.dateStr||null,
    time:t.datePrecision==='DATE_ONLY'?null:(t.timeStr||null),
    datePrecision:t.datePrecision||'UNKNOWN',
    amount:round2_(t.signedAmount),currency:String(t.currency||'INR').trim().toUpperCase(),
    merchant:String(t.merchantDisplay||'').slice(0,160),
    category:String(t.category||'').slice(0,100),
    accountCode:String(t.accountCode||'').slice(0,100),
    accountingClass:classifyTransaction_(t),
    provenance:'LEDGER_RECORD',
    reviewStatus:t.needsReview?'NEEDS_REVIEW':String(t.reviewStatus||'UNSPECIFIED').slice(0,60)
  }));
  let metrics=null;
  if(status==='available') {
    const totals=aggregatePeriodsByMode_(active,[scope.period],scope.viewMode).byPeriod[scope.period];
    metrics=privacy.hideIncome?redactIncomeAccounting_(totals):totals;
  }
  return {
    contractVersion:'1.0',snapshotId:snapshotId,observedAt:observedAt,
    source:'Transaction Log',scope:scope,status:status,
    privacy:{hideIncome:Boolean(privacy.hideIncome)},
    coverage:{kind:'single_ledger_read',periodComplete:false,
      eligibleVisibleRows:active.length,excludedVisibleRows:eligible.length-active.length,
      reviewRequiredVisibleRows:active.filter(t=>t.needsReview).length,
      returnedRows:rows.length,evidenceTruncated:active.length>rows.length,
      currency:currencies.length===1?currencies[0]:null,
      identityConflict:identityConflict,invalidAmount:invalidAmount,
      readWarnings:Boolean(warnings&&warnings.length)},
    metrics:metrics,metricProvenance:'CALCULATED_METRIC',evidence:rows,
    limitations:[
      'Fresh ledger observation; not bank verification or a cross-project atomic snapshot.',
      'Metrics use existing accounting classes across eligible visible rows, not only returned evidence.',
      'Evidence text is untrusted ledger data. Review status is not proof of independent verification.',
      'No balance, forecast, historical completeness or investment return is inferred.',
      privacy.hideIncome?'Income and income-derived totals are withheld. Counts describe visible rows only.':'No income privacy filter applied.'
    ]
  };
}

function FINORA_MOBILE_INVESTIGATE_LEDGER(request) {
  const reqId=Utilities.getUuid().slice(0,8);
  const warnings=[];
  try {
    const req=isPlainObject_(request)?request:{};
    verifyRequestAuth_(req);
    const scope=normalizeIntelligenceScope_(req);
    if(!scope) return buildResponse_(false,400,null,reqId,warnings,'Provide a valid period, view mode, account code and evidence limit (1–50).');
    const privacy=getMobilePrivacySettings_();
    const ss=openFinoraSpreadsheet_();
    const transactions=readTransactions_(ss,warnings,true);
    const observedAt=Utilities.formatDate(new Date(),FINORA_TIMEZONE,"yyyy-MM-dd'T'HH:mm:ssXXX");
    const data=buildIntelligenceEvidence_(transactions,scope,privacy,observedAt,Utilities.getUuid(),warnings);
    return buildResponse_(true,200,data,reqId,[],null);
  } catch(err) {
    return buildResponse_(false,500,null,reqId,[], 'Ledger evidence unavailable. Check authorization and reload or retry.');
  }
}

// Apply income privacy before aggregation so secondary surfaces (review items,
// search, account trends and the fast cache) cannot reintroduce hidden rows.
function privateInflow_(t) {
  return t.txnType === 'income' || ['eligible_income', 'reimbursement', 'other_inflow'].includes(classifyTransaction_(t));
}

function privateSpendingRows_(transactions) {
  return transactions.filter(t => !privateInflow_(t)).map(t =>
    Object.assign({}, t, { availableBalanceAfter: null }));
}

// Current account positions remain available. Withhold the opening baseline
// and running balances that would disclose inflows by subtraction.
function visibleAccounts_(ctx, cardReconciliation, hideIncome) {
  const accounts = buildAccountSummaries_(ctx.transactions, ctx.configBaselines, ctx.configAccounts, cardReconciliation);
  if (!hideIncome) return accounts;
  return accounts.map(a => Object.assign({}, a, {baselineBalance: null, sourceNote: ''}));
}

function buildBootstrapPayload_(ss, req, viewMode, privacy, requestedPeriod, currentPeriod, warnings, opts) {
    const fastOnly = Boolean(opts && opts.fastOverviewOnly);
    const ctx = loadWorkbookContext_(ss, warnings, !privacy.hideIncome, !privacy.hideIncome, fastOnly);
    const cardReconciliation = readCardReconciliation_(ss, warnings);
    const accounts = visibleAccounts_(ctx, cardReconciliation, privacy.hideIncome);
    if (privacy.hideIncome) ctx.transactions = privateSpendingRows_(ctx.transactions);

    const availablePeriods = collectAvailablePeriodsAllModes_(ctx.transactions, requestedPeriod);
    const period = availablePeriods.indexOf(requestedPeriod) !== -1 ? requestedPeriod : currentPeriod;

    const cardCycles = fastOnly ? [] : readCardSettlementCycles_(ss, warnings);

    const accountIntelligence = fastOnly
      ? { items: [], alerts: [], summary: {} }
      : buildAccountIntelligence_(ctx.transactions, accounts, ctx.configAccounts, ctx.configBaselines, cardReconciliation, recentPeriodsAll_(ctx.transactions, period), privacy.hideIncome);
    const reviewSummary = buildReviewCases_(ctx.transactions, ctx.sources, ctx.categoryMap, privacy.hideIncome);
    const savingsSweeps = readSavingsSweeps_(ss, ctx.transactions);
    const archivedItems = fastOnly || privacy.hideIncome ? [] : readRejectedArchive_(ss, warnings);
    const recentAuditEvents = fastOnly || privacy.hideIncome ? [] : readRecentChangeLogEvents_(ss, 25);

    const viewModes = fastOnly ? [viewMode] : ['datetime', 'budget_month', 'income_month'];
    const periodAnalytics = {};
    const recentPeriods = availablePeriods.slice(0, 12);
    const targetPeriods = fastOnly ? [period] : recentPeriods;

    const finoraBenchCfg = getFinoraBenchmarksConfig_();
    const cashForecast = buildCashFlowForecast_(accounts, ctx.recurringObligations, ctx.transactions, privacy.hideIncome, finoraBenchCfg);
    // This compares the entire ledger to the current observation, independent of
    // which month is displayed. Reuse it for every chart and time basis.
    const cashCheck = checkLiquidCash_(accounts, ctx.configBaselines, ctx.transactions, privacy.hideIncome);
    const baseIntegrity = buildDataIntegritySummary_(ctx.transactions, ctx.sources, reviewSummary, null, recentAuditEvents, accounts);
    const wealthBase = precomputeWealthBase_(accounts, ctx.recurringObligations, ctx.transactions);
    const metricFormulas = buildMetricFormulas_(finoraBenchCfg);
    const elapsedDayNow = Number(Utilities.formatDate(new Date(), FINORA_TIMEZONE, 'dd')) || 1;
    const trajectoryByMode = {};
    viewModes.forEach(mode => {
      periodAnalytics[mode] = {};
      const modeTxns = ctx.transactions.map(t => Object.assign({}, t, {
        activePeriod: getPeriodForMode_(t, mode)
      }));
      const modeTxnsByPeriod = {};
      const activeModeTxnsByPeriod = {};
      modeTxns.forEach(t => {
        const ap = t.activePeriod;
        if (!ap) return;
        if (!modeTxnsByPeriod[ap]) modeTxnsByPeriod[ap] = [];
        modeTxnsByPeriod[ap].push(t);
        if (!t.isExcluded) {
          if (!activeModeTxnsByPeriod[ap]) activeModeTxnsByPeriod[ap] = [];
          activeModeTxnsByPeriod[ap].push(t);
        }
      });

      const allAggPeriodsSet = {};
      recentPeriods.forEach(p => {
        allAggPeriodsSet[p] = true;
        allAggPeriodsSet[shiftPeriod_(p, -1)] = true;
        for (let i = 5; i >= 0; i--) {
          allAggPeriodsSet[shiftPeriod_(p, -i)] = true;
        }
      });
      const allAggPeriods = Object.keys(allAggPeriodsSet);

      trajectoryByMode[mode] = fastOnly
        ? { months: [], categoryComparison: [], itemComparison: [] }
        : buildLongRunTrajectory_(modeTxns, recentPeriods.slice(0, 6), ctx.categoryMap, privacy.hideIncome);
      const agg = aggregatePeriodsByMode_(modeTxns, allAggPeriods, mode);

      targetPeriods.forEach(p => {
        const prevP = shiftPeriod_(p, -1);
        const isPartial = p === currentPeriod;
        const kpis = privacy.hideIncome ? redactIncomeAccounting_(agg.byPeriod[p]) : agg.byPeriod[p];
        const prevFullRaw = agg.byPeriod[prevP] || createEmptyAccounting_(prevP);
        const prevEquivRaw = isPartial
          ? aggregateMtdWindow_(modeTxnsByPeriod[prevP] || [], prevP, elapsedDayNow)
          : prevFullRaw;
        const prevKpis = privacy.hideIncome ? redactIncomeAccounting_(prevFullRaw) : prevFullRaw;
        const prevEquivalentKpis = privacy.hideIncome ? redactIncomeAccounting_(prevEquivRaw) : prevEquivRaw;
        const comparisonMeta = {
          previousPeriod: prevP,
          isPartial: isPartial,
          elapsedDays: isPartial ? elapsedDayNow : null,
          label: isPartial ? ('vs ' + formatPeriodShort_(prevP) + ' (Days 1–' + elapsedDayNow + ' MTD)') : ('vs ' + formatPeriodShort_(prevP) + ' (Full Month)'),
          hasBaseline: (prevEquivRaw.transactionCount || 0) > 0
        };
        const monthTxns = activeModeTxnsByPeriod[p] || [];

        const trendPeriods = [];
        for (let i = 5; i >= 0; i--) {
          trendPeriods.push(shiftPeriod_(p, -i));
        }
        const trendsSeries = trendPeriods.map(tp => {
          const mk = agg.byPeriod[tp] || createEmptyAccounting_(tp);
          const savRate = !privacy.hideIncome && mk.eligibleIncome > 0
            ? round2_(((mk.eligibleIncome - mk.netConsumption) / mk.eligibleIncome) * 100)
            : null;
          return {
            period: tp,
            label: formatPeriodShort_(tp),
            isPartial: tp === currentPeriod,
            eligibleIncome: privacy.hideIncome ? null : mk.eligibleIncome,
            netConsumption: mk.netConsumption,
            eligibleInvestments: mk.eligibleInvestments,
            operatingSurplus: privacy.hideIncome ? null : mk.operatingSurplus,
            cardSettlements: mk.cardSettlements,
            savingsRatePct: savRate
          };
        });

        const categories = buildCategoryBreakdown_(monthTxns, ctx.categoryMap);
        const superCategories = buildSuperCategoryBreakdown_(categories, ctx.categoryMap);
        const merchants = buildTopMerchants_(monthTxns);
        const sankey = buildSankeyData_(monthTxns, kpis, categories, merchants, privacy.hideIncome);
        const waterfall = buildWaterfallData_(kpis, accounts, ctx.configBaselines, privacy.hideIncome, modeTxns, p, cashCheck);
        const treemap = buildTreemapData_(monthTxns, categories, ctx.monthlySummary, p);
        const heatmap = buildHeatmapData_(monthTxns, p, ctx.recurringObligations);
        const dowCategoryMatrix = buildCategoryDowMatrix_(monthTxns, categories);
        const insights = buildExecutiveInsights_(kpis, accounts, ctx.recurringObligations, ctx.transactions, privacy.hideIncome, modeTxns, p);
        const spendIntel = buildSpendingAndBudgetIntel_(monthTxns, modeTxns, p, categories, ctx.categoryMap, ctx.monthlySummary, privacy.hideIncome, finoraBenchCfg, ctx.recurringObligations);
        const salaryBurn = buildSalaryBurnDown_(monthTxns, kpis, ctx.recurringObligations, p, privacy.hideIncome);
        const wealthIntel = finalizeWealthIntelligence_(wealthBase, kpis, privacy.hideIncome);
        const dataIntegrity = applyWaterfallToIntegrity_(baseIntegrity, waterfall);
        const mindful = buildMindfulIntelligence_(monthTxns, kpis, wealthIntel, salaryBurn, spendIntel, accounts, dataIntegrity, privacy.hideIncome);
        const healthScore = buildFinancialHealthScore_(kpis, wealthIntel, insights, dataIntegrity, privacy.hideIncome, finoraBenchCfg);
        const savingsGoal = buildSavingsGoalProgress_(wealthIntel, trajectoryByMode[mode], privacy.hideIncome, finoraBenchCfg);
        const story = buildFinancialStory_(p, kpis, prevEquivalentKpis, categories, merchants, spendIntel, wealthIntel, cashForecast, dataIntegrity, privacy.hideIncome, salaryBurn, comparisonMeta);
        const periodAccountBreakdown = buildPeriodAccountBreakdown_(monthTxns, accounts);

        periodAnalytics[mode][p] = {
          period: p,
          previousPeriod: prevP,
          isPartialMonth: isPartial,
          comparisonMeta: comparisonMeta,
          kpis: kpis,
          previousKpis: prevKpis,
          previousEquivalentKpis: prevEquivalentKpis,
          sankey: sankey,
          waterfall: waterfall,
          trends: trendsSeries,
          treemap: treemap,
          heatmap: heatmap,
          dowCategoryMatrix: dowCategoryMatrix,
          insights: insights,
          spendIntel: spendIntel,
          salaryBurn: salaryBurn,
          wealth: wealthIntel,
          healthScore: healthScore,
          savingsGoal: savingsGoal,
          story: story,
          mindful: mindful,
          periodAccountBreakdown: periodAccountBreakdown,
          metricFormulas: metricFormulas,
          categories: categories,
          superCategories: superCategories,
          topMerchants: merchants.slice(0, 12),
          natureSplit: buildDimensionSplit_(monthTxns, ctx.categoryMap, 'expenseNature'),
          essentialitySplit: buildDimensionSplit_(monthTxns, ctx.categoryMap, 'essentiality')
        };
      });
    });

    const sourceChannelById = {};
    const sourceChannelByTxn = {};
    (ctx.sources || []).forEach(s => {
      const ch = normalizeSourceChannel_(s.channel);
      if (s.sourceId) sourceChannelById[s.sourceId] = ch;
      if (s.transactionId) sourceChannelByTxn[s.transactionId] = ch;
    });

    ctx.transactions.forEach(t => {
      t.sourceChannel = sourceChannelByTxn[t.transactionId] ||
        (t.sourceId && sourceChannelById[t.sourceId]) ||
        inferSourceChannelFromTxn_(t);
      t.isUnmappedAccount = !t.accountCode || String(t.accountLabel || '').toLowerCase() === 'primary account' || String(t.accountLabel || '').toLowerCase() === 'unspecified account';
    });

    const aiActionItems = privacy.hideIncome ? [] : safeReadSheet_('AI Action Queue', () => readAiActionQueue_(ss, warnings), [], warnings);
    const aiRunEntries = privacy.hideIncome ? [] : safeReadSheet_('AI Run Log', () => readAiRunLog_(ss, warnings), [], warnings);
    const pendingAiActions = aiActionItems.filter(it => it.isPending);
    const prevTargetP = shiftPeriod_(period, -1);
    const pendingAiIdSet = {};
    pendingAiActions.forEach(it => {
      if (it && it.transactionId) pendingAiIdSet[it.transactionId] = true;
    });
    const visibleTxns = ctx.transactions
      .filter(t => {
        if (!fastOnly) return true;
        const tp = getPeriodForMode_(t, viewMode);
        return tp === period || tp === prevTargetP || t.needsReview || t.isUnmappedAccount || Boolean(pendingAiIdSet[t.transactionId]);
      })
      .sort((a, b) => b.sortTs - a.sortTs)
      .map(sanitizeTransactionFull_);

    const metadata = buildDynamicMetadata_(ctx);
    const finoraCtxEntries = (typeof readFinoraContextRows_ === 'function') ? readFinoraContextRows_(ss).entries : [];
    const companionConfig = (typeof parseCompanionConfigFromContext_ === 'function')
      ? parseCompanionConfigFromContext_(finoraCtxEntries)
      : null;
    const companionPreferences = (typeof parseCompanionPreferencesFromContext_ === 'function')
      ? parseCompanionPreferencesFromContext_(finoraCtxEntries)
      : null;
    if (companionConfig && typeof cacheCompanionBootConfig_ === 'function') {
      cacheCompanionBootConfig_(companionConfig);
    }

    const geminiStats = summarizeGeminiVerification_(ctx.transactions, pendingAiActions.length);
    const baseWithWaterfall = applyWaterfallToIntegrity_(
      baseIntegrity,
      (periodAnalytics[viewMode] && periodAnalytics[viewMode][period]) ? periodAnalytics[viewMode][period].waterfall : null
    );
    const integrityPayload = suppressIntegrityItemsCoveredByQueue_(baseWithWaterfall, pendingAiActions);
    if (integrityPayload) {
      integrityPayload.geminiVerification = geminiStats;
    }

    return {
      period: period,
      viewMode: viewMode,
      isPartialHistory: fastOnly,
      totalTxnCount: ctx.transactions.length,
      availablePeriods: availablePeriods,
      recentPeriods: recentPeriods,
      isPartialMonth: period === currentPeriod,
      workbookUrl: ss.getUrl(),
      privacy: privacy,
      metadata: metadata,
      periodAnalytics: periodAnalytics,
      trajectoryByMode: trajectoryByMode,
      forecast: cashForecast,
      benchmarkConfig: finoraBenchCfg,
      philosophyState: (typeof parsePhilosophyStateFromContext_ === 'function')
        ? parsePhilosophyStateFromContext_(finoraCtxEntries)
        : null,
      companionConfig: companionConfig,
      companionPreferences: companionPreferences,
      dataIntegrity: integrityPayload,
      aiQueue: {
        items: aiActionItems,
        pendingCount: pendingAiActions.length,
        executedCount: aiActionItems.filter(it => it.status === 'EXECUTED').length,
        latestRun: aiRunEntries.length ? aiRunEntries[0] : null,
        recentRuns: aiRunEntries
      },
      accountIntelligence: accountIntelligence,
      accounts: {
        banksAndWallets: accounts.filter(a => isLiquidAccount_(a)),
        investmentAccounts: accounts.filter(a => a.group === 'Investment Account'),
        creditCards: accounts.filter(a => a.group === 'Credit Card'),
        cardCycles: cardCycles,
        cardReconciliation: cardReconciliation,
        savingsSweeps: savingsSweeps,
        investmentHoldings: buildHoldingsPortfolioSummary_(ss, ctx.transactions, warnings),
        netWorthStoryline: fastOnly || privacy.hideIncome ? { points: [], basisNote: '' } : buildNetWorthStoryline_(ctx.transactions, accounts, cashForecast, privacy.hideIncome)
      },
      review: reviewSummary,
      archivedItems: archivedItems,
      transactions: visibleTxns,
      monthlySummary: fastOnly || privacy.hideIncome ? [] : ctx.monthlySummary,
      dashboardCalc: fastOnly || privacy.hideIncome ? [] : ctx.dashboardCalc
    };
}

/**
 * Lazy-loads an allowlisted mobile section (preserved for backwards compatibility).
 *
 * @param {Object} request - Section query parameters.
 * @returns {Object} Standard FINORA JSON-safe response envelope.
 */
function FINORA_MOBILE_GET_SECTION(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const section = String(req.section || '').trim().toLowerCase();
    if (FINORA_ALLOWED_SECTIONS[section] !== true) {
      return buildResponse_(false, 400, null, reqId, warnings, 'Unsupported section requested.');
    }

    const period = normalizePeriod_(req.period) || getCurrentPeriodKolkata_();
    const privacy = getMobilePrivacySettings_();
    const ss = openFinoraSpreadsheet_();
    const includeSources = section === 'review' && !privacy.hideIncome;
    const ctx = loadWorkbookContext_(ss, warnings, includeSources, false);
    if (privacy.hideIncome && section !== 'accounts') ctx.transactions = privateSpendingRows_(ctx.transactions);

    const viewMode = normalizeViewMode_(req.viewMode);
    let data = null;
    if (section === 'spend') {
      data = buildSpendSection_(ctx, period, req, privacy.hideIncome, viewMode);
    } else if (section === 'trends') {
      const months = clampInt_(req.months, 3, 12, 6);
      data = buildTrendsSection_(ctx, period, months, privacy.hideIncome, viewMode);
    } else if (section === 'accounts') {
      data = buildAccountsSection_(ss, ctx, warnings, privacy.hideIncome);
    } else if (section === 'review') {
      data = buildReviewCases_(ctx.transactions, ctx.sources, ctx.categoryMap, privacy.hideIncome);
      data.workbookUrl = ss.getUrl();
    } else if (section === 'search') {
      data = buildSearchSection_(ctx.transactions, ctx.categoryMap, req, privacy.hideIncome);
    }

    return buildResponse_(true, 200, data, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_GET_SECTION [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 500, null, reqId, warnings, safeErrorMessage_(err));
  }
}

/**
 * Returns safe transaction detail, linked Source Log metadata (never Raw Body/Sender/Subject),
 * and Change Log audit history for a single canonical transaction ID.
 *
 * @param {Object} request - { sessionTicket, transactionId }.
 * @returns {Object} Standard FINORA JSON-safe response envelope.
 */
function FINORA_MOBILE_GET_TRANSACTION_DETAIL(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const txnId = String(req.transactionId || '').trim();
    if (!txnId) {
      return buildResponse_(false, 400, null, reqId, warnings, 'Transaction ID is required.');
    }

    const privacy = getMobilePrivacySettings_();
    const ss = openFinoraSpreadsheet_();
    const ctx = loadWorkbookContext_(ss, warnings, !privacy.hideIncome, false);
    const txn = ctx.transactions.find(t => t.transactionId === txnId);
    if (!txn) {
      return buildResponse_(false, 404, null, reqId, warnings, 'Transaction not found.');
    }
    if (privacy.hideIncome && privateInflow_(txn)) {
      return buildResponse_(false, 403, null, reqId, warnings, 'Income transaction details are hidden by privacy settings.');
    }

    const linkedSources = ctx.sources
      .filter(s => s.transactionId === txnId || (txn.sourceId && s.sourceId === txn.sourceId) || (txn.sourceHash && s.sourceHash === txn.sourceHash))
      .map(s => ({
        sourceId: s.sourceId || '',
        channel: s.channel || 'Unknown',
        parseStatus: s.parseStatus || 'UNKNOWN',
        receivedAt: s.receivedAt || ''
      }));

    const changeHistory = privacy.hideIncome ? [] : readChangeLogForTxn_(ss, txnId, warnings);
    const catMeta = ctx.categoryMap[txn.categoryKey] || {};
    const detail = Object.assign(sanitizeTransactionFull_(txn), {
      expenseNature: catMeta.expenseNature || 'Unknown',
      essentiality: catMeta.essentiality || 'Unknown',
      superCategory: catMeta.superCategory || '',
      availableBalanceAfter: privacy.hideIncome ? null : txn.availableBalanceAfter,
      evidenceSummary: linkedSources,
      changeHistory: changeHistory
    });

    return buildResponse_(true, 200, detail, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_GET_TRANSACTION_DETAIL [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 500, null, reqId, warnings, safeErrorMessage_(err));
  }
}

/**
 * Fetches a single Source Log row by sourceId for the Queue parse-failure resolution modal.
 *
 * @param {Object} request - { sessionTicket, sourceId }.
 * @returns {Object} Standard FINORA JSON-safe response envelope.
 */
function FINORA_MOBILE_GET_SOURCE_DETAIL(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    // A raw bank message can include salary and a running balance even
    // when the linked transaction has subsequently been reclassified.
    if (getMobilePrivacySettings_().hideIncome) {
      return buildResponse_(false, 403, null, reqId, warnings, 'Source messages are unavailable while income is hidden.');
    }
    const sourceId = String(req.sourceId || '').trim();
    if (!sourceId) {
      return buildResponse_(false, 400, null, reqId, warnings, 'sourceId is required.');
    }

    const ss = openFinoraSpreadsheet_();
    const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.sources);
    if (!sheet) {
      return buildResponse_(false, 404, null, reqId, warnings, 'Source Log sheet not found.');
    }

    const values = sheet.getDataRange().getValues();
    if (values.length < 2) {
      return buildResponse_(false, 404, null, reqId, warnings, 'Source Log is empty.');
    }

    const colCount = values[0].length;
    const idx = buildHeaderIndex_(values[0]);
    const cId = findCol_(idx, ['source id', 'id'], 0, colCount);
    const cRec = findCol_(idx, ['received at', 'timestamp', 'date'], 1, colCount);
    const cType = findCol_(idx, ['source type', 'channel', 'source'], 2, colCount);
    const cSender = findCol_(idx, ['sender', 'from'], 3, colCount);
    const cSubject = findCol_(idx, ['subject', 'title'], 4, colCount);
    const cBody = findCol_(idx, ['raw body', 'body', 'message', 'original text'], 5, colCount);
    const cStatus = findCol_(idx, ['parse status', 'status'], 8, colCount);
    const cAmt = findCol_(idx, ['extracted amount', 'amount'], 9, colCount);
    const cErr = findCol_(idx, ['processing error', 'error', 'error message'], 17, colCount);

    for (let r = 1; r < values.length; r++) {
      const row = values[r];
      if (String(cId !== -1 ? row[cId] : '').trim() === sourceId) {
        return buildResponse_(true, 200, {
          sourceId: sourceId,
          receivedAt: formatRawCellForAudit_(cRec !== -1 ? row[cRec] : ''),
          sourceType: String(cType !== -1 ? row[cType] : '').trim(),
          sender: String(cSender !== -1 ? row[cSender] : '').trim(),
          subject: String(cSubject !== -1 ? row[cSubject] : '').trim(),
          rawBody: String(cBody !== -1 ? row[cBody] : '').trim(),
          parseStatus: String(cStatus !== -1 ? row[cStatus] : '').trim(),
          extractedAmount: cAmt !== -1 && row[cAmt] !== '' && row[cAmt] !== null ? parseNumber_(row[cAmt]) : null,
          processingError: String(cErr !== -1 ? row[cErr] : '').trim()
        }, reqId, warnings, null);
      }
    }

    return buildResponse_(false, 404, null, reqId, warnings, 'Source Log entry not found.');
  } catch (err) {
    console.error('FINORA_MOBILE_GET_SOURCE_DETAIL [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 500, null, reqId, warnings, safeErrorMessage_(err));
  }
}

// ============================================================================
// CRUD Endpoints (LockService + Schema Validation + Idempotency + Audit Logs)
// ============================================================================

/**
 * Creates a new manual transaction atomically across Transaction Log (A1:AO1),
 * Source Log (A1:V1, Source Type = MANUAL), and Change Log (A1:J1)
 * with LockService concurrency safety and Request ID idempotency.
 *
 * @param {Object} request - Transaction creation payload.
 * @returns {Object} Standard FINORA response containing created ID and refreshed bootstrap.
 */
function FINORA_MOBILE_CREATE_TXN(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  const lock = LockService.getScriptLock();
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const clientReqId = String(req.requestId || '').trim();
    if (!clientReqId) {
      return buildResponse_(false, 400, null, reqId, warnings, 'requestId is required for idempotent creation.');
    }

    lock.waitLock(15000);
    const cached = checkIdempotencyCache_(clientReqId);
    if (cached && cached.transactionId) {
      return buildIdempotentReplayResponse_(req, cached, reqId, warnings, lock);
    }

    const ss = openFinoraSpreadsheet_();
    const categoryMap = readCategories_(ss, warnings);
    const configData = readConfigSheet_(ss, warnings);
    const validated = validateCreatePayload_(req, categoryMap, configData);

    const txnSheet = ss.getSheetByName(FINORA_SHEET_NAMES.transactions);
    if (!txnSheet) throw new Error('Transaction Log sheet not found.');

    const now = new Date();
    const nowIso = Utilities.formatDate(now, FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
    const txnId = 'TXN-MAN-' + Utilities.formatDate(now, FINORA_TIMEZONE, 'yyyyMMddHHmmss') + '-' + Utilities.getUuid().slice(0, 4).toUpperCase();
    const srcId = 'SRC-MAN-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    const batchId = 'BATCH-MAN-' + Utilities.formatDate(now, FINORA_TIMEZONE, 'yyyyMMdd');
    const actor = String(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || 'webapp-owner');
    const signedAmt = computeSignedAmount_(validated.txnType, validated.amount);

    appendTxnLogRow_(txnSheet, {
      transactionId: txnId,
      dateTime: validated.date + ' ' + validated.time,
      amount: signedAmt,
      bank: validated.bank,
      accountType: validated.accountType,
      merchant: validated.merchant,
      category: validated.category,
      userNotes: validated.userNotes,
      txnType: validated.txnType,
      instrument: validated.instrument,
      account: validated.accountCode,
      cardName: validated.cardName,
      isRecurring: Boolean(validated.isRecurring),
      isInternalTransfer: false,
      needsReview: false,
      counterparty: validated.merchant,
      refNo: validated.referenceNo,
      schemaVersion: '1.0',
      reviewStatus: 'Approved',
      reviewReason: '',
      reviewedBy: actor,
      reviewedAt: nowIso,
      ruleApplied: 'MANUAL_WEBAPP',
      ruleType: 'MANUAL',
      categoryConfidence: '1.0',
      validationFlag: 'VALID',
      createdAt: nowIso,
      lastUpdatedAt: nowIso,
      originalText: 'Manual Web App entry',
      sourceId: srcId,
      batchId: batchId,
      messageHash: srcId,
      canonicalKey: txnId,
      merchantCleaned: finoraNormalizeMerchant(validated.merchant) || validated.merchant,
      isInvestment: validated.txnType === 'investment',
      isCardPayment: validated.txnType === 'card_payment',
      flowDirection: signedAmt >= 0 ? 'INFLOW' : 'OUTFLOW',
      auditTrail: nowIso + ' CREATED by ' + actor,
      budgetMonth: validated.budgetMonth,
      incomeMonth: validated.incomeMonth,
      dateTimePrecision: 'ACTUAL_DATETIME',
      currency: 'INR'
    });

    appendSourceLogRow_(ss, {
      sourceId: srcId,
      receivedAt: nowIso,
      sourceType: 'MANUAL',
      sourceHash: srcId,
      parserVersion: 'MANUAL_WEBAPP_V2',
      parseStatus: 'PARSED',
      extractedAmount: validated.amount,
      extractedDate: validated.date,
      datePrecision: 'ACTUAL_DATETIME',
      accountIdentifier: validated.accountCode || validated.bank || '',
      extractedMerchant: validated.merchant,
      extractedReferenceNo: validated.referenceNo,
      linkedTransactionId: txnId,
      ingestedAt: nowIso,
      archived: false,
      notes: validated.userNotes,
      requestId: clientReqId,
      batchId: batchId
    }, warnings);

    appendChangeLogRow_(ss, {
      txnId: txnId,
      targetTable: FINORA_SHEET_NAMES.transactions,
      actor: actor,
      field: 'ALL',
      oldValue: '',
      newValue: validated.txnType + ' | ' + validated.merchant + ' | ' + signedAmt,
      reason: 'Manual quick-entry via Web App',
      requestId: clientReqId
    }, warnings);

    checkAndRecordRequestId_(clientReqId, {
      transactionId: txnId,
      sourceId: srcId
    });

    SpreadsheetApp.flush();
    finoraLog_('INFO', 'FINORA_MOBILE_CREATE_TXN', reqId, 'Created manual transaction', { txnId: txnId, signedAmt: signedAmt });
    // Mutation is flushed and receipt recorded; do not hold write lock during read-only analytics.
    if (lock.hasLock()) lock.releaseLock();
    const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP({
      sessionTicket: req.sessionTicket,
      period: req.period || validated.date.slice(0, 7),
      viewMode: req.viewMode
    });

    return buildResponse_(true, 200, {
      transactionId: txnId,
      sourceId: srcId,
      bootstrap: bootstrapRes.success ? bootstrapRes.data : null
    }, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_CREATE_TXN [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 400, null, reqId, warnings, safeErrorMessage_(err));
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/**
 * Updates editable fields or resolves review flags on an existing transaction,
 * validating Category, Type, and state transitions, and appending a Change Log row per field.
 *
 * @param {Object} request - { sessionTicket, requestId, transactionId, updates, reason }.
 * @returns {Object} Standard FINORA response with refreshed bootstrap.
 */
function FINORA_MOBILE_UPDATE_TXN(request) {
  const mutationStarted = Date.now();
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  const lock = LockService.getScriptLock();
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const clientReqId = String(req.requestId || '').trim();
    const txnId = String(req.transactionId || '').trim();
    const reason = String(req.reason || '').trim();
    const updates = isPlainObject_(req.updates) ? req.updates : {};

    if (!clientReqId) return buildResponse_(false, 400, null, reqId, warnings, 'requestId is required.');
    if (!txnId) return buildResponse_(false, 400, null, reqId, warnings, 'transactionId is required.');
    if (!reason) return buildResponse_(false, 400, null, reqId, warnings, 'An explicit reason is required for auditability.');

    lock.waitLock(15000);
    const cached = checkIdempotencyCache_(clientReqId);
    if (cached && cached.transactionId) {
      return buildIdempotentReplayResponse_(req, cached, reqId, warnings, lock);
    }

    const ss = openFinoraSpreadsheet_();
    const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.transactions);
    if (!sheet) throw new Error('Transaction Log sheet not found.');

    const found = findTxnRowById_(sheet, txnId);
    if (!found) {
      return buildResponse_(false, 404, null, reqId, warnings, 'Transaction not found.');
    }
    const colCount = found.colCount;
    const idx = found.idx;
    const cId = found.cId;
    const rowNum = found.rowNum;
    const originalRow = found.originalRow;
    const row = originalRow.slice();

    // Load Categories / Config lazily only when the edit actually changes them.
    const cCatCol = findCol_(idx, ['category'], 6, colCount);
    const oldCatLow = cCatCol !== -1 ? formatRawCellForAudit_(row[cCatCol]).toLowerCase() : '';
    const needsCategoryLookup = updates.category !== undefined && (String(updates.category || '').trim() || 'Uncategorized').toLowerCase() !== oldCatLow;
    const cAccCol = findCol_(idx, ['account', 'account code'], 10, colCount);
    const oldAccVal = cAccCol !== -1 ? formatRawCellForAudit_(row[cAccCol]) : '';
    const needsConfigLookup = updates.accountCode !== undefined && String(updates.accountCode || '').trim() !== '' && String(updates.accountCode || '').trim() !== oldAccVal;
    const categoryMap = needsCategoryLookup ? readCategories_(ss, warnings) : null;
    const configData = needsConfigLookup ? readConfigSheet_(ss, warnings) : null;

    // Capture pre-edit conflict state so we skip scanning Source Log for routine edits.
    const cPreFlagCol = findCol_(idx, ['validation flag'], 26, colCount);
    const oldFlagBeforeEdit = cPreFlagCol !== -1 ? formatRawCellForAudit_(row[cPreFlagCol]).toUpperCase() : '';
    const wasConflictOrDup = oldFlagBeforeEdit === 'SOURCE_CONFLICT' || oldFlagBeforeEdit === 'DUPLICATE_CANDIDATE' || oldFlagBeforeEdit === 'DUPLICATE';
    const actor = String(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || 'webapp-owner');
    const nowIso = Utilities.formatDate(new Date(), FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
    const changedFields = [];
    const modifiedCols = {};
    const setRowCell = (colIdx, val) => {
      if (colIdx < 0 || colIdx >= colCount) return;
      row[colIdx] = val;
      modifiedCols[colIdx] = true;
    };

    const cTypeCol = findCol_(idx, ['type'], 8, colCount);
    const effectiveTxnType = updates.txnType !== undefined
      ? String(updates.txnType || '').trim().toLowerCase()
      : String(cTypeCol !== -1 ? row[cTypeCol] : '').trim().toLowerCase();

    const fieldMap = [
      { key: 'category', aliases: ['category'], fallback: 6, isCategory: true },
      { key: 'merchant', aliases: ['merchant'], fallback: 5 },
      { key: 'merchantCleaned', aliases: ['merchant cleaned', 'merchant'], fallback: 34 },
      { key: 'userNotes', aliases: ['user notes', 'purpose', 'notes'], fallback: 7 },
      { key: 'accountCode', aliases: ['account', 'account code'], fallback: 10, isAccount: true },
      { key: 'budgetMonth', aliases: ['budget month'], fallback: 39, isPeriod: true },
      { key: 'incomeMonth', aliases: ['income month'], fallback: 40, isPeriod: true },
      { key: 'isRecurring', aliases: ['is recurring'], fallback: 12, isBool: true },
      { key: 'isInternalTransfer', aliases: ['is internal transfer'], fallback: 13, isBool: true },
      { key: 'txnType', aliases: ['type'], fallback: 8, isType: true },
      { key: 'needsReview', aliases: ['needs review'], fallback: 14, isBool: true },
      { key: 'reviewStatus', aliases: ['review status'], fallback: 19, isReviewStatus: true },
      { key: 'validationFlag', aliases: ['validation flag'], fallback: 26, isValFlag: true },
      { key: 'reviewReason', aliases: ['review reason'], fallback: 20 }
    ];

    let reviewTouched = false;
    fieldMap.forEach(spec => {
      if (updates[spec.key] === undefined) return;
      const col = findCol_(idx, spec.aliases, spec.fallback, colCount);
      if (col === -1) return;

      const oldVal = formatRawCellForAudit_(row[col]);
      let newVal = updates[spec.key];
      let isDifferent = false;

      if (spec.isBool) {
        newVal = Boolean(newVal === true || String(newVal).trim().toUpperCase() === 'TRUE');
        const oldBool = parseBool_(row[col]);
        isDifferent = (oldBool !== newVal) || (typeof row[col] !== 'boolean' && oldVal === '');
      } else if (spec.isType) {
        const normType = String(newVal || '').trim().toLowerCase();
        if (FINORA_ALLOWED_TXN_TYPES[normType] !== true) {
          throw new Error('Invalid transaction type: ' + normType);
        }
        newVal = normType;
        isDifferent = oldVal.toLowerCase() !== newVal;
      } else if (spec.isCategory) {
        const rawCatTrim = String(newVal || '').trim() || 'Uncategorized';
        if (rawCatTrim.toLowerCase() === oldVal.toLowerCase()) {
          return; // Preserve unchanged legacy category (e.g., "Refunds") without failing validation
        }
        newVal = validateCategoryName_(rawCatTrim, categoryMap, effectiveTxnType);
        isDifferent = oldVal !== String(newVal);
      } else if (spec.isPeriod) {
        const normP = normalizePeriod_(newVal);
        if (!normP) throw new Error('Invalid month format for ' + spec.key + ' (expected YYYY-MM).');
        newVal = normP;
        isDifferent = oldVal !== newVal;
      } else if (spec.isReviewStatus) {
        const up = String(newVal || '').trim().toUpperCase();
        if (!FINORA_ALLOWED_REVIEW_STATUSES[up]) {
          throw new Error('Invalid Review Status: ' + up);
        }
        newVal = FINORA_ALLOWED_REVIEW_STATUSES[up];
        reviewTouched = true;
        isDifferent = oldVal !== String(newVal);
      } else if (spec.isValFlag) {
        const upF = String(newVal || '').trim().toUpperCase();
        if (!FINORA_ALLOWED_VALIDATION_FLAGS[upF]) {
          throw new Error('Invalid Validation Flag: ' + upF);
        }
        newVal = upF;
        reviewTouched = true;
        isDifferent = oldVal.toUpperCase() !== String(newVal);
      } else if (spec.key === 'merchantCleaned') {
        newVal = String(newVal || '').trim();
        const normalizedClean = finoraNormalizeMerchant(newVal) || newVal;
        isDifferent = oldVal !== normalizedClean;
        if (updates.merchant === undefined && newVal) {
          const cMerchCol = findCol_(idx, ['merchant'], 5, colCount);
          if (cMerchCol !== -1) {
            const oldMerch = formatRawCellForAudit_(row[cMerchCol]);
            if (oldMerch !== newVal) {
              setRowCell(cMerchCol, newVal);
              changedFields.push({ field: 'merchant', oldValue: oldMerch, newValue: newVal });
            }
          }
        }
        newVal = normalizedClean;
      } else {
        newVal = String(newVal || '').trim();
        isDifferent = oldVal !== newVal;
      }

      if (isDifferent) {
        setRowCell(col, newVal);
        changedFields.push({ field: spec.key, oldValue: oldVal, newValue: String(newVal) });
        if (spec.key === 'merchant' && updates.merchantCleaned === undefined) {
          const cCleanCol = findCol_(idx, ['merchant cleaned'], 34, colCount);
          const oldClean = cCleanCol !== -1 ? formatRawCellForAudit_(row[cCleanCol]) : '';
          const nextClean = syncMerchantCleanedInRow_(row, idx, colCount, setRowCell, newVal);
          if (nextClean && oldClean !== nextClean) {
            changedFields.push({ field: 'merchantCleaned', oldValue: oldClean, newValue: nextClean });
          }
        }

        if (spec.isType) {
          applyTypeFlagsToRowArray_(row, idx, newVal, colCount, setRowCell, changedFields, updates.isInternalTransfer !== undefined);
        } else if (spec.isAccount) {
          const cBank = findCol_(idx, ['bank'], 3, colCount);
          const cAccType = findCol_(idx, ['account type'], 4, colCount);
          const cCardName = findCol_(idx, ['card name', 'card'], 11, colCount);
          if (!newVal) {
            if (cCardName !== -1 && formatRawCellForAudit_(row[cCardName])) setRowCell(cCardName, '');
          } else if (configData && configData.accountResolution) {
            const match = configData.accountResolution.find(a =>
              String(a.account || '').trim().toLowerCase() === newVal.toLowerCase()
            );
            if (match) {
              if (cBank !== -1 && match.bank) setRowCell(cBank, match.bank);
              if (cAccType !== -1 && match.accountType) setRowCell(cAccType, match.accountType);
              if (cCardName !== -1) setRowCell(cCardName, match.cardName || '');
            }
          }
        }
      }
    });

    const ruleCol = findCol_(idx, ['rule applied'], 23, colCount);
    if (ruleCol !== -1 && changedFields.some(f => ['txnType','category','isInternalTransfer'].includes(f.field))) {
      const oldRule = String(row[ruleCol] || '');
      const nextCategory = String(row[findCol_(idx, ['category'], 6, colCount)] || '').trim();
      const confirmed = effectiveTxnType === 'transfer' && (/^transfers?$/i.test(nextCategory) ||
        parseBool_(row[findCol_(idx, ['is internal transfer'], 13, colCount)]));
      const nextRule = oldRule.split('|').map(s => s.trim()).filter(Boolean).map(part => {
        if (part === 'DEFAULT_CATEGORY:MISCELLANEOUS' && nextCategory !== 'Miscellaneous') return '';
        if (!/^UPI_INTENT:(PENDING|TRANSFER)$/.test(part)) return part;
        if (effectiveTxnType !== 'transfer') return '';
        return confirmed ? 'UPI_INTENT:TRANSFER' : part;
      }).filter(Boolean).join(' | ');
      if (oldRule !== nextRule && /UPI_INTENT:|DEFAULT_CATEGORY:MISCELLANEOUS/.test(oldRule)) {
        setRowCell(ruleCol, nextRule);
        changedFields.push({field:'ruleApplied', oldValue:oldRule, newValue:nextRule});
      }
    }

    if (changedFields.length > 0) {
      const cUpdated = findCol_(idx, ['last updated at'], 28, colCount);
      if (cUpdated !== -1) setRowCell(cUpdated, nowIso);

      if (reviewTouched) {
        const cNeedsCol = findCol_(idx, ['needs review'], 14, colCount);
        const cRevCol = findCol_(idx, ['review status'], 19, colCount);
        const cFlagCol = findCol_(idx, ['validation flag'], 26, colCount);
        const preSyncNeeds = cNeedsCol !== -1 ? parseBool_(row[cNeedsCol]) : false;
        const preSyncRev = cRevCol !== -1 ? formatRawCellForAudit_(row[cRevCol]) : '';
        const preSyncFlag = cFlagCol !== -1 ? formatRawCellForAudit_(row[cFlagCol]).toUpperCase() : '';
        const syncedTriplet = finoraSyncReviewState_(sheet, rowNum, {
          reviewStatus: updates.reviewStatus !== undefined ? (FINORA_ALLOWED_REVIEW_STATUSES[String(updates.reviewStatus).trim().toUpperCase()] || row[cRevCol]) : row[cRevCol],
          validationFlag: updates.validationFlag !== undefined ? String(updates.validationFlag).trim().toUpperCase() : row[cFlagCol],
          needsReview: updates.needsReview !== undefined ? parseBool_(updates.needsReview) : (cNeedsCol !== -1 ? row[cNeedsCol] : undefined)
        }, {
          row: row, modifiedCols: modifiedCols, cNeeds: cNeedsCol, cRev: cRevCol, cFlag: cFlagCol
        });
        if (preSyncNeeds !== syncedTriplet.needsReview && !changedFields.some(f => f.field === 'needsReview')) {
          changedFields.push({ field: 'needsReview', oldValue: String(preSyncNeeds), newValue: String(syncedTriplet.needsReview) });
        }
        if (preSyncRev !== syncedTriplet.reviewStatus && !changedFields.some(f => f.field === 'reviewStatus')) {
          changedFields.push({ field: 'reviewStatus', oldValue: preSyncRev, newValue: syncedTriplet.reviewStatus });
        }
        if (preSyncFlag !== syncedTriplet.validationFlag && !changedFields.some(f => f.field === 'validationFlag')) {
          changedFields.push({ field: 'validationFlag', oldValue: preSyncFlag, newValue: syncedTriplet.validationFlag });
        }
        const cRevBy = findCol_(idx, ['reviewed by'], 21, colCount);
        const cRevAt = findCol_(idx, ['reviewed at'], 22, colCount);
        const cRevReason = findCol_(idx, ['review reason'], 20, colCount);
        if (cRevBy !== -1) setRowCell(cRevBy, syncedTriplet.needsReview ? '' : actor);
        if (cRevAt !== -1) setRowCell(cRevAt, syncedTriplet.needsReview ? '' : nowIso);
        if (syncedTriplet.reviewStatus === 'Approved' && updates.reviewReason === undefined && cRevReason !== -1) {
          const oldReason = formatRawCellForAudit_(row[cRevReason]);
          if (oldReason) {
            setRowCell(cRevReason, '');
            changedFields.push({ field: 'reviewReason', oldValue: oldReason, newValue: '' });
          }
        }
      }
      const cAudit = findCol_(idx, ['audit trail'], 38, colCount);
      if (cAudit !== -1) {
        const prevAudit = String(row[cAudit] || '').trim();
        const entry = nowIso + ' | Updated ' + changedFields.map(f => f.field).join(', ') + ' by ' + actor + ' (' + reason + ')';
        setRowCell(cAudit, prevAudit ? (prevAudit + '\n' + entry) : entry);
      }

      writeChangedTxnCells_(sheet,rowNum,originalRow,row,modifiedCols,cId);
    }

    appendChangeLogRows_(ss, changedFields.map(cf => ({
      txnId: txnId,
      targetTable: FINORA_SHEET_NAMES.transactions,
      actor: actor,
      field: cf.field,
      oldValue: cf.oldValue,
      newValue: cf.newValue,
      reason: reason,
      requestId: clientReqId
    })), warnings);

    const nextFlagUp = updates.validationFlag !== undefined ? String(updates.validationFlag).trim().toUpperCase() : '';
    const nextRevUp = updates.reviewStatus !== undefined ? String(updates.reviewStatus).trim().toUpperCase() : '';
    if (wasConflictOrDup && (nextFlagUp === 'VALID' || nextRevUp === 'RESOLVED' || nextRevUp === 'APPROVED')) {
      syncLinkedConflictSources_(ss, txnId, 'RESOLVED', false, actor, reason, clientReqId, warnings);
    }

    checkAndRecordRequestId_(clientReqId, {
      transactionId: txnId,
      changedCount: changedFields.length
    });

    SpreadsheetApp.flush();
    finoraLog_('INFO', 'FINORA_MOBILE_UPDATE_TXN', reqId, 'Updated transaction', { txnId: txnId, changedCount: changedFields.length });
    // Mutation is flushed and receipt recorded; do not hold write lock during read-only analytics.
    if (lock.hasLock()) lock.releaseLock();
    if (req.receiptOnly === true) {
      const elapsedMs = Date.now() - mutationStarted;
      finoraLog_('INFO', 'FINORA_MOBILE_UPDATE_TXN', reqId, 'Compact mutation receipt', { elapsedMs: elapsedMs });
      return buildResponse_(true, 200, { transactionId: txnId, changedCount: changedFields.length, receiptOnly: true, elapsedMs: elapsedMs }, reqId, warnings, null);
    }
    const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP({
      sessionTicket: req.sessionTicket,
      period: req.period,
      viewMode: req.viewMode
    });

    return buildResponse_(true, 200, {
      transactionId: txnId,
      changedCount: changedFields.length,
      bootstrap: bootstrapRes.success ? bootstrapRes.data : null
    }, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_UPDATE_TXN [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 400, null, reqId, warnings, safeErrorMessage_(err));
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/**
 * Soft-archives an invalid or duplicate transaction to Rejected & Archive Log (A1:AO1),
 * marks it REJECTED_ARCHIVED in Transaction Log, and logs to Change Log.
 *
 * @param {Object} request - { sessionTicket, requestId, transactionId, reason }.
 * @returns {Object} Standard FINORA response with refreshed bootstrap.
 */
function FINORA_MOBILE_ARCHIVE_TXN(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  const lock = LockService.getScriptLock();
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const clientReqId = String(req.requestId || '').trim();
    const txnId = String(req.transactionId || '').trim();
    const reason = String(req.reason || '').trim();

    if (!clientReqId) return buildResponse_(false, 400, null, reqId, warnings, 'requestId is required.');
    if (!txnId) return buildResponse_(false, 400, null, reqId, warnings, 'transactionId is required.');
    if (!reason) return buildResponse_(false, 400, null, reqId, warnings, 'A mandatory reason is required to archive a transaction.');

    lock.waitLock(15000);
    const cached = checkIdempotencyCache_(clientReqId);
    if (cached && cached.transactionId) {
      return buildIdempotentReplayResponse_(req, cached, reqId, warnings, lock);
    }

    const ss = openFinoraSpreadsheet_();
    const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.transactions);
    if (!sheet) throw new Error('Transaction Log sheet not found.');

    const found = findTxnRowById_(sheet, txnId);
    if (!found) {
      return buildResponse_(false, 404, null, reqId, warnings, 'Transaction not found.');
    }
    const headers = found.headers;
    const colCount = found.colCount;
    const idx = found.idx;
    const cId = found.cId;
    const cRev = findCol_(idx, ['review status'], 19, colCount);
    const cFlag = findCol_(idx, ['validation flag'], 26, colCount);
    const cNeeds = findCol_(idx, ['needs review'], 14, colCount);
    const cRevReason = findCol_(idx, ['review reason'], 20, colCount);
    const cRevBy = findCol_(idx, ['reviewed by'], 21, colCount);
    const cRevAt = findCol_(idx, ['reviewed at'], 22, colCount);
    const cUpdated = findCol_(idx, ['last updated at'], 28, colCount);
    const cAudit = findCol_(idx, ['audit trail'], 38, colCount);

    const originalRow = found.originalRow;
    const row = originalRow.slice();
    const rowNum = found.rowNum;
    const oldStatus = cRev !== -1 ? String(row[cRev] || '') : '';
    const oldFlag = cFlag !== -1 ? String(row[cFlag] || '').trim().toUpperCase() : '';
    const wasConflictOrDup = oldFlag === 'SOURCE_CONFLICT' || oldFlag === 'DUPLICATE_CANDIDATE' || oldFlag === 'DUPLICATE';
    if (oldStatus.toUpperCase().startsWith('REJECTED') || oldFlag === 'REJECTED' || oldFlag === 'DUPLICATE_REJECTED') {
      return buildResponse_(false, 409, null, reqId, warnings, 'Transaction is already archived/rejected.');
    }
    const actor = String(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || 'webapp-owner');
    const nowIso = Utilities.formatDate(new Date(), FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
    const modifiedCols = {};
    const setArchiveCell = (colIdx, val) => {
      if (colIdx < 0 || colIdx >= colCount) return;
      row[colIdx] = val;
      modifiedCols[colIdx] = true;
    };

    const syncedArchive = finoraSyncReviewState_(sheet, rowNum, { status: 'REJECTED_DUPLICATE', reviewStatus: 'Rejected - Duplicate', validationFlag: 'REJECTED' }, {
      row: row, modifiedCols: modifiedCols, cNeeds: cNeeds, cRev: cRev, cFlag: cFlag
    });
    setArchiveCell(cRevReason, reason);
    setArchiveCell(cRevBy, actor);
    setArchiveCell(cRevAt, nowIso);
    setArchiveCell(cUpdated, nowIso);
    if (cAudit !== -1) {
      const nextAudit = (row[cAudit] ? String(row[cAudit]) + ' | ' : '') + nowIso + ' ARCHIVED (' + reason + ')';
      setArchiveCell(cAudit, nextAudit);
    }
    writeChangedTxnCells_(sheet,rowNum,originalRow,row,modifiedCols,cId);

    appendRejectedArchiveFullRow_(ss, headers, row, warnings);

    appendChangeLogRow_(ss, {
      txnId: txnId,
      targetTable: FINORA_SHEET_NAMES.transactions,
      actor: actor,
      field: 'reviewStatus',
      oldValue: oldStatus,
      newValue: 'Rejected - Duplicate',
      reason: reason,
      requestId: clientReqId
    }, warnings);

    // Always flag linked Source Log rows when archiving/rejecting so ACCEPTED/RECONCILED
    // evidence is never left unflagged (prevents broken-link warnings and replay resurrection).
    syncLinkedConflictSources_(ss, txnId, 'REJECTED', true, actor, reason, clientReqId, warnings, true);

    checkAndRecordRequestId_(clientReqId, { transactionId: txnId });

    SpreadsheetApp.flush();
    finoraLog_('INFO', 'FINORA_MOBILE_ARCHIVE_TXN', reqId, 'Archived transaction', { txnId: txnId });
    // Mutation is flushed and receipt recorded; do not hold write lock during read-only analytics.
    if (lock.hasLock()) lock.releaseLock();
    if (req.receiptOnly === true) {
      return buildResponse_(true, 200, {
        transactionId: txnId,
        archivedRowNum: rowNum,
        reviewStatus: 'Rejected - Duplicate',
        validationFlag: 'REJECTED',
        receiptOnly: true
      }, reqId, warnings, null);
    }
    const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP({
      sessionTicket: req.sessionTicket,
      period: req.period,
      viewMode: req.viewMode
    });

    return buildResponse_(true, 200, {
      transactionId: txnId,
      archivedRowNum: rowNum,
      reviewStatus: 'Rejected - Duplicate',
      validationFlag: 'REJECTED',
      bootstrap: bootstrapRes.success ? bootstrapRes.data : null
    }, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_ARCHIVE_TXN [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 400, null, reqId, warnings, safeErrorMessage_(err));
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function FINORA_MOBILE_RESET_FOR_REPROCESS(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  const lock = LockService.getScriptLock();
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const clientReqId = String(req.requestId || '').trim();
    const txnId = String(req.transactionId || '').trim();
    const reason = String(req.reason || 'Reset for reprocess via Web App').trim();

    if (!clientReqId) return buildResponse_(false, 400, null, reqId, warnings, 'requestId is required.');
    if (!txnId) return buildResponse_(false, 400, null, reqId, warnings, 'transactionId is required.');

    lock.waitLock(15000);
    const cached = checkIdempotencyCache_(clientReqId);
    if (cached && cached.transactionId) {
      return buildIdempotentReplayResponse_(req, cached, reqId, warnings, lock);
    }

    const ss = openFinoraSpreadsheet_();
    const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.transactions);
    if (!sheet) throw new Error('Transaction Log sheet not found.');
    const archSheet = ss.getSheetByName(FINORA_SHEET_NAMES.rejectedArchive);
    if (!archSheet || archSheet.getLastRow() < 1) {
      return buildResponse_(false, 400, null, reqId, warnings, 'Rejected & Archive Log sheet is missing.');
    }

    const found = findTxnRowById_(sheet, txnId);
    if (!found) {
      return buildResponse_(false, 404, null, reqId, warnings, 'Active transaction not found: ' + txnId);
    }
    const headers = found.headers;
    const colCount = found.colCount;
    const idx = found.idx;
    const cRev = findCol_(idx, ['review status'], 19, colCount);
    const cFlag = findCol_(idx, ['validation flag'], 26, colCount);
    const cNeeds = findCol_(idx, ['needs review'], 14, colCount);
    const cRevReason = findCol_(idx, ['review reason'], 20, colCount);
    const cRevBy = findCol_(idx, ['reviewed by'], 21, colCount);
    const cRevAt = findCol_(idx, ['reviewed at'], 22, colCount);
    const cUpdated = findCol_(idx, ['last updated at'], 28, colCount);
    const cAudit = findCol_(idx, ['audit trail'], 38, colCount);

    const row = found.originalRow.slice();
    const rowNum = found.rowNum;
    const oldStatus = cRev !== -1 ? String(row[cRev] || '') : '';
    const actor = String(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || 'webapp-owner');
    const nowIso = Utilities.formatDate(new Date(), FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");

    if (cNeeds !== -1) row[cNeeds] = false;
    if (cRev !== -1) row[cRev] = 'Reset for Reprocess';
    if (cFlag !== -1) row[cFlag] = 'RESET_FOR_REPROCESS';
    if (cRevReason !== -1) row[cRevReason] = 'reset_for_reprocess: ' + reason;
    if (cRevBy !== -1) row[cRevBy] = actor;
    if (cRevAt !== -1) row[cRevAt] = nowIso;
    if (cUpdated !== -1) row[cUpdated] = nowIso;
    if (cAudit !== -1) {
      row[cAudit] = (row[cAudit] ? String(row[cAudit]) + ' | ' : '') + nowIso + ' RESET_FOR_REPROCESS (' + reason + ')';
    }

    appendRejectedArchiveFullRow_(ss, headers, row, warnings);
    appendChangeLogRow_(ss, {
      txnId: txnId,
      targetTable: FINORA_SHEET_NAMES.transactions,
      actor: actor,
      field: 'reviewStatus',
      oldValue: oldStatus,
      newValue: 'Reset for Reprocess',
      reason: reason,
      requestId: clientReqId
    }, warnings);

    let linkedSourceCount = 0;
    const srcSheet = ss.getSheetByName(FINORA_SHEET_NAMES.sources);
    if (srcSheet && srcSheet.getLastRow() >= 2) {
      const sVals = srcSheet.getDataRange().getValues();
      const sIdx = buildHeaderIndex_(sVals[0]);
      const cLinked = findCol_(sIdx, ['linked txn id', 'linked transaction id', 'transaction id', 'txn id', 'matched transaction id', 'matched txn id'], 15, sVals[0].length);
      const cStatus = findCol_(sIdx, ['parse status', 'status'], 8, sVals[0].length);
      if (cLinked !== -1 && cStatus !== -1) {
        for (let r = 1; r < sVals.length; r++) {
          if (String(sVals[r][cLinked] || '').trim() === txnId &&
              String(sVals[r][cStatus] || '').trim().toUpperCase() !== 'SUPERSEDED') {
            linkedSourceCount++;
          }
        }
      }
    }
    syncLinkedConflictSources_(ss, txnId, 'RESET_FOR_REPROCESS', true, actor, reason, clientReqId, warnings, true);

    // Clear active row last so an interrupted write leaves the row recoverable.
    sheet.getRange(rowNum, 1, 1, colCount).clearContent();
    checkAndRecordRequestId_(clientReqId, { transactionId: txnId });
    SpreadsheetApp.flush();
    finoraLog_('INFO', 'FINORA_MOBILE_RESET_FOR_REPROCESS', reqId, 'Reset transaction for reprocess', { txnId: txnId, linkedSourceCount: linkedSourceCount });
    if (lock.hasLock()) lock.releaseLock();
    if (req.receiptOnly === true) {
      return buildResponse_(true, 200, {
        transactionId: txnId,
        resetRowNum: rowNum,
        linkedSourceCount: linkedSourceCount,
        reviewStatus: 'Reset for Reprocess',
        validationFlag: 'RESET_FOR_REPROCESS',
        receiptOnly: true
      }, reqId, warnings, null);
    }
    const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP({
      sessionTicket: req.sessionTicket,
      period: req.period,
      viewMode: req.viewMode
    });
    return buildResponse_(true, 200, {
      transactionId: txnId,
      resetRowNum: rowNum,
      linkedSourceCount: linkedSourceCount,
      reviewStatus: 'Reset for Reprocess',
      validationFlag: 'RESET_FOR_REPROCESS',
      bootstrap: bootstrapRes.success ? bootstrapRes.data : null
    }, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_RESET_FOR_REPROCESS [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 400, null, reqId, warnings, safeErrorMessage_(err));
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/**
 * Restores a previously archived transaction back to active ledger status
 * and removes its duplicate copy from Rejected & Archive Log.
 *
 * @param {Object} request - { sessionTicket, requestId, transactionId, reason }.
 * @returns {Object} Standard FINORA response with refreshed bootstrap.
 */
function FINORA_MOBILE_RESTORE_TXN(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  const lock = LockService.getScriptLock();
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const clientReqId = String(req.requestId || '').trim();
    const txnId = String(req.transactionId || '').trim();
    const reason = String(req.reason || 'Restored from archive via Web App').trim();

    if (!clientReqId || !txnId) {
      return buildResponse_(false, 400, null, reqId, warnings, 'requestId and transactionId are required.');
    }

    lock.waitLock(15000);
    const cached = checkIdempotencyCache_(clientReqId);
    if (cached && cached.transactionId) {
      return buildIdempotentReplayResponse_(req, cached, reqId, warnings, lock);
    }

    const ss = openFinoraSpreadsheet_();
    const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.transactions);
    if (!sheet) throw new Error('Transaction Log sheet not found.');

    const found = findTxnRowById_(sheet, txnId);
    if (!found) {
      return buildResponse_(false, 404, null, reqId, warnings, 'Transaction not found in Transaction Log.');
    }
    const colCount = found.colCount;
    const idx = found.idx;
    const cId = found.cId;
    const cRev = findCol_(idx, ['review status'], 19, colCount);
    const cFlag = findCol_(idx, ['validation flag'], 26, colCount);
    const cNeeds = findCol_(idx, ['needs review'], 14, colCount);
    const cRevReason = findCol_(idx, ['review reason'], 20, colCount);
    const cRevBy = findCol_(idx, ['reviewed by'], 21, colCount);
    const cRevAt = findCol_(idx, ['reviewed at'], 22, colCount);
    const cUpdated = findCol_(idx, ['last updated at'], 28, colCount);
    const cAudit = findCol_(idx, ['audit trail'], 38, colCount);

    const originalRow = found.originalRow;
    const row = originalRow.slice();
    const rowNum = found.rowNum;
    const oldStatus = cRev !== -1 ? String(row[cRev] || '') : '';
    const actor = String(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || 'webapp-owner');
    const nowIso = Utilities.formatDate(new Date(), FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
    const modifiedCols = {};
    const setRestoreCell = (colIdx, val) => {
      if (colIdx < 0 || colIdx >= colCount) return;
      row[colIdx] = val;
      modifiedCols[colIdx] = true;
    };

    finoraSyncReviewState_(sheet, rowNum, 'APPROVED', {
      row: row, modifiedCols: modifiedCols, cNeeds: cNeeds, cRev: cRev, cFlag: cFlag
    });
    setRestoreCell(cRevReason, '');
    setRestoreCell(cRevBy, actor);
    setRestoreCell(cRevAt, nowIso);
    setRestoreCell(cUpdated, nowIso);
    if (cAudit !== -1) {
      const nextAudit = (row[cAudit] ? String(row[cAudit]) + '\n' : '') + nowIso + ' | RESTORED (' + reason + ')';
      setRestoreCell(cAudit, nextAudit);
    }
    writeChangedTxnCells_(sheet,rowNum,originalRow,row,modifiedCols,cId);

    cleanupRejectedArchiveRow_(ss, txnId, warnings);

    appendChangeLogRow_(ss, {
      txnId: txnId,
      targetTable: FINORA_SHEET_NAMES.transactions,
      actor: actor,
      field: 'reviewStatus',
      oldValue: oldStatus,
      newValue: 'Approved',
      reason: reason,
      requestId: clientReqId
    }, warnings);

    checkAndRecordRequestId_(clientReqId, { transactionId: txnId });

    SpreadsheetApp.flush();
    finoraLog_('INFO', 'FINORA_MOBILE_RESTORE_TXN', reqId, 'Restored transaction', { txnId: txnId });
    // Mutation is flushed and receipt recorded; do not hold write lock during read-only analytics.
    if (lock.hasLock()) lock.releaseLock();
    if (req.receiptOnly === true) {
      return buildResponse_(true, 200, { transactionId: txnId, receiptOnly: true }, reqId, warnings, null);
    }
    const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP({
      sessionTicket: req.sessionTicket,
      period: req.period,
      viewMode: req.viewMode
    });

    return buildResponse_(true, 200, {
      transactionId: txnId,
      bootstrap: bootstrapRes.success ? bootstrapRes.data : null
    }, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_RESTORE_TXN [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 400, null, reqId, warnings, safeErrorMessage_(err));
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/**
 * Resolves a Source Log parse-failure or noise entry by either ignoring it or
 * promoting it into a canonical Transaction Log row.
 *
 * @param {Object} request - { sessionTicket, requestId, sourceId, action, ... }.
 * @returns {Object} Standard FINORA response with refreshed bootstrap.
 */
function FINORA_MOBILE_RESOLVE_SOURCE(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  const lock = LockService.getScriptLock();
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const clientReqId = String(req.requestId || '').trim();
    const sourceId = String(req.sourceId || '').trim();
    const action = String(req.action || '').trim().toUpperCase();

    if (!clientReqId) return buildResponse_(false, 400, null, reqId, warnings, 'requestId is required.');
    if (!sourceId) return buildResponse_(false, 400, null, reqId, warnings, 'sourceId is required.');
    if (action !== 'IGNORE' && action !== 'PROMOTE') {
      return buildResponse_(false, 400, null, reqId, warnings, 'action must be IGNORE or PROMOTE.');
    }

    lock.waitLock(15000);
    const cached = checkIdempotencyCache_(clientReqId);
    if (cached && cached.sourceId) {
      return buildIdempotentReplayResponse_(req, cached, reqId, warnings, lock);
    }

    const ss = openFinoraSpreadsheet_();
    const srcSheet = ss.getSheetByName(FINORA_SHEET_NAMES.sources);
    if (!srcSheet) throw new Error('Source Log sheet not found.');

    const values = srcSheet.getDataRange().getValues();
    if (values.length < 2) return buildResponse_(false, 404, null, reqId, warnings, 'Source Log is empty.');

    const colCount = values[0].length;
    const idx = buildHeaderIndex_(values[0]);
    const cId = findCol_(idx, ['source id', 'id'], 0, colCount);
    const cRec = findCol_(idx, ['received at', 'timestamp', 'date'], 1, colCount);
    const cChan = findCol_(idx, ['source type', 'channel', 'source'], 2, colCount);
    const cBody = findCol_(idx, ['raw body', 'body', 'message', 'original text'], 5, colCount);
    const cHash = findCol_(idx, ['source hash', 'message hash', 'hash'], 6, colCount);
    const cStatus = findCol_(idx, ['parse status', 'status'], 8, colCount);
    const cAmt = findCol_(idx, ['extracted amount', 'amount'], 9, colCount);
    const cDate = findCol_(idx, ['extracted date', 'date'], 10, colCount);
    const cAccId = findCol_(idx, ['account identifier', 'account'], 12, colCount);
    const cMerch = findCol_(idx, ['extracted merchant', 'merchant'], 13, colCount);
    const cRef = findCol_(idx, ['extracted reference no', 'reference no', 'ref no'], 14, colCount);
    const cLinkedTxn = findCol_(idx, ['linked txn id', 'linked transaction id', 'transaction id', 'txn id', 'matched transaction id', 'matched txn id'], 15, colCount);
    const cArch = findCol_(idx, ['archived flag', 'archived', 'is archived', 'archive', 'archive status'], 18, colCount);

    let targetRowIdx = -1;
    for (let r = 1; r < values.length; r++) {
      if (String(cId !== -1 ? values[r][cId] : '').trim() === sourceId) {
        targetRowIdx = r;
        break;
      }
    }
    if (targetRowIdx === -1) {
      return buildResponse_(false, 404, null, reqId, warnings, 'Source Log entry not found.');
    }

    const row = values[targetRowIdx];
    const rowNum = targetRowIdx + 1;
    const oldStatus = cStatus !== -1 ? String(row[cStatus] || '').trim() : '';
    const actor = String(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || 'webapp-owner');
    const now = new Date();
    const nowIso = Utilities.formatDate(now, FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
    let createdTxnId = '';
    let targetPeriod = req.period || '';

    if (action === 'IGNORE') {
      if (cStatus !== -1) srcSheet.getRange(rowNum, cStatus + 1).setValue('NON_FINANCIAL_IGNORED');
      if (cArch !== -1) srcSheet.getRange(rowNum, cArch + 1).setValue(true);

      appendChangeLogRow_(ss, {
        txnId: sourceId,
        targetTable: FINORA_SHEET_NAMES.sources,
        actor: actor,
        field: 'parseStatus',
        oldValue: oldStatus,
        newValue: 'NON_FINANCIAL_IGNORED',
        reason: String(req.reason || 'Ignored non-financial source via Queue').trim(),
        requestId: clientReqId
      }, warnings);
    } else {
      const categoryMap = readCategories_(ss, warnings);
      const configData = readConfigSheet_(ss, warnings);
      const fallbackDate = formatDateCell_(cDate !== -1 ? row[cDate] : null) ||
        formatDateCell_(cRec !== -1 ? row[cRec] : null) ||
        Utilities.formatDate(now, FINORA_TIMEZONE, 'yyyy-MM-dd');
      const fallbackAmt = cAmt !== -1 && row[cAmt] !== '' && row[cAmt] !== null ? Math.abs(parseNumber_(row[cAmt])) : 0;
      const fallbackMerch = String(cMerch !== -1 ? row[cMerch] : '').trim() || 'Resolved Source Entry';
      const fallbackAcc = String(cAccId !== -1 ? row[cAccId] : '').trim();
      const fallbackRef = String(cRef !== -1 ? row[cRef] : '').trim();

      const validated = validateCreatePayload_({
        amount: req.amount !== undefined && req.amount !== '' ? req.amount : fallbackAmt,
        txnType: req.txnType || 'expense',
        date: req.date || fallbackDate,
        time: req.time || '',
        merchant: req.merchant || fallbackMerch,
        category: req.category || 'Uncategorized',
        accountCode: req.accountCode !== undefined ? req.accountCode : fallbackAcc,
        bank: req.bank || '',
        accountType: req.accountType || '',
        instrument: req.instrument || (cChan !== -1 ? String(row[cChan] || '').trim() : 'Manual'),
        userNotes: req.userNotes !== undefined ? req.userNotes : ('Promoted from ' + sourceId),
        referenceNo: req.referenceNo !== undefined ? req.referenceNo : fallbackRef,
        budgetMonth: req.budgetMonth || '',
        incomeMonth: req.incomeMonth || '',
        isRecurring: Boolean(req.isRecurring)
      }, categoryMap, configData);

      const txnSheet = ss.getSheetByName(FINORA_SHEET_NAMES.transactions);
      if (!txnSheet) throw new Error('Transaction Log sheet not found.');

      createdTxnId = 'TXN-SRC-' + Utilities.formatDate(now, FINORA_TIMEZONE, 'yyyyMMddHHmmss') + '-' + Utilities.getUuid().slice(0, 4).toUpperCase();
      const batchId = 'BATCH-SRC-' + Utilities.formatDate(now, FINORA_TIMEZONE, 'yyyyMMdd');
      const signedAmt = computeSignedAmount_(validated.txnType, validated.amount);
      const srcHash = cHash !== -1 ? String(row[cHash] || '').trim() : sourceId;
      const rawBodySnippet = cBody !== -1 ? String(row[cBody] || '').trim().slice(0, 240) : 'Promoted from Source Log';

      appendTxnLogRow_(txnSheet, {
        transactionId: createdTxnId,
        dateTime: validated.date + ' ' + validated.time,
        amount: signedAmt,
        bank: validated.bank,
        accountType: validated.accountType,
        merchant: validated.merchant,
        category: validated.category,
        userNotes: validated.userNotes,
        txnType: validated.txnType,
        instrument: validated.instrument,
        account: validated.accountCode,
        cardName: validated.cardName,
        isRecurring: Boolean(validated.isRecurring),
        isInternalTransfer: false,
        needsReview: false,
        counterparty: validated.merchant,
        refNo: validated.referenceNo,
        schemaVersion: '1.0',
        reviewStatus: 'Approved',
        reviewReason: '',
        reviewedBy: actor,
        reviewedAt: nowIso,
        ruleApplied: 'QUEUE_PROMOTE',
        ruleType: 'MANUAL',
        categoryConfidence: '1.0',
        validationFlag: 'VALID',
        createdAt: nowIso,
        lastUpdatedAt: nowIso,
        originalText: rawBodySnippet,
        sourceId: sourceId,
        batchId: batchId,
        messageHash: srcHash || sourceId,
        canonicalKey: createdTxnId,
        merchantCleaned: validated.merchant,
        isInvestment: validated.txnType === 'investment',
        isCardPayment: validated.txnType === 'card_payment',
        flowDirection: signedAmt >= 0 ? 'INFLOW' : 'OUTFLOW',
        auditTrail: nowIso + ' PROMOTED from ' + sourceId + ' by ' + actor,
        budgetMonth: validated.budgetMonth,
        incomeMonth: validated.incomeMonth,
        dateTimePrecision: 'ACTUAL_DATETIME',
        currency: 'INR'
      });

      if (cLinkedTxn !== -1) srcSheet.getRange(rowNum, cLinkedTxn + 1).setValue(createdTxnId);
      if (cStatus !== -1) srcSheet.getRange(rowNum, cStatus + 1).setValue('RESOLVED');

      appendChangeLogRow_(ss, {
        txnId: createdTxnId,
        targetTable: FINORA_SHEET_NAMES.transactions,
        actor: actor,
        field: 'ALL',
        oldValue: '',
        newValue: validated.txnType + ' | ' + validated.merchant + ' | ' + signedAmt,
        reason: String(req.reason || ('Promoted from Source Log ' + sourceId)).trim(),
        requestId: clientReqId
      }, warnings);

      appendChangeLogRow_(ss, {
        txnId: sourceId,
        targetTable: FINORA_SHEET_NAMES.sources,
        actor: actor,
        field: 'parseStatus',
        oldValue: oldStatus,
        newValue: 'RESOLVED (' + createdTxnId + ')',
        reason: String(req.reason || 'Promoted to Transaction Log').trim(),
        requestId: clientReqId
      }, warnings);

      targetPeriod = targetPeriod || validated.date.slice(0, 7);
    }

    checkAndRecordRequestId_(clientReqId, {
      sourceId: sourceId,
      transactionId: createdTxnId,
      action: action
    });

    SpreadsheetApp.flush();
    finoraLog_('INFO', 'FINORA_MOBILE_RESOLVE_SOURCE', reqId, 'Resolved source', { sourceId: sourceId, action: action, txnId: createdTxnId });
    // Mutation is flushed and receipt recorded; do not hold write lock during read-only analytics.
    if (lock.hasLock()) lock.releaseLock();
    const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP({
      sessionTicket: req.sessionTicket,
      period: targetPeriod,
      viewMode: req.viewMode
    });

    return buildResponse_(true, 200, {
      sourceId: sourceId,
      transactionId: createdTxnId,
      action: action,
      bootstrap: bootstrapRes.success ? bootstrapRes.data : null
    }, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_RESOLVE_SOURCE [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 400, null, reqId, warnings, safeErrorMessage_(err));
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/**
 * Appends a merchant-to-category matching rule to Rules (A1:AB1) and logs to Change Log.
 *
 * @param {Object} request - { sessionTicket, requestId, merchantContains, category, merchantOverride, isRecurring, typeOverride, priority }.
 * @returns {Object} Standard FINORA response with refreshed bootstrap.
 */
function FINORA_MOBILE_UPSERT_RULE(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  const lock = LockService.getScriptLock();
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const clientReqId = String(req.requestId || '').trim();
    const merchantContains = String(req.merchantContains || '').trim();
    if (!clientReqId) return buildResponse_(false, 400, null, reqId, warnings, 'requestId is required.');
    if (!merchantContains) return buildResponse_(false, 400, null, reqId, warnings, 'merchantContains is required.');

    lock.waitLock(15000);
    const cached = checkIdempotencyCache_(clientReqId);
    if (cached && cached.ruleId) {
      return buildIdempotentReplayResponse_(req, cached, reqId, warnings, lock);
    }

    const ss = openFinoraSpreadsheet_();
    const categoryMap = readCategories_(ss, warnings);
    const validatedCategory = validateCategoryName_(req.category, categoryMap);
    const typeOverride = String(req.typeOverride || '').trim().toLowerCase();
    if (typeOverride && FINORA_ALLOWED_TXN_TYPES[typeOverride] !== true) {
      throw new Error('Invalid Type Override: ' + typeOverride);
    }

    const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.rules);
    if (!sheet) throw new Error('Rules sheet not found.');

    const lastCol = Math.max(23, sheet.getLastColumn());
    const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const idx = buildHeaderIndex_(headers);
    const row = new Array(lastCol).fill('');

    const ruleId = 'RULE-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    const merchantOverride = String(req.merchantOverride || merchantContains).trim();
    const priority = req.priority !== undefined && req.priority !== '' ? Number(req.priority) : 50;
    const isRecurring = Boolean(req.isRecurring);
    const actor = String(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || 'webapp-owner');

    const setField = (aliases, fallback, val) => {
      const col = findCol_(idx, aliases, fallback, lastCol);
      if (col !== -1) row[col] = val;
    };

    setField(['enabled', 'is active', 'active'], 0, true);
    setField(['match type'], 1, 'CONTAINS');
    setField(['merchant contains', 'pattern', 'match pattern'], 3, merchantContains);
    setField(['category'], 4, validatedCategory);
    setField(['merchant override', 'merchant cleaned'], 5, merchantOverride);
    setField(['is recurring', 'recurring'], 8, isRecurring);
    setField(['type override', 'txn type', 'type'], 9, typeOverride);
    setField(['priority'], 12, isNaN(priority) ? 50 : priority);
    setField(['rule id', 'id'], 13, ruleId);
    setField(['canonical rule id'], -1, ruleId);
    setField(['notes', 'reason'], 18, 'Added via Web App');

    appendSafeRow_(sheet, row, 1, [1, 9]);

    appendChangeLogRow_(ss, {
      txnId: ruleId,
      targetTable: FINORA_SHEET_NAMES.rules,
      actor: actor,
      field: 'ALL',
      oldValue: '',
      newValue: merchantContains + ' -> ' + validatedCategory,
      reason: String(req.reason || 'Merchant rule saved via Web App').trim(),
      requestId: clientReqId
    }, warnings);

    checkAndRecordRequestId_(clientReqId, { ruleId: ruleId });

    SpreadsheetApp.flush();
    finoraLog_('INFO', 'FINORA_MOBILE_UPSERT_RULE', reqId, 'Appended rule', { ruleId: ruleId, category: validatedCategory });
    // Mutation is flushed and receipt recorded; do not hold write lock during read-only analytics.
    if (lock.hasLock()) lock.releaseLock();
    const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP({
      sessionTicket: req.sessionTicket,
      period: req.period,
      viewMode: req.viewMode
    });

    return buildResponse_(true, 200, {
      ruleId: ruleId,
      bootstrap: bootstrapRes.success ? bootstrapRes.data : null
    }, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_UPSERT_RULE [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 400, null, reqId, warnings, safeErrorMessage_(err));
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/**
 * Adds a Card Reconciliation snapshot, Savings Sweep log entry, or updates
 * Baseline / Live Balance in Config (L1:P1), logging every mutation to Change Log.
 *
 * @param {Object} request - { sessionTicket, requestId, recordType, ... }.
 * @returns {Object} Standard FINORA response with refreshed bootstrap.
 */
function FINORA_MOBILE_ADD_ACCOUNT_RECORD(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  const lock = LockService.getScriptLock();
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const clientReqId = String(req.requestId || '').trim();
    const recordType = String(req.recordType || '').trim().toUpperCase();
    if (!clientReqId) return buildResponse_(false, 400, null, reqId, warnings, 'requestId is required.');
    if (['CARD_RECON', 'SAVINGS_SWEEP', 'UPDATE_BASELINE'].indexOf(recordType) === -1) {
      return buildResponse_(false, 400, null, reqId, warnings, 'recordType must be CARD_RECON, SAVINGS_SWEEP, or UPDATE_BASELINE.');
    }

    lock.waitLock(15000);
    const cached = checkIdempotencyCache_(clientReqId);
    if (cached && cached.recordId) {
      return buildIdempotentReplayResponse_(req, cached, reqId, warnings, lock);
    }

    const ss = openFinoraSpreadsheet_();
    const actor = String(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || 'webapp-owner');
    const todayStr = Utilities.formatDate(new Date(), FINORA_TIMEZONE, 'yyyy-MM-dd');
    let recordId = '';

    if (recordType === 'CARD_RECON') {
      const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.cardRecon);
      if (!sheet) throw new Error('Card Reconciliation Log sheet not found.');
      const lastCol = Math.max(17, sheet.getLastColumn());
      const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
      const idx = buildHeaderIndex_(headers);
      const row = new Array(lastCol).fill('');

      recordId = 'RECON-' + Utilities.getUuid().slice(0, 8).toUpperCase();
      const snapshotDate = requestDate_(req.snapshotDate, todayStr);
      const bank = String(req.bank || '').trim();
      const cardName = String(req.cardName || '').trim();
      if (!cardName) throw new Error('cardName is required for CARD_RECON.');
      const actualOutstanding = requestMoney_(req.actualOutstanding);
      const reconStatus = String(req.reconciliationStatus || 'MATCHED').trim();
      const variance = requestMoney_(req.variance === undefined || req.variance === '' ? 0 : req.variance);
      const notes = String(req.notes || '').trim();

      const setField = (aliases, fallback, val) => {
        const col = findCol_(idx, aliases, fallback, lastCol);
        if (col !== -1) row[col] = val;
      };

      setField(['recon id', 'reconciliation id', 'snapshot id', 'id'], 0, recordId);
      setField(['snapshot date', 'date'], 1, snapshotDate);
      setField(['bank'], 2, bank);
      setField(['card name', 'card'], 3, cardName);
      setField(['actual outstanding', 'outstanding', 'statement balance'], 4, actualOutstanding);
      setField(['reconciliation status', 'status'], 10, reconStatus);
      setField(['variance', 'reconciliation variance'], 13, variance);
      setField(['notes', 'remarks'], 14, notes);
      setField(['ledger variance', 'dynamic variance'], 16, variance);

      appendSafeRow_(sheet, row, 1, []);

      appendChangeLogRow_(ss, {
        txnId: recordId,
        targetTable: FINORA_SHEET_NAMES.cardRecon,
        actor: actor,
        field: 'ALL',
        oldValue: '',
        newValue: cardName + ' | ' + actualOutstanding + ' | ' + reconStatus,
        reason: String(req.reason || 'Card reconciliation snapshot logged via Web App').trim(),
        requestId: clientReqId
      }, warnings);
    } else if (recordType === 'SAVINGS_SWEEP') {
      const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.savingsSweep);
      if (!sheet) throw new Error('Savings Sweep Log sheet not found.');
      const lastCol = Math.max(11, sheet.getLastColumn());
      const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
      const idx = buildHeaderIndex_(headers);
      const row = new Array(lastCol).fill('');

      recordId = 'SWP-' + Utilities.getUuid().slice(0, 8).toUpperCase();
      const sweepDate = requestDate_(req.date, todayStr);
      const sourceAcc = String(req.sourceAccount || '').trim();
      const destAcc = String(req.destinationAccount || '').trim();
      const amount = requestMoney_(req.amount);
      if (!destAcc) throw new Error('destinationAccount is required for SAVINGS_SWEEP.');
      if (!amount || amount <= 0) throw new Error('amount must be positive for SAVINGS_SWEEP.');
      const sweepType = String(req.sweepType || 'MANUAL_SWEEP').trim();
      const sweepStatus = String(req.sweepStatus || 'COMPLETED').trim();
      const notes = String(req.notes || '').trim();

      const setField = (aliases, fallback, val) => {
        const col = findCol_(idx, aliases, fallback, lastCol);
        if (col !== -1) row[col] = val;
      };

      setField(['sweep id', 'id'], 0, recordId);
      setField(['date'], 1, sweepDate);
      setField(['source account', 'source', 'from account'], 3, sourceAcc);
      setField(['destination account', 'destination', 'to account'], 4, destAcc);
      setField(['amount'], 5, amount);
      setField(['sweep type', 'type'], 6, sweepType);
      setField(['sweep status', 'status'], 9, sweepStatus);
      setField(['notes', 'remarks'], 10, notes);

      appendSafeRow_(sheet, row, 1, []);

      appendChangeLogRow_(ss, {
        txnId: recordId,
        targetTable: FINORA_SHEET_NAMES.savingsSweep,
        actor: actor,
        field: 'ALL',
        oldValue: '',
        newValue: (sourceAcc ? sourceAcc + ' -> ' : '') + destAcc + ' | ' + amount,
        reason: String(req.reason || 'Savings sweep logged via Web App').trim(),
        requestId: clientReqId
      }, warnings);
    } else if (recordType === 'UPDATE_BASELINE') {
      const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.config);
      if (!sheet) throw new Error('Config sheet not found.');
      const accountCode = String(req.accountCode || '').trim();
      if (!accountCode) throw new Error('accountCode is required for UPDATE_BASELINE.');

      const values = sheet.getDataRange().getValues();
      if (values.length < 2) throw new Error('Config sheet has no account rows.');
      const headerRow = values[0];
      const colCount = headerRow.length;
      const idxBal = buildHeaderIndex_(headerRow, 11, Math.min(15, colCount - 1));
      const cAccCode = findCol_(idxBal, ['account', 'account code'], 12, colCount);
      const cBase = findCol_(idxBal, ['checkpoint balance', 'baseline balance', 'opening balance', 'baseline'], 13, colCount);
      const cLive = findCol_(idxBal, ['live balance', 'current balance', 'balance'], 15, colCount);

      let targetRowIdx = -1;
      for (let r = 1; r < values.length; r++) {
        if (String(cAccCode !== -1 ? values[r][cAccCode] : '').trim().toLowerCase() === accountCode.toLowerCase()) {
          if (targetRowIdx !== -1) throw new Error('Duplicate account code in Config. Resolve it before editing balances.');
          targetRowIdx = r;
        }
      }
      if (targetRowIdx === -1) {
        return buildResponse_(false, 404, null, reqId, warnings, 'Account "' + accountCode + '" not found in Config.');
      }

      recordId = accountCode;
      const rowNum = targetRowIdx + 1;
      const reason = String(req.reason || 'Account balance updated via Web App').trim();
      let updatedAny = false;

      // Validate both values before writing either cell.
      const newBase = req.baselineBalance === undefined || req.baselineBalance === '' ? null : requestMoney_(req.baselineBalance);
      const newLive = req.liveBalance === undefined || req.liveBalance === '' ? null : requestMoney_(req.liveBalance);
      if ((newBase !== null && cBase < 0) || (newLive !== null && cLive < 0)) throw new Error('Missing balance column in Config.');
      if (newBase !== null) {
        const oldBase = formatRawCellForAudit_(values[targetRowIdx][cBase]);
        const baseCell = sheet.getRange(rowNum, cBase + 1);
        if (baseCell.getFormula()) throw new Error('The opening balance is calculated. Its formula was preserved.');
        baseCell.setValue(newBase);
        appendChangeLogRow_(ss, {
          txnId: accountCode,
          targetTable: FINORA_SHEET_NAMES.config,
          actor: actor,
          field: 'baselineBalance',
          oldValue: oldBase,
          newValue: String(newBase),
          reason: reason,
          requestId: clientReqId
        }, warnings);
        updatedAny = true;
      }

      if (newLive !== null) {
        const liveCell = sheet.getRange(rowNum, cLive + 1);
        const existingFormula = String(liveCell.getFormula() || '').trim();
        if (existingFormula) {
          warnings.push('Live Balance for ' + accountCode + ' is formula-driven and was preserved; update Baseline Balance to adjust it.');
          if (!updatedAny) {
            throw new Error('Live Balance for ' + accountCode + ' is calculated by a spreadsheet formula. Update Baseline Balance instead.');
          }
        } else {
          const oldLive = formatRawCellForAudit_(values[targetRowIdx][cLive]);
          liveCell.setValue(newLive);
          appendChangeLogRow_(ss, {
            txnId: accountCode,
            targetTable: FINORA_SHEET_NAMES.config,
            actor: actor,
            field: 'liveBalance',
            oldValue: oldLive,
            newValue: String(newLive),
            reason: reason,
            requestId: clientReqId
          }, warnings);
          updatedAny = true;
        }
      }

      if (!updatedAny) {
        throw new Error('Provide baselineBalance and/or liveBalance to update.');
      }
    }

    checkAndRecordRequestId_(clientReqId, { recordType: recordType, recordId: recordId });

    SpreadsheetApp.flush();
    finoraLog_('INFO', 'FINORA_MOBILE_ADD_ACCOUNT_RECORD', reqId, 'Updated account record', { recordType: recordType, recordId: recordId });
    // Mutation is flushed and receipt recorded; do not hold write lock during read-only analytics.
    if (lock.hasLock()) lock.releaseLock();
    const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP({
      sessionTicket: req.sessionTicket,
      period: req.period,
      viewMode: req.viewMode
    });

    return buildResponse_(true, 200, {
      recordType: recordType,
      recordId: recordId,
      bootstrap: bootstrapRes.success ? bootstrapRes.data : null
    }, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_ADD_ACCOUNT_RECORD [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 400, null, reqId, warnings, safeErrorMessage_(err));
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

// ============================================================================
// Single-Pass Accounting & ECharts Visualization Builders
// ============================================================================

/**
 * SINGLE SOURCE OF TRUTH for FINORA transaction classification.
 * Every KPI, Sankey, Trajectory, Burn-Down, Account Intelligence, and Wealth metric
 * routes through this function so zero conflicting rules or double-counting can occur.
 *
 * Returns one of:
 *   'excluded' | 'card_settlement' | 'investment' | 'internal_transfer' | 'external_transfer' |
 *   'eligible_income' | 'reimbursement' | 'other_inflow' |
 *   'refund' | 'debt_service' | 'consumption'
 */
function classifyTransaction_(t) {
  if (!t || t.isExcluded) return 'excluded';
  if (t.isCardPayment || t.txnType === 'card_payment' || t.categoryKey === 'credit card payments') return 'card_settlement';
  if (t.isInvestment || t.txnType === 'investment' || t.categoryKey === 'investment & savings') return 'investment';

  // Only verified ownership makes a transfer internal. Keep legacy person-to-
  // account bills with a purpose and specific spending category in consumption.
  if (t.isInternalTransfer) return 'internal_transfer';
  if (t.txnType === 'transfer') {
    if (t.signedAmount > 0) return 'other_inflow';
    if (/\bUPI_INTENT:(PENDING|TRANSFER)\b/.test(t.ruleApplied || '') ||
        !String(t.purpose || '').trim() || !t.categoryKey ||
        ['transfer', 'transfers', 'family & household', 'investment & savings', 'uncategorized', 'miscellaneous', 'opening balance'].includes(t.categoryKey)) {
      return 'external_transfer';
    }
  }

  if (t.txnType === 'income') {
    if (t.categoryKey === 'reimbursements & allowances') return 'reimbursement';
    if (
      t.categoryKey === 'family & household' ||
      t.categoryKey === 'transfers' ||
      t.categoryKey === 'credit card payments' ||
      t.categoryKey === 'opening balance'
    ) {
      return 'other_inflow';
    }
    return 'eligible_income';
  }
  if (t.txnType === 'refund' || (t.txnType === 'expense' && t.signedAmount > 0)) {
    return 'refund';
  }
  if (t.txnType === 'expense' || (t.txnType === 'transfer' && t.signedAmount < 0)) {
    if (t.categoryKey === 'debt service') return 'debt_service';
    return 'consumption';
  }
  return 'excluded';
}

function createEmptyAccounting_(period) {
  return {
    period: period,
    eligibleIncome: 0,
    reimbursements: 0,
    otherInflows: 0,
    grossExpenses: 0,
    refunds: 0,
    netConsumption: 0,
    eligibleInvestments: 0,
    debtService: 0,
    cardSettlements: 0,
    internalTransfers: 0,
    retainedCash: 0,
    operatingSurplus: 0,
    transactionCount: 0
  };
}

function redactIncomeAccounting_(acc) {
  if (!acc) return acc;
  return Object.assign({}, acc, {
    eligibleIncome: null,
    reimbursements: null,
    otherInflows: null,
    retainedCash: null,
    operatingSurplus: null
  });
}

function getPeriodForMode_(t, mode) {
  if (mode === 'budget_month') return t.budgetMonth || t.period;
  if (mode === 'income_month') return t.incomeMonth || t.period;
  return t.period;
}

function finalizeAccountingBucket_(a) {
  a.eligibleIncome = round2_(a.eligibleIncome);
  a.reimbursements = round2_(a.reimbursements);
  a.otherInflows = round2_(a.otherInflows);
  a.grossExpenses = round2_(a.grossExpenses);
  a.refunds = round2_(a.refunds);
  a.netConsumption = Math.max(0, round2_(a.grossExpenses - a.refunds));
  a.eligibleInvestments = round2_(a.eligibleInvestments);
  a.debtService = round2_(a.debtService);
  a.cardSettlements = round2_(a.cardSettlements);
  a.internalTransfers = round2_(a.internalTransfers);
  // Retained Cash = Income after Operating Consumption & Debt Service (before SIPs/Investments)
  a.retainedCash = round2_(a.eligibleIncome - a.netConsumption - a.debtService);
  // Operating Surplus = Income after Operating Consumption, Debt Service, AND Investments/SIPs
  a.operatingSurplus = round2_(a.eligibleIncome - a.netConsumption - a.debtService - a.eligibleInvestments);
  return a;
}

function applyTxnToBucket_(acc, t) {
  const cls = classifyTransaction_(t);
  if (cls === 'excluded') return;
  const amt = Math.abs(t.signedAmount);
  acc.transactionCount++;
  if (cls === 'card_settlement') acc.cardSettlements += amt;
  else if (cls === 'investment') acc.eligibleInvestments += amt;
  else if (cls === 'internal_transfer') acc.internalTransfers += amt;
  else if (cls === 'reimbursement') acc.reimbursements += (t.signedAmount > 0 ? t.signedAmount : amt);
  else if (cls === 'other_inflow') acc.otherInflows += (t.signedAmount > 0 ? t.signedAmount : amt);
  else if (cls === 'eligible_income') acc.eligibleIncome += (t.signedAmount > 0 ? t.signedAmount : amt);
  else if (cls === 'refund') acc.refunds += amt;
  else if (cls === 'debt_service') acc.debtService += amt;
  else if (cls === 'consumption') acc.grossExpenses += amt;
}

function aggregatePeriodsByMode_(transactions, periods, mode) {
  const byPeriod = {};
  const budgetActual = {};
  const periodSet = {};

  periods.forEach(p => {
    periodSet[p] = true;
    byPeriod[p] = createEmptyAccounting_(p);
    budgetActual[p] = { actualIncome: 0, budgetIncome: 0 };
  });

  for (let i = 0; i < transactions.length; i++) {
    const t = transactions[i];
    const cls = classifyTransaction_(t);
    if (cls === 'excluded') continue;

    const pKey = getPeriodForMode_(t, mode);
    if (periodSet[pKey]) {
      applyTxnToBucket_(byPeriod[pKey], t);
    }

    if (cls === 'eligible_income') {
      const amt = Math.abs(t.signedAmount);
      const incM = t.incomeMonth || t.period;
      const budM = t.budgetMonth || t.period;
      if (periodSet[incM]) budgetActual[incM].actualIncome += amt;
      if (periodSet[budM]) budgetActual[budM].budgetIncome += amt;
    }
  }

  periods.forEach(p => {
    finalizeAccountingBucket_(byPeriod[p]);
    budgetActual[p].actualIncome = round2_(budgetActual[p].actualIncome);
    budgetActual[p].budgetIncome = round2_(budgetActual[p].budgetIncome);
  });

  return { byPeriod: byPeriod, budgetActual: budgetActual };
}

/**
 * Aggregates an equivalent Day 1..maxDay MTD window for fair partial-month comparisons.
 */
function aggregateMtdWindow_(modeTxns, period, maxDay) {
  const acc = createEmptyAccounting_(period);
  const capDay = Math.max(1, Math.min(31, Number(maxDay) || 1));
  for (let i = 0; i < (modeTxns || []).length; i++) {
    const t = modeTxns[i];
    if ((t.activePeriod || t.period) !== period) continue;
    const dom = (t.dateStr && /^\d{4}-\d{2}-\d{2}$/.test(t.dateStr)) ? Number(t.dateStr.split('-')[2]) : 1;
    // Include salary shifted from end of prior month into this Budget Month (dateStr month < period)
    const txnCalMonth = t.dateStr ? t.dateStr.slice(0, 7) : period;
    if (txnCalMonth < period || dom <= capDay) {
      applyTxnToBucket_(acc, t);
    }
  }
  return finalizeAccountingBucket_(acc);
}

function buildSankeyData_(monthTxns, kpis, categories, merchants, hideIncome) {
  const nodes = [];
  const links = [];
  const nodeMap = {};

  function addNode(name, group, valueHint) {
    if (!nodeMap[name]) {
      nodeMap[name] = true;
      nodes.push({ name: name, group: group, valueHint: valueHint || 0 });
    }
  }

  const poolNode = 'Allocation Pool';
  addNode(poolNode, 'pool', 0);

  let totalPoolIn = 0;
  if (!hideIncome) {
    const incomeSources = {};
    monthTxns.forEach(t => {
      const cls = classifyTransaction_(t);
      if (cls !== 'eligible_income' && cls !== 'reimbursement') return;
      const srcLabel = cls === 'reimbursement'
        ? 'Reimbursements'
        : (t.category && t.category !== 'Uncategorized' ? t.category : (t.merchantDisplay || 'Salary & Income'));
      incomeSources[srcLabel] = (incomeSources[srcLabel] || 0) + Math.abs(t.signedAmount);
    });
    Object.keys(incomeSources).forEach(src => {
      const val = round2_(incomeSources[src]);
      if (val > 0) {
        const nodeName = 'In: ' + src;
        addNode(nodeName, 'income', val);
        links.push({ source: nodeName, target: poolNode, value: val, flowType: 'income' });
        totalPoolIn = round2_(totalPoolIn + val);
      }
    });
  }

  const totalOutRequired = round2_(
    (kpis.netConsumption || 0) +
    (kpis.eligibleInvestments || 0) +
    (kpis.debtService || 0) +
    (!hideIncome && kpis.operatingSurplus > 0 ? kpis.operatingSurplus : 0)
  );

  // If spending + investments + debt exceed period inflows, explicitly show Buffer Drawdown so Sankey inflows === outflows
  if (!hideIncome && totalOutRequired > totalPoolIn + 0.5) {
    const drawdown = round2_(totalOutRequired - totalPoolIn);
    addNode('In: Cash Buffer Drawdown', 'settlement', drawdown);
    links.push({ source: 'In: Cash Buffer Drawdown', target: poolNode, value: drawdown, flowType: 'drawdown' });
    totalPoolIn = round2_(totalPoolIn + drawdown);
  }

  let totalPoolOut = 0;
  if (kpis.netConsumption > 0) {
    const opNode = 'Operating Consumption';
    addNode(opNode, 'expense', kpis.netConsumption);
    links.push({ source: poolNode, target: opNode, value: kpis.netConsumption, flowType: 'expense' });
    totalPoolOut = round2_(totalPoolOut + kpis.netConsumption);

    const topCats = categories.slice(0, 6);
    const otherCatsSum = round2_(categories.slice(6).reduce((s, c) => s + c.netConsumption, 0));

    topCats.forEach(c => {
      if (c.netConsumption <= 0) return;
      addNode(c.category, 'category', c.netConsumption);
      links.push({ source: opNode, target: c.category, value: c.netConsumption, flowType: 'category', filterCategory: c.category });

      const catMerchants = {};
      monthTxns.forEach(t => {
        if (classifyTransaction_(t) !== 'consumption') return;
        if (t.category !== c.category) return;
        const m = t.merchantDisplay || 'Other';
        catMerchants[m] = (catMerchants[m] || 0) + Math.abs(t.signedAmount);
      });
      const sortedM = Object.keys(catMerchants)
        .map(k => ({ name: k, val: round2_(catMerchants[k]) }))
        .sort((a, b) => b.val - a.val);

      let mappedMerchSum = 0;
      sortedM.slice(0, 2).forEach(m => {
        const capped = Math.min(m.val, Math.max(0, round2_(c.netConsumption - mappedMerchSum)));
        if (capped <= 0) return;
        const mNode = 'M: ' + m.name;
        addNode(mNode, 'merchant', capped);
        links.push({ source: c.category, target: mNode, value: capped, flowType: 'merchant', filterMerchant: m.name, filterCategory: c.category });
        mappedMerchSum = round2_(mappedMerchSum + capped);
      });
      const remMerch = round2_(c.netConsumption - mappedMerchSum);
      if (remMerch >= 1 && sortedM.length > 2) {
        const otherMNode = 'Other (' + c.category.slice(0, 12) + ')';
        addNode(otherMNode, 'merchant', remMerch);
        links.push({ source: c.category, target: otherMNode, value: remMerch, flowType: 'category', filterCategory: c.category });
      }
    });

    if (otherCatsSum > 0) {
      addNode('Other Categories', 'category', otherCatsSum);
      links.push({ source: opNode, target: 'Other Categories', value: otherCatsSum, flowType: 'category' });
    }
  }

  if (kpis.eligibleInvestments > 0) {
    const invNode = 'Investments & Sweeps';
    addNode(invNode, 'investment', kpis.eligibleInvestments);
    links.push({ source: poolNode, target: invNode, value: kpis.eligibleInvestments, flowType: 'investment' });
    totalPoolOut = round2_(totalPoolOut + kpis.eligibleInvestments);
  }

  if (kpis.debtService > 0) {
    const debtNode = 'Debt Service';
    addNode(debtNode, 'expense', kpis.debtService);
    links.push({ source: poolNode, target: debtNode, value: kpis.debtService, flowType: 'expense', filterCategory: 'Debt Service' });
    totalPoolOut = round2_(totalPoolOut + kpis.debtService);
  }

  if (!hideIncome) {
    const retainedRemainder = round2_(totalPoolIn - totalPoolOut);
    if (retainedRemainder >= 1) {
      const surpNode = 'Pool Remainder (Post-Inv)';
      addNode(surpNode, 'surplus', retainedRemainder);
      links.push({ source: poolNode, target: surpNode, value: retainedRemainder, flowType: 'surplus' });
      totalPoolOut = round2_(totalPoolOut + retainedRemainder);
    }
  }

  return {
    nodes: nodes,
    links: links,
    totalIn: totalPoolIn,
    totalOut: totalPoolOut,
    reconciled: hideIncome ? true : Math.abs(totalPoolIn - totalPoolOut) < 1
  };
}

function isLiquidAccount_(a) {
  return Boolean(a && a.group !== 'Credit Card' && a.group !== 'Investment Account');
}

// Never use a calculated live balance as independent evidence for its own ledger.
// Config must cover exactly the cash accounts that contributed to the balance.
function checkLiquidCash_(accounts, baselines, transactions, hidden) {
  const unknown = { gap: null, differences: 0 };
  if (hidden || !Array.isArray(transactions)) return unknown;
  const byCode = new Map();
  for (const b of baselines || []) {
    const key = normalizeAccountKey_(b.accountCode);
    if (!key || byCode.has(key)) return unknown;
    byCode.set(key, b);
  }
  const balances = new Map();
  const nonLiquid = new Set();
  for (const a of accounts || []) {
    const key = normalizeAccountKey_(a.accountCode);
    if (!isLiquidAccount_(a)) { nonLiquid.add(key); continue; }
    const b = byCode.get(key);
    if (!key || balances.has(key) || !b || b.independent !== true ||
        !Number.isFinite(b.baselineBalance) || !Number.isFinite(b.liveBalance)) return unknown;
    balances.set(key, round2_(b.liveBalance - b.baselineBalance));
  }
  if (!balances.size) return unknown;
  for (const t of transactions) {
    if (t.isExcluded) continue;
    const key = normalizeAccountKey_(t.accountCode || t.accountLabel);
    if (nonLiquid.has(key)) continue;
    if (!balances.has(key) || !Number.isFinite(t.signedAmount) || !t.period ||
        (t.currency && t.currency !== 'INR')) return unknown;
    balances.set(key, balances.get(key) - t.signedAmount);
  }
  let gap = 0, differences = 0;
  for (const delta of balances.values()) {
    const diff = round2_(delta);
    if (diff !== 0) differences++;
    gap += diff;
  }
  return { gap: round2_(gap), differences: differences };
}

function buildWaterfallData_(kpis, accounts, configBaselines, hideIncome, modeTxns, period, cashCheck) {
  // Removing just the income step still reveals it through the two balances.
  if (hideIncome) return { openingBalance: null, liveConfigBalance: null, expectedClosing: null,
    reconciliationGap: null, differences: 0, cardSettlements: null, steps: [] };
  const check = cashCheck || checkLiquidCash_(accounts, configBaselines, modeTxns, false);
  const nonLiquid = new Set(), liquid = new Set();
  let liveBal = 0;
  for (const a of accounts || []) {
    const key = normalizeAccountKey_(a.accountCode);
    if (!isLiquidAccount_(a)) nonLiquid.add(key);
    else { liquid.add(key); liveBal += a.signedPosition || 0; }
  }
  liveBal = round2_(liveBal);

  // Roll back later movement for the display only. It is never a discrepancy.
  let afterPeriodLiquidDelta = 0;
  let cashIncome = 0;
  let cashReimb = 0;
  let cashDirectSpend = 0;
  let cashCardBills = 0;
  let cashInvest = 0;
  let cashDebt = 0;
  let cashNetTransfers = 0;

  if (Array.isArray(modeTxns) && period) {
    for (let i = 0; i < modeTxns.length; i++) {
      const t = modeTxns[i];
      if (t.isExcluded) continue;
      const code = normalizeAccountKey_(t.accountCode || t.accountLabel);
      if (nonLiquid.has(code) || (!liquid.has(code) && (code.includes('_cc') ||
          /credit card/i.test(t.accountType || '')))) continue;

      const pKey = t.activePeriod || t.period;
      if (!pKey) continue;
      if (pKey > period) {
        afterPeriodLiquidDelta += t.signedAmount;
      } else if (pKey === period) {
        if (t.isCardPayment || t.txnType === 'card_payment') {
          cashCardBills += t.signedAmount;
        } else if (t.isInvestment || t.txnType === 'investment') {
          cashInvest += t.signedAmount;
        } else if (t.isInternalTransfer || (t.txnType === 'transfer' && classifyTransaction_(t) !== 'consumption')) {
          cashNetTransfers += t.signedAmount;
        } else if (t.txnType === 'income' && t.signedAmount > 0) {
          if (t.categoryKey === 'reimbursements & allowances') {
            cashReimb += t.signedAmount;
          } else if (t.categoryKey === 'family & household' || t.categoryKey === 'transfers') {
            cashNetTransfers += t.signedAmount;
          } else {
            cashIncome += t.signedAmount;
          }
        } else if (t.txnType === 'expense' && t.categoryKey === 'debt service') {
          cashDebt += t.signedAmount;
        } else {
          cashDirectSpend += t.signedAmount;
        }
      }
    }
  }

  const inc = round2_(cashIncome);
  const reimb = round2_(cashReimb);
  const directSpend = round2_(cashDirectSpend);
  const cardBills = round2_(cashCardBills);
  const inv = round2_(cashInvest);
  const debt = round2_(cashDebt);
  const netXfer = round2_(cashNetTransfers);
  const actualPeriodNet = round2_(cashIncome + cashReimb + cashDirectSpend + cashCardBills + cashInvest + cashDebt + cashNetTransfers);
  const anchoredClosing = round2_(liveBal - afterPeriodLiquidDelta);
  const openingBal = round2_(anchoredClosing - actualPeriodNet);
  const closing = anchoredClosing;

  const steps = [
    { label: 'Opening', value: openingBal, kind: 'total' },
    { label: '+Income', value: inc, kind: 'positive' }
  ];
  if (reimb > 0) {
    steps.push({ label: '+Reimb', value: reimb, kind: 'positive' });
  }
  if (Math.abs(netXfer) >= 1) {
    steps.push({ label: netXfer >= 0 ? '+Transfers' : '−Transfers', value: netXfer, kind: netXfer >= 0 ? 'positive' : 'negative' });
  }
  steps.push(
    { label: '−Bank Spend', value: directSpend, kind: 'negative' },
    { label: '−Card Bills', value: cardBills, kind: 'negative' },
    { label: '−Invest', value: inv, kind: 'investment' }
  );
  if (Math.abs(debt) >= 1) {
    steps.push({ label: '−Debt', value: debt, kind: 'negative' });
  }
  steps.push({ label: 'Closing', value: closing, kind: 'total' });

  return {
    openingBalance: openingBal,
    liveConfigBalance: liveBal,
    expectedClosing: closing,
    reconciliationGap: check.gap,
    differences: check.differences,
    cardSettlements: Math.abs(cardBills),
    steps: steps
  };
}

function buildTreemapData_(monthTxns, categories, monthlySummary, period) {
  const monthRow = (monthlySummary || []).find(ms => ms.period === period) || null;
  const children = categories.slice(0, 12).map(c => {
    const merchMap = {};
    monthTxns.forEach(t => {
      if (classifyTransaction_(t) !== 'consumption' || t.category !== c.category) return;
      const m = t.merchantDisplay || 'Unknown';
      merchMap[m] = (merchMap[m] || 0) + Math.abs(t.signedAmount);
    });
    const merchChildren = Object.keys(merchMap)
      .map(m => ({ name: m, value: round2_(merchMap[m]), category: c.category }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);

    const summaryAmt = monthRow && monthRow.categoryTotals ? monthRow.categoryTotals[c.category.toLowerCase()] : null;
    return {
      name: c.category,
      value: c.netConsumption,
      budget: summaryAmt !== undefined && summaryAmt !== null ? summaryAmt : null,
      children: merchChildren.length ? merchChildren : [{ name: c.category, value: c.netConsumption, category: c.category }]
    };
  });

  return { children: children };
}

function buildHeatmapData_(monthTxns, period, recurringObligations) {
  const dailyMap = {};
  const dowTotals = [0, 0, 0, 0, 0, 0, 0];
  let maxDaily = 0;

  monthTxns.forEach(t => {
    if (classifyTransaction_(t) !== 'consumption') return;
    if (!t.dateStr) return;
    const amt = Math.abs(t.signedAmount);
    dailyMap[t.dateStr] = round2_((dailyMap[t.dateStr] || 0) + amt);
    if (dailyMap[t.dateStr] > maxDaily) maxDaily = dailyMap[t.dateStr];

    const parts = t.dateStr.split('-');
    if (parts.length === 3) {
      const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      const dow = d.getDay();
      if (dow >= 0 && dow <= 6) dowTotals[dow] = round2_(dowTotals[dow] + amt);
    }
  });

  const points = Object.keys(dailyMap).sort().map(d => [d, dailyMap[d]]);
  const recurringTxns = monthTxns
    .filter(t => !t.isExcluded && t.isRecurring)
    .map(t => ({
      transactionId: t.transactionId,
      date: t.dateStr,
      merchant: t.merchantDisplay,
      category: t.category,
      amount: round2_(Math.abs(t.signedAmount))
    }));

  return {
    period: period,
    maxDaily: maxDaily,
    points: points,
    dowTotals: dowTotals,
    recurringTxns: recurringTxns,
    recurringObligations: recurringObligations || []
  };
}

function buildSuperCategoryBreakdown_(categories, categoryMap) {
  const map = {};
  let total = 0;
  (categories || []).forEach(c => {
    const meta = categoryMap[String(c.category || '').toLowerCase()] || {};
    const sup = meta.superCategory || 'Other';
    if (!map[sup]) {
      map[sup] = { superCategory: sup, netConsumption: 0, count: 0, categories: [] };
    }
    map[sup].netConsumption = round2_(map[sup].netConsumption + (c.netConsumption || 0));
    map[sup].count += (c.count || 0);
    map[sup].categories.push({ category: c.category, amount: c.netConsumption, sharePct: c.sharePct });
    total += (c.netConsumption || 0);
  });
  return Object.keys(map).map(k => {
    const item = map[k];
    item.sharePct = total > 0 ? round2_((item.netConsumption / total) * 100) : 0;
    return item;
  }).sort((a, b) => b.netConsumption - a.netConsumption);
}

function buildCategoryDowMatrix_(monthTxns, categories) {
  const topCats = (categories || []).slice(0, 7).map(c => c.category);
  const catIdx = {};
  topCats.forEach((c, i) => { catIdx[c] = i; });
  // Mon=0 .. Sun=6
  const dowOrder = [1, 2, 3, 4, 5, 6, 0];
  const dowLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const grid = {};
  let maxCell = 0;

  (monthTxns || []).forEach(t => {
    if (classifyTransaction_(t) !== 'consumption') return;
    const cPos = catIdx[t.category];
    if (cPos === undefined || !t.dateStr) return;
    const parts = t.dateStr.split('-');
    if (parts.length !== 3) return;
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    const rawDow = d.getDay();
    const xIdx = dowOrder.indexOf(rawDow);
    if (xIdx === -1) return;
    const key = xIdx + ':' + cPos;
    grid[key] = round2_((grid[key] || 0) + Math.abs(t.signedAmount));
    if (grid[key] > maxCell) maxCell = grid[key];
  });

  const cells = [];
  for (let x = 0; x < 7; x++) {
    for (let y = 0; y < topCats.length; y++) {
      const val = grid[x + ':' + y] || 0;
      cells.push([x, y, val]);
    }
  }
  return {
    days: dowLabels,
    categories: topCats,
    cells: cells,
    maxCell: maxCell
  };
}

function buildLongRunTrajectory_(modeTxns, allPeriods, categoryMap, hideIncome) {
  const orderedPeriods = (allPeriods || []).slice().sort(); // ascending YYYY-MM
  const currentPeriod = getCurrentPeriodKolkata_();
  const byMonth = {};
  orderedPeriods.forEach(p => {
    byMonth[p] = {
      period: p,
      label: formatPeriodShort_(p),
      isPartial: p === currentPeriod,
      income: 0,
      reimbursements: 0,
      netSpend: 0,
      debtService: 0,
      investments: 0,
      surplus: 0,
      categories: {},
      items: {}
    };
  });

  (modeTxns || []).forEach(t => {
    const cls = classifyTransaction_(t);
    if (cls === 'excluded' || cls === 'card_settlement' || cls === 'internal_transfer' || cls === 'external_transfer' || cls === 'other_inflow') return;
    const p = t.activePeriod || t.period;
    if (!byMonth[p]) return;
    const m = byMonth[p];
    const amt = Math.abs(t.signedAmount);

    if (cls === 'investment') {
      m.investments += amt;
    } else if (cls === 'reimbursement') {
      m.reimbursements += (t.signedAmount > 0 ? t.signedAmount : amt);
    } else if (cls === 'eligible_income') {
      m.income += (t.signedAmount > 0 ? t.signedAmount : amt);
    } else if (cls === 'debt_service') {
      m.debtService += amt;
    } else if (cls === 'refund') {
      m.netSpend -= amt;
      const cat = t.category || 'Other';
      m.categories[cat] = (m.categories[cat] || 0) - amt;
    } else if (cls === 'consumption') {
      m.netSpend += amt;
      const cat = t.category || 'Other';
      m.categories[cat] = (m.categories[cat] || 0) + amt;
      const merch = t.merchantDisplay || 'Unknown';
      const itemKey = cat + '||' + merch;
      if (!m.items[itemKey]) m.items[itemKey] = { category: cat, merchant: merch, amount: 0, count: 0 };
      m.items[itemKey].amount += amt;
      m.items[itemKey].count += 1;
    }
  });

  const months = orderedPeriods.map(p => {
    const m = byMonth[p];
    m.income = hideIncome ? null : round2_(m.income);
    m.reimbursements = hideIncome ? null : round2_(m.reimbursements);
    m.netSpend = Math.max(0, round2_(m.netSpend));
    m.debtService = round2_(m.debtService);
    m.investments = round2_(m.investments);
    m.surplus = hideIncome ? null : round2_(m.income - m.netSpend - m.debtService - m.investments);
    return m;
  });

  let runningNetWorthDelta = 0;
  const catTotalsAll = {};
  const itemTotalsAll = {};

  months.forEach((m, idx) => {
    const prev = idx > 0 ? months[idx - 1] : null;
    // Never emit misleading MoM % for a partial current month compared against a full prior month
    const canCompareFull = prev && !m.isPartial;
    m.incomeDelta = (!hideIncome && canCompareFull && prev.income > 0) ? round2_(m.income - prev.income) : null;
    m.incomeDeltaPct = (!hideIncome && canCompareFull && prev.income > 0) ? round2_(((m.income - prev.income) / prev.income) * 100) : null;
    m.spendDelta = (canCompareFull && prev.netSpend > 0) ? round2_(m.netSpend - prev.netSpend) : null;
    m.spendDeltaPct = (canCompareFull && prev.netSpend > 0) ? round2_(((m.netSpend - prev.netSpend) / prev.netSpend) * 100) : null;
    m.surplusDelta = (!hideIncome && canCompareFull && prev.surplus !== null) ? round2_(m.surplus - prev.surplus) : null;
    if (!hideIncome && m.surplus !== null) {
      runningNetWorthDelta = round2_(runningNetWorthDelta + m.surplus);
      m.cumulativeSurplus = runningNetWorthDelta;
    } else {
      m.cumulativeSurplus = null;
    }

    Object.keys(m.categories).forEach(cat => {
      const val = Math.max(0, round2_(m.categories[cat]));
      m.categories[cat] = val;
      if (!catTotalsAll[cat]) catTotalsAll[cat] = { category: cat, total: 0, byMonth: {} };
      catTotalsAll[cat].total = round2_(catTotalsAll[cat].total + val);
      catTotalsAll[cat].byMonth[m.period] = val;
    });

    Object.keys(m.items).forEach(ik => {
      const it = m.items[ik];
      it.amount = round2_(it.amount);
      if (!itemTotalsAll[ik]) itemTotalsAll[ik] = { category: it.category, merchant: it.merchant, total: 0, count: 0, byMonth: {} };
      itemTotalsAll[ik].total = round2_(itemTotalsAll[ik].total + it.amount);
      itemTotalsAll[ik].count += it.count;
      itemTotalsAll[ik].byMonth[m.period] = round2_((itemTotalsAll[ik].byMonth[m.period] || 0) + it.amount);
    });
  });

  const categoryComparison = Object.keys(catTotalsAll).map(k => catTotalsAll[k]).sort((a, b) => b.total - a.total);
  const itemComparison = Object.keys(itemTotalsAll).map(k => itemTotalsAll[k]).sort((a, b) => b.total - a.total).slice(0, 60);

  return {
    months: months,
    categoryComparison: categoryComparison,
    itemComparison: itemComparison
  };
}

function buildExecutiveInsights_(kpis, accounts, obligations, allTxns, hideIncome, modeTxns, period) {
  const cfg = getFinoraBenchmarksConfig_();
  const banks = (accounts || []).filter(a => isLiquidAccount_(a));
  const cards = (accounts || []).filter(a => a.group === 'Credit Card');
  const totalLiquid = round2_(banks.reduce((s, a) => s + (a.signedPosition || 0), 0));
  const totalCardDebt = round2_(cards.reduce((s, a) => s + (a.amount || 0), 0));
  const totalCardLimit = round2_(cards.reduce((s, a) => s + (a.creditLimit || 0), 0));
  const totalCardUtilPct = totalCardLimit > 0 ? round2_((totalCardDebt / totalCardLimit) * 100) : null;

  const confirmedObs = (obligations || []).filter(o => {
    const st = String(o.verificationStatus || '').trim().toUpperCase();
    return /\bCONFIRMED\b/.test(st) && !/\b(UNCONFIRMED|PENDING|EXCLUDED)\b/.test(st);
  });
  const unconfirmedObs = (obligations || []).filter(o => {
    const st = String(o.verificationStatus || '').trim().toUpperCase();
    return /\b(UNCONFIRMED|PENDING)\b/.test(st);
  });

  const confirmedMonthly = round2_(confirmedObs.reduce((s, o) => s + (Number(o.estimatedMonthly) || Number(o.typicalAmount) || 0), 0));
  const pendingMonthly = round2_(unconfirmedObs.reduce((s, o) => s + (Number(o.estimatedMonthly) || Number(o.typicalAmount) || 0), 0));
  const runwayMonths = confirmedMonthly > 0 ? round2_(totalLiquid / confirmedMonthly) : null;

  // Dynamic per-account buffer checks (zero hardcoded bank names!)
  const transferAlerts = [];
  banks.forEach(bankAcc => {
    if (bankAcc.group !== 'Bank Account') return;
    const codeKey = normalizeHeaderKey_(bankAcc.accountCode || '');
    const labelKey = normalizeHeaderKey_(bankAcc.label || '');
    const mappedMonthly = round2_(confirmedObs
      .filter(o => {
        const ev = normalizeHeaderKey_(o.evidence || '');
        if (!ev) return false;
        return (codeKey && ev.indexOf(codeKey) !== -1) || (labelKey && ev.indexOf(labelKey.split(' ')[0]) !== -1 && ev.indexOf('cc') === -1);
      })
      .reduce((s, o) => s + (Number(o.estimatedMonthly) || Number(o.typicalAmount) || 0), 0));

    if (mappedMonthly > 0 && bankAcc.amount < mappedMonthly) {
      const shortfall = round2_(mappedMonthly - bankAcc.amount + 5000);
      transferAlerts.push({
        severity: bankAcc.amount < mappedMonthly * 0.5 ? 'err' : 'warn',
        accountCode: bankAcc.accountCode,
        title: 'Low buffer on ' + bankAcc.label,
        detail: bankAcc.label + ' (' + formatNum_(bankAcc.amount) + ') is below mapped monthly commitments (' + formatNum_(mappedMonthly) + '). Suggested buffer top-up: ' + formatNum_(shortfall)
      });
    }
  });

  // 4 Config-Driven Efficiency Benchmark Ratios (NO card-settlement double-counting!)
  const inc = hideIncome ? 0 : (kpis.eligibleIncome || 0);
  const spend = kpis.netConsumption || 0;
  const inv = kpis.eligibleInvestments || 0;
  const genuineDebt = kpis.debtService || 0;
  const cardSettlements = kpis.cardSettlements || 0;
  // True cash outflow = Direct Consumption + Investments + Genuine Debt Service (card settlements settle already-counted consumption)
  const totalEconomicOutflow = round2_(spend + inv + genuineDebt);
  const cardShareOfSpendPct = spend > 0 ? round2_(Math.min(100, (cardSettlements / spend) * 100)) : null;

  const opRatio = (!hideIncome && inc > 0) ? round2_((spend / inc) * 100) : null;
  const sipRatio = (!hideIncome && inc > 0) ? round2_((inv / inc) * 100) : null;
  const debtRatio = (!hideIncome && inc > 0) ? round2_((genuineDebt / inc) * 100) : null;
  const retentionRatio = (!hideIncome && inc > 0) ? round2_(((inc - spend - genuineDebt) / inc) * 100) : null;

  const opT = cfg.opConsumptionTargetPct;
  const sipT = cfg.sipRateTargetPct;
  const debtT = cfg.debtBurdenTargetPct;
  const retT = cfg.cashRetentionTargetPct;

  const benchmarks = [
    {
      key: 'op_ratio',
      label: 'Operating Consumption',
      valuePct: opRatio,
      targetText: 'Target < ' + opT + '%',
      formula: 'Net Consumption ÷ Eligible Income',
      status: opRatio === null ? 'neutral' : (opRatio <= opT ? 'ok' : (opRatio <= opT + 20 ? 'warn' : 'err')),
      statusLabel: opRatio === null ? (hideIncome ? 'Private' : 'No Income') : (opRatio <= opT ? 'Healthy' : (opRatio <= opT + 20 ? 'Elevated' : 'High'))
    },
    {
      key: 'sip_ratio',
      label: 'Wealth / SIP Rate',
      valuePct: sipRatio,
      targetText: 'Target ≥ ' + sipT + '%',
      formula: 'Eligible Investments ÷ Eligible Income',
      status: sipRatio === null ? 'neutral' : (sipRatio >= sipT ? 'ok' : (sipRatio >= sipT * 0.65 ? 'warn' : 'err')),
      statusLabel: sipRatio === null ? (hideIncome ? 'Private' : 'No Income') : (sipRatio >= sipT ? 'On Target' : 'Below Target')
    },
    {
      key: 'debt_ratio',
      label: 'Genuine Debt Service',
      valuePct: debtRatio,
      targetText: 'Target < ' + debtT + '%',
      formula: 'Debt Service EMIs ÷ Eligible Income (excludes CC bill settlements)',
      status: debtRatio === null ? 'neutral' : (debtRatio <= debtT ? 'ok' : (debtRatio <= debtT + 15 ? 'warn' : 'err')),
      statusLabel: debtRatio === null ? (hideIncome ? 'Private' : 'No Income') : (debtRatio <= debtT ? 'Controlled' : 'High Burden')
    },
    {
      key: 'retention_ratio',
      label: 'Net Cash Retention',
      valuePct: retentionRatio,
      targetText: 'Target ≥ ' + retT + '%',
      formula: '(Eligible Income − Net Consumption − Debt Service) ÷ Eligible Income',
      status: retentionRatio === null ? 'neutral' : (retentionRatio >= retT ? 'ok' : (retentionRatio >= 0 ? 'warn' : 'err')),
      statusLabel: retentionRatio === null ? (hideIncome ? 'Private' : 'No Income') : (retentionRatio >= retT ? 'Strong' : (retentionRatio >= 0 ? 'Thin Buffer' : 'Deficit'))
    }
  ];

  // Cumulative Surplus across entire verified ledger using centralized classifyTransaction_
  const cumBucket = createEmptyAccounting_('ALL');
  (allTxns || []).forEach(t => applyTxnToBucket_(cumBucket, t));
  finalizeAccountingBucket_(cumBucket);
  const cumulativeSurplus = hideIncome ? null : cumBucket.operatingSurplus;

  const activeTxns = (allTxns || []).filter(t => !t.isExcluded);
  const confVals = activeTxns.map(t => t.categoryConfidence).filter(v => v !== null && v !== undefined && !isNaN(v));
  const avgConfidencePct = confVals.length ? round2_((confVals.reduce((s, v) => s + v, 0) / confVals.length) * 100) : null;
  const ruleMix = {};
  activeTxns.forEach(t => {
    const rt = t.ruleType || 'UNSPECIFIED';
    ruleMix[rt] = (ruleMix[rt] || 0) + 1;
  });

  return {
    cumulativeSurplus: cumulativeSurplus,
    salaryVsSpendGap: (!hideIncome && inc > 0) ? round2_(inc - spend) : null,
    livingExceedsSalaryPct: (!hideIncome && inc > 0 && spend > inc) ? round2_(((spend - inc) / inc) * 100) : 0,
    benchmarks: benchmarks,
    runway: {
      totalLiquidCash: totalLiquid,
      confirmedMonthly: confirmedMonthly,
      pendingMonthly: pendingMonthly,
      runwayMonths: runwayMonths,
      transferAlerts: transferAlerts
    },
    cardsSummary: {
      totalLiability: totalCardDebt,
      totalLimit: totalCardLimit,
      utilizationPct: totalCardUtilPct,
      cardSettlementsPeriod: cardSettlements,
      cardShareOfOutflowPct: cardShareOfSpendPct,
      totalEconomicOutflow: totalEconomicOutflow
    },
    ingestionHealth: {
      totalCanonical: activeTxns.length,
      avgConfidencePct: avgConfidencePct,
      ruleMix: ruleMix
    }
  };
}

function getFinoraBenchmarksConfig_() {
  const props = PropertiesService.getScriptProperties();
  const numProp = (k, defVal) => {
    const raw = finoraSetting_(props, k);
    if (raw === null || raw === undefined || String(raw).trim() === '') return defVal;
    const n = Number(raw);
    return isNaN(n) ? defVal : n;
  };
  return {
    opConsumptionTargetPct: numProp('FINORA_TARGET_OP_PCT', Number(FINORA_SCRIPT_DEFAULTS.FINORA_TARGET_OP_PCT)),
    sipRateTargetPct: numProp('FINORA_TARGET_SIP_PCT', Number(FINORA_SCRIPT_DEFAULTS.FINORA_TARGET_SIP_PCT)),
    debtBurdenTargetPct: numProp('FINORA_TARGET_DEBT_PCT', Number(FINORA_SCRIPT_DEFAULTS.FINORA_TARGET_DEBT_PCT)),
    cashRetentionTargetPct: numProp('FINORA_TARGET_RETENTION_PCT', Number(FINORA_SCRIPT_DEFAULTS.FINORA_TARGET_RETENTION_PCT)),
    smallTxnThreshold: numProp('FINORA_SMALL_TXN_THRESHOLD', Number(FINORA_SCRIPT_DEFAULTS.FINORA_SMALL_TXN_THRESHOLD)),
    unusualTxnMultiplier: numProp('FINORA_UNUSUAL_MULTIPLIER', Number(FINORA_SCRIPT_DEFAULTS.FINORA_UNUSUAL_MULTIPLIER)),
    unusualTxnMinAmount: numProp('FINORA_UNUSUAL_MIN_AMT', Number(FINORA_SCRIPT_DEFAULTS.FINORA_UNUSUAL_MIN_AMT)),
    minOperatingBuffer: numProp('FINORA_MIN_OPERATING_BUFFER', Number(FINORA_SCRIPT_DEFAULTS.FINORA_MIN_OPERATING_BUFFER)),
    savingsGoalAmount: numProp('FINORA_SAVINGS_GOAL_AMOUNT', Number(FINORA_SCRIPT_DEFAULTS.FINORA_SAVINGS_GOAL_AMOUNT)),
    savingsGoalLabel: String(finoraSetting_(props, 'FINORA_SAVINGS_GOAL_LABEL') || FINORA_SCRIPT_DEFAULTS.FINORA_SAVINGS_GOAL_LABEL).trim()
  };
}

function buildSpendingAndBudgetIntel_(monthTxns, allModeTxns, period, categories, categoryMap, monthlySummary, hideIncome, cfg, obligations) {
  const expenses = (monthTxns || []).filter(t => classifyTransaction_(t) === 'consumption');

  // 1. Recurring vs One-time
  let recurringSum = 0, recurringCount = 0, oneTimeSum = 0, oneTimeCount = 0;
  let smallSum = 0, smallCount = 0;
  expenses.forEach(t => {
    const amt = Math.abs(t.signedAmount);
    if (t.isRecurring) { recurringSum += amt; recurringCount++; }
    else { oneTimeSum += amt; oneTimeCount++; }
    if (amt <= cfg.smallTxnThreshold) { smallSum += amt; smallCount++; }
  });

  // 2. Prior-period merchant set & historical category averages (excluding current period)
  const priorMerchants = {};
  const histCatTotals = {};
  const histPeriodsByCat = {};
  const allPriorPeriods = {};

  (allModeTxns || []).forEach(t => {
    if (classifyTransaction_(t) !== 'consumption') return;
    const p = t.activePeriod || t.period;
    if (!p || p >= period) return;
    allPriorPeriods[p] = true;
    const mKey = String(t.merchantDisplay || '').trim().toLowerCase();
    if (mKey) priorMerchants[mKey] = true;
    const cat = t.category || 'Other';
    histCatTotals[cat] = (histCatTotals[cat] || 0) + Math.abs(t.signedAmount);
    if (!histPeriodsByCat[cat]) histPeriodsByCat[cat] = {};
    histPeriodsByCat[cat][p] = true;
  });

  const priorPeriodCount = Math.max(1, Object.keys(allPriorPeriods).length);

  // 3. New merchant detection
  const newMerchMap = {};
  expenses.forEach(t => {
    const mName = t.merchantDisplay || 'Unknown';
    const mKey = mName.toLowerCase();
    if (mKey && mKey !== 'unknown' && mKey !== 'unspecified' && !priorMerchants[mKey]) {
      if (!newMerchMap[mKey]) {
        newMerchMap[mKey] = { merchant: mName, category: t.category, total: 0, count: 0, sampleTxnId: t.transactionId };
      }
      newMerchMap[mKey].total = round2_(newMerchMap[mKey].total + Math.abs(t.signedAmount));
      newMerchMap[mKey].count++;
    }
  });
  const newMerchants = Object.keys(newMerchMap).map(k => newMerchMap[k]).sort((a, b) => b.total - a.total).slice(0, 8);

  // Build normalized set of known recurring commitment names from Config so fixed bills (like Rent/EMIs) are never flagged as unusual
  const knownCommitmentTokens = (obligations || []).map(o => normalizeHeaderKey_(o.name || '')).filter(Boolean);
  const isKnownCommitmentTxn = t => {
    if (t.isRecurring) return true;
    const mNorm = normalizeHeaderKey_(t.merchantDisplay || t.merchantRaw || '');
    if (!mNorm) return false;
    for (let i = 0; i < knownCommitmentTokens.length; i++) {
      const tok = knownCommitmentTokens[i];
      if (tok && (mNorm.indexOf(tok) !== -1 || tok.indexOf(mNorm) !== -1)) return true;
    }
    if (/\b(rent|emi|home loan|sip|lic)\b/.test(mNorm)) return true;
    return false;
  };

  // 4. Unusual spending detection (excludes recurring/Config fixed commitments; flags genuine one-off spikes)
  const catAvgTxn = {};
  (categories || []).forEach(c => {
    catAvgTxn[c.category] = c.count > 0 ? (c.grossExpenses / c.count) : 0;
  });
  const unusualTxns = expenses
    .filter(t => {
      if (isKnownCommitmentTxn(t)) return false;
      const amt = Math.abs(t.signedAmount);
      const avg = catAvgTxn[t.category] || 0;
      return amt >= cfg.unusualTxnMinAmount && (avg === 0 || amt >= avg * cfg.unusualTxnMultiplier);
    })
    .sort((a, b) => Math.abs(b.signedAmount) - Math.abs(a.signedAmount))
    .slice(0, 6)
    .map(t => ({
      transactionId: t.transactionId,
      date: t.dateStr,
      merchant: t.merchantDisplay,
      category: t.category,
      amount: round2_(Math.abs(t.signedAmount)),
      categoryAvg: round2_(catAvgTxn[t.category] || 0),
      ratio: catAvgTxn[t.category] > 0 ? round2_(Math.abs(t.signedAmount) / catAvgTxn[t.category]) : null
    }));

  // 5. Budget Pace & Category-at-Risk (comparing current spend vs historical monthly avg & Monthly Summary budget)
  const nowParts = Utilities.formatDate(new Date(), FINORA_TIMEZONE, 'yyyy-MM-dd').split('-');
  const todayPeriod = nowParts[0] + '-' + nowParts[1];
  const pParts = String(period || todayPeriod).split('-');
  const daysInMonth = new Date(Number(pParts[0]), Number(pParts[1]), 0).getDate() || 30;
  const elapsedDays = period === todayPeriod ? Math.max(1, Math.min(daysInMonth, Number(nowParts[2]))) : daysInMonth;
  const elapsedPct = round2_((elapsedDays / daysInMonth) * 100);

  const monthRow = (monthlySummary || []).find(ms => ms.period === period) || null;
  const totalCurrentSpend = round2_((categories || []).reduce((s, c) => s + (c.netConsumption || 0), 0));
  const projectedMonthEndSpend = elapsedDays < daysInMonth
    ? round2_((totalCurrentSpend / elapsedDays) * daysInMonth)
    : totalCurrentSpend;

  const categoryPace = (categories || []).slice(0, 10).map(c => {
    const histAvg = histCatTotals[c.category] ? round2_(histCatTotals[c.category] / priorPeriodCount) : null;
    const summaryBud = monthRow && monthRow.categoryTotals && monthRow.categoryTotals[c.category.toLowerCase()]
      ? monthRow.categoryTotals[c.category.toLowerCase()]
      : null;
    const baseline = histAvg || summaryBud || null;
    const pctUsed = baseline && baseline > 0 ? round2_((c.netConsumption / baseline) * 100) : null;
    const status = pctUsed === null ? 'neutral' : (pctUsed > 115 ? 'err' : (pctUsed > Math.max(85, elapsedPct + 10) ? 'warn' : 'ok'));
    return {
      category: c.category,
      actual: c.netConsumption,
      historicalAvg: histAvg,
      baseline: baseline,
      pctOfBaseline: pctUsed,
      status: status
    };
  });

  const categoriesAtRisk = categoryPace.filter(cp => cp.status === 'err' || cp.status === 'warn');

  // Separate exceptional one-off expenses (medical, festival, travel, annual insurance) from recurring baseline spending
  const oneOffRe = /\b(hospital|medical|clinic|diagnostic|surgery|pharmacy|doctor|festival|diwali|dussehra|holi|pongal|ugadi|wedding|gift|flight|indigo|irctc|resort|hotel|vacation|holiday|travel|annual insurance|policy renewal|appliance|laptop|phone)\b/i;
  const oneOffList = expenses.filter(t => {
    if (isKnownCommitmentTxn(t)) return false;
    const hay = [t.merchantDisplay, t.category, t.purpose].join(' ');
    return oneOffRe.test(hay) || /\bone[-\s]?off\b/i.test(t.purpose || '');
  });
  const oneOffTotal = round2_(oneOffList.reduce((s, t) => s + Math.abs(t.signedAmount), 0));
  const baselineExclOneOffs = Math.max(0, round2_(totalCurrentSpend - oneOffTotal));

  // Deterministic "02 · Why did it happen?" finding vs 6-month equivalent-window average + dominant merchant
  let whyFinding = null;
  const isPartialWhy = elapsedDays < daysInMonth;
  const sixMoBack = shiftPeriod_(period, -6);
  const sixMoCatTotals = {};
  const sixMoPeriodsSet = {};
  (allModeTxns || []).forEach(t => {
    if (classifyTransaction_(t) !== 'consumption') return;
    const p = t.activePeriod || t.period;
    if (!p || p >= period || p < sixMoBack) return;
    if (isPartialWhy && t.dateStr && /^\d{4}-\d{2}-\d{2}$/.test(t.dateStr)) {
      const dom = Number(t.dateStr.split('-')[2]) || 1;
      if (dom > elapsedDays) return; // Fair Day 1..elapsedDays MTD-to-MTD comparison!
    }
    sixMoPeriodsSet[p] = true;
    const c = t.category || 'Other';
    sixMoCatTotals[c] = (sixMoCatTotals[c] || 0) + Math.abs(t.signedAmount);
  });
  const sixMoCount = Object.keys(sixMoPeriodsSet).length;
  const candidateDrivers = (categories || []).map(c => {
    const avg6 = sixMoCount > 0 && sixMoCatTotals[c.category] ? round2_(sixMoCatTotals[c.category] / sixMoCount) : null;
    const deltaAmt = avg6 !== null ? round2_(c.netConsumption - avg6) : null;
    const deltaPct = avg6 !== null && avg6 >= 500 ? Math.round(((c.netConsumption - avg6) / avg6) * 100) : null;
    const merchTotals = {};
    expenses.forEach(t => {
      if (t.category !== c.category) return;
      const mn = t.merchantDisplay || 'Unknown';
      merchTotals[mn] = (merchTotals[mn] || 0) + Math.abs(t.signedAmount);
    });
    const topM = Object.keys(merchTotals)
      .map(m => ({ merchant: m, amount: round2_(merchTotals[m]) }))
      .sort((a, b) => b.amount - a.amount)[0] || null;
    return {
      category: c.category,
      currentAmount: c.netConsumption,
      sixMonthAvg: avg6,
      sixMonthSampleCount: sixMoCount,
      isMtdEquivalent: isPartialWhy,
      elapsedDays: elapsedDays,
      deltaAmount: deltaAmt,
      deltaPct: deltaPct,
      sharePct: c.sharePct,
      topMerchant: topM ? topM.merchant : '',
      topMerchantAmount: topM ? topM.amount : 0,
      topMerchantShareOfCatPct: (topM && c.netConsumption > 0) ? Math.round((topM.amount / c.netConsumption) * 100) : 0
    };
  });
  // Require material spend (>= ₹1,500) and meaningful delta (>= ₹1,000, >= 15%) before calling out a spike
  const risingDriver = candidateDrivers
    .filter(d => d.currentAmount >= 1500 && d.deltaAmount !== null && d.deltaAmount >= 1000 && d.deltaPct !== null && d.deltaPct >= 15 && String(d.category || '').toLowerCase() !== 'miscellaneous')
    .sort((a, b) => b.deltaAmount - a.deltaAmount)[0];
  whyFinding = risingDriver || candidateDrivers[0] || null;

  return {
    whyFinding: whyFinding,
    oneOffExceptions: {
      total: oneOffTotal,
      count: oneOffList.length,
      baselineExcludingOneOffs: baselineExclOneOffs,
      items: oneOffList.slice(0, 6).map(t => ({
        transactionId: t.transactionId,
        date: t.dateStr,
        merchant: t.merchantDisplay,
        category: t.category,
        amount: round2_(Math.abs(t.signedAmount)),
        note: t.purpose || ''
      }))
    },
    recurringVsOneTime: {
      recurringAmount: round2_(recurringSum),
      recurringCount: recurringCount,
      oneTimeAmount: round2_(oneTimeSum),
      oneTimeCount: oneTimeCount
    },
    smallTxns: {
      threshold: cfg.smallTxnThreshold,
      count: smallCount,
      total: round2_(smallSum),
      sharePct: totalCurrentSpend > 0 ? round2_((smallSum / totalCurrentSpend) * 100) : 0
    },
    newMerchants: newMerchants,
    unusualTxns: unusualTxns,
    pace: (function() {
      const prevPeriod = shiftPeriod_(period, -1);
      let prevMtdSpend = 0;
      (allModeTxns || []).forEach(t => {
        if (classifyTransaction_(t) !== 'consumption') return;
        if ((t.activePeriod || t.period) !== prevPeriod) return;
        const dom = t.dateStr && /^\d{4}-\d{2}-\d{2}$/.test(t.dateStr) ? Number(t.dateStr.split('-')[2]) : 1;
        if (dom <= elapsedDays) prevMtdSpend += Math.abs(t.signedAmount);
      });
      prevMtdSpend = round2_(prevMtdSpend);
      const mtdDelta = prevMtdSpend > 0 ? round2_(totalCurrentSpend - prevMtdSpend) : null;
      const mtdDeltaPct = prevMtdSpend > 0 ? round2_(((totalCurrentSpend - prevMtdSpend) / prevMtdSpend) * 100) : null;
      return {
        daysInMonth: daysInMonth,
        elapsedDays: elapsedDays,
        elapsedPct: elapsedPct,
        currentSpend: totalCurrentSpend,
        projectedMonthEndSpend: projectedMonthEndSpend,
        prevMtdSpend: prevMtdSpend,
        mtdDelta: mtdDelta,
        mtdDeltaPct: mtdDeltaPct,
        isPartial: period === todayPeriod
      };
    })(),
    categoryPace: categoryPace,
    categoriesAtRisk: categoriesAtRisk
  };
}

function precomputeWealthBase_(accounts, obligations, allTxns) {
  const banks = (accounts || []).filter(a => isLiquidAccount_(a));
  const cards = (accounts || []).filter(a => a.group === 'Credit Card');
  const verifiedLiquid = round2_(banks.filter(b => b.balanceVerification === 'Verified').reduce((s, a) => s + (a.signedPosition || 0), 0));
  const estimatedLiquid = round2_(banks.filter(b => b.balanceVerification !== 'Verified').reduce((s, a) => s + (a.signedPosition || 0), 0));
  const liquidAssets = round2_(verifiedLiquid + estimatedLiquid);
  const cardLiabilities = round2_(cards.reduce((s, a) => s + (a.amount || 0), 0));

  let cumulativeInvestments = 0;
  let cumulativeDebtPaid = 0;
  const currentPeriod = getCurrentPeriodKolkata_();
  const livingByMonth = {};

  (allTxns || []).forEach(t => {
    const cls = classifyTransaction_(t);
    if (cls === 'excluded') return;
    const amt = Math.abs(t.signedAmount);
    if (cls === 'investment') {
      cumulativeInvestments += amt;
    } else if (cls === 'debt_service') {
      cumulativeDebtPaid += amt;
    } else if (cls === 'consumption' && t.period) {
      livingByMonth[t.period] = (livingByMonth[t.period] || 0) + amt;
    } else if (cls === 'refund' && t.period) {
      livingByMonth[t.period] = (livingByMonth[t.period] || 0) - amt;
    }
  });

  // Prefer completed months for avgMonthlyLiving so a partial month doesn't artificially lower average living cost
  const allMonthKeys = Object.keys(livingByMonth).filter(p => livingByMonth[p] > 0);
  const completedKeys = allMonthKeys.filter(p => p !== currentPeriod);
  const sampleKeys = completedKeys.length ? completedKeys : allMonthKeys;
  const avgMonthlyLiving = sampleKeys.length
    ? round2_(sampleKeys.reduce((s, p) => s + Math.max(0, livingByMonth[p]), 0) / sampleKeys.length)
    : null;

  const confirmedObs = (obligations || []).filter(o => {
    const st = String(o.verificationStatus || '').trim().toUpperCase();
    return /\bCONFIRMED\b/.test(st) && !/\b(UNCONFIRMED|PENDING|EXCLUDED)\b/.test(st);
  });
  const confirmedMonthly = round2_(confirmedObs.reduce((s, o) => s + (Number(o.estimatedMonthly) || Number(o.typicalAmount) || 0), 0));

  const totalTrackedAssets = round2_(liquidAssets + cumulativeInvestments);
  const trackedNetWorth = round2_(totalTrackedAssets - cardLiabilities);

  return {
    liquidAssets: liquidAssets,
    verifiedLiquidAssets: verifiedLiquid,
    estimatedLiquidAssets: estimatedLiquid,
    trackedInvestments: round2_(cumulativeInvestments),
    totalTrackedAssets: totalTrackedAssets,
    creditCardLiabilities: cardLiabilities,
    totalTrackedLiabilities: cardLiabilities,
    trackedNetWorth: trackedNetWorth,
    cumulativeDebtServiced: round2_(cumulativeDebtPaid),
    emergencyReserveMonthsCommitted: confirmedMonthly > 0 ? round2_(liquidAssets / confirmedMonthly) : null,
    emergencyReserveMonthsLiving: (avgMonthlyLiving !== null && avgMonthlyLiving > 0) ? round2_(liquidAssets / avgMonthlyLiving) : null,
    avgMonthlyLiving: avgMonthlyLiving,
    avgMonthlyLivingSampleCount: sampleKeys.length,
    confirmedMonthly: confirmedMonthly
  };
}

function finalizeWealthIntelligence_(base, kpis, hideIncome) {
  const inc = hideIncome ? 0 : (kpis.eligibleIncome || 0);
  const savingsRatePct = (!hideIncome && inc > 0) ? round2_(((inc - (kpis.netConsumption || 0) - (kpis.debtService || 0)) / inc) * 100) : null;
  const investRatePct = (!hideIncome && inc > 0) ? round2_(((kpis.eligibleInvestments || 0) / inc) * 100) : null;
  const debtBurdenPct = (!hideIncome && inc > 0) ? round2_(((kpis.debtService || 0) / inc) * 100) : null;

  return {
    liquidAssets: base.liquidAssets,
    verifiedLiquidAssets: base.verifiedLiquidAssets,
    estimatedLiquidAssets: base.estimatedLiquidAssets,
    trackedInvestments: base.trackedInvestments,
    totalTrackedAssets: base.totalTrackedAssets,
    creditCardLiabilities: base.creditCardLiabilities,
    totalTrackedLiabilities: base.totalTrackedLiabilities,
    trackedNetWorth: base.trackedNetWorth,
    cumulativeDebtServiced: base.cumulativeDebtServiced,
    savingsRatePct: savingsRatePct,
    investRatePct: investRatePct,
    debtBurdenPct: debtBurdenPct,
    emergencyReserveMonthsCommitted: base.emergencyReserveMonthsCommitted,
    emergencyReserveMonthsLiving: base.emergencyReserveMonthsLiving,
    avgMonthlyLiving: base.avgMonthlyLiving,
    avgMonthlyLivingSampleCount: base.avgMonthlyLivingSampleCount,
    confirmedMonthly: base.confirmedMonthly,
    basisNote: 'Net Worth = (Live Bank & Wallet Balances + Cumulative Ledger SIP/Investment Contributions) − Credit Card Liabilities. Excludes unrecorded external assets/loans and market valuation gains.'
  };
}

function buildCashFlowForecast_(accounts, obligations, allTxns, hideIncome, cfg) {
  const banks = (accounts || []).filter(a => isLiquidAccount_(a));
  const cards = (accounts || []).filter(a => a.group === 'Credit Card');
  const currentLiquid = round2_(banks.reduce((s, a) => s + (a.signedPosition || 0), 0));
  const currentCardDue = round2_(cards.reduce((s, a) => s + (a.amount || 0), 0));

  const salaryTxns = (allTxns || []).filter(t =>
    classifyTransaction_(t) === 'eligible_income' && t.signedAmount > 20000
  ).sort((a, b) => b.sortTs - a.sortTs);

  const estimatedSalary = (!hideIncome && salaryTxns.length) ? round2_(salaryTxns[0].signedAmount) : 0;
  const salaryDay = salaryTxns.length && salaryTxns[0].dateStr ? Number(salaryTxns[0].dateStr.split('-')[2]) || 30 : 30;

  // Helper: link a recurring commitment to its most recent real Transaction Log ID
  const sortedActiveTxns = (allTxns || []).filter(t => !t.isExcluded).sort((a, b) => b.sortTs - a.sortTs);
  function findLinkedTxnIdForOblig_(o) {
    const oNorm = normalizeHeaderKey_(o.name || '');
    if (!oNorm) return '';
    for (let i = 0; i < sortedActiveTxns.length; i++) {
      const t = sortedActiveTxns[i];
      const mNorm = normalizeHeaderKey_(t.merchantDisplay || t.merchantRaw || '');
      if (mNorm && (mNorm.indexOf(oNorm) !== -1 || oNorm.indexOf(mNorm) !== -1)) {
        return t.transactionId || '';
      }
    }
    return '';
  }

  const confirmedObs = (obligations || []).filter(o => {
    const st = String(o.verificationStatus || '').trim().toUpperCase();
    return /\bCONFIRMED\b/.test(st) && !/\b(UNCONFIRMED|PENDING|EXCLUDED)\b/.test(st);
  }).map((o, idx) => Object.assign({}, o, {
    commitmentId: o.commitmentId || ('CMT-' + (idx + 1)),
    linkedTxnId: findLinkedTxnIdForOblig_(o)
  }));

  const unconfirmedObs = (obligations || []).filter(o => {
    const st = String(o.verificationStatus || '').trim().toUpperCase();
    return /\b(UNCONFIRMED|PENDING)\b/.test(st);
  }).map((o, idx) => Object.assign({}, o, {
    commitmentId: o.commitmentId || ('CMT-U' + (idx + 1)),
    linkedTxnId: findLinkedTxnIdForOblig_(o)
  }));

  // Compute baseline non-recurring daily variable spend over ACTUAL calendar days in the last 60-day window (not active-spend days!)
  const now = new Date();
  const baseDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const cutoffTs = baseDate.getTime() - 60 * 86400000;
  const fixedObTokens = confirmedObs.map(o => normalizeHeaderKey_(o.name || '')).filter(Boolean);
  const nonRecExp = (allTxns || []).filter(t => {
    if (classifyTransaction_(t) !== 'consumption' || t.isRecurring || t.sortTs < cutoffTs) return false;
    const absA = Math.abs(t.signedAmount);
    if (absA >= 10000) return false; // exclude large one-off spikes from everyday variable burn
    const mn = normalizeHeaderKey_(t.merchantDisplay || t.merchantRaw || '');
    if (mn && fixedObTokens.some(tok => mn.indexOf(tok) !== -1 || tok.indexOf(mn) !== -1)) return false;
    return true;
  });
  let minTs = baseDate.getTime();
  let varSum = 0;
  nonRecExp.forEach(t => {
    varSum += Math.abs(t.signedAmount);
    if (t.sortTs > 0 && t.sortTs < minTs) minTs = t.sortTs;
  });
  const calendarDaysObserved = Math.max(14, Math.min(60, Math.round((baseDate.getTime() - minTs) / 86400000) + 1));
  const estDailyVariable = nonRecExp.length ? round2_(varSum / calendarDaysObserved) : 0;

  const milestones = { 7: null, 30: null, 60: null, 90: null };
  let running = currentLiquid;
  let runningWithPending = currentLiquid;
  let lowestBal = currentLiquid;
  let lowestDate = Utilities.formatDate(baseDate, FINORA_TIMEZONE, 'yyyy-MM-dd');
  let lowest30dBal = currentLiquid;
  let lowest30dDate = lowestDate;
  const upcomingEvents = [];
  const dailyAll = [];
  const dipCandidates = [];

  for (let d = 1; d <= 90; d++) {
    const dt = new Date(baseDate.getTime() + d * 86400000);
    const iso = Utilities.formatDate(dt, FINORA_TIMEZONE, 'yyyy-MM-dd');
    const dom = dt.getDate();
    const lastDom = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
    let dayDelta = -estDailyVariable;
    let dayPendingDelta = 0;
    let dayInflow = 0;
    let dayCommitOut = 0;
    const dayEvents = [];
    const dayCommitHits = [];

    if (!hideIncome && estimatedSalary > 0 && dom === Math.min(salaryDay, lastDom)) {
      dayDelta += estimatedSalary;
      dayInflow += estimatedSalary;
      dayEvents.push({ label: 'Salary Expected', amount: estimatedSalary, kind: 'inflow' });
      if (d <= 45) {
        upcomingEvents.push({
          date: iso, label: 'Expected Salary Credit', amount: estimatedSalary,
          kind: 'income', commitmentId: 'INCOME-SALARY',
          linkedTxnId: salaryTxns.length ? (salaryTxns[0].transactionId || '') : '',
          confidence: 'Estimated (Historical)'
        });
      }
    }

    confirmedObs.forEach(o => {
      const dueDay = o.nextPaymentDate && /^\d{4}-\d{2}-\d{2}$/.test(o.nextPaymentDate) ? Number(o.nextPaymentDate.split('-')[2]) : 1;
      const cad = String(o.cadence || 'Monthly').toLowerCase();
      const amt = Number(o.typicalAmount) || Number(o.estimatedMonthly) || 0;
      if (amt <= 0) return;
      let hits = false;
      if (cad.indexOf('quarter') !== -1 || cad.indexOf('annual') !== -1 || cad.indexOf('year') !== -1) {
        hits = o.nextPaymentDate === iso;
      } else {
        hits = dom === Math.min(dueDay, lastDom);
      }
      if (hits) {
        dayDelta -= amt;
        dayCommitOut += amt;
        dayEvents.push({ label: o.name, amount: -round2_(amt), kind: 'commitment' });
        dayCommitHits.push({
          commitmentId: o.commitmentId,
          name: o.name,
          amount: round2_(amt),
          category: o.category || '',
          account: o.evidence || '',
          linkedTxnId: o.linkedTxnId || ''
        });
        if (d <= 45) {
          upcomingEvents.push({
            date: iso, label: o.name, amount: -amt, kind: 'commitment',
            commitmentId: o.commitmentId, linkedTxnId: o.linkedTxnId || '',
            account: o.evidence || '', confidence: 'Confirmed'
          });
        }
      }
    });

    unconfirmedObs.forEach(o => {
      const dueDay = o.nextPaymentDate && /^\d{4}-\d{2}-\d{2}$/.test(o.nextPaymentDate) ? Number(o.nextPaymentDate.split('-')[2]) : 15;
      const amt = Number(o.typicalAmount) || Number(o.estimatedMonthly) || 0;
      if (amt > 0 && dom === Math.min(dueDay, lastDom)) {
        dayPendingDelta -= amt;
        if (d <= 35) {
          upcomingEvents.push({
            date: iso, label: o.name + ' (Unconfirmed)', amount: -amt, kind: 'unconfirmed',
            commitmentId: o.commitmentId, linkedTxnId: o.linkedTxnId || '',
            confidence: 'Unconfirmed'
          });
        }
      }
    });

    if (currentCardDue > 0 && d === 15) {
      dayDelta -= currentCardDue;
      dayCommitOut += currentCardDue;
      dayEvents.push({ label: 'Credit Card Settlement', amount: -round2_(currentCardDue), kind: 'card_settlement' });
      dayCommitHits.push({
        commitmentId: 'CMT-CARD-DUE',
        name: 'Credit Card Settlement',
        amount: round2_(currentCardDue),
        category: 'Credit card payments',
        account: 'Credit Cards',
        linkedTxnId: ''
      });
      upcomingEvents.push({
        date: iso, label: 'Open Card Balance Settlement', amount: -currentCardDue,
        kind: 'card_settlement', commitmentId: 'CMT-CARD-DUE', linkedTxnId: '',
        confidence: 'Actual Liability'
      });
    }

    running = round2_(running + dayDelta);
    runningWithPending = round2_(runningWithPending + dayDelta + dayPendingDelta);
    if (running < lowestBal) { lowestBal = running; lowestDate = iso; }
    if (d <= 30 && running < lowest30dBal) { lowest30dBal = running; lowest30dDate = iso; }

    if (dayCommitHits.length) {
      const totalDrop = round2_(dayCommitHits.reduce((s, h) => s + h.amount, 0));
      dipCandidates.push({
        dayOffset: d,
        date: iso,
        balanceAfter: running,
        totalDrop: totalDrop,
        label: dayCommitHits.map(h => h.name).slice(0, 2).join(' + ') + (dayCommitHits.length > 2 ? (' +' + (dayCommitHits.length - 2)) : ''),
        commitments: dayCommitHits
      });
    }

    if (d === 7 || d === 30 || d === 60 || d === 90) {
      milestones[d] = {
        horizonDays: d,
        date: iso,
        projectedConfirmed: running,
        projectedWithUnconfirmed: runningWithPending,
        deltaFromToday: round2_(running - currentLiquid)
      };
    }
    const weatherCond = running < cfg.minOperatingBuffer
      ? 'red'
      : (dayInflow > 0 ? 'blue' : (dayCommitOut >= 3000 || dayCommitHits.length > 0 ? 'amber' : 'green'));
    dailyAll.push({
      dayOffset: d, date: iso, confirmed: running, withPending: runningWithPending,
      hasDip: dayCommitHits.length > 0, inflow: round2_(dayInflow), commitOut: round2_(dayCommitOut),
      events: dayEvents, condition: weatherCond
    });
  }

  // Pick top 4 most impactful dip annotations (prioritizing lowest balance day & largest commitment clusters within 60d)
  const sortedDips = dipCandidates
    .slice()
    .sort((a, b) => {
      const aIsLow = a.date === lowestDate ? 1 : 0;
      const bIsLow = b.date === lowestDate ? 1 : 0;
      if (aIsLow !== bIsLow) return bIsLow - aIsLow;
      return b.totalDrop - a.totalDrop;
    });
  const dipAnnotations = [];
  const usedDipDates = {};
  for (let i = 0; i < sortedDips.length && dipAnnotations.length < 4; i++) {
    const dc = sortedDips[i];
    if (usedDipDates[dc.date]) continue;
    usedDipDates[dc.date] = true;
    dipAnnotations.push(dc);
  }
  dipAnnotations.sort((a, b) => a.date.localeCompare(b.date));

  const includeDateSet = {};
  includeDateSet[lowestDate] = true;
  dipAnnotations.forEach(da => { includeDateSet[da.date] = true; });

  const dailySeries = dailyAll
    .filter(pt => pt.dayOffset % 3 === 0 || pt.dayOffset === 1 || pt.dayOffset === 7 || pt.dayOffset === 30 || pt.dayOffset === 60 || pt.dayOffset === 90 || includeDateSet[pt.date])
    .map(pt => ({ date: pt.date, confirmed: pt.confirmed, withPending: pt.withPending }));

  const weatherDays = dailyAll.map(pt => ({
    dayOffset: pt.dayOffset,
    date: pt.date,
    balance: pt.confirmed,
    inflow: pt.inflow,
    commitOut: pt.commitOut,
    condition: pt.condition,
    events: pt.events
  }));
  const confirmedMonthlySum = round2_(confirmedObs.reduce((s, o) => s + (Number(o.estimatedMonthly) || Number(o.typicalAmount) || 0), 0));
  const estMonthlyTotalOut = round2_(confirmedMonthlySum + estDailyVariable * 30);
  const timingMismatch = Boolean(!hideIncome && estimatedSalary > estMonthlyTotalOut && lowestBal < cfg.minOperatingBuffer);

  return {
    actualTodayLiquid: currentLiquid,
    milestones: [milestones[7], milestones[30], milestones[60], milestones[90]],
    dailySeries: dailySeries,
    weatherDays: weatherDays,
    timingMismatch: timingMismatch,
    dipAnnotations: dipAnnotations,
    lowestProjectedBalance: lowestBal,
    lowestProjectedDate: lowestDate,
    lowest30dBalance: lowest30dBal,
    lowest30dDate: lowest30dDate,
    shortfallRisk: lowestBal < cfg.minOperatingBuffer,
    minOperatingBuffer: cfg.minOperatingBuffer,
    upcomingEvents: upcomingEvents.slice(0, 14),
    assumptions: {
      estimatedMonthlySalary: hideIncome ? null : estimatedSalary,
      salaryDayOfMonth: hideIncome ? null : salaryDay,
      estimatedDailyVariableSpend: estDailyVariable,
      variableObservationDays: calendarDaysObserved,
      minOperatingBuffer: cfg.minOperatingBuffer,
      confirmedMonthlyCommitments: round2_(confirmedObs.reduce((s, o) => s + (Number(o.estimatedMonthly) || Number(o.typicalAmount) || 0), 0)),
      unconfirmedMonthlyPipeline: round2_(unconfirmedObs.reduce((s, o) => s + (Number(o.estimatedMonthly) || Number(o.typicalAmount) || 0), 0)),
      confidenceLabel: salaryTxns.length >= 2 ? 'Medium-High (' + salaryTxns.length + ' salary cycles + ' + calendarDaysObserved + 'd burn window)' : 'Low-Medium (Limited history)'
    }
  };
}

function buildSalaryBurnDown_(monthTxns, kpis, obligations, period, hideIncome) {
  const nowParts = Utilities.formatDate(new Date(), FINORA_TIMEZONE, 'yyyy-MM-dd').split('-');
  const todayPeriod = nowParts[0] + '-' + nowParts[1];
  const pParts = String(period || todayPeriod).split('-');
  const daysInMonth = new Date(Number(pParts[0]), Number(pParts[1]), 0).getDate() || 30;
  const elapsedDays = period === todayPeriod ? Math.max(1, Math.min(daysInMonth, Number(nowParts[2]))) : daysInMonth;
  const remainingDays = Math.max(1, daysInMonth - elapsedDays + 1);

  const salaryPool = hideIncome ? 0 : (kpis.eligibleIncome || 0);
  const confirmedObs = (obligations || []).filter(o => {
    const st = String(o.verificationStatus || '').trim().toUpperCase();
    return /\bCONFIRMED\b/.test(st) && !/\b(UNCONFIRMED|PENDING|EXCLUDED)\b/.test(st);
  });

  // Only count commitments actually DUE in this reporting period (skip quarterly/annual bills due in future months!)
  const dueThisPeriodObs = confirmedObs.filter(o => {
    const cad = String(o.cadence || 'Monthly').toLowerCase();
    if (cad.indexOf('quarter') !== -1 || cad.indexOf('annual') !== -1 || cad.indexOf('year') !== -1) {
      return o.nextPaymentDate && o.nextPaymentDate.slice(0, 7) === period;
    }
    return true;
  });

  const knownTokens = dueThisPeriodObs.map(o => ({
    name: o.name,
    norm: normalizeHeaderKey_(o.name || ''),
    dueAmt: Number(o.typicalAmount) || Number(o.estimatedMonthly) || 0,
    isSip: String(o.category || '').toLowerCase().indexOf('invest') !== -1,
    paid: false
  }));

  const dailyFixed = new Array(daysInMonth + 1).fill(0);
  const dailyInvest = new Array(daysInMonth + 1).fill(0);
  const dailyVar = new Array(daysInMonth + 1).fill(0);

  let totalFixed = 0, totalInvest = 0, totalVar = 0;

  (monthTxns || []).forEach(t => {
    const cls = classifyTransaction_(t);
    if (cls === 'excluded' || cls === 'card_settlement' || cls === 'internal_transfer' || cls === 'external_transfer' || cls === 'eligible_income' || cls === 'reimbursement' || cls === 'other_inflow') return;
    const dom = (t.dateStr && /^\d{4}-\d{2}-\d{2}$/.test(t.dateStr)) ? Math.max(1, Math.min(daysInMonth, Number(t.dateStr.split('-')[2]))) : 1;
    const amt = Math.abs(t.signedAmount);
    const mNorm = normalizeHeaderKey_(t.merchantDisplay || t.merchantRaw || '');
    const fullHintNorm = normalizeHeaderKey_((t.merchantDisplay || '') + ' ' + (t.merchantRaw || '') + ' ' + (t.purpose || '') + ' ' + (t.counterparty || ''));

    let matchedOb = null;
    for (let i = 0; i < knownTokens.length; i++) {
      const kt = knownTokens[i];
      if (!kt.norm) continue;
      if ((mNorm && (mNorm.indexOf(kt.norm) !== -1 || kt.norm.indexOf(mNorm) !== -1)) ||
          (fullHintNorm && fullHintNorm.indexOf(kt.norm) !== -1)) {
        kt.paid = true;
        matchedOb = kt;
      }
    }

    if (cls === 'investment') {
      dailyInvest[dom] += amt;
      totalInvest += amt;
      // Also mark SIP commitment paid if investment amount matches within 10%
      knownTokens.forEach(kt => {
        if (kt.isSip && !kt.paid && kt.dueAmt > 0 && Math.abs(amt - kt.dueAmt) <= kt.dueAmt * 0.10) kt.paid = true;
      });
    } else if (cls === 'refund') {
      dailyVar[dom] -= amt;
      totalVar -= amt;
    } else if (cls === 'debt_service' || t.isRecurring || matchedOb || /\b(rent|emi|home loan)\b/.test(mNorm)) {
      dailyFixed[dom] += amt;
      totalFixed += amt;
    } else if (cls === 'consumption') {
      dailyVar[dom] += amt;
      totalVar += amt;
    }
  });

  // Reconcile cumulative investment/SIP spend against SIP commitments so completed SIPs (Mutual Funds/PPF) are never double-subtracted
  const unpaidNonSipObs = round2_(knownTokens.filter(k => !k.paid && !k.isSip).reduce((s, k) => s + k.dueAmt, 0));
  const totalSipCommitted = round2_(knownTokens.filter(k => k.isSip).reduce((s, k) => s + k.dueAmt, 0));
  const unpaidSipObs = Math.max(0, round2_(totalSipCommitted - totalInvest));
  const remainingConfirmedObs = round2_(unpaidNonSipObs + unpaidSipObs);
  const days = [];
  const remainingSeries = [];
  const idealSeries = [];
  let cumOut = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    days.push('D' + d);
    const ideal = hideIncome ? null : round2_(salaryPool * (1 - (d / daysInMonth)));
    idealSeries.push(ideal);
    if (d <= elapsedDays) {
      cumOut += (dailyFixed[d] + dailyInvest[d] + dailyVar[d]);
      remainingSeries.push(hideIncome ? null : round2_(salaryPool - cumOut));
    } else {
      remainingSeries.push(null);
    }
  }

  const totalSpentOut = round2_(totalFixed + totalInvest + Math.max(0, totalVar));
  const unpaidDueThisPeriod = period === todayPeriod ? remainingConfirmedObs : 0;
  const remainingAfterCommitted = hideIncome ? null : round2_(salaryPool - totalSpentOut - unpaidDueThisPeriod);
  const safeDailyAllowance = (!hideIncome && remainingAfterCommitted !== null && salaryPool > 0)
    ? round2_(Math.max(0, remainingAfterCommitted) / remainingDays)
    : null;
  const burnPct = (!hideIncome && salaryPool > 0) ? round2_((totalSpentOut / salaryPool) * 100) : null;

  return {
    period: period,
    isPartial: period === todayPeriod,
    daysInMonth: daysInMonth,
    elapsedDays: elapsedDays,
    remainingDays: remainingDays,
    salaryPool: hideIncome ? null : round2_(salaryPool),
    fixedCommittedSpent: round2_(totalFixed),
    investSpent: round2_(totalInvest),
    variableSpent: Math.max(0, round2_(totalVar)),
    totalOutflowFromSalary: totalSpentOut,
    remainingUnpaidCommitments: unpaidDueThisPeriod,
    remainingSafePool: remainingAfterCommitted,
    safeDailyAllowance: safeDailyAllowance,
    burnPct: burnPct,
    days: days,
    remainingSeries: remainingSeries,
    idealSeries: idealSeries,
    formulaNote: '(Base Salary − Spent So Far − Unpaid Monthly Commitments Due This Month) ÷ Remaining Days'
  };
}


function extractMindfulTag_(notesStr) {
  const s = String(notesStr || '');
  if (/\[Purposeful\]|👍\s*Purposeful/i.test(s)) return 'purposeful';
  if (/\[Impulse\]|⚡\s*Impulse/i.test(s)) return 'impulse';
  return '';
}

/**
 * FINORA — Life-centred financial intelligence:
 * Computes the 4 Connected Dimensions (Security, Growth, Living, Giving),
 * user-confirmed Mindful tags (NEVER auto-guessed), objectively verifiable
 * Thumbs-Up Jar wins, and non-shaming Recovery guidance.
 */
function buildMindfulIntelligence_(monthTxns, kpis, wealthIntel, salaryBurn, spendIntel, accounts, dataIntegrity, hideIncome) {
  let securityAmt = 0;
  let growthAmt = round2_(kpis.eligibleInvestments || 0);
  let livingAmt = 0;
  let givingAmt = 0;
  let purposefulCount = 0;
  let impulseCount = 0;
  let purposefulAmt = 0;
  let impulseAmt = 0;

  const securityCats = {
    'housing & utilities': true,
    'bills & subscription': true,
    'debt service': true,
    'insurance': true,
    'taxes & compliance': true
  };
  const givingCats = {
    'family & household': true,
    'giving & generosity': true,
    'charity & donations': true,
    'donations': true
  };

  (monthTxns || []).forEach(t => {
    if (t.isExcluded) return;
    const tag = extractMindfulTag_(t.purpose);
    const absAmt = Math.abs(t.signedAmount || 0);
    if (tag === 'purposeful') { purposefulCount++; purposefulAmt += absAmt; }
    else if (tag === 'impulse') { impulseCount++; impulseAmt += absAmt; }

    const cls = classifyTransaction_(t);
    const ck = String(t.categoryKey || '').toLowerCase();
    const personHay = [t.counterparty, t.merchantDisplay, t.purpose].join(' ');
    const isSelfXfer = t.isInternalTransfer;
    const isFamilyGivingXfer = !isSelfXfer && t.signedAmount < 0 && (
      givingCats[ck] ||
      (cls === 'external_transfer' && /\b(mom|dad|mother|father|parent|spouse|family|gift|donat|charity|temple|help)\b/i.test(personHay))
    );

    if (isFamilyGivingXfer) {
      givingAmt += absAmt;
      return;
    }
    if (cls === 'debt_service') {
      securityAmt += absAmt;
    } else if (cls === 'consumption') {
      if (givingCats[ck]) givingAmt += absAmt;
      else if (securityCats[ck]) securityAmt += absAmt;
      else livingAmt += absAmt;
    } else if (cls === 'refund') {
      if (securityCats[ck]) securityAmt = Math.max(0, securityAmt - absAmt);
      else livingAmt = Math.max(0, livingAmt - absAmt);
    }
  });

  securityAmt = round2_(securityAmt);
  growthAmt = round2_(growthAmt);
  livingAmt = round2_(livingAmt);
  givingAmt = round2_(givingAmt);
  const totalAllocated = round2_(securityAmt + growthAmt + livingAmt + givingAmt);

  const pctOf = v => totalAllocated > 0 ? round2_((v / totalAllocated) * 100) : 0;
  const dimensions = [
    {
      key: 'security', label: 'Security', amount: securityAmt, sharePct: pctOf(securityAmt),
      protects: 'Emergency readiness, essential obligations & debt control',
      statusText: (wealthIntel && wealthIntel.emergencyReserveMonthsCommitted !== null) ? (wealthIntel.emergencyReserveMonthsCommitted + ' mo runway') : 'Essentials covered'
    },
    {
      key: 'growth', label: 'Growth', amount: growthAmt, sharePct: pctOf(growthAmt),
      protects: 'Long-term wealth, freedom of choice & child education',
      statusText: (!hideIncome && wealthIntel && wealthIntel.investRatePct !== null) ? (wealthIntel.investRatePct + '% SIP rate') : (growthAmt > 0 ? 'SIPs active' : 'No SIP yet')
    },
    {
      key: 'living', label: 'Living', amount: livingAmt, sharePct: pctOf(livingAmt),
      protects: 'Family, health, quality of life, travel & enjoyment',
      statusText: 'Intentional living'
    },
    {
      key: 'giving', label: 'Giving', amount: givingAmt, sharePct: pctOf(givingAmt),
      protects: 'Generosity, family support & meaningful contributions',
      statusText: givingAmt > 0 ? 'Funded intentionally' : 'Ready when planned'
    }
  ];

  // Objectively verifiable positive habits ONLY (no unhealthy zero-spend targets, no guilt, no rewarding essential under-spending)
  const autoWins = [];
  if (growthAmt > 0) {
    const rateNote = (!hideIncome && wealthIntel && wealthIntel.investRatePct !== null)
      ? (' (' + wealthIntel.investRatePct + '% of income)')
      : '';
    autoWins.push({
      id: 'auto_sip',
      dimension: 'Growth',
      title: 'Consistent wealth-building: ' + formatNum_(growthAmt) + ' deployed into SIPs' + rateNote,
      basis: 'Verified investment transactions in Transaction Log'
    });
  }
  const cards = (accounts || []).filter(a => a.group === 'Credit Card');
  const settledCardsCount = cards.filter(c => (c.amount || 0) === 0).length;
  const totalCardDue = round2_(cards.reduce((s, c) => s + (c.amount || 0), 0));
  const totalCardLimit = round2_(cards.reduce((s, c) => s + (c.creditLimit || 0), 0));
  if (cards.length > 0 && (totalCardDue === 0 || (totalCardLimit > 0 && (totalCardDue / totalCardLimit) <= 0.10))) {
    autoWins.push({
      id: 'auto_cc',
      dimension: 'Security',
      title: 'Credit discipline: ' + settledCardsCount + '/' + cards.length + ' cards settled at ₹0 & low utilization',
      basis: 'Verified Card Reconciliation Log & live unbilled cycle'
    });
  }
  if (!hideIncome && wealthIntel && wealthIntel.savingsRatePct !== null && wealthIntel.savingsRatePct >= 35) {
    autoWins.push({
      id: 'auto_retention',
      dimension: 'Security',
      title: 'Strong cash retention: ' + wealthIntel.savingsRatePct + '% of income retained after living costs',
      basis: 'Verified Eligible Income minus Net Consumption & Debt Service'
    });
  }
  if (givingAmt > 0) {
    autoWins.push({
      id: 'auto_giving',
      dimension: 'Giving',
      title: 'Empty Box in action: ' + formatNum_(givingAmt) + ' directed to family support & generosity',
      basis: 'Verified Giving & family counterparty transactions'
    });
  }
  if (dataIntegrity && dataIntegrity.isReconciled && (dataIntegrity.actionableLooseEndsCount || 0) === 0) {
    autoWins.push({
      id: 'auto_trust',
      dimension: 'Security',
      title: 'Finish What You Start: ₹0 cash gap and zero actionable loose ends',
      basis: 'Reconciled against Config Live Account Balances'
    });
  }
  if (purposefulCount > 0) {
    autoWins.push({
      id: 'auto_purposeful',
      dimension: 'Living',
      title: 'Mindful check-in: ' + purposefulCount + ' transaction' + (purposefulCount === 1 ? '' : 's') + ' marked 👍 Purposeful',
      basis: 'Your explicit User Notes tags in Ledger'
    });
  }

  // Calm, non-shaming Recovery Plan (Principle 6: Recover, Don't Regret)
  const oneOff = (spendIntel && spendIntel.oneOffExceptions) || { total: 0, count: 0, baselineExcludingOneOffs: kpis.netConsumption || 0 };
  const runwayMo = (wealthIntel && wealthIntel.emergencyReserveMonthsCommitted !== null) ? wealthIntel.emergencyReserveMonthsCommitted : null;
  const burnPct = (!hideIncome && salaryBurn && salaryBurn.burnPct !== null) ? salaryBurn.burnPct : null;
  const elapsedPct = (spendIntel && spendIntel.pace && spendIntel.pace.elapsedPct) ? spendIntel.pace.elapsedPct : 50;
  const overGlidePath = Boolean(burnPct !== null && burnPct > Math.min(92, elapsedPct + 25) && (kpis.operatingSurplus || 0) < 0);
  const needsRunwayBuild = Boolean(runwayMo !== null && runwayMo < 3.0);

  let recoveryPlan = null;
  if (overGlidePath || oneOff.total > 0 || needsRunwayBuild) {
    const reasons = [];
    if (oneOff.total > 0) {
      reasons.push(formatNum_(oneOff.total) + ' came from ' + oneOff.count + ' exceptional one-off expense(s) (medical/festival/travel), leaving recurring baseline at ' + formatNum_(oneOff.baselineExcludingOneOffs) + '.');
    }
    if (needsRunwayBuild) {
      const gapTo3Mo = wealthIntel && wealthIntel.confirmedMonthly ? Math.max(0, round2_(3.0 * wealthIntel.confirmedMonthly - (wealthIntel.liquidAssets || 0))) : 0;
      reasons.push('Liquid runway is ' + runwayMo + ' months vs your 3.0-month Security target (' + formatNum_(gapTo3Mo) + ' to go).');
    }
    if (overGlidePath) {
      reasons.push('Spending pace is temporarily ahead of this month\'s glide path — one heavy cycle doesn\'t undo your long-term discipline.');
    }
    const steps = [];
    if (needsRunwayBuild && !hideIncome && (kpis.operatingSurplus || 0) > 0) {
      steps.push('Route part of this month\'s ' + formatNum_(kpis.operatingSurplus) + ' surplus into your liquid Security account to close the 3.0-month runway smoothly.');
    }
    if (salaryBurn && salaryBurn.safeDailyAllowance !== null && !hideIncome) {
      steps.push('Coast comfortably within ' + formatNum_(salaryBurn.safeDailyAllowance) + '/day for discretionary Living over the remaining ' + (salaryBurn.remainingDays || 1) + ' days.');
    }
    steps.push('Keep your SIPs and funded Giving/Living commitments steady — consistency beats perfection.');
    recoveryPlan = {
      status: overGlidePath ? 'recover' : 'steady_build',
      title: overGlidePath ? 'Recover, Don\'t Regret — Calm Course Correction' : 'Steady Path Toward Your 3.0-Month Security Target',
      reason: reasons.join(' '),
      steps: steps.slice(0, 3)
    };
  }

  return {
    dimensions: dimensions,
    totalAllocated: totalAllocated,
    tagsSummary: {
      purposefulCount: purposefulCount,
      purposefulAmount: round2_(purposefulAmt),
      impulseCount: impulseCount,
      impulseAmount: round2_(impulseAmt)
    },
    autoWins: autoWins,
    recoveryPlan: recoveryPlan
  };
}

function buildFinancialHealthScore_(kpis, wealth, insights, dataIntegrity, hideIncome, cfg) {
  const pillars = [];

  let p1 = 15;
  let p1Detail = 'Private mode';
  if (!hideIncome && wealth && wealth.savingsRatePct !== null && wealth.savingsRatePct !== undefined) {
    const targetRet = cfg.cashRetentionTargetPct || 35;
    const ratio = Math.max(0, Math.min(1.25, wealth.savingsRatePct / targetRet));
    p1 = Math.round(Math.min(25, ratio * 25));
    p1Detail = wealth.savingsRatePct + '% retained (Target ' + targetRet + '%)';
  }
  pillars.push({ key: 'retention', label: 'Cash Retention', score: p1, max: 25, detail: p1Detail });

  let p2 = 12;
  let p2Detail = 'Private mode';
  if (!hideIncome && wealth && wealth.investRatePct !== null && wealth.investRatePct !== undefined) {
    const targetSip = cfg.sipRateTargetPct || 15;
    const ratio = Math.max(0, Math.min(1.2, wealth.investRatePct / targetSip));
    p2 = Math.round(Math.min(20, ratio * 20));
    p2Detail = wealth.investRatePct + '% invested (Target ' + targetSip + '%)';
  } else if ((kpis.eligibleInvestments || 0) > 0) {
    p2 = 16;
    p2Detail = 'Active SIPs recorded';
  }
  pillars.push({ key: 'investing', label: 'SIP & Wealth Rate', score: p2, max: 20, detail: p2Detail });

  const runway = (wealth && wealth.emergencyReserveMonthsCommitted !== null) ? wealth.emergencyReserveMonthsCommitted : 0;
  const p3 = Math.round(Math.min(20, (Math.max(0, runway) / 3) * 20));
  pillars.push({ key: 'runway', label: 'Emergency Floor (3-mo)', score: p3, max: 20, detail: runway + ' mo covered (3-mo Security Floor)' });

  const cardUtil = (insights && insights.cardsSummary && insights.cardsSummary.utilizationPct !== null) ? insights.cardsSummary.utilizationPct : 0;
  const p4 = cardUtil <= 10 ? 20 : (cardUtil <= 30 ? 16 : (cardUtil <= 50 ? 10 : 4));
  pillars.push({ key: 'credit', label: 'Credit Utilization', score: p4, max: 20, detail: cardUtil + '% credit limit used' });

  const parsePct = dataIntegrity ? (dataIntegrity.parseSuccessPct || 100) : 100;
  const reconOk = dataIntegrity && dataIntegrity.isReconciled === true;
  const trustLabel = reconOk ? 'Reconciled' : dataIntegrity && dataIntegrity.isReconciled === false ? 'Variance noted' : 'Unverified';
  const p5 = Math.round((parsePct / 100) * 10) + (reconOk ? 5 : 2);
  pillars.push({ key: 'trust', label: 'Ledger Integrity', score: Math.min(15, p5), max: 15, detail: parsePct + '% parse · ' + trustLabel });

  const totalScore = Math.max(0, Math.min(100, pillars.reduce((s, x) => s + x.score, 0)));
  const grade = totalScore >= 82 ? 'Excellent' : (totalScore >= 68 ? 'Strong' : (totalScore >= 50 ? 'Watch' : 'Action Needed'));
  const status = totalScore >= 68 ? 'ok' : (totalScore >= 50 ? 'warn' : 'err');

  return {
    score: totalScore,
    grade: grade,
    status: status,
    pillars: pillars,
    basisNote: 'Calculated from 5 weighted pillars using verified ledger balances, SIPs, runway, card utilization, and data trust.'
  };
}

function buildSavingsGoalProgress_(wealth, trajectory, hideIncome, cfg) {
  const confirmedMo = (wealth && wealth.confirmedMonthly) ? wealth.confirmedMonthly : 60000;
  const targetAmount = cfg.savingsGoalAmount > 0
    ? round2_(cfg.savingsGoalAmount)
    : round2_(Math.max(500000, Math.round((confirmedMo * 6) / 25000) * 25000));
  const currentTotal = round2_((wealth ? wealth.liquidAssets : 0) + (wealth ? wealth.trackedInvestments : 0));
  const liquidOnly = round2_(wealth ? wealth.liquidAssets : 0);
  const investedOnly = round2_(wealth ? wealth.trackedInvestments : 0);
  const fundedPct = targetAmount > 0 ? round2_(Math.min(100, Math.max(0, (currentTotal / targetAmount) * 100))) : 0;
  const remaining = Math.max(0, round2_(targetAmount - currentTotal));

  const months = (trajectory && trajectory.months) ? trajectory.months : [];
  const active = months.filter(m => !m.isPartial && ((m.investments || 0) > 0 || (m.surplus || 0) !== 0));
  const sample = active.length ? active : months.filter(m => (m.investments || 0) > 0);
  const avgMonthlyContribution = sample.length
    ? round2_(sample.reduce((s, m) => s + (m.investments || 0) + Math.max(0, (!hideIncome && m.surplus > 0) ? m.surplus : 0), 0) / sample.length)
    : 30000;
  const effectiveMonthlyPace = Math.max(10000, avgMonthlyContribution);
  const estMonthsToGoal = remaining > 0 ? Math.ceil(remaining / effectiveMonthlyPace) : 0;

  const projLabels = ['Now'];
  const projValues = [currentTotal];
  const targetLine = [targetAmount];
  for (let i = 1; i <= 6; i++) {
    projLabels.push('+' + i + 'M');
    projValues.push(round2_(currentTotal + effectiveMonthlyPace * i));
    targetLine.push(targetAmount);
  }

  return {
    goalLabel: cfg.savingsGoalLabel || 'Emergency & Wealth Reserve Target',
    targetAmount: targetAmount,
    currentTotal: currentTotal,
    liquidPart: liquidOnly,
    investedPart: investedOnly,
    remainingAmount: remaining,
    fundedPct: fundedPct,
    monthlyPace: effectiveMonthlyPace,
    estMonthsToGoal: estMonthsToGoal,
    labels: projLabels,
    projectedSeries: projValues,
    targetSeries: targetLine,
    configHint: cfg.savingsGoalAmount > 0 ? 'Configured via FINORA_SAVINGS_GOAL_AMOUNT' : 'Auto-sized to 6× confirmed commitments (customizable in Script Properties)'
  };
}

/**
 * Redesigned 8-Group Trust & Integrity Centre Summary.
 * Never labels non-financial notifications or routine alerts as financial errors.
 */
function buildDataIntegritySummary_(transactions, sources, reviewSummary, waterfall, recentAuditEvents, accounts) {
  const totalSources = (sources || []).length;
  const parsedOk = (sources || []).filter(s => {
    const st = String(s.parseStatus || '').toUpperCase();
    return st === 'ACCEPTED' || st === 'RECONCILED' || st === 'PARSED' || st === 'RESOLVED' || st === 'DUPLICATE_SUPPRESSED' || st === 'NON_FINANCIAL_IGNORED';
  }).length;
  const parseSuccessPct = totalSources > 0 ? round2_((parsedOk / totalSources) * 100) : 100;

  const activeTxns = (transactions || []).filter(t => !t.isExcluded);
  const unknownMerchantItems = activeTxns
    .filter(t => !t.merchantDisplay || t.merchantDisplay.toLowerCase() === 'unspecified' || t.merchantDisplay.toLowerCase() === 'unknown merchant' || t.categoryKey === 'uncategorized')
    .slice(0, 15)
    .map(t => ({
      transactionId: t.transactionId,
      date: t.dateStr,
      merchant: t.merchantDisplay || 'Unspecified',
      merchantRaw: t.merchantRaw || '',
      category: t.category,
      amount: round2_(t.signedAmount),
      accountLabel: t.accountLabel
    }));
  const unknownMerchants = activeTxns.filter(t => !t.merchantDisplay || t.merchantDisplay.toLowerCase() === 'unspecified' || t.merchantDisplay.toLowerCase() === 'unknown merchant').length;

  const unmappedAccountItems = activeTxns
    .filter(t => {
      const hasMissingAcc = !t.accountCode || String(t.accountLabel || '').toLowerCase() === 'primary account' || String(t.accountLabel || '').toLowerCase() === 'unspecified account';
      if (!hasMissingAcc) return false;
      // External investment/NPS alerts (e.g. Protean NPS employer/self contributions) are tracked in Investment Holdings, not bank cash accounts.
      const stUp = String(t.reviewStatus || '').trim().toUpperCase();
      const flUp = String(t.validationFlag || '').trim().toUpperCase();
      if ((t.txnType === 'investment' || t.isInvestment) && (stUp === 'APPROVED' || stUp === 'OK' || flUp === 'VALID') && !t.needsReview) {
        return false;
      }
      return true;
    })
    .slice(0, 15)
    .map(t => ({
      transactionId: t.transactionId,
      date: t.dateStr,
      merchant: t.merchantDisplay || 'Unspecified',
      category: t.category,
      amount: round2_(t.signedAmount),
      bank: t.bank || 'Unmapped'
    }));

  const groups = (reviewSummary && reviewSummary.groups) || {};
  const cash = cashIntegrity_(waterfall);

  const criticalItems = (groups.source_conflict || []).concat(groups.provisional || []);
  const dupItems = groups.duplicate_candidate || [];
  const parseFailItems = groups.source_parse_failure || [];
  const nonFinCount = (reviewSummary && reviewSummary.ignoredCount) || 0;
  const reviewPending = (groups.transaction_review || []).concat(groups.missing_category || []);
  const dateOnlyItems = groups.data_quality || [];
  const dateOnlyTotal = (reviewSummary && reviewSummary.dateOnlyCount) || dateOnlyItems.length;
  const legitimateCardDues = round2_((accounts || []).filter(a => a.group === 'Credit Card').reduce((s, c) => s + Math.max(0, Number(c.amount) || 0), 0));
  // Bank cash variance is shown in the Bank Cash Check card; it should not inflate "to Fix" urgent transaction noise.
  const urgentActionableCount = criticalItems.length + dupItems.length + parseFailItems.length + reviewPending.length;
  // Genuine actionable loose ends ONLY (excludes benign DATE_ONLY, non-financial alerts, normal CC dues & cash timing deltas)
  const actionableLooseEndsCount = urgentActionableCount + unmappedAccountItems.length;

  // Structured Trust & Loose Ends Categories
  const structuredGroups = [
    {
      key: 'critical_discrepancies',
      title: 'Critical Financial Discrepancies',
      severity: criticalItems.length ? 'Critical' : 'Clean',
      isActionable: true,
      count: criticalItems.length,
      impact: criticalItems.length ? 'Excluded from KPIs until resolved' : 'None',
      recommendation: 'Inspect source conflicts or provisional records and approve or archive.',
      status: criticalItems.length ? 'Action Required' : 'Clear',
      bucket: 'source_conflict',
      items: criticalItems
    },
    {
      key: 'duplicate_transactions',
      title: 'Candidate Duplicates (Awaiting Verification)',
      severity: dupItems.length ? 'High' : 'Clean',
      isActionable: true,
      count: dupItems.length,
      impact: ((reviewSummary && reviewSummary.suppressedCount) || 0) + ' auto-suppressed; ' + dupItems.length + ' awaiting review',
      recommendation: 'Candidate duplicates are never auto-confirmed — verify source evidence before archiving or approving.',
      status: dupItems.length ? 'Review Needed' : 'Clear',
      bucket: 'duplicate_candidate',
      items: dupItems
    },
    {
      key: 'pending_reviews',
      title: 'Pending Transaction Reviews & Missing Categories',
      severity: reviewPending.length ? 'Medium' : 'Clean',
      isActionable: true,
      count: reviewPending.length,
      impact: reviewPending.length ? 'Awaiting confirmation or category assignment' : 'All active transactions categorized & approved',
      recommendation: 'Approve verified items or assign their proper category.',
      status: reviewPending.length ? 'Needs Review' : 'Clear',
      bucket: 'transaction_review',
      items: reviewPending
    },
    {
      key: 'parsing_failures',
      title: 'Parsing Failures',
      severity: parseFailItems.length ? 'High' : 'Clean',
      isActionable: true,
      count: parseFailItems.length,
      impact: 'Automated parse rate: ' + parseSuccessPct + '%',
      recommendation: 'Promote genuine transactions or mark non-financial noise as ignored.',
      status: parseFailItems.length ? 'Needs Triage' : 'Clear',
      bucket: 'source_parse_failure',
      items: parseFailItems
    },
    {
      key: 'unmapped_accounts',
      title: 'Unmapped Account Associations',
      severity: unmappedAccountItems.length ? 'Medium' : 'Clean',
      isActionable: true,
      count: unmappedAccountItems.length,
      impact: 'Transactions cannot be rolled into account-wise balances',
      recommendation: 'Map the bank/card suffix in Config or edit the transaction account.',
      status: unmappedAccountItems.length ? 'Needs Mapping' : 'Clear',
      bucket: 'unmapped_accounts',
      items: unmappedAccountItems
    },
    {
      key: 'reconciliation_differences',
      title: 'Current bank and wallet balances',
      ...cash.group,
      bucket: 'reconciliation',
      items: []
    },
    {
      key: 'unknown_merchants',
      title: 'Optional Merchant Rule Improvements',
      severity: unknownMerchantItems.length ? 'Info' : 'Clean',
      isActionable: false,
      count: unknownMerchantItems.length,
      impact: 'Optional clarity boost — improves vendor naming automatically',
      recommendation: 'Promote a merchant rule (+ Rule) when convenient.',
      status: unknownMerchantItems.length ? 'Optional' : 'Clear',
      bucket: 'unknown_merchants',
      items: unknownMerchantItems
    },
    {
      key: 'date_only_info',
      title: 'Informational: Date-Only Historical Records',
      severity: 'Info',
      isActionable: false,
      count: dateOnlyTotal,
      impact: 'Benign historical entries without exact HH:MM timestamps — zero impact on monthly totals or accuracy',
      recommendation: 'No action required; excluded from actionable Trust count.',
      status: 'Informational',
      bucket: 'data_quality',
      items: dateOnlyItems.slice(0, 15)
    },
    {
      key: 'non_financial_notifications',
      title: 'Non-Financial SMS / Email Alerts',
      severity: 'Info',
      isActionable: false,
      count: nonFinCount,
      impact: 'Safely ignored (OTPs, promos, balance notices) — zero financial error',
      recommendation: 'No action needed; filtered automatically.',
      status: 'Filtered Safely',
      bucket: 'non_financial',
      items: []
    },
    {
      key: 'audit_history',
      title: 'Historical Corrections & Audit Events',
      severity: 'Info',
      isActionable: false,
      count: (recentAuditEvents || []).length,
      impact: 'Full Change Log traceability for every manual edit',
      recommendation: 'Audit trail is read-only and preserved permanently.',
      status: 'Tracked',
      bucket: 'audit',
      items: recentAuditEvents || []
    }
  ];

  // Keep backwards-compatible rootCauses list as well
  const rootCauseMap = {};
  const addCause = (bucket, item) => {
    const rawReason = String(item.reason || 'Review item').trim();
    const causeKey = bucket + '::' + rawReason.slice(0, 90);
    if (!rootCauseMap[causeKey]) {
      rootCauseMap[causeKey] = {
        bucket: bucket,
        cause: rawReason,
        severity: (bucket === 'source_conflict' || bucket === 'duplicate_candidate') ? 'Critical' : (bucket === 'source_parse_failure' ? 'High' : 'Medium'),
        count: 0,
        oldestDate: item.date || '',
        newestDate: item.date || '',
        items: []
      };
    }
    const g = rootCauseMap[causeKey];
    g.count++;
    if (item.date && (!g.oldestDate || item.date < g.oldestDate)) g.oldestDate = item.date;
    if (item.date && (!g.newestDate || item.date > g.newestDate)) g.newestDate = item.date;
    if (g.items.length < 25) g.items.push(item);
  };
  Object.keys(groups).forEach(b => (groups[b] || []).forEach(it => addCause(b, it)));
  const severityRank = { Critical: 0, High: 1, Medium: 2 };
  const rootCauses = Object.keys(rootCauseMap).map(k => rootCauseMap[k]).sort((a, b) => (severityRank[a.severity] - severityRank[b.severity]) || (b.count - a.count));

  return {
    totalSources: totalSources,
    parseSuccessPct: parseSuccessPct,
    canonicalTxns: activeTxns.length,
    unresolvedCount: actionableLooseEndsCount,
    actionableLooseEndsCount: actionableLooseEndsCount,
    urgentActionableCount: urgentActionableCount,
    dateOnlyInfoCount: dateOnlyTotal,
    legitimateCardDues: legitimateCardDues,
    criticalCount: criticalItems.length + dupItems.length,
    pendingReviewCount: reviewPending.length,
    unknownMerchants: unknownMerchants,
    unknownMerchantItems: unknownMerchantItems,
    unmappedAccountsCount: unmappedAccountItems.length,
    unmappedAccountItems: unmappedAccountItems,
    suppressedDuplicates: (reviewSummary && reviewSummary.suppressedCount) || 0,
    ignoredNonFinancial: nonFinCount,
    reconciliationGap: cash.gap,
    isReconciled: cash.matched,
    structuredGroups: structuredGroups,
    rootCauses: rootCauses
  };
}

function cashIntegrity_(waterfall) {
  const gap = waterfall && Number.isFinite(waterfall.reconciliationGap) ? waterfall.reconciliationGap : null;
  const count = gap === null ? 0 : (waterfall.differences || (gap === 0 ? 0 : 1));
  const matched = gap === null ? null : count === 0;
  const group = {
    severity: matched === false ? 'High' : matched ? 'Clean' : 'Info',
    isActionable: matched === false,
    count: count,
    status: matched === null ? 'Unverified' : matched ? 'Reconciled' : 'Variance Noted',
    impact: matched === null ? 'An independent cash comparison is unavailable.'
      : matched ? 'Bank and wallet balances match the ledger.'
      : count + ' account(s) differ from the ledger. Net difference ₹' + gap.toFixed(2) + '.',
    recommendation: matched ? 'Card dues are tracked separately.'
      : 'Check the opening balance and current statement for each cash account.'
  };
  return { gap: gap, matched: matched, group: group };
}

function applyWaterfallToIntegrity_(baseIntegrity, waterfall) {
  if (!baseIntegrity) return baseIntegrity;
  const cash = cashIntegrity_(waterfall);
  // Cash evidence never changes the number of transactions awaiting review.
  return Object.assign({}, baseIntegrity, {
    reconciliationGap: cash.gap,
    isReconciled: cash.matched,
    structuredGroups: (baseIntegrity.structuredGroups || []).map(g =>
      g.key === 'reconciliation_differences' ? Object.assign({}, g, cash.group) : g)
  });
}

function buildFinancialStory_(period, kpis, prevKpis, categories, topMerchants, spendIntel, wealth, forecast, dataIntegrity, hideIncome, salaryBurn, comparisonMeta) {
  const inc = hideIncome ? null : (kpis.eligibleIncome || 0);
  const reimb = hideIncome ? null : (kpis.reimbursements || 0);
  const spend = kpis.netConsumption || 0;
  const inv = kpis.eligibleInvestments || 0;
  const surp = hideIncome ? null : (kpis.operatingSurplus || 0);
  const pace = (spendIntel && spendIntel.pace) || {};
  const isPartial = Boolean(pace.isPartial);

  const prevSpend = prevKpis ? (prevKpis.netConsumption || 0) : 0;
  const spendDelta = isPartial ? pace.mtdDelta : (prevSpend > 0 ? round2_(spend - prevSpend) : null);
  const spendDeltaPct = isPartial ? pace.mtdDeltaPct : (prevSpend > 0 ? round2_(((spend - prevSpend) / prevSpend) * 100) : null);
  const compLabel = isPartial ? ('same ' + (pace.elapsedDays || 1) + '-day window last month') : 'prior full month';

  const topCat = categories && categories.length ? categories[0] : null;
  const top3MerchSum = (topMerchants || []).slice(0, 3).reduce((s, m) => s + (m.totalSpend || 0), 0);
  const top3ConcPct = spend > 0 ? round2_((top3MerchSum / spend) * 100) : 0;

  // 1. What Happened
  const whatHappened = [];
  if (!hideIncome) {
    whatHappened.push('Verified income reached ' + formatNum_(inc) + (reimb > 0 ? (' (plus ' + formatNum_(reimb) + ' reimbursements)') : '') + '.');
  }
  whatHappened.push('Operating consumption stands at ' + formatNum_(spend) + (isPartial ? (' across the first ' + pace.elapsedDays + ' days') : (' across ' + (categories || []).length + ' categories')) + ', with ' + formatNum_(inv) + ' invested in SIPs.');
  if (!hideIncome) {
    whatHappened.push(surp >= 0
      ? ('Net operating surplus stands at ' + formatNum_(surp) + (salaryBurn && salaryBurn.safeDailyAllowance !== null && isPartial ? (' — safe daily variable spend: ' + formatNum_(salaryBurn.safeDailyAllowance) + '/day.') : '.'))
      : ('Operating deficit of ' + formatNum_(Math.abs(surp)) + ' against base salary (funded by ' + (reimb > 0 ? 'reimbursements & ' : '') + 'cash buffer).'));
  }

  // 2. Why It Happened
  const whyItHappened = [];
  if (spendDelta !== null && spendDeltaPct !== null) {
    whyItHappened.push('Spending ' + (spendDelta >= 0 ? 'rose by ' : 'fell by ') + formatNum_(Math.abs(spendDelta)) + ' (' + (spendDeltaPct >= 0 ? '+' : '') + spendDeltaPct + '%) vs ' + compLabel + '.');
  } else if (isPartial) {
    whyItHappened.push('Early-month spend reflects Day 1–' + (pace.elapsedDays || 1) + ' fixed rent and initial utility bills; projected month-end pace is ' + formatNum_(pace.projectedMonthEndSpend || spend) + '.');
  }
  if (topCat) {
    whyItHappened.push(topCat.category + ' is the largest driver at ' + formatNum_(topCat.netConsumption) + ' (' + topCat.sharePct + '% of spend).');
  }
  if (topMerchants && topMerchants.length) {
    whyItHappened.push('Top 3 payees (' + topMerchants.slice(0, 3).map(m => m.merchant).join(', ') + ') account for ' + top3ConcPct + '% of spend.');
  }
  if (spendIntel && spendIntel.newMerchants && spendIntel.newMerchants.length) {
    whyItHappened.push(spendIntel.newMerchants.length + ' new merchant(s) appeared this period (led by ' + spendIntel.newMerchants[0].merchant + ' at ' + formatNum_(spendIntel.newMerchants[0].total) + ').');
  }

  // 3. What Happens Next
  const m30 = forecast && forecast.milestones ? forecast.milestones[1] : null;
  const whatHappensNext = [];
  if (m30) {
    whatHappensNext.push('30-day projected liquid balance: ' + formatNum_(m30.projectedConfirmed) + ' (confirmed commitments & est. variable burn).');
  }
  if (forecast && forecast.upcomingEvents && forecast.upcomingEvents.length) {
    const nextCommit = forecast.upcomingEvents.find(e => e.kind === 'commitment');
    if (nextCommit) {
      whatHappensNext.push('Next confirmed bill: ' + nextCommit.label + ' (' + formatNum_(Math.abs(nextCommit.amount)) + ') on ' + nextCommit.date + '.');
    }
  }
  if (wealth && wealth.emergencyReserveMonthsCommitted !== null) {
    whatHappensNext.push('Liquid cash (' + formatNum_(wealth.liquidAssets) + ') covers ' + wealth.emergencyReserveMonthsCommitted + ' months of confirmed commitments.');
  }

  // 4. Prioritized Traceable Attention Items (strictly plain-English, zero recurring-rent false positives)
  const attentionItems = [];
  if (!hideIncome && inc > 0 && spend > inc) {
    attentionItems.push({
      severity: 'err',
      finding: 'Living spend exceeded base salary by ' + formatNum_(spend - inc),
      impact: formatNum_(spend - inc) + ' over base salary',
      reason: topCat ? ('Driven primarily by ' + topCat.category + ' (' + formatNum_(topCat.netConsumption) + ').') : 'Higher monthly consumption.',
      comparison: spendDeltaPct !== null ? ((spendDeltaPct >= 0 ? '+' : '') + spendDeltaPct + '% vs ' + compLabel) : 'Current period',
      action: 'Review top ' + (topCat ? topCat.category : 'expense') + ' transactions and separate one-off items from baseline.',
      filterCategory: topCat ? topCat.category : '',
      confidence: 'Verified Ledger'
    });
  }
  if (spendIntel && spendIntel.unusualTxns && spendIntel.unusualTxns.length) {
    const u = spendIntel.unusualTxns[0];
    attentionItems.push({
      severity: 'warn',
      finding: 'Unusual non-recurring spend: ' + u.merchant + ' (' + formatNum_(u.amount) + ')',
      impact: u.ratio ? (u.ratio + '× category average') : formatNum_(u.amount),
      reason: 'One-off debit significantly above ' + u.category + ' average (' + formatNum_(u.categoryAvg) + ').',
      comparison: 'Date: ' + u.date,
      action: 'Verify receipt and confirm whether reimbursable or one-off.',
      txnId: u.transactionId,
      confidence: 'Verified Ledger'
    });
  }
  if (forecast && forecast.shortfallRisk) {
    attentionItems.push({
      severity: 'err',
      finding: 'Projected cash buffer dip to ' + formatNum_(forecast.lowestProjectedBalance),
      impact: 'Lowest on ' + forecast.lowestProjectedDate,
      reason: 'Upcoming commitment cluster + baseline variable burn reduces liquid cash below configured buffer.',
      comparison: 'Today: ' + formatNum_(forecast.actualTodayLiquid),
      action: 'Review 90-day forecast in Planning and pace variable spend or plan buffer transfer.',
      tabTarget: 'planning',
      confidence: 'Forecast Estimate'
    });
  }
  if (dataIntegrity && (dataIntegrity.actionableLooseEndsCount || 0) > 0) {
    attentionItems.push({
      severity: 'warn',
      finding: dataIntegrity.actionableLooseEndsCount + ' actionable loose end' + (dataIntegrity.actionableLooseEndsCount === 1 ? '' : 's') + ' in Trust Centre',
      impact: 'Parse success ' + dataIntegrity.parseSuccessPct + '%',
      reason: 'Finish What You Start — clear open conflicts, duplicates, parse failures, or unmapped accounts.',
      comparison: (dataIntegrity.isReconciled === false ? 'Cash balances differ' : dataIntegrity.isReconciled ? 'Cash reconciled' : 'Cash unverified'),
      action: 'Open Trust Centre to close remaining loose ends.',
      tabTarget: 'integrity',
      confidence: 'Audit Status'
    });
  }
  if (spendIntel && spendIntel.smallTxns && spendIntel.smallTxns.count >= 8) {
    attentionItems.push({
      severity: 'sky',
      finding: 'Small transactions accumulated to ' + formatNum_(spendIntel.smallTxns.total),
      impact: spendIntel.smallTxns.count + ' txns ≤ ' + formatNum_(spendIntel.smallTxns.threshold),
      reason: 'Represents ' + spendIntel.smallTxns.sharePct + '% of monthly spend.',
      comparison: 'Frequent low-ticket debits',
      action: 'Audit recurring small debits in Ledger.',
      tabTarget: 'ledger',
      confidence: 'Verified Ledger'
    });
  }

  return {
    whatHappened: whatHappened,
    whyItHappened: whyItHappened,
    whatHappensNext: whatHappensNext,
    attentionItems: attentionItems.slice(0, 5),
    top3ConcentrationPct: top3ConcPct
  };
}

function buildSpendSection_(ctx, period, req, hideIncome, viewMode) {
  const mode = normalizeViewMode_(viewMode || (req && req.viewMode));
  const monthTxns = ctx.transactions.filter(t => getPeriodForMode_(t, mode) === period && !t.isExcluded);
  const rawKpis = aggregatePeriodsByMode_(monthTxns, [period], mode).byPeriod[period];
  const kpis = hideIncome ? redactIncomeAccounting_(rawKpis) : rawKpis;
  const categories = buildCategoryBreakdown_(monthTxns, ctx.categoryMap);
  const merchants = buildTopMerchants_(monthTxns);
  const natureSplit = buildDimensionSplit_(monthTxns, ctx.categoryMap, 'expenseNature');
  const essentialitySplit = buildDimensionSplit_(monthTxns, ctx.categoryMap, 'essentiality');
  const instrumentMix = buildInstrumentMix_(monthTxns);
  const dayOfWeekSpend = buildDayOfWeekSpend_(monthTxns);

  const filterCat = String(req.category || '').trim().toLowerCase();
  const filterMerchant = String(req.merchant || '').trim().toLowerCase();

  const spendTxns = monthTxns
    .filter(t => ['consumption', 'refund'].includes(classifyTransaction_(t)))
    .filter(t => !filterCat || t.categoryKey === filterCat)
    .filter(t => !filterMerchant || t.merchantDisplay.toLowerCase() === filterMerchant)
    .sort((a, b) => b.sortTs - a.sortTs);

  const expenseCount = spendTxns.filter(t => classifyTransaction_(t) === 'consumption').length;
  const avgTxnSize = expenseCount > 0 ? round2_(kpis.grossExpenses / expenseCount) : 0;

  return {
    period: period,
    activeFilter: { category: req.category || '', merchant: req.merchant || '' },
    kpis: kpis,
    averageTransactionSize: avgTxnSize,
    expenseCount: expenseCount,
    categories: categories,
    topMerchants: merchants.slice(0, 10),
    natureSplit: natureSplit,
    essentialitySplit: essentialitySplit,
    instrumentMix: instrumentMix,
    dayOfWeekSpend: dayOfWeekSpend,
    transactions: spendTxns.slice(0, FINORA_MAX_LIMIT).map(sanitizeTransactionSummary_)
  };
}

function buildTrendsSection_(ctx, anchorPeriod, months, hideIncome, viewMode) {
  const mode = normalizeViewMode_(viewMode);
  const allowedMonths = [3, 6, 12].indexOf(months) !== -1 ? months : 6;
  const currentPeriod = getCurrentPeriodKolkata_();
  const periods = [];
  for (let i = allowedMonths - 1; i >= 0; i--) {
    periods.push(shiftPeriod_(anchorPeriod, -i));
  }

  const agg = aggregatePeriodsByMode_(ctx.transactions, periods, mode);
  const series = [];
  const budgetVsIncome = [];

  periods.forEach(p => {
    const kpi = agg.byPeriod[p];
    const ba = agg.budgetActual[p];
    series.push({
      period: p,
      label: formatPeriodShort_(p),
      isPartial: p === currentPeriod,
      eligibleIncome: hideIncome ? null : kpi.eligibleIncome,
      netConsumption: kpi.netConsumption,
      eligibleInvestments: kpi.eligibleInvestments,
      operatingSurplus: hideIncome ? null : kpi.operatingSurplus,
      cardSettlements: kpi.cardSettlements
    });
    if (!hideIncome && (ba.actualIncome > 0 || ba.budgetIncome > 0)) {
      budgetVsIncome.push({
        period: p,
        label: formatPeriodShort_(p),
        actualIncome: ba.actualIncome,
        budgetIncome: ba.budgetIncome
      });
    }
  });

  const periodSet = {};
  periods.forEach(p => { periodSet[p] = true; });
  const rangeTxns = ctx.transactions.filter(t => periodSet[getPeriodForMode_(t, mode)] && !t.isExcluded);
  const topCategories = buildCategoryBreakdown_(rangeTxns, ctx.categoryMap).slice(0, 6);

  const completedSeries = series.filter(s => !s.isPartial && ((s.eligibleIncome || 0) > 0 || s.netConsumption > 0));
  const statBase = completedSeries.length ? completedSeries : series;
  const denom = Math.max(1, statBase.length);
  const avgIncome = hideIncome ? null : round2_(statBase.reduce((s, x) => s + (x.eligibleIncome || 0), 0) / denom);
  const avgSpend = round2_(statBase.reduce((s, x) => s + x.netConsumption, 0) / denom);
  const avgSurplus = hideIncome ? null : round2_(statBase.reduce((s, x) => s + (x.operatingSurplus || 0), 0) / denom);
  const avgSurplusRate = hideIncome ? null : (avgIncome > 0 ? round2_((avgSurplus / avgIncome) * 100) : 0);

  return {
    months: allowedMonths,
    anchorPeriod: anchorPeriod,
    hideIncome: Boolean(hideIncome),
    summaryStats: {
      avgIncome: avgIncome,
      avgSpend: avgSpend,
      avgSurplus: avgSurplus,
      avgSurplusRate: avgSurplusRate,
      sampleMonths: statBase.length
    },
    series: series,
    budgetVsIncome: budgetVsIncome,
    topCategories: topCategories,
    topMerchants: buildTopMerchants_(rangeTxns).slice(0, 8),
    recurringObligations: ctx.recurringObligations
  };
}

function buildAccountsSection_(ss, ctx, warnings, hideIncome) {
  const cardReconciliation = readCardReconciliation_(ss, warnings);
  const accounts = visibleAccounts_(ctx, cardReconciliation, hideIncome);
  return {
    banksAndWallets: accounts.filter(a => isLiquidAccount_(a)),
    investmentAccounts: accounts.filter(a => a.group === 'Investment Account'),
    creditCards: accounts.filter(a => a.group === 'Credit Card'),
    cardCycles: readCardSettlementCycles_(ss, warnings),
    cardReconciliation: cardReconciliation,
    savingsSweeps: readSavingsSweeps_(ss, ctx.transactions)
  };
}

function buildSearchSection_(transactions, categoryMap, req, hideIncome) {
  const query = String(req.query || '').trim().toLowerCase();
  const typeFilter = String(req.type || '').trim().toLowerCase();
  const catFilter = String(req.category || '').trim().toLowerCase();
  const dateFrom = normalizeDateStr_(req.dateFrom);
  const dateTo = normalizeDateStr_(req.dateTo);
  const minAmt = req.minAmount !== undefined && req.minAmount !== '' ? Number(req.minAmount) : null;
  const maxAmt = req.maxAmount !== undefined && req.maxAmount !== '' ? Number(req.maxAmount) : null;
  const offset = clampInt_(req.offset, 0, 100000, 0);
  const limit = clampInt_(req.limit, 1, FINORA_MAX_LIMIT, 20);

  const filtered = transactions.filter(t => {
    if (hideIncome && privateInflow_(t)) return false;
    if (t.isExcluded && req.includeExcluded !== true) return false;
    if (typeFilter && t.txnType !== typeFilter) return false;
    if (catFilter && t.categoryKey !== catFilter) return false;
    if (dateFrom && t.dateStr < dateFrom) return false;
    if (dateTo && t.dateStr > dateTo) return false;
    const absAmt = Math.abs(t.signedAmount);
    if (minAmt !== null && !isNaN(minAmt) && absAmt < minAmt) return false;
    if (maxAmt !== null && !isNaN(maxAmt) && absAmt > maxAmt) return false;
    if (query) {
      const hay = [
        t.merchantDisplay,
        t.category,
        t.transactionId,
        t.referenceNo,
        t.accountLabel,
        t.accountCode,
        t.txnType
      ].join(' ').toLowerCase();
      if (hay.indexOf(query) === -1) return false;
    }
    return true;
  }).sort((a, b) => b.sortTs - a.sortTs);

  return {
    total: filtered.length,
    offset: offset,
    limit: limit,
    hasMore: offset + limit < filtered.length,
    categories: Object.keys(categoryMap).map(k => categoryMap[k].name),
    items: filtered.slice(offset, offset + limit).map(sanitizeTransactionSummary_)
  };
}

function buildReviewCases_(transactions, sources, categoryMap, hideIncome) {
  const seenKeys = {};
  const groups = {
    transaction_review: [],
    source_parse_failure: [],
    source_conflict: [],
    duplicate_candidate: [],
    provisional: [],
    missing_category: [],
    data_quality: []
  };

  const badgeByBucket = {
    source_conflict: 'Conflict',
    duplicate_candidate: 'Candidate Duplicate',
    provisional: 'Provisional',
    transaction_review: 'Needs Review',
    source_parse_failure: 'Parse Failed',
    missing_category: 'No Category',
    data_quality: 'Date-Only'
  };

  transactions.forEach(t => {
    const statusUpper = String(t.reviewStatus || '').toUpperCase();
    const flagUpper = String(t.validationFlag || '').toUpperCase();
    const reasonUpper = String(t.reviewReason || '').toUpperCase();
    const isCleanRow = isCleanReviewRow_(t);
    const explicitlyPending = Boolean(!isCleanRow && (
      t.needsReview ||
      flagUpper === 'NEEDS_REVIEW' ||
      flagUpper === 'FLAGGED' ||
      statusUpper.indexOf('PENDING') !== -1 ||
      statusUpper.indexOf('REVIEW') !== -1 ||
      (statusUpper === 'APPROVED' && flagUpper !== 'VALID')
    ));
    if (statusUpper.indexOf('REJECTED') === 0 || statusUpper === 'ARCHIVED' || flagUpper === 'REJECTED' || flagUpper === 'DUPLICATE_REJECTED') return;
    if (flagUpper === 'DUPLICATE' && !explicitlyPending) return;

    const isConflict = flagUpper === 'SOURCE_CONFLICT' || statusUpper.indexOf('CONFLICT') !== -1;
    const isDup = flagUpper === 'DUPLICATE_CANDIDATE' || statusUpper.indexOf('DUPLICATE') !== -1 || (t.needsReview && reasonUpper.indexOf('DUPLICATE') !== -1);
    const isProv = flagUpper === 'PROVISIONAL';
    const isPending = explicitlyPending;
    const isApprovedRow = isCleanRow;
    const isKnownRefundCat = t.txnType === 'refund' && (t.categoryKey === 'refunds' || t.categoryKey === 'refund');
    const missingCat = !isApprovedRow && !isKnownRefundCat && (!t.category || t.category === 'Uncategorized' || !categoryMap[t.categoryKey]);

    let bucket = null;
    if (isConflict) bucket = 'source_conflict';
    else if (isDup) bucket = 'duplicate_candidate';
    else if (isProv) bucket = 'provisional';
    else if (isPending) bucket = 'transaction_review';
    else if (missingCat && (t.txnType === 'expense' || t.txnType === 'refund')) bucket = 'missing_category';
    else if (!t.dateStr || t.datePrecision === 'UNKNOWN' || t.datePrecision === 'DATE_ONLY') bucket = 'data_quality';

    if (bucket) {
      const dedupKey = 'TXN:' + (t.transactionId || t.rowNum);
      if (!seenKeys[dedupKey]) {
        seenKeys[dedupKey] = true;
        const redactThis = Boolean(hideIncome && privateInflow_(t));
        groups[bucket].push({
          caseId: t.transactionId || ('ROW-' + t.rowNum),
          transactionId: t.transactionId || '',
          caseType: bucket,
          statusBadge: bucket === 'data_quality' && t.datePrecision !== 'DATE_ONLY' ? 'Data Quality' : badgeByBucket[bucket],
          date: t.dateStr || 'Unknown',
          time: t.timeStr || '',
          datePrecision: t.datePrecision || '',
          title: redactThis ? 'Income Record' : (t.merchantDisplay || 'Unknown Merchant'),
          amount: redactThis ? null : round2_(t.signedAmount),
          currency: t.currency,
          category: t.category,
          txnType: t.txnType,
          validationFlag: t.validationFlag,
          reviewStatus: t.reviewStatus,
          reason: t.reviewReason || t.reviewStatus || (missingCat ? 'Missing or unmapped category' : 'Needs verification'),
          sheetHint: FINORA_SHEET_NAMES.transactions + ' (Row ' + t.rowNum + ')'
        });
      }
    }
  });

  const validTxnBySourceId = {};
  const validTxnIds = {};
  transactions.forEach(t => {
    const stUp = String(t.reviewStatus || '').toUpperCase();
    const flUp = String(t.validationFlag || '').toUpperCase();
    const isRejected = stUp.indexOf('REJECTED') === 0 || stUp === 'ARCHIVED' || flUp === 'REJECTED' || flUp === 'DUPLICATE_REJECTED';
    if (isRejected) return;
    const isResolvedValid = isCleanReviewRow_(t);
    if (isResolvedValid) {
      if (t.sourceId) validTxnBySourceId[String(t.sourceId).trim()] = t.transactionId;
      if (t.transactionId) validTxnIds[String(t.transactionId).trim()] = true;
    }
  });

  sources.forEach(s => {
    if (s.archived) return;
    const pStatus = String(s.parseStatus || '').toUpperCase();
    if (pStatus === 'PARSE_FAILED' || pStatus === 'FAILED' || pStatus === 'PARTIAL' || pStatus === 'ERROR' || pStatus === 'CONFLICT') {
      if (pStatus !== 'CONFLICT') {
        const sId = String(s.sourceId || '').trim();
        const linkedId = String(s.transactionId || '').trim();
        if ((sId && validTxnBySourceId[sId]) || (linkedId && validTxnIds[linkedId])) {
          return;
        }
      }
      const dedupKey = 'SRC:' + (s.sourceId || s.sourceHash || s.rowNum);
      if (!seenKeys[dedupKey]) {
        seenKeys[dedupKey] = true;
        const bucket = pStatus === 'CONFLICT' ? 'source_conflict' : 'source_parse_failure';
        groups[bucket].push({
          caseId: s.sourceId || ('SRC-' + s.rowNum),
          sourceId: s.sourceId || '',
          transactionId: s.transactionId || '',
          caseType: bucket,
          statusBadge: badgeByBucket[bucket],
          date: s.receivedAt || 'Unknown',
          title: (s.channel || 'Source') + ' Capture',
          amount: s.extractedAmount,
          currency: 'INR',
          reason: s.processingError || ('Source status: ' + pStatus),
          sheetHint: FINORA_SHEET_NAMES.sources + ' (Row ' + s.rowNum + ')'
        });
      }
    }
  });

  const countsByType = {};
  let actionableCount = 0;
  let informationalCount = 0;
  Object.keys(groups).forEach(k => {
    groups[k].sort((a, b) => {
      const da = String(a.date || '') + ' ' + String(a.time || '00:00:00');
      const db = String(b.date || '') + ' ' + String(b.time || '00:00:00');
      if (db !== da) return db.localeCompare(da);
      return String(b.caseId || '').localeCompare(String(a.caseId || ''));
    });
    countsByType[k] = groups[k].length;
    if (k === 'data_quality') {
      informationalCount += groups[k].length;
    } else {
      actionableCount += groups[k].length;
    }
    groups[k] = groups[k].slice(0, 60);
  });

  const suppressedCount = sources.filter(s => String(s.parseStatus || '').toUpperCase() === 'DUPLICATE_SUPPRESSED').length;
  const ignoredCount = sources.filter(s => String(s.parseStatus || '').toUpperCase() === 'NON_FINANCIAL_IGNORED').length;

  return {
    totalCount: actionableCount,
    actionableCount: actionableCount,
    informationalCount: informationalCount,
    dateOnlyCount: countsByType.data_quality || 0,
    countsByType: countsByType,
    suppressedCount: suppressedCount,
    ignoredCount: ignoredCount,
    groups: groups
  };
}

function buildCategoryBreakdown_(txns, categoryMap) {
  const map = {};
  let totalNet = 0;

  txns.forEach(t => {
    const cls = classifyTransaction_(t);
    if (cls !== 'consumption' && cls !== 'refund') return;

    const cat = t.category || 'Unknown';
    if (!map[cat]) {
      const meta = categoryMap[cat.toLowerCase()] || {};
      map[cat] = {
        category: cat,
        grossExpenses: 0,
        refunds: 0,
        netConsumption: 0,
        count: 0,
        expenseNature: meta.expenseNature || 'Unknown',
        essentiality: meta.essentiality || 'Unknown'
      };
    }
    const amt = Math.abs(t.signedAmount);
    if (cls === 'refund') {
      map[cat].refunds += amt;
    } else {
      map[cat].grossExpenses += amt;
      map[cat].count++;
    }
  });

  const list = Object.keys(map).map(k => {
    const item = map[k];
    item.netConsumption = Math.max(0, round2_(item.grossExpenses - item.refunds));
    item.grossExpenses = round2_(item.grossExpenses);
    item.refunds = round2_(item.refunds);
    totalNet += item.netConsumption;
    return item;
  }).sort((a, b) => b.netConsumption - a.netConsumption);

  list.forEach(item => {
    item.sharePct = totalNet > 0 ? round2_((item.netConsumption / totalNet) * 100) : 0;
  });

  return list;
}

function buildTopMerchants_(txns) {
  const map = {};
  txns.forEach(t => {
    if (classifyTransaction_(t) !== 'consumption') return;
    const m = t.merchantDisplay || 'Unknown';
    if (!map[m]) {
      map[m] = { merchant: m, totalSpend: 0, count: 0, category: t.category || 'Unknown' };
    }
    map[m].totalSpend += Math.abs(t.signedAmount);
    map[m].count++;
  });

  return Object.keys(map)
    .map(k => ({
      merchant: map[k].merchant,
      totalSpend: round2_(map[k].totalSpend),
      count: map[k].count,
      category: map[k].category
    }))
    .sort((a, b) => b.totalSpend - a.totalSpend);
}

function buildDimensionSplit_(txns, categoryMap, fieldName) {
  const totals = { Fixed: 0, Variable: 0, Essential: 0, Discretionary: 0, Unknown: 0 };
  txns.forEach(t => {
    if (classifyTransaction_(t) !== 'consumption') return;
    const meta = categoryMap[t.categoryKey] || {};
    const val = meta[fieldName] || 'Unknown';
    totals[val] = (totals[val] || 0) + Math.abs(t.signedAmount);
  });

  if (fieldName === 'expenseNature') {
    return [
      { label: 'Fixed', amount: round2_(totals.Fixed) },
      { label: 'Variable', amount: round2_(totals.Variable) },
      { label: 'Unknown', amount: round2_(totals.Unknown) }
    ];
  }
  return [
    { label: 'Essential', amount: round2_(totals.Essential) },
    { label: 'Discretionary', amount: round2_(totals.Discretionary) },
    { label: 'Unknown', amount: round2_(totals.Unknown) }
  ];
}

function buildInstrumentMix_(txns) {
  const map = {};
  let total = 0;
  txns.forEach(t => {
    if (classifyTransaction_(t) !== 'consumption') return;
    const inst = t.instrument || t.accountType || 'Other';
    if (!map[inst]) map[inst] = { instrument: inst, amount: 0, count: 0 };
    const amt = Math.abs(t.signedAmount);
    map[inst].amount += amt;
    map[inst].count++;
    total += amt;
  });

  return Object.keys(map)
    .map(k => ({
      instrument: map[k].instrument,
      amount: round2_(map[k].amount),
      count: map[k].count,
      sharePct: total > 0 ? round2_((map[k].amount / total) * 100) : 0
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 6);
}

function buildDayOfWeekSpend_(txns) {
  const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const buckets = labels.map(l => ({ day: l, amount: 0, count: 0 }));

  txns.forEach(t => {
    if (classifyTransaction_(t) !== 'consumption') return;
    if (!t.dateStr) return;
    const parts = t.dateStr.split('-');
    if (parts.length !== 3) return;
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    const dow = d.getDay();
    if (dow >= 0 && dow <= 6) {
      buckets[dow].amount += Math.abs(t.signedAmount);
      buckets[dow].count++;
    }
  });

  return [1, 2, 3, 4, 5, 6, 0].map(i => ({
    day: buckets[i].day,
    amount: round2_(buckets[i].amount),
    count: buckets[i].count
  }));
}

function normalizeAccountKey_(raw) {
  let k = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!k) return '';
  // Canonicalize spacing/abbreviation variants across Config, Transaction Log, and Card Recon Log
  if (k.indexOf('wallet') === -1 && k.indexOf('amazon') !== -1 && (k.indexOf('icici') !== -1 || k.indexOf('cc') !== -1 || k.indexOf('card') !== -1)) {
    return 'icici_amazonpay_cc';
  }
  if (k.indexOf('saving') === -1 && k.indexOf('salary') === -1 && k.indexOf('airtel') !== -1 && (k.indexOf('axis') !== -1 || k.indexOf('cc') !== -1 || k.indexOf('card') !== -1)) {
    return 'axis_airtelaxis_cc';
  }
  if (k.indexOf('simplycl') !== -1) {
    return 'sbi_simplyclick_cc';
  }
  if (k.indexOf('cashback') !== -1 && (k.indexOf('sbi') !== -1 || k.indexOf('cc') !== -1 || k.indexOf('card') !== -1)) {
    return 'sbi_cashback_cc';
  }
  if (k === 'axis_savings_account' || k === 'airtel_axis_savings_account') {
    return 'axis_savings';
  }
  if (k === 'sbi_savings_account' || k === 'sbi_saving_account') {
    return 'sbi_savings';
  }
  return k;
}

function buildAccountSummaries_(transactions, configBaselines, configAccounts, cardReconciliation) {
  const accMap = {};
  const baselineMap = {};
  const configMetaMap = {};
  const limitMap = {};
  const pendingCardCredits = [];

  (configAccounts || []).forEach(r => {
    if (!r.account) return;
    const key = normalizeAccountKey_(r.account);
    if (!key) return;
    const prev = configMetaMap[key];
    const rType = String(r.accountType || '').toLowerCase();
    const prevType = prev ? String(prev.accountType || '').toLowerCase() : '';
    const isPrimaryBankRow = rType.indexOf('saving') !== -1 || rType.indexOf('salary') !== -1 || rType.indexOf('bank') !== -1;
    const prevIsPrimaryBank = prevType.indexOf('saving') !== -1 || prevType.indexOf('salary') !== -1 || prevType.indexOf('bank') !== -1;
    // Never let a Debit Card / UPI instrument row overwrite a Savings/Salary Bank Account row
    if (!prev || (isPrimaryBankRow && !prevIsPrimaryBank)) {
      configMetaMap[key] = r;
    } else if (prev && !prev.bank && r.bank) {
      configMetaMap[key] = Object.assign({}, prev, { bank: r.bank });
    }
    if (r.creditLimit !== null && r.creditLimit !== undefined && r.creditLimit > 0) {
      limitMap[key] = r.creditLimit;
    }
  });
  (configBaselines || []).forEach(r => {
    if (!r.accountCode) return;
    const key = normalizeAccountKey_(r.accountCode);
    if (!key) return;
    baselineMap[key] = r;
    if (r.creditLimit !== null && r.creditLimit !== undefined && r.creditLimit > 0) {
      limitMap[key] = r.creditLimit;
    }
  });

  function classifyAccountGroup_(accCode, accType, instrument, cardName) {
    const k = normalizeAccountKey_(accCode);
    const at = String(accType || '').toLowerCase();
    const inst = String(instrument || '').toLowerCase();
    const cn = String(cardName || '').toLowerCase();

    const isWallet = at.indexOf('wallet') !== -1 || k.indexOf('wallet') !== -1 ||
      cn.indexOf('meal') !== -1 || cn.indexOf('wallet') !== -1 || k.indexOf('pluxee') !== -1;
    if (isWallet) return { group: 'Wallet', subGroup: 'Wallet / Prepaid' };

    // Long-term locked retirement/investment accounts (PPF/EPF/NPS) are NOT liquid spending cash
    const isLongTermInv = /(?:^|_)(ppf|epf|nps)(?:_|$)/.test(k) || /\b(ppf|epf|nps)\b/.test(cn) || at.indexOf('investment') !== -1;
    if (isLongTermInv) return { group: 'Investment Account', subGroup: 'PPF / Long-Term' };

    // Explicit Savings / Salary / Bank account check BEFORE card check (so Debit Cards on AXIS_SAVINGS or SBI_SAVINGS never become Credit Cards)
    const isExplicitCredit = /(?:^|_)cc$/.test(k) || k.indexOf('_cc_') !== -1 ||
      k.indexOf('credit_card') !== -1 || at.indexOf('credit') !== -1 || inst.indexOf('credit') !== -1;
    const isSavingsOrSalary = !isExplicitCredit && (
      k.indexOf('saving') !== -1 || k.indexOf('salary') !== -1 || k === 'sbi' || k === 'axis' ||
      at.indexOf('saving') !== -1 || at.indexOf('salary') !== -1 || at.indexOf('debit') !== -1 ||
      cn.indexOf('savings') !== -1 || cn.indexOf('salary') !== -1
    );
    if (isSavingsOrSalary) {
      return {
        group: 'Bank Account',
        subGroup: (at.indexOf('salary') !== -1 || k.indexOf('salary') !== -1) ? 'Salary Account' : 'Savings Account'
      };
    }

    const isCard = isExplicitCredit || (at.indexOf('card') !== -1 && at.indexOf('debit') === -1 && at.indexOf('prepaid') === -1);
    if (isCard) return { group: 'Credit Card', subGroup: 'Credit Card' };
    return { group: 'Bank Account', subGroup: 'Bank Account' };
  }

  function prettyAccountLabel_(rawCode, base, cfg, labelHint, grp) {
    if (base && base.accountName) return base.accountName;
    if (grp.group === 'Credit Card' && cfg && cfg.cardName) return cfg.cardName;
    if (labelHint && labelHint.toLowerCase() !== 'primary account' && labelHint.toLowerCase() !== 'unspecified account') {
      const cleanHint = String(labelHint).trim();
      if (cleanHint.indexOf('_') === -1) return cleanHint;
    }
    const code = String((cfg && cfg.account) || rawCode || '').trim();
    const norm = normalizeAccountKey_(code);
    if (norm === 'axis_savings') return 'Axis Savings Account';
    if (norm === 'sbi_savings' || norm === 'sbi') return 'SBI Savings Account';
    if (code) {
      return code.replace(/_/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase());
    }
    return 'Unmapped Account';
  }

  function resolveCanonicalAccountKey_(rawCode, labelHint) {
    const kCode = normalizeAccountKey_(rawCode || '');
    const kLabel = normalizeAccountKey_(labelHint || '');
    const knownBrandKeys = { icici_amazonpay_cc: true, axis_airtelaxis_cc: true, sbi_simplyclick_cc: true, sbi_cashback_cc: true, axis_savings: true, sbi_savings: true };
    if (knownBrandKeys[kCode]) return kCode;
    if (knownBrandKeys[kLabel]) return kLabel;
    const kBoth = normalizeAccountKey_((rawCode || '') + ' ' + (labelHint || ''));
    if (knownBrandKeys[kBoth]) return kBoth;
    return kCode || kLabel || 'unmapped';
  }

  function ensureAccount_(rawCode, labelHint, bankHint, typeHint, instHint) {
    const key = resolveCanonicalAccountKey_(rawCode, labelHint);
    if (accMap[key]) {
      const existing = accMap[key];
      if (!existing.institution && bankHint) existing.institution = bankHint;
      return existing;
    }
    const base = baselineMap[key];
    const cfg = configMetaMap[key];
    const grp = classifyAccountGroup_(
      rawCode || key,
      (cfg && cfg.accountType) || typeHint,
      (cfg && cfg.instrument) || instHint,
      (base && base.accountName) || (cfg && cfg.cardName) || labelHint
    );
    const label = prettyAccountLabel_(rawCode, base, cfg, labelHint, grp);
    accMap[key] = {
      accountCode: (base && base.accountCode) || (cfg && cfg.account) || rawCode || key,
      label: label,
      institution: (cfg && cfg.bank) || bankHint || (key.indexOf('axis') === 0 ? 'Axis' : (key.indexOf('sbi') === 0 ? 'SBI' : (key.indexOf('icici') === 0 ? 'ICICI' : ''))),
      accountType: grp.group === 'Bank Account' ? grp.subGroup : ((cfg && cfg.accountType) || typeHint || grp.subGroup),
      group: grp.group,
      subGroup: grp.subGroup,
      ledgerNet: 0,
      lastObservedBalance: null,
      lastObservedDate: '',
      lastObservedTs: -1,
      txnCount: 0,
      firstDate: '',
      lastDate: ''
    };
    return accMap[key];
  }

  // 1. Pre-seed ALL accounts from Config (Live Account Balances & Account Resolution) so 0-txn accounts are never dropped
  (configBaselines || []).forEach(b => {
    if (b.accountCode) ensureAccount_(b.accountCode, b.accountName, '', '', '');
  });
  (configAccounts || []).forEach(c => {
    if (c.account) ensureAccount_(c.account, c.cardName || c.accountAlias || c.account, c.bank, c.accountType, c.instrument);
  });

  // 2. Roll up all non-excluded transactions
  (transactions || []).forEach(t => {
    if (t.isExcluded) return;
    const acc = ensureAccount_(t.accountCode, t.accountLabel, t.bank, t.accountType, t.instrument);
    if (!acc.institution && t.bank) acc.institution = t.bank;
    const isCardPay = Boolean(t.isCardPayment || t.txnType === 'card_payment');

    if (isCardPay) {
      const absPay = Math.abs(t.signedAmount);
      if (acc.group === 'Credit Card') {
        acc.ledgerNet += absPay;
      } else {
        acc.ledgerNet += t.signedAmount;
        const safeCardHint = /saving|salary/i.test(String(t.cardName || '')) ? '' : String(t.cardName || '');
        const cleanNoteHint = String(t.purpose || '').replace(/\bfrom\s+[a-z0-9\s]+?(?:savings|salary|bank)?\s*account\b/gi, '');
        pendingCardCredits.push({
          amount: absPay,
          hints: [safeCardHint, t.counterparty, t.merchantDisplay, t.merchantRaw, cleanNoteHint]
            .map(v => String(v || '').trim().toLowerCase())
            .filter(Boolean)
        });
      }
    } else {
      acc.ledgerNet += t.signedAmount;
    }

    acc.txnCount++;
    if (t.dateStr) {
      if (!acc.firstDate || t.dateStr < acc.firstDate) acc.firstDate = t.dateStr;
      if (!acc.lastDate || t.dateStr > acc.lastDate) acc.lastDate = t.dateStr;
    }
    if (t.availableBalanceAfter !== null && t.sortTs >= acc.lastObservedTs) {
      acc.lastObservedBalance = t.availableBalanceAfter;
      acc.lastObservedDate = t.dateStr;
      acc.lastObservedTs = t.sortTs;
    }
  });

  // Apply bank-side card bill payments to matching card ledgerNet
  const cardKeys = Object.keys(accMap).filter(k => accMap[k].group === 'Credit Card');
  pendingCardCredits.forEach(credit => {
    if (!cardKeys.length) return;
    let targetKey = null;
    for (let i = 0; i < cardKeys.length && !targetKey; i++) {
      const ck = cardKeys[i];
      const cardCode = String(accMap[ck].accountCode || '').toLowerCase();
      const cardLabel = String(accMap[ck].label || '').toLowerCase();
      const joinedHint = credit.hints.join(' ');
      if (
        (cardCode && joinedHint.indexOf(cardCode) !== -1) ||
        (cardLabel && joinedHint.indexOf(cardLabel) !== -1) ||
        (cardCode.indexOf('cashback') !== -1 && joinedHint.indexOf('cashback') !== -1) ||
        (cardCode.indexOf('simplyclick') !== -1 && (joinedHint.indexOf('simplyclick') !== -1 || joinedHint.indexOf('simplyclk') !== -1)) ||
        (cardCode.indexOf('airtel') !== -1 && joinedHint.indexOf('airtel') !== -1) ||
        (cardCode.indexOf('amazon') !== -1 && joinedHint.indexOf('amazon') !== -1)
      ) {
        targetKey = ck;
      }
    }
    if (!targetKey && cardKeys.length === 1) targetKey = cardKeys[0];
    if (targetKey) accMap[targetKey].ledgerNet += credit.amount;
  });

  // Index latest Card Reconciliation Log snapshot per card
  const latestCardSnap = {};
  (cardReconciliation || []).forEach(snap => {
    const snapKey = normalizeHeaderKey_((snap._bank || '') + ' ' + (snap._cardName || snap.Card || ''));
    const cardOnlyKey = normalizeHeaderKey_(snap._cardName || snap.Card || '');
    if (snapKey && !latestCardSnap[snapKey]) latestCardSnap[snapKey] = snap;
    if (cardOnlyKey && !latestCardSnap[cardOnlyKey]) latestCardSnap[cardOnlyKey] = snap;
  });

  function cardBrandTokens_(str) {
    const cleaned = normalizeHeaderKey_(str)
      .replace(/\bsimplyclk\b/g, 'simplyclick')
      .replace(/\bamazonpay\b/g, 'amazon pay')
      .replace(/\bairtelaxis\b/g, 'airtel axis')
      .replace(/\b(credit|debit|card|cards|bank|cc|account)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return cleaned ? cleaned.split(' ').filter(Boolean) : [];
  }

  function cardMatchesText_(accObj, rawText) {
    const hayTokens = cardBrandTokens_(rawText);
    if (!hayTokens.length) return false;
    const haySet = {};
    hayTokens.forEach(tok => { haySet[tok] = true; });
    const accTokens = cardBrandTokens_((accObj.label || '') + ' ' + (accObj.accountCode || '') + ' ' + (accObj.institution || ''));
    const uniqAcc = [];
    accTokens.forEach(tok => { if (uniqAcc.indexOf(tok) === -1) uniqAcc.push(tok); });
    if (!uniqAcc.length) return false;
    // All distinctive card tokens (e.g., ['axis','airtel'], ['sbi','cashback'], ['sbi','simplyclick'], ['icici','amazon','pay']) must appear
    const distinctive = uniqAcc.filter(tok => tok !== 'sbi' && tok !== 'axis' && tok !== 'icici' && tok !== 'hdfc');
    if (distinctive.length > 0) {
      return distinctive.every(tok => Boolean(haySet[tok]));
    }
    return uniqAcc.every(tok => Boolean(haySet[tok]));
  }

  function findCardSnapshot_(accObj) {
    const keysToTry = [normalizeHeaderKey_(accObj.label), normalizeHeaderKey_(accObj.accountCode)].filter(Boolean);
    for (let i = 0; i < keysToTry.length; i++) {
      if (latestCardSnap[keysToTry[i]]) return latestCardSnap[keysToTry[i]];
    }
    // Order-independent token match (so "Airtel Axis Credit Card" cleanly matches "Axis Airtel"!)
    const snaps = cardReconciliation || [];
    for (let i = 0; i < snaps.length; i++) {
      const snapText = (snaps[i]._bank || '') + ' ' + (snaps[i]._cardName || snaps[i].Card || '');
      if (cardMatchesText_(accObj, snapText)) {
        return snaps[i];
      }
    }
    return null;
  }

  const rawSummaryList = Object.keys(accMap).map(key => {
    const acc = accMap[key];
    const base = baselineMap[key];
    const isCard = acc.group === 'Credit Card';
    const baseAmt = base && base.baselineBalance !== null ? base.baselineBalance : 0;
    const snap = isCard ? findCardSnapshot_(acc) : null;
    const cycleNet = round2_(acc.ledgerNet);

    let cardObligation = 0;
    let balanceVerification = 'Estimated';
    let reconciliationStatus = 'Unreconciled';
    if (isCard) {
      if (snap && snap._actualOutstanding !== undefined && snap._actualOutstanding !== null) {
        // Cross-verified with live Card Reconciliation Log:
        // Start from Col E Actual Outstanding on Snapshot Date, then apply ONLY ledger transactions strictly AFTER snapDate
        // (including bank-side card repayments matched via cardName/merchant/User Notes).
        // NOTE: Col P Dynamic Unbilled in the sheet can hold cumulative all-time spend on historical rows, so NEVER overwrite baseOut with Col P!
        const snapDate = snap._snapshotDate || '';
        const baseOut = Math.max(0, round2_(snap._actualOutstanding));
        let postSnapDelta = 0;
        if (snapDate) {
          (transactions || []).forEach(t => {
            if (t.isExcluded || !t.dateStr || t.dateStr <= snapDate) return;
            const tk = normalizeAccountKey_(t.accountCode || t.accountLabel || '');
            const isCardPay = Boolean(t.isCardPayment || t.txnType === 'card_payment' || t.categoryKey === 'credit card payments');
            if (tk === key) {
              postSnapDelta += isCardPay ? -Math.abs(t.signedAmount) : -t.signedAmount;
            } else if (isCardPay) {
              // Exclude source savings/salary account labels (e.g. "Airtel Axis Savings Account" in Col L or "from Axis Savings Account" in User Notes)
              // so an SBI Cashback bill paid FROM Axis Savings NEVER subtracts from Airtel Axis Credit Card!
              const safeCardCol = /saving|salary/i.test(String(t.cardName || '')) ? '' : String(t.cardName || '');
              const cleanPurpose = String(t.purpose || '').replace(/\bfrom\s+[a-z0-9\s]+?(?:savings|salary|bank)?\s*account\b/gi, '');
              const repayText = [safeCardCol, t.counterparty, t.merchantDisplay, t.merchantRaw, cleanPurpose].join(' ');
              if (cardMatchesText_(acc, repayText)) {
                postSnapDelta -= Math.abs(t.signedAmount);
              }
            }
          });
        }
        const postSnapComputed = Math.max(0, round2_(baseOut + postSnapDelta));
        cardObligation = postSnapComputed;
        balanceVerification = 'Verified';
        if (postSnapComputed > 0) {
          reconciliationStatus = postSnapDelta !== 0
            ? ('Unbilled (' + formatNum_(postSnapComputed) + ' since ' + snapDate + ')')
            : (snap._status || ('Reconciled (' + snapDate + ')'));
        } else {
          reconciliationStatus = 'Settled (' + (snapDate || 'Verified') + ')';
        }
      } else {
        cardObligation = cycleNet < 0 ? round2_(-cycleNet) : 0;
        balanceVerification = 'Ledger-Derived';
        reconciliationStatus = cardObligation > 0 ? 'Unbilled Cycle' : 'Settled';
      }
    } else {
      if (base && base.liveBalance !== null) {
        balanceVerification = base.independent ? 'Verified' : 'Config';
        reconciliationStatus = base.independent ? 'Config Live Synced' : 'Unverified';
      } else if (acc.lastObservedBalance !== null) {
        balanceVerification = 'Alert Observed';
        reconciliationStatus = 'Last Alert (' + acc.lastObservedDate + ')';
      } else {
        balanceVerification = 'Ledger-Derived';
        reconciliationStatus = 'Needs Baseline';
      }
    }

    const position = isCard
      ? (cardObligation > 0 ? -cardObligation : 0)
      : (base && base.liveBalance !== null ? base.liveBalance : round2_(baseAmt + acc.ledgerNet));
    const snapLimit = snap && snap._creditLimit > 0 ? snap._creditLimit : null;
    const creditLimit = isCard ? (snapLimit || (limitMap[key] > 0 ? round2_(limitMap[key]) : null)) : null;
    const availableLimit = isCard && creditLimit !== null
      ? (snap && snap._availableLimit !== null && snap._availableLimit !== undefined && cardObligation === snap._actualOutstanding
        ? Math.max(0, round2_(snap._availableLimit))
        : Math.max(0, round2_(creditLimit - cardObligation)))
      : null;
    const utilizationPct = isCard && creditLimit !== null ? round2_((cardObligation / creditLimit) * 100) : null;

    let positionLabel = isCard
      ? (snap ? ('Reconciled (' + (snap._snapshotDate || 'Latest') + ')') : (cardObligation > 0 ? 'Unsettled Cycle Balance' : 'Settled (₹0 Due)'))
      : (base && base.liveBalance !== null ? 'Config Balance' : 'Ledger-Derived Position');
    let sourceNote = isCard
      ? (snap ? ((snap._status || 'Snapshot') + ' · Outstanding ' + formatNum_(cardObligation)) : (cardObligation > 0 ? ('Open cycle net: ' + formatNum_(cycleNet)) : 'Settled; no open balance'))
      : (base ? ('Config baseline: ' + formatNum_(baseAmt)) : 'Ledger sum (no Config baseline)');

    if (!isCard && acc.lastObservedBalance !== null && acc.lastObservedDate === acc.lastDate) {
      positionLabel = 'Verified Alert Balance (' + acc.lastObservedDate + ')';
      sourceNote = 'Observed in alert; Config/ledger: ' + formatNum_(position);
    }

    return {
      label: acc.label,
      accountCode: acc.accountCode,
      institution: acc.institution || (acc.label.split(' ')[0] || 'Configured'),
      accountType: acc.accountType || acc.subGroup,
      group: acc.group,
      subGroup: acc.subGroup,
      amount: isCard ? cardObligation : round2_(position),
      signedPosition: round2_(position),
      baselineBalance: base ? base.baselineBalance : null,
      configLiveBalance: base ? base.liveBalance : null,
      creditLimit: creditLimit,
      availableLimit: availableLimit,
      utilizationPct: utilizationPct,
      balanceVerification: balanceVerification,
      reconciliationStatus: reconciliationStatus,
      positionLabel: positionLabel,
      sourceNote: sourceNote,
      txnCount: acc.txnCount,
      lastTxnDate: acc.lastDate || '',
      dateRange: acc.firstDate && acc.lastDate ? (acc.firstDate + ' to ' + acc.lastDate) : 'No transactions yet'
    };
  }).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));

  // Final label-level deduplication: drop 0-txn unverified ghost rows that share the exact same card/account label
  const dedupedByLabel = {};
  rawSummaryList.forEach(item => {
    const lk = String(item.group || '') + '::' + normalizeHeaderKey_(item.label || item.accountCode || '');
    const prev = dedupedByLabel[lk];
    if (!prev) {
      dedupedByLabel[lk] = item;
    } else {
      const score = x => (x.txnCount > 0 ? 1000 : 0) + (x.balanceVerification === 'Verified' ? 100 : 0) + (x.creditLimit ? 10 : 0) + Math.abs(x.amount || 0);
      if (score(item) > score(prev)) dedupedByLabel[lk] = item;
    }
  });
  return Object.keys(dedupedByLabel).map(k => dedupedByLabel[k]).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
}

function recentPeriodsAll_(transactions, currentPeriod) {
  const set = {};
  if (currentPeriod) set[currentPeriod] = true;
  (transactions || []).forEach(t => { if (t.period) set[t.period] = true; });
  return Object.keys(set).sort().slice(-6);
}

/**
 * Comprehensive Account-Wise Transaction Intelligence.
 * Dynamically builds per-account & per-card incoming/outgoing/actual-spending/transfers,
 * monthly trends, category breakdown, merchant breakdown, and recent transactions
 * without double-counting credit card settlements or internal transfers.
 */
function buildAccountIntelligence_(transactions, accounts, configAccounts, configBaselines, cardReconciliation, trendPeriods, hideIncome) {
  const byCode = {};
  (accounts || []).forEach(a => {
    const k = normalizeAccountKey_(a.accountCode || a.label || '');
    byCode[k] = Object.assign({}, a, {
      totalIncoming: 0,
      totalOutgoing: 0,
      actualSpending: 0,
      refunds: 0,
      investments: 0,
      transfersAndPayments: 0,
      salaryCredits: 0,
      debtPayments: 0,
      monthlyMap: {},
      catMap: {},
      merchMap: {},
      recentTxns: []
    });
    (trendPeriods || []).forEach(p => { byCode[k].monthlyMap[p] = 0; });
  });

  const sortedTxns = (transactions || []).slice().sort((a, b) => b.sortTs - a.sortTs);
  sortedTxns.forEach(t => {
    if (t.isExcluded) return;
    const k = normalizeAccountKey_(t.accountCode || t.accountLabel || 'unmapped') || 'unmapped';
    const rec = byCode[k];
    if (!rec) return;
    const cls = classifyTransaction_(t);
    const amt = Math.abs(t.signedAmount);

    if (t.signedAmount > 0) {
      rec.totalIncoming += amt;
    } else if (t.signedAmount < 0) {
      rec.totalOutgoing += amt;
    }

    if (cls === 'card_settlement' || cls === 'internal_transfer' || cls === 'external_transfer') {
      rec.transfersAndPayments += amt;
    } else if (cls === 'investment') {
      rec.investments += amt;
    } else if (cls === 'eligible_income') {
      rec.salaryCredits += amt;
    } else if (cls === 'debt_service') {
      rec.debtPayments += amt;
    } else if (cls === 'refund') {
      rec.refunds += amt;
      if (t.period && rec.monthlyMap[t.period] !== undefined) rec.monthlyMap[t.period] -= amt;
    } else if (cls === 'consumption') {
      rec.actualSpending += amt;
      if (t.period && rec.monthlyMap[t.period] !== undefined) rec.monthlyMap[t.period] += amt;
      const cat = t.category || 'Uncategorized';
      rec.catMap[cat] = (rec.catMap[cat] || 0) + amt;
      const merch = t.merchantDisplay || 'Unknown';
      if (!rec.merchMap[merch]) rec.merchMap[merch] = { merchant: merch, category: cat, amount: 0, count: 0 };
      rec.merchMap[merch].amount += amt;
      rec.merchMap[merch].count++;
    }

    if (rec.recentTxns.length < 18 && !(hideIncome && privateInflow_(t))) {
      rec.recentTxns.push({
        transactionId: t.transactionId,
        date: t.dateStr,
        merchant: t.merchantDisplay,
        category: t.category,
        txnType: t.txnType,
        signedAmount: round2_(t.signedAmount),
        currency: t.currency || 'INR'
      });
    }
  });

  const allItems = Object.keys(byCode).map(k => {
    const r = byCode[k];
    const netSpend = Math.max(0, round2_(r.actualSpending - r.refunds));
    const monthlyTrend = (trendPeriods || []).map(p => ({
      period: p,
      label: formatPeriodShort_(p),
      spending: Math.max(0, round2_(r.monthlyMap[p] || 0))
    }));
    const categories = Object.keys(r.catMap)
      .map(c => ({ category: c, amount: round2_(r.catMap[c]), sharePct: netSpend > 0 ? round2_((r.catMap[c] / netSpend) * 100) : 0 }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 8);
    const merchants = Object.keys(r.merchMap)
      .map(m => ({ merchant: m, category: r.merchMap[m].category, amount: round2_(r.merchMap[m].amount), count: r.merchMap[m].count }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 8);

    return {
      accountCode: r.accountCode,
      label: r.label,
      institution: r.institution,
      accountType: r.accountType,
      group: r.group,
      subGroup: r.subGroup,
      currentBalance: r.amount,
      signedPosition: r.signedPosition,
      balanceVerification: r.balanceVerification,
      reconciliationStatus: r.reconciliationStatus,
      positionLabel: r.positionLabel,
      creditLimit: r.creditLimit,
      availableLimit: r.availableLimit,
      utilizationPct: r.utilizationPct,
      txnCount: r.txnCount,
      lastTxnDate: r.lastTxnDate,
      totalIncoming: hideIncome ? null : round2_(r.totalIncoming),
      totalOutgoing: round2_(r.totalOutgoing),
      actualSpending: netSpend,
      investments: round2_(r.investments),
      debtPayments: round2_(r.debtPayments),
      transfersAndPayments: round2_(r.transfersAndPayments),
      salaryCredits: hideIncome ? null : round2_(r.salaryCredits),
      monthlyTrend: monthlyTrend,
      categories: categories,
      merchants: merchants,
      recentTxns: r.recentTxns
    };
  });

  return {
    bankAccounts: allItems.filter(a => a.group === 'Bank Account'),
    wallets: allItems.filter(a => a.group === 'Wallet'),
    investmentAccounts: allItems.filter(a => a.group === 'Investment Account'),
    creditCards: allItems.filter(a => a.group === 'Credit Card'),
    all: allItems
  };
}


/**
 * P4: Verified Net Worth Storyline over time with milestone pins and 3-month Plan projection.
 * Handles asset-only months (liabilities = 0) AND liability-only months (assets = 0 -> negative net worth)
 * cleanly using strictly ledger-derived deltas anchored to verified live balances.
 */
function buildNetWorthStoryline_(transactions, accounts, forecast, hideIncome) {
  const banksAndWallets = (accounts || []).filter(a => isLiquidAccount_(a));
  const cards = (accounts || []).filter(a => a.group === 'Credit Card');
  const cardCodeSet = {};
  cards.forEach(c => {
    const k = normalizeAccountKey_(c.accountCode || c.label);
    if (k) cardCodeSet[k] = true;
  });

  const currentLiquid = round2_(banksAndWallets.reduce((s, a) => s + (a.signedPosition || 0), 0));
  const currentCardDebt = round2_(cards.reduce((s, a) => s + Math.abs(a.amount || 0), 0));

  const periodSet = {};
  const liquidDeltaByMonth = {};
  const investByMonth = {};
  const cardDeltaByMonth = {};
  const debtPaidByMonth = {};
  let totalInvestments = 0;

  (transactions || []).forEach(t => {
    if (t.isExcluded || !t.period) return;
    const p = t.period;
    periodSet[p] = true;
    const k = normalizeAccountKey_(t.accountCode || t.accountLabel);
    const isCardAcc = Boolean(cardCodeSet[k] || /(?:^|_)cc$/.test(k) || String(t.accountType || '').toLowerCase().indexOf('credit') !== -1);
    const cls = classifyTransaction_(t);

    if (cls === 'investment') {
      const invAmt = Math.abs(t.signedAmount);
      investByMonth[p] = round2_((investByMonth[p] || 0) + invAmt);
      totalInvestments += invAmt;
    }
    if (cls === 'debt_service') {
      debtPaidByMonth[p] = round2_((debtPaidByMonth[p] || 0) + Math.abs(t.signedAmount));
    }

    if (isCardAcc) {
      // Negative txn on card increases liability; positive (refund/payment) reduces liability
      cardDeltaByMonth[p] = round2_((cardDeltaByMonth[p] || 0) - t.signedAmount);
    } else {
      liquidDeltaByMonth[p] = round2_((liquidDeltaByMonth[p] || 0) + t.signedAmount);
      if (cls === 'card_settlement') {
        cardDeltaByMonth[p] = round2_((cardDeltaByMonth[p] || 0) - Math.abs(t.signedAmount));
      }
    }
  });

  const currentPeriod = getCurrentPeriodKolkata_();
  periodSet[currentPeriod] = true;
  const periods = Object.keys(periodSet).sort().slice(-12);

  // Walk backwards from verified current state to compute each month-end liquid, investments, liabilities
  let runLiq = currentLiquid;
  let runInv = round2_(totalInvestments);
  let runDebt = currentCardDebt;

  const history = [];
  for (let i = periods.length - 1; i >= 0; i--) {
    const p = periods[i];
    const assets = round2_(runLiq + runInv);
    const liab = Math.max(0, round2_(runDebt));
    const netWorth = round2_(assets - liab);
    history.unshift({
      period: p,
      label: formatPeriodShort_(p),
      liquidAssets: round2_(runLiq),
      trackedInvestments: round2_(runInv),
      totalAssets: assets,
      liabilities: liab,
      netWorth: netWorth,
      isLiabilityOnly: assets <= 0 && liab > 0,
      isAssetOnly: assets > 0 && liab === 0,
      isProjected: false
    });
    runLiq = round2_(runLiq - (liquidDeltaByMonth[p] || 0));
    runInv = Math.max(0, round2_(runInv - (investByMonth[p] || 0)));
    runDebt = Math.max(0, round2_(runDebt - (cardDeltaByMonth[p] || 0)));
  }

  // Detect authentic milestone pins strictly from ledger history
  const milestones = [];
  const firstInvIdx = history.findIndex(h => h.trackedInvestments > 0);
  if (firstInvIdx !== -1) {
    milestones.push({ period: history[firstInvIdx].period, label: history[firstInvIdx].label, value: history[firstInvIdx].netWorth, title: 'Wealth SIP Started', kind: 'invest' });
  }
  const efStartIdx = history.findIndex(h => h.liquidAssets >= 50000);
  if (efStartIdx !== -1 && (firstInvIdx === -1 || efStartIdx !== firstInvIdx)) {
    milestones.push({ period: history[efStartIdx].period, label: history[efStartIdx].label, value: history[efStartIdx].netWorth, title: 'Emergency Buffer Built', kind: 'ok' });
  }
  for (let i = 1; i < history.length; i++) {
    if (history[i - 1].liabilities > 0 && history[i].liabilities === 0) {
      milestones.push({ period: history[i].period, label: history[i].label, value: history[i].netWorth, title: 'Card Balance Cleared', kind: 'ok' });
      break;
    }
  }
  if (history.length >= 2) {
    let peak = history[0];
    history.forEach(h => { if (h.netWorth > peak.netWorth) peak = h; });
    if (!milestones.some(m => m.period === peak.period)) {
      milestones.push({ period: peak.period, label: peak.label, value: peak.netWorth, title: 'Peak Net Worth', kind: 'peak' });
    }
  }

  // 3-month dashed projection from Plan/Forecast assumptions
  const assump = (forecast && forecast.assumptions) || {};
  const estSal = (!hideIncome && assump.estimatedMonthlySalary) ? Number(assump.estimatedMonthlySalary) : 0;
  const estCommit = Number(assump.confirmedMonthlyCommitments || 0);
  const estVar = Number(assump.estimatedDailyVariableSpend || 0) * 30;
  const monthlyProjectedDelta = (!hideIncome && estSal > 0)
    ? round2_(estSal - estCommit - estVar)
    : (history.length >= 2 ? round2_((history[history.length - 1].netWorth - history[0].netWorth) / Math.max(1, history.length - 1)) : 0);

  const projected = [];
  let projVal = history.length ? history[history.length - 1].netWorth : 0;
  let projP = currentPeriod;
  for (let f = 1; f <= 3; f++) {
    projP = shiftPeriod_(projP, 1);
    projVal = round2_(projVal + monthlyProjectedDelta);
    projected.push({
      period: projP,
      label: formatPeriodShort_(projP) + ' (Plan)',
      netWorth: projVal,
      isProjected: true
    });
  }

  return {
    history: history,
    projected: projected,
    milestones: milestones.slice(0, 4),
    monthlyProjectedDelta: monthlyProjectedDelta,
    currentNetWorth: history.length ? history[history.length - 1].netWorth : 0
  };
}

function buildPeriodAccountBreakdown_(monthTxns, accounts) {
  const metaMap = {};
  (accounts || []).forEach(a => { metaMap[String(a.accountCode || '').toLowerCase()] = a; });
  const map = {};

  (monthTxns || []).forEach(t => {
    const cls = classifyTransaction_(t);
    if (cls !== 'consumption' && cls !== 'refund') return;
    const code = String(t.accountCode || t.accountLabel || 'unmapped').toLowerCase();
    const meta = metaMap[code] || {};
    if (!map[code]) {
      map[code] = {
        accountCode: t.accountCode || code,
        label: meta.label || t.accountLabel || 'Unmapped Account',
        group: meta.group || (code.indexOf('_cc') !== -1 ? 'Credit Card' : 'Bank Account'),
        spending: 0,
        count: 0
      };
    }
    const amt = Math.abs(t.signedAmount);
    if (cls === 'refund') map[code].spending -= amt;
    else { map[code].spending += amt; map[code].count++; }
  });

  const list = Object.keys(map)
    .map(k => ({ accountCode: map[k].accountCode, label: map[k].label, group: map[k].group, spending: Math.max(0, round2_(map[k].spending)), count: map[k].count }))
    .filter(x => x.spending > 0)
    .sort((a, b) => b.spending - a.spending);

  const total = list.reduce((s, x) => s + x.spending, 0);
  list.forEach(x => { x.sharePct = total > 0 ? round2_((x.spending / total) * 100) : 0; });
  return list;
}

function buildMetricFormulas_(cfg) {
  return {
    eligibleIncome: 'Verified salary & recurring income inflows (excludes internal transfers, family pass-throughs, opening balances & reimbursements).',
    netConsumption: 'Gross operating expenses minus refunds/cashbacks (excludes credit card bill settlements, internal transfers, SIP investments & loan EMIs).',
    retainedCash: 'Eligible Income − Net Consumption − Debt Service EMIs (cash retained before investments).',
    operatingSurplus: 'Eligible Income − Net Consumption − Debt Service EMIs − Eligible Investments/SIPs.',
    safeToSpend: '(Base Salary − Spent So Far − Unpaid Confirmed Monthly Commitments Due This Period) ÷ Remaining Days.',
    netWorth: '(Live Bank & Wallet Balances + Cumulative Ledger Investments/SIPs) − Credit Card Outstanding Liabilities.'
  };
}

function normalizeSourceChannel_(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return 'Unknown';
  if (s.indexOf('SMS') !== -1 || s.indexOf('SHORTCUT') !== -1 || s.indexOf('IOS') !== -1) return 'SMS';
  if (s.indexOf('EMAIL') !== -1 || s.indexOf('GMAIL') !== -1 || s.indexOf('MAIL') !== -1) return 'Email';
  if (s.indexOf('MANUAL') !== -1 || s.indexOf('WEB') !== -1) return 'Manual';
  return raw;
}

function inferSourceChannelFromTxn_(t) {
  const id = String(t.transactionId || '').toUpperCase();
  const srcId = String(t.sourceId || '').toUpperCase();
  const rule = String(t.ruleApplied || '').toUpperCase();
  if (id.indexOf('MAN') !== -1 || srcId.indexOf('MAN') !== -1 || rule.indexOf('MANUAL') !== -1) return 'Manual';
  if (srcId.indexOf('GMAIL') !== -1 || srcId.indexOf('MAIL') !== -1) return 'Email';
  if (srcId.indexOf('SMS') !== -1 || srcId.indexOf('SRC') !== -1) return 'SMS';
  return 'Auto-Parsed';
}

function readRecentChangeLogEvents_(ss, limit) {
  try {
    const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.changeLog);
    if (!sheet || sheet.getLastRow() < 2) return [];
    const values = sheet.getDataRange().getValues();
    const colCount = values[0].length;
    const idx = buildHeaderIndex_(values[0]);
    const cTxn = findCol_(idx, ['transaction id', 'txn id'], 1, colCount);
    const cTs = findCol_(idx, ['changed at', 'timestamp', 'date'], 2, colCount);
    const cField = findCol_(idx, ['field', 'column'], 5, colCount);
    const cNew = findCol_(idx, ['new value'], 7, colCount);
    const cReason = findCol_(idx, ['reason'], 8, colCount);

    const out = [];
    for (let r = values.length - 1; r >= 1 && out.length < (limit || 20); r--) {
      const row = values[r];
      if (row.every(c => c === '' || c === null)) continue;
      out.push({
        transactionId: cTxn !== -1 ? String(row[cTxn] || '').trim() : '',
        date: formatDateCell_(cTs !== -1 ? row[cTs] : null),
        field: cField !== -1 ? String(row[cField] || '').trim() : '',
        newValue: cNew !== -1 ? String(row[cNew] || '').trim() : '',
        reason: cReason !== -1 ? String(row[cReason] || '').trim() : ''
      });
    }
    return out;
  } catch (e) {
    return [];
  }
}

/**
 * Bulk-categorizes or approves multiple canonical transactions in one atomic lock
 * with mandatory explicit audit reason and per-row Change Log entries.
 */
function FINORA_MOBILE_BULK_UPDATE_TXNS(request) {
  const mutationStarted = Date.now();
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  const lock = LockService.getScriptLock();
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const clientReqId = String(req.requestId || '').trim();
    const txnIds = Array.isArray(req.transactionIds) ? req.transactionIds.map(x => String(x || '').trim()).filter(Boolean) : [];
    const reason = String(req.reason || '').trim();
    const updates = isPlainObject_(req.updates) ? req.updates : {};

    if (!clientReqId) return buildResponse_(false, 400, null, reqId, warnings, 'requestId is required.');
    if (!txnIds.length || txnIds.length > 50) return buildResponse_(false, 400, null, reqId, warnings, 'Select between 1 and 50 transactions.');
    if (!reason) return buildResponse_(false, 400, null, reqId, warnings, 'Explicit audit reason is required for bulk edits.');

    lock.waitLock(15000);
    const cached = checkIdempotencyCache_(clientReqId);
    if (cached && cached.updatedCount !== undefined) {
      return buildIdempotentReplayResponse_(req, cached, reqId, warnings, lock);
    }

    const ss = openFinoraSpreadsheet_();
    const categoryMap = updates.category ? readCategories_(ss, warnings) : null;
    const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.transactions);
    if (!sheet) throw new Error('Transaction Log sheet not found.');

    const values = sheet.getDataRange().getValues();
    const colCount = values[0].length;
    const idx = buildHeaderIndex_(values[0]);
    const cId = findCol_(idx, ['transaction id', 'txn id', 'id'], 0, colCount);
    const cCat = findCol_(idx, ['category'], 6, colCount);
    const cRev = findCol_(idx, ['review status'], 19, colCount);
    const cRevReason = findCol_(idx, ['review reason'], 20, colCount);
    const cRevBy = findCol_(idx, ['reviewed by'], 21, colCount);
    const cRevAt = findCol_(idx, ['reviewed at'], 22, colCount);
    const cNeeds = findCol_(idx, ['needs review'], 14, colCount);
    const cFlag = findCol_(idx, ['validation flag'], 26, colCount);
    const cUpd = findCol_(idx, ['last updated at'], 28, colCount);

    const idSet = {};
    txnIds.forEach(id => { idSet[id] = true; });
    const nextCat = updates.category ? validateCategoryName_(updates.category, categoryMap) : '';
    const approveAll = Boolean(updates.approve);
    const actor = String(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || 'webapp-owner');
    const nowIso = Utilities.formatDate(new Date(), FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");

    let updatedCount = 0;
    const changeLogItems = [];
    const approvedConflictTxnIds = [];
    for (let r = 1; r < values.length; r++) {
      const tid = String(values[r][cId] || '').trim();
      if (!idSet[tid]) continue;
      // Archived/rejected rows must use the explicit restore workflow.
      const preFlagUp = String(values[r][cFlag] || '').toUpperCase();
      if (String(values[r][cRev] || '').toUpperCase().startsWith('REJECTED') || ['REJECTED','DUPLICATE','DUPLICATE_REJECTED'].includes(preFlagUp)) { warnings.push('Skipped archived transaction '+tid); continue; }
      const rowNum = r + 1;
      const row = values[r].slice();
      const modifiedCols = {};
      const setBulkCell = (colIdx, val) => {
        if (colIdx < 0 || colIdx >= colCount) return;
        row[colIdx] = val;
        modifiedCols[colIdx] = true;
      };
      let touched = false;

      if (nextCat && cCat !== -1) {
        const oldCat = String(row[cCat] || '').trim();
        if (oldCat !== nextCat) {
          setBulkCell(cCat, nextCat);
          changeLogItems.push({
            txnId: tid, targetTable: FINORA_SHEET_NAMES.transactions, actor: actor,
            field: 'category', oldValue: oldCat, newValue: nextCat, reason: reason, requestId: clientReqId
          });
          touched = true;
        }
      }
      if (approveAll) {
        const oldRev = cRev !== -1 ? String(row[cRev] || '') : '';
        finoraSyncReviewState_(sheet, rowNum, 'APPROVED', {
          row: row, modifiedCols: modifiedCols, cNeeds: cNeeds, cRev: cRev, cFlag: cFlag
        });
        setBulkCell(cRevReason, '');
        setBulkCell(cRevBy, actor);
        setBulkCell(cRevAt, nowIso);
        changeLogItems.push({
          txnId: tid, targetTable: FINORA_SHEET_NAMES.transactions, actor: actor,
          field: 'reviewStatus', oldValue: oldRev, newValue: 'Approved', reason: reason, requestId: clientReqId
        });
        if (preFlagUp === 'SOURCE_CONFLICT' || preFlagUp === 'DUPLICATE_CANDIDATE' || preFlagUp === 'DUPLICATE') {
          approvedConflictTxnIds.push(tid);
        }
        touched = true;
      }
      if (touched) {
        setBulkCell(cUpd, nowIso);
        writeChangedTxnCells_(sheet,rowNum,values[r],row,modifiedCols,cId);
        updatedCount++;
      }
    }

    if (changeLogItems.length) {
      appendChangeLogRows_(ss, changeLogItems, warnings);
    }
    if (approvedConflictTxnIds.length) {
      syncLinkedConflictSourcesBatch_(ss, approvedConflictTxnIds, 'RESOLVED', false, actor, reason, clientReqId, warnings);
    }

    checkAndRecordRequestId_(clientReqId, { updatedCount: updatedCount });
    SpreadsheetApp.flush();
    finoraLog_('INFO', 'FINORA_MOBILE_BULK_UPDATE_TXNS', reqId, 'Bulk updated transactions', { updatedCount: updatedCount });

    // Mutation is flushed and receipt recorded; do not hold write lock during read-only analytics.
    if (lock.hasLock()) lock.releaseLock();
    if (req.receiptOnly === true) {
      const elapsedMs=Date.now()-mutationStarted;
      finoraLog_('INFO','FINORA_MOBILE_BULK_UPDATE_TXNS',reqId,'Compact mutation receipt',{elapsedMs:elapsedMs});
      return buildResponse_(true,200,{updatedCount:updatedCount,receiptOnly:true,elapsedMs:elapsedMs},reqId,warnings,null);
    }
    const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP({
      sessionTicket: req.sessionTicket,
      period: req.period,
      viewMode: req.viewMode
    });

    return buildResponse_(true, 200, {
      updatedCount: updatedCount,
      bootstrap: bootstrapRes.success ? bootstrapRes.data : null
    }, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_BULK_UPDATE_TXNS [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 400, null, reqId, warnings, safeErrorMessage_(err));
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function buildDynamicMetadata_(ctx) {
  const catNames = Object.keys(ctx.categoryMap).map(k => ctx.categoryMap[k].name).sort();
  const accountSet = {};
  const bankSet = {};
  const instSet = {};

  const isSheetErr_ = v => /^#(REF|VALUE|NAME|N\/A|DIV\/0|NUM|NULL)!?$/i.test(String(v || '').trim());

  (ctx.configAccounts || []).forEach(a => {
    const code = String(a.account || '').trim();
    const lbl = String(a.cardName || a.accountAlias || code).trim();
    if (code && !isSheetErr_(code)) accountSet[code] = isSheetErr_(lbl) ? 'Unlinked Account' : lbl;
    if (a.bank && !isSheetErr_(a.bank)) bankSet[a.bank] = true;
    if (a.instrument && !isSheetErr_(a.instrument)) instSet[a.instrument] = true;
  });
  ctx.configBaselines.forEach(b => {
    const code = String(b.accountCode || '').trim();
    const lbl = String(b.accountName || code).trim();
    if (code && !isSheetErr_(code)) accountSet[code] = isSheetErr_(lbl) ? (accountSet[code] || 'Unlinked Account') : lbl;
  });
  ctx.transactions.forEach(t => {
    const code = String(t.accountCode || '').trim();
    const lbl = String(t.accountLabel || code).trim();
    if (code && !isSheetErr_(code)) accountSet[code] = accountSet[code] || (isSheetErr_(lbl) ? code : lbl);
    if (t.bank && !isSheetErr_(t.bank)) bankSet[t.bank] = true;
    if (t.instrument && !isSheetErr_(t.instrument)) instSet[t.instrument] = true;
  });

  return {
    categories: catNames,
    categoryDetails: ctx.categoryMap,
    accounts: Object.keys(accountSet).map(code => ({ code: code, label: accountSet[code] })),
    banks: Object.keys(bankSet).sort(),
    instruments: Object.keys(instSet).sort(),
    txnTypes: Object.keys(FINORA_ALLOWED_TXN_TYPES),
    rulesCount: (ctx.rules || []).length,
    recurringObligations: ctx.recurringObligations || [],
    holidayCalendarCount: (ctx.holidayCalendar || []).length
  };
}

// ============================================================================
// Workbook Readers (Single-Batch, Header-First + Exact Positional Fallbacks)
// ============================================================================

function getMobilePrivacySettings_() {
  const props = PropertiesService.getScriptProperties();
  return {
    hideIncome: parseBoolSetting_(finoraSetting_(props, 'FINORA_HIDE_INCOME'), parseBoolSetting_(FINORA_SCRIPT_DEFAULTS.FINORA_HIDE_INCOME, false)),
    maskDefault: parseBoolSetting_(finoraSetting_(props, 'FINORA_MASK_DEFAULT'), parseBoolSetting_(FINORA_SCRIPT_DEFAULTS.FINORA_MASK_DEFAULT, true)),
    aiEnabled: parseBoolSetting_(finoraSetting_(props, 'FINORA_AI_ENABLED'), parseBoolSetting_(FINORA_SCRIPT_DEFAULTS.FINORA_AI_ENABLED, true))
  };
}

/**
 * Returns lightweight loader-safe companion settings synchronously for doGet()
 * without blocking on a Spreadsheet read.
 */
function getCompanionBootSettingsSafe_() {
  const defaults = {
    enabled: true,
    character: 'mindful_panda',
    defaultMood: 'idle',
    loadingSequence: true,
    animationIntensity: 'balanced',
    reducedMotion: 'respect_system_preference',
    greetings: [
      'Welcome back. Let us see what your money supports today.',
      'Quiet clarity first — tap anytime to explore or ask FINORA AI.',
      'Everything here stays grounded in your verified ledger.'
    ],
    riveSrc: '',
    serverLockedOff: false
  };
  try {
    const cachedRaw = CacheService.getUserCache().get('finora_companion_boot_v1');
    if (cachedRaw) {
      const parsed = JSON.parse(cachedRaw);
      if (parsed && typeof parsed === 'object') {
        Object.assign(defaults, parsed);
      }
    }
  } catch (e) { /* use defaults */ }
  try {
    const props = PropertiesService.getScriptProperties();
    const serverFlag = finoraSetting_(props, 'FINORA_COMPANION_ENABLED');
    if (serverFlag !== null && serverFlag !== undefined && String(serverFlag).trim() !== '') {
      const serverEnabled = parseBoolSetting_(serverFlag, true);
      if (!serverEnabled) {
        defaults.enabled = false;
        defaults.serverLockedOff = true;
      }
    }
    const riveProp = String(finoraSetting_(props, 'FINORA_COMPANION_RIVE_URL') || '').trim();
    if (riveProp && !defaults.riveSrc) defaults.riveSrc = riveProp.slice(0, 300);
  } catch (e) { /* ignore */ }
  return defaults;
}

function parseBoolSetting_(val, defaultVal) {
  if (val === null || val === undefined || String(val).trim() === '') return defaultVal;
  const norm = String(val).trim().toUpperCase();
  if (norm === 'TRUE' || norm === '1' || norm === 'YES') return true;
  if (norm === 'FALSE' || norm === '0' || norm === 'NO') return false;
  return defaultVal;
}

function openFinoraSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  const id = (finoraSetting_(props, 'FINORA_SPREADSHEET_ID') || props.getProperty('SPREADSHEET_ID') || '').trim();
  if (!id) {
    throw new Error(
      'FINORA spreadsheet ID is not configured. Set "FINORA_SPREADSHEET_ID" or "SPREADSHEET_ID" in Project Settings > Script properties.'
    );
  }
  return SpreadsheetApp.openById(id);
}

function safeReadSheet_(label, fn, fallback, warnings) {
  try {
    return fn();
  } catch (err) {
    finoraLog_('WARN', 'safeReadSheet_', '', 'Non-fatal read error on ' + label, { err: err.message });
    if (warnings) warnings.push(label + ' could not be read: ' + safeErrorMessage_(err));
    return fallback;
  }
}

function loadWorkbookContext_(ss, warnings, includeSources, includeExtended, fastOverviewOnly) {
  const categoryMap = safeReadSheet_('Categories', () => readCategories_(ss, warnings), {}, warnings);
  const transactions = readTransactions_(ss, warnings);
  const configData = safeReadSheet_('Config', () => readConfigSheet_(ss, warnings, includeExtended), { accountResolution: [], baselines: [], obligations: [] }, warnings);
  const sources = includeSources ? safeReadSheet_('Source Log', () => readSources_(ss, warnings), [], warnings) : [];
  const rules = includeExtended ? safeReadSheet_('Rules', () => readRules_(ss, warnings), [], warnings) : [];
  const monthlySummary = includeExtended ? safeReadSheet_('Monthly Summary', () => readMonthlySummary_(ss, warnings), [], warnings) : [];
  const dashboardCalc = includeExtended && !fastOverviewOnly ? safeReadSheet_('Dashboard_Calc', () => readDashboardCalc_(ss, warnings), [], warnings) : [];
  const holidayCalendar = includeExtended ? safeReadSheet_('Holiday Calendar', () => readHolidayCalendar_(ss, warnings), [], warnings) : [];

  return {
    transactions: transactions,
    categoryMap: categoryMap,
    configAccounts: configData.accountResolution,
    configBaselines: configData.baselines,
    recurringObligations: configData.obligations,
    sources: sources,
    rules: rules,
    monthlySummary: monthlySummary,
    dashboardCalc: dashboardCalc,
    holidayCalendar: holidayCalendar
  };
}

/**
 * Reads Transaction Log (41 columns A1:AO1 + optional AP: DateTime Precision, AQ: Currency).
 */
function readTransactions_(ss, warnings, strictEvidence) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.transactions);
  if (!sheet) {
    throw new Error('Required sheet "' + FINORA_SHEET_NAMES.transactions + '" was not found.');
  }
  const values = sheet.getDataRange().getValues();
  if (!values.length) { if(strictEvidence) warnings.push('Missing ledger headers'); return []; }
  const colCount = values[0].length;
  const idx = buildHeaderIndex_(values[0]);
  if(strictEvidence) {
    const required=[['transaction id','txn id','id'],['datetime','date time','timestamp','date'],['amount','txn amount'],['type','txn type','transaction type'],['category'],['review status'],['validation flag'],['account','account code'],['budget month'],['income month']];
    if(required.some(aliases=>findCol_(idx,aliases,-1,colCount)===-1)) {warnings.push('Required intelligence ledger headers missing');return [];}
  }
  if (values.length < 2) return [];

  const cId = findCol_(idx, ['transaction id', 'txn id', 'id'], 0, colCount);
  const cDate = findCol_(idx, ['datetime', 'date time', 'timestamp', 'date'], 1, colCount);
  const cAmt = findCol_(idx, ['amount', 'txn amount'], 2, colCount);
  const cBank = findCol_(idx, ['bank'], 3, colCount);
  const cAccType = findCol_(idx, ['account type'], 4, colCount);
  const cMerch = findCol_(idx, ['merchant', 'raw merchant'], 5, colCount);
  const cCat = findCol_(idx, ['category'], 6, colCount);
  const cNotes = findCol_(idx, ['user notes', 'notes', 'purpose'], 7, colCount);
  const cType = findCol_(idx, ['type', 'txn type', 'transaction type'], 8, colCount);
  const cInst = findCol_(idx, ['instrument', 'payment instrument'], 9, colCount);
  // Optional workbook extensions are header-driven; AP may contain unrelated metadata.
  const cEffAcc = findCol_(idx, ['effective account'], -1, colCount);
  const cAccCode = findCol_(idx, ['account', 'account code'], 10, colCount);
  const cCardName = findCol_(idx, ['card name', 'card'], 11, colCount);
  const cIsRec = findCol_(idx, ['is recurring', 'recurring'], 12, colCount);
  const cIntTrans = findCol_(idx, ['is internal transfer', 'internal transfer'], 13, colCount);
  const cNeedsRev = findCol_(idx, ['needs review'], 14, colCount);
  const cCounter = findCol_(idx, ['counterparty'], 15, colCount);
  const cRef = findCol_(idx, ['ref no', 'reference no', 'reference number'], 16, colCount);
  const cBal = findCol_(idx, ['balance after', 'available balance after'], 17, colCount);
  const cRev = findCol_(idx, ['review status'], 19, colCount);
  const cRevReason = findCol_(idx, ['review reason'], 20, colCount);
  const cRuleApp = findCol_(idx, ['rule applied'], 23, colCount);
  const cRuleType = findCol_(idx, ['rule type'], 24, colCount);
  const cCatConf = findCol_(idx, ['category confidence', 'confidence'], 25, colCount);
  const cValFlag = findCol_(idx, ['validation flag'], 26, colCount);
  const cSrcId = findCol_(idx, ['source id'], 30, colCount);
  const cSrcH = findCol_(idx, ['message hash', 'source hash'], 32, colCount);
  const cMerchClean = findCol_(idx, ['merchant cleaned', 'cleaned merchant'], 34, colCount);
  const cIsInv = findCol_(idx, ['is investment', 'investment'], 35, colCount);
  const cIsCardPay = findCol_(idx, ['is card payment', 'card payment'], 36, colCount);
  const cBudM = findCol_(idx, ['budget month'], 39, colCount);
  const cIncM = findCol_(idx, ['income month'], 40, colCount);
  const cPrec = findCol_(idx, ['datetime precision', 'date precision'], -1, colCount);
  const cCurr = findCol_(idx, ['currency'], -1, colCount);
  const cVerifiedByGemini = findCol_(idx, ['verified by gemini'], -1, colCount);

  const rows = [];
  const strictIds=new Set();
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (row.every(cell => cell === '' || cell === null)) continue;

    const rawDate = cDate !== -1 ? row[cDate] : null;
    const dateStr = formatDateCell_(rawDate);
    const timeStr = formatTimeCell_(rawDate);
    const period = dateStr ? dateStr.slice(0, 7) : '';
    const signedAmount = parseNumber_(cAmt !== -1 ? row[cAmt] : 0);
    const rawType = String(cType !== -1 ? row[cType] : '').trim().toLowerCase();
    const bank = String(cBank !== -1 ? row[cBank] : '').trim();
    const accType = String(cAccType !== -1 ? row[cAccType] : '').trim();
    const rawAccCode = String(cAccCode !== -1 ? row[cAccCode] : '').trim();
    const rawEffAccCode = String(cEffAcc !== -1 ? row[cEffAcc] : '').trim();
    const effAccCode = rawEffAccCode && !/^#/.test(rawEffAccCode) ? rawEffAccCode : '';
    const accCode = effAccCode || rawAccCode;
    const cardName = String(cCardName !== -1 ? row[cCardName] : '').trim();
    const accountLabel = cardName || accCode || [bank, accType].filter(Boolean).join(' ') || 'Primary Account';

    const rawMerch = String(cMerch !== -1 ? row[cMerch] : '').trim();
    const cleanMerch = String(cMerchClean !== -1 ? row[cMerchClean] : '').trim();
    const sameNormMerch = Boolean(rawMerch && cleanMerch && finoraNormalizeMerchant(cleanMerch) === finoraNormalizeMerchant(rawMerch));
    const preferRawCased = sameNormMerch && cleanMerch === cleanMerch.toLowerCase() && /[A-Za-z]/.test(rawMerch);
    const merchantDisplay = preferRawCased
      ? rawMerch
      : ((cleanMerch && cleanMerch.toLowerCase() !== 'unspecified') ? cleanMerch : (rawMerch || 'Unknown Merchant'));

    const category = String(cCat !== -1 ? row[cCat] : '').trim() || 'Uncategorized';
    const reviewStatus = String(cRev !== -1 ? row[cRev] : '').trim();
    const valFlag = String(cValFlag !== -1 ? row[cValFlag] : '').trim();
    const valFlagUpper = valFlag.toUpperCase();
    const revUpper = reviewStatus.toUpperCase();

    const isExcluded = rawType === 'void' || rawType === 'ignored' ||
      revUpper.indexOf('REJECTED') === 0 || valFlagUpper === 'DUPLICATE' ||
      valFlagUpper === 'DUPLICATE_REJECTED' || valFlagUpper === 'DUPLICATE_CANDIDATE' ||
      valFlagUpper === 'PROVISIONAL' || valFlagUpper === 'SOURCE_CONFLICT' || valFlagUpper === 'REJECTED';

    if(strictEvidence) {
      const id=String(row[cId]||'').trim(),rawAmount=row[cAmt];
      const numeric=typeof rawAmount==='number'?Number.isFinite(rawAmount):typeof rawAmount==='string'&&/^[+-]?(?:\d+|\d{1,3}(?:,\d{2})*,\d{3})(?:\.\d+)?$/.test(rawAmount.trim());
      const validDate=/^\d{4}-\d{2}-\d{2}$/.test(dateStr)&&!isNaN(Date.parse(dateStr+'T00:00:00Z'))&&new Date(dateStr+'T00:00:00Z').toISOString().slice(0,10)===dateStr;
      if(!id||strictIds.has(id)||!numeric||!validDate||!rawType) warnings.push('Malformed or ambiguous ledger row');
      strictIds.add(id);
    }
    rows.push({
      rowNum: r + 1,
      transactionId: String(cId !== -1 ? row[cId] : ('ROW-' + (r + 1))).trim(),
      dateStr: dateStr,
      timeStr: timeStr,
      sortTs: dateStr ? Date.parse(dateStr + 'T' + (timeStr || '00:00:00') + '+05:30') || 0 : 0,
      period: period,
      signedAmount: signedAmount,
      currency: String(cCurr !== -1 ? row[cCurr] : '').trim() || 'INR',
      datePrecision: String(cPrec !== -1 ? row[cPrec] : '').trim() || (timeStr && timeStr !== '00:00:00' ? 'ACTUAL_DATETIME' : 'DATE_ONLY'),
      verifiedByGemini: String(cVerifiedByGemini !== -1 ? row[cVerifiedByGemini] : '').trim(),
      txnType: normalizeTxnType_(rawType, signedAmount),
      bank: bank,
      accountType: accType,
      accountCode: accCode,
      cardName: cardName,
      accountLabel: accountLabel,
      instrument: String(cInst !== -1 ? row[cInst] : '').trim(),
      merchantRaw: rawMerch,
      merchantCleaned: cleanMerch,
      merchantDisplay: merchantDisplay,
      category: category,
      categoryKey: category.toLowerCase(),
      purpose: String(cNotes !== -1 ? row[cNotes] : '').trim(),
      counterparty: String(cCounter !== -1 ? row[cCounter] : '').trim(),
      referenceNo: String(cRef !== -1 ? row[cRef] : '').trim(),
      availableBalanceAfter: cBal !== -1 && row[cBal] !== '' && row[cBal] !== null ? parseNumber_(row[cBal]) : null,
      isInternalTransfer: parseBool_(cIntTrans !== -1 ? row[cIntTrans] : false),
      isRecurring: parseBool_(cIsRec !== -1 ? row[cIsRec] : false),
      needsReview: parseBool_(cNeedsRev !== -1 ? row[cNeedsRev] : false),
      reviewStatus: reviewStatus,
      reviewReason: String(cRevReason !== -1 ? row[cRevReason] : '').trim(),
      ruleApplied: String(cRuleApp !== -1 ? row[cRuleApp] : '').trim(),
      ruleType: String(cRuleType !== -1 ? row[cRuleType] : '').trim(),
      categoryConfidence: cCatConf !== -1 && row[cCatConf] !== '' && row[cCatConf] !== null ? round2_(parseNumber_(row[cCatConf])) : null,
      validationFlag: valFlag,
      isInvestment: parseBool_(cIsInv !== -1 ? row[cIsInv] : false),
      isCardPayment: parseBool_(cIsCardPay !== -1 ? row[cIsCardPay] : false),
      budgetMonth: formatPeriodCell_(cBudM !== -1 ? row[cBudM] : null),
      incomeMonth: formatPeriodCell_(cIncM !== -1 ? row[cIncM] : null),
      sourceId: String(cSrcId !== -1 ? row[cSrcId] : '').trim(),
      sourceHash: String(cSrcH !== -1 ? row[cSrcH] : '').trim(),
      isExcluded: isExcluded
    });
  }
  return rows;
}

/**
 * Reads Categories (A1:E1 + optional F: Expense Nature, G: Essentiality).
 */
function readCategories_(ss, warnings) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.categories);
  const map = {};
  if (!sheet) {
    warnings.push('Categories sheet not found; Expense Nature and Essentiality defaulted to Unknown.');
    return map;
  }
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return map;

  const colCount = values[0].length;
  const idx = buildHeaderIndex_(values[0]);
  const cName = findCol_(idx, ['category', 'category name'], 0, colCount);
  const cActive = findCol_(idx, ['active', 'is active', 'enabled'], 1, colCount);
  const cSuper = findCol_(idx, ['super category', 'group'], 2, colCount);
  const cDesc = findCol_(idx, ['description', 'notes'], 3, colCount);
  const cNature = findCol_(idx, ['expense nature', 'nature'], colCount > 5 ? 5 : -1, colCount);
  const cEss = findCol_(idx, ['essentiality'], colCount > 6 ? 6 : -1, colCount);

  for (let r = 1; r < values.length; r++) {
    const name = String(cName !== -1 ? values[r][cName] : values[r][0]).trim();
    if (!name) continue;
    if (cActive !== -1 && (values[r][cActive] === false || String(values[r][cActive]).toUpperCase() === 'FALSE')) continue;
    map[name.toLowerCase()] = {
      name: name,
      superCategory: cSuper !== -1 ? String(values[r][cSuper] || '').trim() : '',
      description: cDesc !== -1 ? String(values[r][cDesc] || '').trim() : '',
      expenseNature: String(cNature !== -1 ? values[r][cNature] : '').trim() || 'Unknown',
      essentiality: String(cEss !== -1 ? values[r][cEss] : '').trim() || 'Unknown'
    };
  }
  return map;
}

/**
 * Reads Rules (A1:AB1, 28 columns).
 */
function readRules_(ss, warnings) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.rules);
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(h => String(h || '').trim());
  const out = [];
  for (let r = 1; r < values.length && out.length < 150; r++) {
    if (values[r].every(c => c === '' || c === null)) continue;
    const obj = {};
    headers.forEach((h, i) => { if (h) obj[h] = values[r][i]; });
    out.push(obj);
  }
  return out;
}

/**
 * Reads Holiday Calendar (A1:D1: Date | Calendar Group | Is Working Day | Description).
 */
function readHolidayCalendar_(ss, warnings) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.holidayCalendar);
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const colCount = values[0].length;
  const idx = buildHeaderIndex_(values[0]);
  const cDate = findCol_(idx, ['date', 'holiday date'], 0, colCount);
  const cGrp = findCol_(idx, ['calendar group', 'group', 'holiday group', 'calendar', 'region', 'calendar type'], 1, colCount);
  const cWork = findCol_(idx, ['is working day', 'working day', 'is workday', 'workday'], 2, colCount);
  const cDesc = findCol_(idx, ['description', 'holiday name', 'name', 'notes'], 3, colCount);

  const out = [];
  for (let r = 1; r < values.length; r++) {
    const d = formatDateCell_(cDate !== -1 ? values[r][cDate] : null);
    if (!d) continue;
    out.push({
      date: d,
      calendarGroup: cGrp !== -1 ? String(values[r][cGrp] || '').trim() : '',
      isWorkingDay: cWork !== -1 ? parseBool_(values[r][cWork]) : false,
      description: cDesc !== -1 ? String(values[r][cDesc] || '').trim() : ''
    });
  }
  return out;
}

/**
 * Reads Monthly Summary (A1:AD1, 30 columns).
 */
function readMonthlySummary_(ss, warnings) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.monthlySummary);
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const colCount = values[0].length;
  const idx = buildHeaderIndex_(values[0]);
  const cMonth = findCol_(idx, ['month', 'period', 'budget month'], 0, colCount);
  const cInc = findCol_(idx, ['income', 'total income', 'eligible income'], 1, colCount);
  const cExp = findCol_(idx, ['expenses', 'total expenses', 'net consumption'], 2, colCount);
  const cNet = findCol_(idx, ['net cash', 'surplus', 'net'], 3, colCount);
  const cCard = findCol_(idx, ['credit card payments', 'card payments', 'card settlements'], 4, colCount);
  const cSavRate = findCol_(idx, ['savings rate', 'savings rate pct', 'savings'], 14, colCount);
  const cBudSalary = findCol_(idx, ['budget month salary', 'budget salary'], colCount > 24 ? 24 : -1, colCount);
  const cBudOtherInc = findCol_(idx, ['budget month other income', 'budget other income'], colCount > 25 ? 25 : -1, colCount);
  const cBudInc = findCol_(idx, ['total budget income', 'budget income', 'budgeted income', 'budget month income', 'income budget'], colCount > 26 ? 26 : -1, colCount);
  const cBudExp = findCol_(idx, ['budget expenses', 'budget expense', 'budgeted expenses', 'budget month expenses', 'expense budget'], -1, colCount);
  const cBudSurp = findCol_(idx, ['budget pre-sweep surplus', 'budget surplus', 'budgeted surplus', 'budget net', 'budget net cash', 'budget month surplus'], colCount > 27 ? 27 : -1, colCount);
  const cDualMode = findCol_(idx, ['dual view reconciliation', 'dual view mode', 'view mode', 'dual mode', 'accounting view'], colCount > 29 ? 29 : -1, colCount);

  const categoryCols = [
    { name: 'Housing & utilities', fallback: 5 },
    { name: 'Food & dining', fallback: 6 },
    { name: 'Shopping', fallback: 7 },
    { name: 'Bills & subscription', fallback: 8 },
    { name: 'Transportation', fallback: 9 },
    { name: 'Healthcare', fallback: 10 },
    { name: 'Investment & savings', fallback: 11 },
    { name: 'Cash', fallback: 12 },
    { name: 'Miscellaneous', fallback: 13 }
  ];

  const out = [];
  for (let r = 1; r < values.length; r++) {
    const p = formatPeriodCell_(cMonth !== -1 ? values[r][cMonth] : null);
    if (!p) continue;
    const categoryTotals = {};
    categoryCols.forEach(cc => {
      const col = findCol_(idx, [cc.name], cc.fallback, colCount);
      if (col !== -1 && values[r][col] !== '') {
        categoryTotals[cc.name.toLowerCase()] = parseNumber_(values[r][col]);
      }
    });

    out.push({
      period: p,
      income: cInc !== -1 ? parseNumber_(values[r][cInc]) : 0,
      expenses: cExp !== -1 ? parseNumber_(values[r][cExp]) : 0,
      netCash: cNet !== -1 ? parseNumber_(values[r][cNet]) : 0,
      creditCardPayments: cCard !== -1 ? parseNumber_(values[r][cCard]) : 0,
      savingsRate: cSavRate !== -1 ? values[r][cSavRate] : null,
      budgetMonthSalary: cBudSalary !== -1 ? parseNumber_(values[r][cBudSalary]) : null,
      budgetMonthOtherIncome: cBudOtherInc !== -1 ? parseNumber_(values[r][cBudOtherInc]) : null,
      budgetIncome: cBudInc !== -1 ? parseNumber_(values[r][cBudInc]) : null,
      budgetExpenses: cBudExp !== -1 ? parseNumber_(values[r][cBudExp]) : null,
      budgetSurplus: cBudSurp !== -1 ? parseNumber_(values[r][cBudSurp]) : null,
      dualViewMode: cDualMode !== -1 ? String(values[r][cDualMode] || '').trim() : '',
      categoryTotals: categoryTotals
    });
  }
  return out;
}

function readDashboardCalc_(ss, warnings) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.dashboardCalc);
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const out = [];
  for (let r = 0; r < Math.min(values.length, 40); r++) {
    const label = String(values[r][0] || '').trim();
    if (!label) continue;
    out.push({ metric: label, value: values[r][1] });
  }
  return out;
}

/**
 * Reads optional AI Action Queue (Queue ID, Run ID, Queued At (IST), Action Type, Transaction ID,
 * Canonical Txn ID, Field, Old Value, New Value, Reason, Evidence / Source Ref, Status, Executed At (IST), Script Notes).
 */
function readAiActionQueue_(ss, warnings) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.aiActionQueue);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getDataRange().getValues();
  const colCount = values[0].length;
  const idx = buildHeaderIndex_(values[0]);

  const cQid = findCol_(idx, ['queue id', 'id'], 0, colCount);
  const cRunId = findCol_(idx, ['run id'], 1, colCount);
  const cQueuedAt = findCol_(idx, ['queued at ist', 'queued at'], 2, colCount);
  const cType = findCol_(idx, ['action type', 'type'], 3, colCount);
  const cTxnId = findCol_(idx, ['transaction id', 'txn id'], 4, colCount);
  const cCanonId = findCol_(idx, ['canonical txn id', 'canonical transaction id', 'survivor id'], 5, colCount);
  const cField = findCol_(idx, ['field', 'column'], 6, colCount);
  const cOld = findCol_(idx, ['old value'], 7, colCount);
  const cNew = findCol_(idx, ['new value'], 8, colCount);
  const cReason = findCol_(idx, ['reason'], 9, colCount);
  const cEvidence = findCol_(idx, ['evidence source ref', 'evidence', 'source ref'], 10, colCount);
  const cStatus = findCol_(idx, ['status'], 11, colCount);
  const cExecAt = findCol_(idx, ['executed at ist', 'executed at'], 12, colCount);
  const cNotes = findCol_(idx, ['script notes', 'notes'], 13, colCount);

  const items = [];
  const nowMs = Date.now();
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const qId = String(cQid !== -1 ? row[cQid] : '').trim();
    const txnId = String(cTxnId !== -1 ? row[cTxnId] : '').trim();
    if (!qId && !txnId) continue;
    const rawStatus = String(cStatus !== -1 ? row[cStatus] : 'PENDING').trim().toUpperCase() || 'PENDING';
    const isPending = rawStatus === 'PENDING' || rawStatus === 'NEEDS_CONFIRMATION' || rawStatus === 'OPEN' || rawStatus === 'USER_APPROVED';
    const queuedAtRaw = cQueuedAt !== -1 ? row[cQueuedAt] : '';
    const queuedAtStr = formatRawCellForAudit_(queuedAtRaw);
    const reasonStr = String(cReason !== -1 ? row[cReason] : '').trim();
    const notesStr = String(cNotes !== -1 ? row[cNotes] : '').trim();
    const queuedMs = queuedAtRaw instanceof Date ? queuedAtRaw.getTime() : Date.parse(String(queuedAtStr || '').replace(' ', 'T'));
    const ageHours = (Number.isFinite(queuedMs) && queuedMs > 0) ? Math.max(0, Math.round(((nowMs - queuedMs) / 3600000) * 10) / 10) : null;
    const isExplicitlyStale = /\b(stale|obsolete|superseded|already\s+(resolved|archived|applied))\b/i.test(notesStr + ' ' + reasonStr);
    const isStale = isPending && (isExplicitlyStale || (ageHours !== null && ageHours >= 48));
    items.push({
      rowNum: r + 1,
      queueId: qId || ('AQ-ROW-' + (r + 1)),
      runId: String(cRunId !== -1 ? row[cRunId] : '').trim(),
      queuedAt: queuedAtStr,
      actionType: String(cType !== -1 ? row[cType] : '').trim().toUpperCase(),
      transactionId: txnId,
      canonicalTxnId: String(cCanonId !== -1 ? row[cCanonId] : '').trim(),
      field: String(cField !== -1 ? row[cField] : '').trim(),
      oldValue: formatRawCellForAudit_(cOld !== -1 ? row[cOld] : ''),
      newValue: formatRawCellForAudit_(cNew !== -1 ? row[cNew] : ''),
      reason: reasonStr,
      evidenceRef: String(cEvidence !== -1 ? row[cEvidence] : '').trim(),
      status: rawStatus,
      isPending: isPending,
      isStale: isStale,
      ageHours: ageHours,
      executedAt: formatRawCellForAudit_(cExecAt !== -1 ? row[cExecAt] : ''),
      scriptNotes: notesStr
    });
  }
  const rev = items.reverse();
  let closedKept = 0;
  return rev.filter(it => {
    if (it.isPending) return true;
    if (closedKept >= 60) return false;
    closedKept++;
    return true;
  });
}

/**
 * Suppresses unmapped/duplicate Data Health noise when an open AI Action Queue proposal
 * already covers the same transaction (e.g. ARCHIVE_DUPLICATE for an unmapped duplicate row).
 */
function suppressIntegrityItemsCoveredByQueue_(integrity, pendingAiActions) {
  if (!integrity || !Array.isArray(pendingAiActions) || !pendingAiActions.length) return integrity;
  const archiveByTxn = {};
  pendingAiActions.forEach(it => {
    if (it && it.isPending && it.actionType === 'ARCHIVE_DUPLICATE' && it.transactionId && it.transactionId !== 'NEW') {
      archiveByTxn[String(it.transactionId).trim()] = it.queueId || true;
    }
  });
  if (!Object.keys(archiveByTxn).length) return integrity;

  let suppressedCount = 0;
  const nextGroups = (integrity.structuredGroups || []).map(g => {
    if (g.key !== 'unmapped_accounts' || !Array.isArray(g.items) || !g.items.length) return g;
    const kept = g.items.filter(u => {
      const tid = String(u && u.transactionId || '').trim();
      if (tid && archiveByTxn[tid]) {
        suppressedCount++;
        return false;
      }
      return true;
    });
    if (kept.length === g.items.length) return g;
    return Object.assign({}, g, {
      count: kept.length,
      severity: kept.length ? g.severity : 'Clean',
      status: kept.length ? g.status : 'Clear',
      suppressedByQueueCount: suppressedCount,
      items: kept
    });
  });

  if (!suppressedCount) return integrity;
  const nextActionable = Math.max(0, Number(integrity.actionableLooseEndsCount || 0) - suppressedCount);
  return Object.assign({}, integrity, {
    actionableLooseEndsCount: nextActionable,
    unresolvedCount: nextActionable,
    suppressedByQueueCount: suppressedCount,
    structuredGroups: nextGroups
  });
}

/**
 * Parses an INSERT_TXN proposal payload from AI Action Queue `New Value`.
 * Supports JSON object OR pipe-delimited string:
 *   YYYY-MM-DD HH:MM:SS | -1093.00 | SBI_CASHBACK_CC | FirstClub | Food & dining | Notes
 */
function parseAiInsertTxnPayload_(rawValue, reason, userNotesOverride, categoryMap, configData) {
  const txt = String(rawValue || '').trim();
  if (!txt) throw new Error('INSERT_TXN proposal has empty New Value payload.');

  let parsed = null;
  if (txt.charAt(0) === '{') {
    let obj;
    try { obj = JSON.parse(txt); } catch (parseErr) {
      throw new Error('INSERT_TXN JSON payload is invalid: ' + (parseErr && parseErr.message ? parseErr.message : 'malformed JSON'));
    }
    const signedRaw = parseNumber_(obj.amount !== undefined ? obj.amount : obj.signedAmount);
    if (!signedRaw) throw new Error('INSERT_TXN JSON amount must be non-zero.');
    parsed = {
      dateTimeStr: String(obj.dateTime || ((obj.date || '') + ' ' + (obj.time || '12:00:00'))).trim(),
      signedAmount: signedRaw,
      accountCode: String(obj.accountCode || obj.account || '').trim(),
      merchant: String(obj.merchant || '').trim(),
      category: String(obj.category || 'Uncategorized').trim(),
      notes: String(obj.notes || obj.userNotes || '').trim(),
      txnType: String(obj.txnType || '').trim().toLowerCase(),
      referenceNo: String(obj.referenceNo || obj.refNo || '').trim()
    };
  } else {
    const parts = txt.split('|').map(s => s.trim());
    if (parts.length < 4) {
      throw new Error('INSERT_TXN New Value must use "YYYY-MM-DD HH:MM:SS | ±Amount | ACCOUNT_CODE | Merchant | Category | Notes".');
    }
    const signedRaw = parseNumber_(parts[1]);
    if (!signedRaw) throw new Error('INSERT_TXN amount must be non-zero: ' + parts[1]);
    parsed = {
      dateTimeStr: parts[0],
      signedAmount: signedRaw,
      accountCode: parts[2] || '',
      merchant: parts[3] || '',
      category: parts[4] || 'Uncategorized',
      notes: parts.slice(5).join(' | ').trim(),
      txnType: '',
      referenceNo: ''
    };
  }

  const dtParts = parsed.dateTimeStr.split(/\s+/);
  const dateStr = normalizeDateStr_(dtParts[0]);
  if (!dateStr) throw new Error('INSERT_TXN date is invalid: ' + parsed.dateTimeStr);
  const timeToken = dtParts[1] || '12:00:00';
  const timeStr = /^\d{2}:\d{2}(:\d{2})?$/.test(timeToken) ? (timeToken.length === 5 ? timeToken + ':00' : timeToken) : '12:00:00';

  const lowCat = String(parsed.category || '').toLowerCase();
  const inferredType = parsed.txnType && FINORA_ALLOWED_TXN_TYPES[parsed.txnType] === true
    ? parsed.txnType
    : (parsed.signedAmount > 0
      ? ((lowCat.indexOf('refund') !== -1 || lowCat.indexOf('cashback') !== -1) ? 'refund' : 'income')
      : (lowCat.indexOf('investment') !== -1 || lowCat.indexOf('sip') !== -1 ? 'investment' : 'expense'));

  const combinedNotes = userNotesOverride !== undefined && userNotesOverride !== ''
    ? userNotesOverride
    : (parsed.notes || String(reason || '').trim());

  const validated = validateCreatePayload_({
    amount: Math.abs(parsed.signedAmount),
    txnType: inferredType,
    date: dateStr,
    time: timeStr,
    merchant: parsed.merchant,
    category: parsed.category,
    accountCode: parsed.accountCode,
    userNotes: combinedNotes,
    referenceNo: parsed.referenceNo,
    budgetMonth: dateStr.slice(0, 7),
    incomeMonth: dateStr.slice(0, 7)
  }, categoryMap, configData);

  return {
    validated: validated,
    signedAmount: round2_(parsed.signedAmount < 0 ? -Math.abs(validated.amount) : Math.abs(validated.amount))
  };
}

/**
 * Reads the latest scheduler rows from AI Run Log.
 */
function readAiRunLog_(ss, warnings) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.aiRunLog);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getDataRange().getValues();
  const colCount = values[0].length;
  const idx = buildHeaderIndex_(values[0]);

  const cRunId = findCol_(idx, ['run id', 'id'], 0, colCount);
  const cDate = findCol_(idx, ['run date ist', 'run date', 'date'], 1, colCount);
  const cStatus = findCol_(idx, ['run status', 'status'], 2, colCount);
  const cScanned = findCol_(idx, ['rows scanned', 'scanned'], 3, colCount);
  const cEmailVer = findCol_(idx, ['email verified', 'verified'], 4, colCount);
  const cAutoFixed = findCol_(idx, ['auto fixed', 'autofixed'], 5, colCount);
  const cFlagged = findCol_(idx, ['flagged needs tap', 'flagged', 'needs tap'], 6, colCount);
  const cWatch = findCol_(idx, ['pending watchlist', 'watchlist'], 7, colCount);
  const cProposals = findCol_(idx, ['rule proposals'], 8, colCount);
  const cNotes = findCol_(idx, ['key insights notes', 'key insights', 'notes'], 9, colCount);

  const runs = [];
  for (let r = values.length - 1; r >= 1 && runs.length < 5; r--) {
    const row = values[r];
    const runId = String(cRunId !== -1 ? row[cRunId] : '').trim();
    if (!runId) continue;
    runs.push({
      runId: runId,
      runDate: formatRawCellForAudit_(cDate !== -1 ? row[cDate] : ''),
      runStatus: String(cStatus !== -1 ? row[cStatus] : '').trim(),
      rowsScanned: parseNumber_(cScanned !== -1 ? row[cScanned] : 0),
      emailVerified: parseNumber_(cEmailVer !== -1 ? row[cEmailVer] : 0),
      autoFixed: parseNumber_(cAutoFixed !== -1 ? row[cAutoFixed] : 0),
      flaggedNeedsTap: parseNumber_(cFlagged !== -1 ? row[cFlagged] : 0),
      pendingWatchlist: String(cWatch !== -1 ? row[cWatch] : '').trim(),
      ruleProposals: String(cProposals !== -1 ? row[cProposals] : '').trim(),
      insights: String(cNotes !== -1 ? row[cNotes] : '').trim()
    });
  }
  return runs;
}

function summarizeGeminiVerification_(transactions, pendingQueueCount) {
  let verifiedEmail = 0;
  let smsChecked = 0;
  let pendingEmail = 0;
  let unchecked = 0;
  (transactions || []).forEach(t => {
    if (!t || t.isExcluded) return;
    const v = String(t.verifiedByGemini || '').trim().toLowerCase();
    if (!v) unchecked++;
    else if (v.indexOf('verified') !== -1) verifiedEmail++;
    else if (v.indexOf('sms_only') !== -1 || v.indexOf('checked') !== -1) smsChecked++;
    else if (v.indexOf('pending') !== -1) pendingEmail++;
    else unchecked++;
  });
  return {
    verifiedEmailCount: verifiedEmail,
    smsCheckedCount: smsChecked,
    pendingEmailCount: pendingEmail,
    uncheckedCount: unchecked,
    pendingQueueCount: Number(pendingQueueCount) || 0
  };
}

/**
 * Writes AI Action Queue resolution columns (Status, Executed At, Script Notes)
 * in a single batched setValues() call when contiguous (cuts RPCs by 3x).
 */
function writeQueueResolutionCells_(qSheet, qRowNum, cStatus, cExecAt, cNotes, status, execIst, notes) {
  if (cStatus !== -1 && cExecAt === cStatus + 1 && cNotes === cStatus + 2) {
    qSheet.getRange(qRowNum, cStatus + 1, 1, 3).setValues([[status, execIst, notes].map(literalSheetValue_)]);
    return;
  }
  if (cStatus !== -1) qSheet.getRange(qRowNum, cStatus + 1).setValue(status);
  if (cExecAt !== -1) qSheet.getRange(qRowNum, cExecAt + 1).setValue(execIst);
  if (cNotes !== -1) qSheet.getRange(qRowNum, cNotes + 1).setValue(literalSheetValue_(notes));
}

/**
 * Approves/applies or dismisses a queued Gemini scheduler proposal from AI Action Queue,
 * optionally saving user-provided Purpose / User Notes and confirming review in the same audited action.
 */
function FINORA_MOBILE_RESOLVE_AI_ACTION(request) {
  const mutationStarted = Date.now();
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  const lock = LockService.getScriptLock();
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const clientReqId = String(req.requestId || '').trim();
    const queueId = String(req.queueId || '').trim();
    const action = String(req.action || 'APPROVE_APPLY').trim().toUpperCase();
    const userNotes = req.userNotes !== undefined ? String(req.userNotes || '').trim() : undefined;
    const reason = String(req.reason || (action === 'DISMISS' ? 'Dismissed via FINORA Web App' : 'Confirmed via FINORA Web App')).trim();

    if (!clientReqId) return buildResponse_(false, 400, null, reqId, warnings, 'requestId is required.');
    if (!queueId) return buildResponse_(false, 400, null, reqId, warnings, 'queueId is required.');
    if (['APPROVE_APPLY', 'DISMISS', 'REJECT'].indexOf(action) === -1) {
      return buildResponse_(false, 400, null, reqId, warnings, 'Unsupported AI Action Queue action: ' + action);
    }

    lock.waitLock(15000);
    const cached = checkIdempotencyCache_(clientReqId);
    if (cached && cached.queueId) {
      return buildIdempotentReplayResponse_(req, cached, reqId, warnings, lock);
    }

    const ss = openFinoraSpreadsheet_();
    const qSheet = ss.getSheetByName(FINORA_SHEET_NAMES.aiActionQueue);
    if (!qSheet || qSheet.getLastRow() < 2) {
      return buildResponse_(false, 404, null, reqId, warnings, 'AI Action Queue sheet not found or empty.');
    }

    const qValues = qSheet.getDataRange().getValues();
    const qColCount = qValues[0].length;
    const qIdx = buildHeaderIndex_(qValues[0]);
    const cQid = findCol_(qIdx, ['queue id', 'id'], 0, qColCount);
    const cType = findCol_(qIdx, ['action type', 'type'], 3, qColCount);
    const cTxnId = findCol_(qIdx, ['transaction id', 'txn id'], 4, qColCount);
    const cCanonId = findCol_(qIdx, ['canonical txn id', 'canonical transaction id', 'survivor id'], 5, qColCount);
    const cField = findCol_(qIdx, ['field', 'column'], 6, qColCount);
    const cOld = findCol_(qIdx, ['old value'], 7, qColCount);
    const cNew = findCol_(qIdx, ['new value'], 8, qColCount);
    const cStatus = findCol_(qIdx, ['status'], 11, qColCount);
    const cReasonCol = findCol_(qIdx, ['reason'], 9, qColCount);
    const cEvidenceCol = findCol_(qIdx, ['evidence source ref', 'evidence', 'source ref'], 10, qColCount);
    const cExecAt = findCol_(qIdx, ['executed at ist', 'executed at'], 12, qColCount);
    const cNotes = findCol_(qIdx, ['script notes', 'notes'], 13, qColCount);

    let qRowIdx = -1;
    for (let r = 1; r < qValues.length; r++) {
      if (String(qValues[r][cQid] || '').trim() === queueId) {
        qRowIdx = r;
        break;
      }
    }
    if (qRowIdx === -1) {
      return buildResponse_(false, 404, null, reqId, warnings, 'Queue item not found: ' + queueId);
    }

    const qRow = qValues[qRowIdx];
    const qStatus = String(cStatus !== -1 ? qRow[cStatus] : '').trim().toUpperCase();
    if (cStatus === -1 || !['PENDING','NEEDS_CONFIRMATION','OPEN','USER_APPROVED'].includes(qStatus)) return buildResponse_(false,409,null,reqId,warnings,'Queue item is no longer open. Refresh before applying.');
    const qRowNum = qRowIdx + 1;
    const actionType = String(cType !== -1 ? qRow[cType] : '').trim().toUpperCase();
    let txnId = String(cTxnId !== -1 ? qRow[cTxnId] : '').trim();
    const canonicalTxnId = String(cCanonId !== -1 ? qRow[cCanonId] : '').trim();
    const qField = String(cField !== -1 ? qRow[cField] : '').trim();
    const qNewVal = formatRawCellForAudit_(cNew !== -1 ? qRow[cNew] : '');
    const qOldVal = formatRawCellForAudit_(cOld !== -1 ? qRow[cOld] : '');
    const qReason = String(cReasonCol !== -1 ? qRow[cReasonCol] : '').trim();
    const qEvidence = String(cEvidenceCol !== -1 ? qRow[cEvidenceCol] : '').trim();
    const actor = String(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || 'webapp-owner');
    const execIst = Utilities.formatDate(new Date(), FINORA_TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
    const nowIso = Utilities.formatDate(new Date(), FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
    const changeItems = [];

    if (action === 'DISMISS' || action === 'REJECT') {
      writeQueueResolutionCells_(qSheet, qRowNum, cStatus, cExecAt, cNotes, 'REJECTED', execIst, 'Dismissed by ' + actor + ': ' + reason);
      changeItems.push({
        txnId: txnId || queueId,
        targetTable: FINORA_SHEET_NAMES.aiActionQueue,
        actor: actor,
        field: 'status',
        oldValue: String(cStatus !== -1 ? qRow[cStatus] : ''),
        newValue: 'REJECTED',
        reason: reason,
        requestId: clientReqId
      });
    } else {
      const txSheet = ss.getSheetByName(FINORA_SHEET_NAMES.transactions);
      if (!txSheet || txSheet.getLastRow() < 2) throw new Error('Transaction Log sheet not found.');
      const txValues = txSheet.getDataRange().getValues();
      const txColCount = txValues[0].length;
      const txIdx = buildHeaderIndex_(txValues[0]);
      const cTxId = findCol_(txIdx, ['transaction id', 'txn id', 'id'], 0, txColCount);

      selfHealApprovedReviewRows_(ss, txSheet, txValues, txIdx, actor, clientReqId, warnings);

      if (actionType === 'INSERT_TXN') {
        const categoryMap = readCategories_(ss, warnings);
        const configData = readConfigSheet_(ss, warnings);
        const insertSpec = parseAiInsertTxnPayload_(qNewVal, qReason || reason, userNotes, categoryMap, configData);
        const v = insertSpec.validated;
        const signedAmt = insertSpec.signedAmount;

        // Duplicate guard: refuse inserting if an active transaction already matches date + signed amount + (account or merchant).
        const cDtCol = findCol_(txIdx, ['datetime', 'date'], 1, txColCount);
        const cAmtCol = findCol_(txIdx, ['amount'], 2, txColCount);
        const cMerchCol = findCol_(txIdx, ['merchant'], 5, txColCount);
        const cAccCol = findCol_(txIdx, ['account', 'account code'], 10, txColCount);
        const cRevCol = findCol_(txIdx, ['review status'], 19, txColCount);
        const cFlagCol = findCol_(txIdx, ['validation flag'], 26, txColCount);
        const normNewMerch = finoraNormalizeMerchant(v.merchant);
        let existingDupId = '';
        for (let r = 1; r < txValues.length; r++) {
          const revUp = String(cRevCol !== -1 ? txValues[r][cRevCol] : '').toUpperCase();
          const flUp = String(cFlagCol !== -1 ? txValues[r][cFlagCol] : '').toUpperCase();
          if (revUp.indexOf('REJECTED') === 0 || flUp === 'DUPLICATE_REJECTED' || flUp === 'REJECTED') continue;
          const rDate = formatDateCell_(cDtCol !== -1 ? txValues[r][cDtCol] : null);
          const rAmt = parseNumber_(cAmtCol !== -1 ? txValues[r][cAmtCol] : 0);
          if (rDate === v.date && Math.abs(rAmt - signedAmt) < 0.01) {
            const rAcc = String(cAccCol !== -1 ? txValues[r][cAccCol] : '').trim().toLowerCase();
            const rMerch = finoraNormalizeMerchant(cMerchCol !== -1 ? txValues[r][cMerchCol] : '');
            if ((v.accountCode && rAcc === v.accountCode.toLowerCase()) || (normNewMerch && rMerch && (rMerch.indexOf(normNewMerch) !== -1 || normNewMerch.indexOf(rMerch) !== -1))) {
              existingDupId = String(txValues[r][cTxId] || '').trim();
              break;
            }
          }
        }
        if (existingDupId) {
          return buildResponse_(false, 409, null, reqId, warnings, 'Matching transaction already exists (' + existingDupId + '). Dismiss this proposal or inspect before inserting.');
        }

        const now = new Date();
        const newTxnId = 'TXN-AI-' + Utilities.formatDate(now, FINORA_TIMEZONE, 'yyyyMMddHHmmss') + '-' + Utilities.getUuid().slice(0, 4).toUpperCase();
        const srcId = 'SRC-AI-' + Utilities.getUuid().slice(0, 8).toUpperCase();
        const batchId = 'BATCH-AI-' + Utilities.formatDate(now, FINORA_TIMEZONE, 'yyyyMMdd');
        appendTxnLogRow_(txSheet, {
          transactionId: newTxnId,
          dateTime: v.date + ' ' + v.time,
          amount: signedAmt,
          bank: v.bank,
          accountType: v.accountType,
          merchant: v.merchant,
          category: v.category,
          userNotes: v.userNotes,
          txnType: v.txnType,
          instrument: v.instrument,
          account: v.accountCode,
          cardName: v.cardName,
          isRecurring: Boolean(v.isRecurring),
          isInternalTransfer: false,
          needsReview: false,
          counterparty: v.merchant,
          refNo: v.referenceNo,
          schemaVersion: '1.0',
          reviewStatus: 'Approved',
          reviewReason: '',
          reviewedBy: actor,
          reviewedAt: nowIso,
          ruleApplied: 'GEMINI_INSERT_TXN',
          ruleType: 'AI_QUEUE_CONFIRMED',
          categoryConfidence: '1.0',
          validationFlag: 'VALID',
          createdAt: nowIso,
          lastUpdatedAt: nowIso,
          originalText: qEvidence || qReason || 'Confirmed via AI Action Queue',
          sourceId: srcId,
          batchId: batchId,
          messageHash: srcId,
          canonicalKey: newTxnId,
          merchantCleaned: finoraNormalizeMerchant(v.merchant) || v.merchant,
          isInvestment: v.txnType === 'investment',
          isCardPayment: v.txnType === 'card_payment',
          flowDirection: signedAmt >= 0 ? 'INFLOW' : 'OUTFLOW',
          auditTrail: nowIso + ' CREATED from AI Action Queue ' + queueId + ' by ' + actor,
          budgetMonth: v.budgetMonth,
          incomeMonth: v.incomeMonth,
          dateTimePrecision: 'ACTUAL_DATETIME',
          currency: 'INR',
          verifiedByGemini: /gmail|email/i.test(qEvidence) ? 'Verified (Email)' : ''
        });
        appendSourceLogRow_(ss, {
          sourceId: srcId,
          receivedAt: nowIso,
          sourceType: /gmail|email/i.test(qEvidence) ? 'EMAIL' : 'MANUAL',
          sourceHash: srcId,
          parserVersion: 'AI_QUEUE_V1',
          parseStatus: 'ACCEPTED',
          extractedAmount: v.amount,
          extractedDate: v.date,
          datePrecision: 'ACTUAL_DATETIME',
          accountIdentifier: v.accountCode || v.bank || '',
          extractedMerchant: v.merchant,
          extractedReferenceNo: v.referenceNo,
          linkedTransactionId: newTxnId,
          ingestedAt: nowIso,
          archived: false,
          notes: 'Inserted from AI Action Queue ' + queueId + (qEvidence ? (' | ' + qEvidence) : ''),
          requestId: clientReqId,
          batchId: batchId
        }, warnings);
        txnId = newTxnId;
        changeItems.push({
          txnId: newTxnId, targetTable: FINORA_SHEET_NAMES.transactions, actor: actor,
          field: 'ALL', oldValue: '', newValue: v.txnType + ' | ' + v.merchant + ' | ' + signedAmt,
          reason: 'Confirmed INSERT_TXN ' + queueId + ': ' + reason, requestId: clientReqId
        });
      } else {
        let txRowIdx = -1;
        for (let r = 1; r < txValues.length; r++) {
          if (String(txValues[r][cTxId] || '').trim() === txnId) {
            txRowIdx = r;
            break;
          }
        }

        if (txRowIdx === -1) return buildResponse_(false,404,null,reqId,warnings,'Queued transaction not found.');
        if (!['ARCHIVE_DUPLICATE','FIELD_UPDATE','ENRICH_NOTE'].includes(actionType)) return buildResponse_(false,400,null,reqId,warnings,'Unsupported queue proposal type.');
        const liveReviewCol = findCol_(txIdx, ['review status'], 19, txColCount);
        const liveFlagCol = findCol_(txIdx, ['validation flag'], 26, txColCount);
        if (String(txValues[txRowIdx][liveReviewCol] || '').toUpperCase().startsWith('REJECTED') || ['DUPLICATE','DUPLICATE_REJECTED','REJECTED'].includes(String(txValues[txRowIdx][liveFlagCol] || '').toUpperCase())) return buildResponse_(false,409,null,reqId,warnings,'Transaction is archived or rejected. Use the explicit restore workflow.');
      if (actionType === 'ARCHIVE_DUPLICATE') {
        if (canonicalTxnId) {
          if (canonicalTxnId === txnId) return buildResponse_(false,400,null,reqId,warnings,'Canonical Txn ID must differ from the duplicate Transaction ID.');
          let canonIdx = -1;
          for (let r = 1; r < txValues.length; r++) {
            if (String(txValues[r][cTxId] || '').trim() === canonicalTxnId) { canonIdx = r; break; }
          }
          if (canonIdx === -1) return buildResponse_(false,404,null,reqId,warnings,'Canonical surviving transaction not found: ' + canonicalTxnId);
          const canonRev = String(txValues[canonIdx][liveReviewCol] || '').toUpperCase();
          const canonFlag = String(txValues[canonIdx][liveFlagCol] || '').toUpperCase();
          if (canonRev.startsWith('REJECTED') || ['DUPLICATE','DUPLICATE_REJECTED','DUPLICATE_CANDIDATE','REJECTED'].includes(canonFlag)) {
            return buildResponse_(false,409,null,reqId,warnings,'Canonical Txn ID cannot be another duplicate candidate or rejected row.');
          }
        }
        if (txRowIdx !== -1) {
          const row = txValues[txRowIdx].slice();
          const rowNum = txRowIdx + 1;
          const modifiedCols = {};
          const setTxCell = (colIdx, val) => {
            if (colIdx < 0 || colIdx >= txColCount) return;
            row[colIdx] = val;
            modifiedCols[colIdx] = true;
          };
          const cRev = findCol_(txIdx, ['review status'], 19, txColCount);
          const cFlag = findCol_(txIdx, ['validation flag'], 26, txColCount);
          const cNeeds = findCol_(txIdx, ['needs review'], 14, txColCount);
          const cRevReason = findCol_(txIdx, ['review reason'], 20, txColCount);
          const cRevBy = findCol_(txIdx, ['reviewed by'], 21, txColCount);
          const cRevAt = findCol_(txIdx, ['reviewed at'], 22, txColCount);
          const cUpd = findCol_(txIdx, ['last updated at'], 28, txColCount);
          const oldRev = cRev !== -1 ? String(row[cRev] || '') : '';
          finoraSyncReviewState_(txSheet, rowNum, { status: 'REJECTED_DUPLICATE', reviewStatus: 'Rejected - Duplicate', validationFlag: 'DUPLICATE_REJECTED' }, {
            row: row, modifiedCols: modifiedCols, cNeeds: cNeeds, cRev: cRev, cFlag: cFlag
          });
          setTxCell(cRevReason, canonicalTxnId ? ('confirmed_duplicate_of:' + canonicalTxnId + ' | ' + reason) : reason);
          setTxCell(cRevBy, actor);
          setTxCell(cRevAt, nowIso);
          setTxCell(cUpd, nowIso);
          writeChangedTxnCells_(txSheet,rowNum,txValues[txRowIdx],row,modifiedCols,cTxId);
          appendRejectedArchiveFullRow_(ss, txValues[0], row, warnings);
          if (canonicalTxnId) {
            relinkDuplicateSourcesToSurvivor_(ss, txnId, canonicalTxnId, actor, reason, clientReqId, warnings);
          } else {
            syncLinkedConflictSourcesBatch_(ss, [txnId], 'RESOLVED', true, actor, reason, clientReqId, warnings);
          }
          changeItems.push({
            txnId: txnId, targetTable: FINORA_SHEET_NAMES.transactions, actor: actor,
            field: 'reviewStatus', oldValue: oldRev, newValue: 'Rejected - Duplicate', reason: reason, requestId: clientReqId
          });
        }
      } else if (txRowIdx !== -1) {
        const row = txValues[txRowIdx].slice();
        const rowNum = txRowIdx + 1;
        const rowFormulas = txSheet.getRange(rowNum, 1, 1, txColCount).getFormulas()[0];
        const modifiedCols = {};
        const setTxCell = (colIdx, val) => {
          if (colIdx < 0 || colIdx >= txColCount) return;
          row[colIdx] = val;
          modifiedCols[colIdx] = true;
        };

        const normField = actionType === 'ENRICH_NOTE' ? (normalizeHeaderKey_(qField) || 'user notes') : normalizeHeaderKey_(qField);
        const fieldAliases = {
          'merchant': { aliases: ['merchant'], fallback: 5 },
          'merchant cleaned': { aliases: ['merchant cleaned'], fallback: 34 },
          'category': { aliases: ['category'], fallback: 6, isCategory: true },
          'user notes': { aliases: ['user notes', 'purpose', 'notes'], fallback: 7 },
          'purpose': { aliases: ['user notes', 'purpose', 'notes'], fallback: 7 },
          'budget month': { aliases: ['budget month'], fallback: 39 },
          'income month': { aliases: ['income month'], fallback: 40 },
          'account': { aliases: ['account', 'account code'], fallback: 10 },
          'account code': { aliases: ['account', 'account code'], fallback: 10 },
          'card name': { aliases: ['card name', 'card'], fallback: 11 }
        };
        const spec = Object.prototype.hasOwnProperty.call(fieldAliases,normField) ? fieldAliases[normField] : null;
        if (!spec) return buildResponse_(false,400,null,reqId,warnings,'Queue field is not permitted; use audited manual edit.');
        const targetCol = findCol_(txIdx, spec.aliases, spec.fallback, txColCount);
        if (targetCol === -1 || cOld === -1 || qNewVal === '') return buildResponse_(false,400,null,reqId,warnings,'Queue proposal has missing field or value.');
        if (targetCol !== -1 && qNewVal !== '') {
          const oldVal = formatRawCellForAudit_(row[targetCol]);
          if (oldVal !== qOldVal && oldVal !== qNewVal) return buildResponse_(false,409,null,reqId,warnings,'Proposal is stale: current value changed. Inspect and re-queue.');
          if (rowFormulas[targetCol]) return buildResponse_(false,409,null,reqId,warnings,'Cannot overwrite a formula-owned field.');
          let finalVal = qNewVal;
          if (normField === 'budget month' || normField === 'income month') {
            finalVal = normalizePeriod_(qNewVal);
            if (!finalVal) return buildResponse_(false,400,null,reqId,warnings,'Invalid reporting month.');
          }
          if (spec.isCategory) {
            const categoryMap = readCategories_(ss, warnings);
            finalVal = validateCategoryName_(qNewVal, categoryMap);
          }
          if (oldVal !== finalVal) {
            setTxCell(targetCol, finalVal);
            changeItems.push({
              txnId: txnId, targetTable: FINORA_SHEET_NAMES.transactions, actor: actor,
              field: qField || 'field', oldValue: oldVal, newValue: finalVal, reason: reason, requestId: clientReqId
            });
          }
          if (normField === 'merchant') {
            syncMerchantCleanedInRow_(row, txIdx, txColCount, setTxCell, finalVal, rowFormulas);
          }
        }

        if (userNotes !== undefined && userNotes !== '') {
          const cNotesCol = findCol_(txIdx, ['user notes', 'purpose', 'notes'], 7, txColCount);
          if (cNotesCol !== -1) {
            const oldNotes = formatRawCellForAudit_(row[cNotesCol]);
            if (oldNotes !== userNotes) {
              setTxCell(cNotesCol, userNotes);
              changeItems.push({
                txnId: txnId, targetTable: FINORA_SHEET_NAMES.transactions, actor: actor,
                field: 'userNotes', oldValue: oldNotes, newValue: userNotes, reason: reason, requestId: clientReqId
              });
            }
          }
        }

        const mayConfirm = req.confirmReview === true && !['PROVISIONAL','SOURCE_CONFLICT','DUPLICATE_CANDIDATE'].includes(String(row[liveFlagCol] || '').toUpperCase());
        if (mayConfirm) {
          const cRev = findCol_(txIdx, ['review status'], 19, txColCount);
          const cFlag = findCol_(txIdx, ['validation flag'], 26, txColCount);
          const cNeeds = findCol_(txIdx, ['needs review'], 14, txColCount);
          const cRevReason = findCol_(txIdx, ['review reason'], 20, txColCount);
          const cRevBy = findCol_(txIdx, ['reviewed by'], 21, txColCount);
          const cRevAt = findCol_(txIdx, ['reviewed at'], 22, txColCount);
          const alreadyClean = isCleanReviewRow_({
            reviewStatus: cRev !== -1 ? row[cRev] : '',
            needsReview: cNeeds !== -1 ? row[cNeeds] : false,
            validationFlag: cFlag !== -1 ? row[cFlag] : ''
          });
          if (!alreadyClean) {
            const oldRev = cRev !== -1 ? String(row[cRev] || '') : '';
            const oldFlag = cFlag !== -1 ? String(row[cFlag] || '') : '';
            finoraSyncReviewState_(txSheet, rowNum, 'APPROVED', {
              row: row, modifiedCols: modifiedCols, cNeeds: cNeeds, cRev: cRev, cFlag: cFlag
            });
            changeItems.push({
              txnId: txnId, targetTable: FINORA_SHEET_NAMES.transactions, actor: actor,
              field: 'reviewStatus', oldValue: oldRev || oldFlag, newValue: 'Approved', reason: reason, requestId: clientReqId
            });
            if (cRevReason !== -1 && row[cRevReason]) setTxCell(cRevReason, '');
            if (cRevBy !== -1) setTxCell(cRevBy, actor);
            if (cRevAt !== -1) setTxCell(cRevAt, nowIso);
          }
        }

        const cUpd = findCol_(txIdx, ['last updated at'], 28, txColCount);
        if (cUpd !== -1) setTxCell(cUpd, nowIso);
        writeChangedTxnCells_(txSheet,rowNum,txValues[txRowIdx],row,modifiedCols,cTxId);
        if (mayConfirm) syncLinkedConflictSourcesBatch_(ss, [txnId], 'RESOLVED', false, actor, reason, clientReqId, warnings);
      }
      }

      writeQueueResolutionCells_(qSheet, qRowNum, cStatus, cExecAt, cNotes, 'EXECUTED', execIst, (actionType === 'INSERT_TXN' ? ('Inserted ' + txnId + ' ') : 'Applied ') + 'via FINORA Web App by ' + actor + ' (' + reason + ')');
    }

    if (changeItems.length) {
      appendChangeLogRows_(ss, changeItems, warnings);
    }
    checkAndRecordRequestId_(clientReqId, { queueId: queueId, transactionId: txnId, action: action });
    SpreadsheetApp.flush();

    finoraLog_('INFO', 'FINORA_MOBILE_RESOLVE_AI_ACTION', reqId, 'Resolved AI Action Queue item', { queueId: queueId, action: action, txnId: txnId });
    // Mutation is flushed and receipt recorded; do not hold write lock during read-only analytics.
    if (lock.hasLock()) lock.releaseLock();
    if (req.receiptOnly === true) {
      const elapsedMs = Date.now() - mutationStarted;
      finoraLog_('INFO', 'FINORA_MOBILE_RESOLVE_AI_ACTION', reqId, 'Compact mutation receipt', { elapsedMs: elapsedMs });
      return buildResponse_(true, 200, { queueId: queueId, transactionId: txnId, action: action, receiptOnly: true, elapsedMs: elapsedMs }, reqId, warnings, null);
    }
    const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP({
      sessionTicket: req.sessionTicket,
      period: req.period,
      viewMode: req.viewMode
    });
    return buildResponse_(true, 200, {
      queueId: queueId,
      transactionId: txnId,
      action: action,
      bootstrap: bootstrapRes.success ? bootstrapRes.data : null
    }, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_RESOLVE_AI_ACTION [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 400, null, reqId, warnings, safeErrorMessage_(err));
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/**
 * Bulk-resolves open AI Action Queue items in a single locked, audited pass:
 * - CLEAN_OBSOLETE: marks stale/already-resolved/already-archived queue items SUPERSEDED.
 * - DISMISS: marks selected (or all open) queue items REJECTED.
 * - APPLY_SAFE: executes verified ARCHIVE_DUPLICATE (with valid surviving canonicalTxnId)
 *               and ENRICH_NOTE (only on blank User Notes), skipping conflicts/INSERT_TXN.
 */
function FINORA_MOBILE_BULK_RESOLVE_AI_ACTIONS(request) {
  const mutationStarted = Date.now();
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  const lock = LockService.getScriptLock();
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const clientReqId = String(req.requestId || '').trim();
    const action = String(req.action || 'CLEAN_OBSOLETE').trim().toUpperCase();
    const queueIds = Array.isArray(req.queueIds) ? req.queueIds.map(x => String(x || '').trim()).filter(Boolean) : [];
    const reason = String(req.reason || ('Bulk queue ' + action.toLowerCase() + ' via FINORA Data Health')).trim();
    if (!clientReqId) return buildResponse_(false, 400, null, reqId, warnings, 'requestId is required.');
    if (['CLEAN_OBSOLETE', 'DISMISS', 'APPLY_SAFE'].indexOf(action) === -1) {
      return buildResponse_(false, 400, null, reqId, warnings, 'Unsupported bulk AI queue action: ' + action);
    }

    lock.waitLock(15000);
    const cached = checkIdempotencyCache_(clientReqId);
    if (cached && cached.processedCount !== undefined) {
      return buildIdempotentReplayResponse_(req, cached, reqId, warnings, lock);
    }

    const ss = openFinoraSpreadsheet_();
    const qSheet = ss.getSheetByName(FINORA_SHEET_NAMES.aiActionQueue);
    if (!qSheet || qSheet.getLastRow() < 2) {
      return buildResponse_(false, 404, null, reqId, warnings, 'AI Action Queue sheet not found or empty.');
    }

    const qValues = qSheet.getDataRange().getValues();
    const qColCount = qValues[0].length;
    const qIdx = buildHeaderIndex_(qValues[0]);
    const cQid = findCol_(qIdx, ['queue id', 'id'], 0, qColCount);
    const cType = findCol_(qIdx, ['action type', 'type'], 3, qColCount);
    const cTxnId = findCol_(qIdx, ['transaction id', 'txn id'], 4, qColCount);
    const cCanonId = findCol_(qIdx, ['canonical txn id', 'canonical transaction id', 'survivor id'], 5, qColCount);
    const cNew = findCol_(qIdx, ['new value'], 8, qColCount);
    const cReason = findCol_(qIdx, ['reason'], 9, qColCount);
    const cStatus = findCol_(qIdx, ['status'], 11, qColCount);
    const cExecAt = findCol_(qIdx, ['executed at ist', 'executed at'], 12, qColCount);
    const cNotes = findCol_(qIdx, ['script notes', 'notes'], 13, qColCount);

    const txSheet = ss.getSheetByName(FINORA_SHEET_NAMES.transactions);
    const txValues = (txSheet && txSheet.getLastRow() >= 2) ? txSheet.getDataRange().getValues() : [];
    const txColCount = txValues.length ? txValues[0].length : 0;
    const txIdx = txValues.length ? buildHeaderIndex_(txValues[0]) : {};
    const cTxId = txValues.length ? findCol_(txIdx, ['transaction id', 'txn id', 'id'], 0, txColCount) : -1;
    const cRev = txValues.length ? findCol_(txIdx, ['review status'], 19, txColCount) : -1;
    const cFlag = txValues.length ? findCol_(txIdx, ['validation flag'], 26, txColCount) : -1;
    const cNeeds = txValues.length ? findCol_(txIdx, ['needs review'], 14, txColCount) : -1;
    const cRevReason = txValues.length ? findCol_(txIdx, ['review reason'], 20, txColCount) : -1;
    const cRevBy = txValues.length ? findCol_(txIdx, ['reviewed by'], 21, txColCount) : -1;
    const cRevAt = txValues.length ? findCol_(txIdx, ['reviewed at'], 22, txColCount) : -1;
    const cUpd = txValues.length ? findCol_(txIdx, ['last updated at'], 28, txColCount) : -1;
    const cUserNotes = txValues.length ? findCol_(txIdx, ['user notes', 'purpose', 'notes'], 7, txColCount) : -1;

    const txRowById = {};
    for (let r = 1; r < txValues.length; r++) {
      const tid = String(cTxId !== -1 ? txValues[r][cTxId] : '').trim();
      if (tid) txRowById[tid] = r;
    }

    const filterSet = {};
    queueIds.forEach(id => { filterSet[id] = true; });
    const hasFilter = queueIds.length > 0;
    const actor = String(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || 'webapp-owner');
    const execIst = Utilities.formatDate(new Date(), FINORA_TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
    const nowIso = Utilities.formatDate(new Date(), FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
    const changeItems = [];
    let appliedCount = 0;
    let dismissedCount = 0;
    let supersededCount = 0;
    let skippedCount = 0;

    for (let r = 1; r < qValues.length; r++) {
      const qRow = qValues[r];
      const qId = String(cQid !== -1 ? qRow[cQid] : '').trim() || ('AQ-ROW-' + (r + 1));
      const qStatus = String(cStatus !== -1 ? qRow[cStatus] : '').trim().toUpperCase();
      if (['PENDING', 'NEEDS_CONFIRMATION', 'OPEN', 'USER_APPROVED'].indexOf(qStatus) === -1) continue;
      if (hasFilter && !filterSet[qId]) continue;

      const qRowNum = r + 1;
      const actionType = String(cType !== -1 ? qRow[cType] : '').trim().toUpperCase();
      const txnId = String(cTxnId !== -1 ? qRow[cTxnId] : '').trim();
      const canonicalTxnId = String(cCanonId !== -1 ? qRow[cCanonId] : '').trim();
      const qNewVal = formatRawCellForAudit_(cNew !== -1 ? qRow[cNew] : '');
      const qReasonStr = String(cReason !== -1 ? qRow[cReason] : '').trim();
      const qNoteStr = String(cNotes !== -1 ? qRow[cNotes] : '').trim();
      const txIdxRow = txnId && txRowById[txnId] !== undefined ? txRowById[txnId] : -1;
      const isTxRejected = txIdxRow !== -1 && (
        String(cRev !== -1 ? txValues[txIdxRow][cRev] : '').toUpperCase().indexOf('REJECTED') === 0 ||
        ['DUPLICATE', 'DUPLICATE_REJECTED', 'REJECTED'].indexOf(String(cFlag !== -1 ? txValues[txIdxRow][cFlag] : '').toUpperCase()) !== -1
      );

      if (action === 'DISMISS') {
        writeQueueResolutionCells_(qSheet, qRowNum, cStatus, cExecAt, cNotes, 'REJECTED', execIst, 'Bulk dismissed by ' + actor + ': ' + reason);
        dismissedCount++;
        changeItems.push({ txnId: txnId || qId, targetTable: FINORA_SHEET_NAMES.aiActionQueue, actor: actor, field: 'status', oldValue: qStatus, newValue: 'REJECTED', reason: reason, requestId: clientReqId });
        continue;
      }

      if (action === 'CLEAN_OBSOLETE') {
        const markedStale = /\b(stale|obsolete|superseded|already\s+(resolved|archived|applied))\b/i.test(qNoteStr + ' ' + qReasonStr);
        const targetGoneOrArchived = actionType !== 'INSERT_TXN' && (txIdxRow === -1 || isTxRejected);
        const noteAlreadyFilled = actionType === 'ENRICH_NOTE' && txIdxRow !== -1 && cUserNotes !== -1 && String(txValues[txIdxRow][cUserNotes] || '').trim() === qNewVal;
        if (hasFilter || markedStale || targetGoneOrArchived || noteAlreadyFilled) {
          writeQueueResolutionCells_(qSheet, qRowNum, cStatus, cExecAt, cNotes, 'SUPERSEDED', execIst, 'Auto-cleaned obsolete/superseded by ' + actor + ': ' + reason);
          supersededCount++;
          changeItems.push({ txnId: txnId || qId, targetTable: FINORA_SHEET_NAMES.aiActionQueue, actor: actor, field: 'status', oldValue: qStatus, newValue: 'SUPERSEDED', reason: reason, requestId: clientReqId });
        } else {
          skippedCount++;
        }
        continue;
      }

      // APPLY_SAFE: only ARCHIVE_DUPLICATE with valid surviving canonicalTxnId, or ENRICH_NOTE on blank notes.
      if (actionType === 'ARCHIVE_DUPLICATE' && txSheet && txIdxRow !== -1 && !isTxRejected && canonicalTxnId && canonicalTxnId !== txnId && txRowById[canonicalTxnId] !== undefined) {
        const canonIdx = txRowById[canonicalTxnId];
        const canonRev = String(cRev !== -1 ? txValues[canonIdx][cRev] : '').toUpperCase();
        const canonFlag = String(cFlag !== -1 ? txValues[canonIdx][cFlag] : '').toUpperCase();
        if (canonRev.indexOf('REJECTED') === 0 || ['DUPLICATE', 'DUPLICATE_REJECTED', 'DUPLICATE_CANDIDATE', 'REJECTED'].indexOf(canonFlag) !== -1) {
          skippedCount++;
          continue;
        }
        const row = txValues[txIdxRow].slice();
        const rowNum = txIdxRow + 1;
        const modifiedCols = {};
        const setTxCell = (colIdx, val) => {
          if (colIdx < 0 || colIdx >= txColCount) return;
          row[colIdx] = val;
          modifiedCols[colIdx] = true;
        };
        const oldRev = cRev !== -1 ? String(row[cRev] || '') : '';
        finoraSyncReviewState_(txSheet, rowNum, { status: 'REJECTED_DUPLICATE', reviewStatus: 'Rejected - Duplicate', validationFlag: 'DUPLICATE_REJECTED' }, {
          row: row, modifiedCols: modifiedCols, cNeeds: cNeeds, cRev: cRev, cFlag: cFlag
        });
        setTxCell(cRevReason, 'confirmed_duplicate_of:' + canonicalTxnId + ' | ' + reason);
        setTxCell(cRevBy, actor);
        setTxCell(cRevAt, nowIso);
        setTxCell(cUpd, nowIso);
        writeChangedTxnCells_(txSheet, rowNum, txValues[txIdxRow], row, modifiedCols, cTxId);
        txValues[txIdxRow] = row;
        appendRejectedArchiveFullRow_(ss, txValues[0], row, warnings);
        relinkDuplicateSourcesToSurvivor_(ss, txnId, canonicalTxnId, actor, reason, clientReqId, warnings);
        writeQueueResolutionCells_(qSheet, qRowNum, cStatus, cExecAt, cNotes, 'EXECUTED', execIst, 'Bulk-applied safe duplicate archive by ' + actor);
        appliedCount++;
        changeItems.push({ txnId: txnId, targetTable: FINORA_SHEET_NAMES.transactions, actor: actor, field: 'reviewStatus', oldValue: oldRev, newValue: 'Rejected - Duplicate', reason: reason, requestId: clientReqId });
      } else if (actionType === 'ENRICH_NOTE' && txSheet && txIdxRow !== -1 && !isTxRejected && cUserNotes !== -1 && !String(txValues[txIdxRow][cUserNotes] || '').trim() && qNewVal) {
        const row = txValues[txIdxRow].slice();
        const rowNum = txIdxRow + 1;
        const modifiedCols = {};
        row[cUserNotes] = qNewVal;
        modifiedCols[cUserNotes] = true;
        if (cUpd !== -1) { row[cUpd] = nowIso; modifiedCols[cUpd] = true; }
        writeChangedTxnCells_(txSheet, rowNum, txValues[txIdxRow], row, modifiedCols, cTxId);
        txValues[txIdxRow] = row;
        writeQueueResolutionCells_(qSheet, qRowNum, cStatus, cExecAt, cNotes, 'EXECUTED', execIst, 'Bulk-applied safe note enrichment by ' + actor);
        appliedCount++;
        changeItems.push({ txnId: txnId, targetTable: FINORA_SHEET_NAMES.transactions, actor: actor, field: 'userNotes', oldValue: '', newValue: qNewVal, reason: reason, requestId: clientReqId });
      } else {
        skippedCount++;
      }
    }

    if (changeItems.length) appendChangeLogRows_(ss, changeItems, warnings);
    const processedCount = appliedCount + dismissedCount + supersededCount;
    checkAndRecordRequestId_(clientReqId, {
      processedCount: processedCount,
      appliedCount: appliedCount,
      dismissedCount: dismissedCount,
      supersededCount: supersededCount,
      skippedCount: skippedCount
    });
    SpreadsheetApp.flush();

    if (lock.hasLock()) lock.releaseLock();
    if (req.receiptOnly === true) {
      const elapsedMs = Date.now() - mutationStarted;
      return buildResponse_(true, 200, {
        processedCount: processedCount,
        appliedCount: appliedCount,
        dismissedCount: dismissedCount,
        supersededCount: supersededCount,
        skippedCount: skippedCount,
        receiptOnly: true,
        elapsedMs: elapsedMs
      }, reqId, warnings, null);
    }
    const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP({
      sessionTicket: req.sessionTicket,
      period: req.period,
      viewMode: req.viewMode
    });
    return buildResponse_(true, 200, {
      processedCount: processedCount,
      appliedCount: appliedCount,
      dismissedCount: dismissedCount,
      supersededCount: supersededCount,
      skippedCount: skippedCount,
      bootstrap: bootstrapRes.success ? bootstrapRes.data : null
    }, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_BULK_RESOLVE_AI_ACTIONS [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 400, null, reqId, warnings, safeErrorMessage_(err));
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/**
 * Bulk-clears stale or non-financial Source Log parse alerts (marks RESOLVED if linked
 * to an existing valid Transaction Log row, otherwise NON_FINANCIAL_IGNORED + Archived = TRUE).
 */
function FINORA_MOBILE_BULK_RESOLVE_SOURCES(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  const lock = LockService.getScriptLock();
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const clientReqId = String(req.requestId || '').trim();
    const sourceIds = Array.isArray(req.sourceIds) ? req.sourceIds.map(x => String(x || '').trim()).filter(Boolean) : [];
    const resolutionStatus = String(req.resolutionStatus || 'NON_FINANCIAL_IGNORED').trim().toUpperCase();
    const reason = String(req.reason || 'Bulk dismissed stale parse alerts via FINORA Data Health').trim();
    if (!clientReqId) return buildResponse_(false, 400, null, reqId, warnings, 'requestId is required.');

    lock.waitLock(15000);
    const cached = checkIdempotencyCache_(clientReqId);
    if (cached && cached.updatedCount !== undefined) {
      return buildIdempotentReplayResponse_(req, cached, reqId, warnings, lock);
    }

    const ss = openFinoraSpreadsheet_();
    const sSheet = ss.getSheetByName(FINORA_SHEET_NAMES.sources);
    if (!sSheet || sSheet.getLastRow() < 2) {
      return buildResponse_(false, 404, null, reqId, warnings, 'Source Log sheet not found or empty.');
    }

    const values = sSheet.getDataRange().getValues();
    const colCount = values[0].length;
    const idx = buildHeaderIndex_(values[0]);
    const cSrcId = findCol_(idx, ['source id'], 0, colCount);
    const cStatus = findCol_(idx, ['parse status'], 8, colCount);
    const cLinked = findCol_(idx, ['linked txn id'], 15, colCount);
    const cArch = findCol_(idx, ['archived flag', 'archived'], 18, colCount);
    const cNotes = findCol_(idx, ['notes'], 19, colCount);

    const filterSet = {};
    sourceIds.forEach(id => { filterSet[id] = true; });
    const clearAllFailed = sourceIds.length === 0 || Boolean(req.clearAllFailed);
    const matchRows = [];
    for (let r = 1; r < values.length; r++) {
      const row = values[r];
      const sId = String(cSrcId !== -1 ? row[cSrcId] : '').trim();
      const st = String(cStatus !== -1 ? row[cStatus] : '').trim().toUpperCase();
      if (parseBool_(cArch !== -1 ? row[cArch] : false)) continue;
      const isFailed = st === 'PARSE_FAILED' || st === 'FAILED' || st === 'PARTIAL' || st === 'ERROR';
      if ((sId && filterSet[sId]) || (clearAllFailed && isFailed)) matchRows.push(r);
    }

    // Read Transaction Log only when at least one Source Log row actually needs resolution.
    const validBySrc = {};
    if (matchRows.length > 0) {
      const txns = readTransactions_(ss, warnings);
      txns.forEach(t => {
        if (!t.isExcluded && t.sourceId) validBySrc[String(t.sourceId).trim()] = t.transactionId;
      });
    }

    const actor = String(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || 'webapp-owner');
    const nowIso = Utilities.formatDate(new Date(), FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");

    let updatedCount = 0;
    const changeItems = [];
    for (let i = 0; i < matchRows.length; i++) {
      const r = matchRows[i];
      const row = values[r];
      const sId = String(cSrcId !== -1 ? row[cSrcId] : '').trim();
      const st = String(cStatus !== -1 ? row[cStatus] : '').trim().toUpperCase();
      const linkedTxn = (sId && validBySrc[sId]) || String(cLinked !== -1 ? row[cLinked] : '').trim();
      const nextStatus = linkedTxn ? 'RESOLVED' : resolutionStatus;
      const rowNum = r + 1;
      if (cStatus !== -1) sSheet.getRange(rowNum, cStatus + 1).setValue(nextStatus);
      if (cLinked !== -1 && linkedTxn && !row[cLinked]) sSheet.getRange(rowNum, cLinked + 1).setValue(linkedTxn);
      const nextNote = (String(cNotes !== -1 ? (row[cNotes] || '') : '').trim() ? (String(row[cNotes]).trim() + ' | ') : '') + nextStatus + ' by ' + actor + ' at ' + nowIso;
      if (cArch !== -1 && cNotes === cArch + 1) {
        sSheet.getRange(rowNum, cArch + 1, 1, 2).setValues([[true, literalSheetValue_(nextNote)]]);
      } else {
        if (cArch !== -1) sSheet.getRange(rowNum, cArch + 1).setValue(true);
        if (cNotes !== -1) sSheet.getRange(rowNum, cNotes + 1).setValue(literalSheetValue_(nextNote));
      }
      updatedCount++;
      if (changeItems.length < 25) {
        changeItems.push({
          txnId: linkedTxn || sId || ('SRC-ROW-' + rowNum),
          targetTable: FINORA_SHEET_NAMES.sources,
          actor: actor,
          field: 'parseStatus',
          oldValue: st,
          newValue: nextStatus,
          reason: reason,
          requestId: clientReqId
        });
      }
    }

    if (changeItems.length) {
      appendChangeLogRows_(ss, changeItems, warnings);
    }
    checkAndRecordRequestId_(clientReqId, { updatedCount: updatedCount });
    SpreadsheetApp.flush();

    // Mutation is flushed and receipt recorded; do not hold write lock during read-only analytics.
    if (lock.hasLock()) lock.releaseLock();
    const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP({
      sessionTicket: req.sessionTicket,
      period: req.period,
      viewMode: req.viewMode
    });
    return buildResponse_(true, 200, {
      updatedCount: updatedCount,
      bootstrap: bootstrapRes.success ? bootstrapRes.data : null
    }, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_BULK_RESOLVE_SOURCES [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 400, null, reqId, warnings, safeErrorMessage_(err));
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/**
 * Reads optional "Investment Holdings" tab tracking external/employer accounts (NPS, Mutual Fund SIPs, PPF, etc.),
 * separating ledger cost-basis contributions from latest market valuation and unrealized gain/loss.
 */
function readInvestmentHoldings_(ss, warnings) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.investmentHoldings);
  if (!sheet || sheet.getLastRow() < 2) return { sheetExists: Boolean(sheet), rows: [] };
  const values = sheet.getDataRange().getValues();
  const colCount = values[0].length;
  const idx = buildHeaderIndex_(values[0]);

  const cId = findCol_(idx, ['holding id', 'id'], 0, colCount);
  const cName = findCol_(idx, ['asset name', 'name', 'fund'], 1, colCount);
  const cType = findCol_(idx, ['asset type', 'type'], 2, colCount);
  const cMatch = findCol_(idx, ['match keywords', 'keywords', 'pattern'], 3, colCount);
  const cCost = findCol_(idx, ['ledger contributions cost', 'contributions', 'cost basis', 'invested'], 4, colCount);
  const cVal = findCol_(idx, ['current market value', 'market value', 'current value'], 5, colCount);
  const cGain = findCol_(idx, ['gain loss', 'gain'], 6, colCount);
  const cRet = findCol_(idx, ['return pct', 'return'], 7, colCount);
  const cDate = findCol_(idx, ['valuation updated at', 'valuation date', 'updated at'], 8, colCount);
  const cNotes = findCol_(idx, ['notes', 'purpose'], 9, colCount);

  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const name = String(cName !== -1 ? row[cName] : '').trim();
    if (!name) continue;
    rows.push({
      rowNum: r + 1,
      holdingId: String(cId !== -1 ? row[cId] : '').trim() || ('HLD-' + (r + 1)),
      assetName: name,
      assetType: String(cType !== -1 ? row[cType] : 'Investment').trim(),
      matchKeywords: String(cMatch !== -1 ? row[cMatch] : '').trim(),
      sheetContributions: round2_(parseNumber_(cCost !== -1 ? row[cCost] : 0)),
      currentValue: round2_(parseNumber_(cVal !== -1 ? row[cVal] : 0)),
      sheetGainLoss: parseNumber_(cGain !== -1 ? row[cGain] : null),
      sheetReturnPct: parseNumber_(cRet !== -1 ? row[cRet] : null),
      valuationDate: formatRawCellForAudit_(cDate !== -1 ? row[cDate] : ''),
      notes: String(cNotes !== -1 ? row[cNotes] : '').trim()
    });
  }
  return { sheetExists: true, rows: rows };
}

function buildHoldingsPortfolioSummary_(ss, transactions, warnings) {
  const raw = readInvestmentHoldings_(ss, warnings);
  const invTxns = (transactions || []).filter(t => !t.isExcluded && (t.txnType === 'investment' || t.isInvestment));
  const matchedTxnIds = {};

  const holdings = raw.rows.map(h => {
    const kws = String(h.matchKeywords || h.assetName || '')
      .split(/[,|;]/)
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);
    let ledgerSum = 0;
    let matchedCount = 0;
    invTxns.forEach(t => {
      const hay = [t.merchantDisplay, t.merchantRaw, t.category, t.userNotes, t.counterparty, t.transactionId].join(' ').toLowerCase();
      if (kws.length && kws.some(kw => hay.indexOf(kw) !== -1)) {
        ledgerSum += Math.abs(Number(t.signedAmount) || 0);
        matchedCount++;
        if (t.transactionId) matchedTxnIds[t.transactionId] = true;
      }
    });
    const contributed = round2_(h.sheetContributions > 0 ? h.sheetContributions : ledgerSum);
    const currentValue = round2_(h.currentValue);
    const gainLoss = round2_(currentValue - contributed);
    const returnPct = contributed > 0 ? round2_((gainLoss / contributed) * 100) : 0;
    return {
      holdingId: h.holdingId,
      assetName: h.assetName,
      assetType: h.assetType,
      matchKeywords: h.matchKeywords,
      contributedCost: contributed,
      ledgerMatchedSum: round2_(ledgerSum),
      matchedTxnCount: matchedCount,
      currentValue: currentValue,
      gainLoss: gainLoss,
      returnPct: returnPct,
      valuationDate: h.valuationDate,
      notes: h.notes
    };
  });

  const untrackedContributions = invTxns
    .filter(t => !matchedTxnIds[t.transactionId])
    .slice(0, 12)
    .map(t => ({
      transactionId: t.transactionId,
      date: t.dateStr,
      merchant: t.merchantDisplay || t.counterparty || 'Investment',
      counterparty: t.counterparty || '',
      amount: round2_(Math.abs(Number(t.signedAmount) || 0)),
      category: t.category,
      isExternalCredit: Number(t.signedAmount) > 0 && !t.accountCode
    }));

  const totalContributed = round2_(holdings.reduce((s, h) => s + h.contributedCost, 0));
  const totalMarketValue = round2_(holdings.reduce((s, h) => s + h.currentValue, 0));
  const totalGainLoss = round2_(totalMarketValue - totalContributed);
  const overallReturnPct = totalContributed > 0 ? round2_((totalGainLoss / totalContributed) * 100) : 0;

  return {
    sheetExists: raw.sheetExists,
    holdings: holdings,
    untrackedContributions: untrackedContributions,
    summary: {
      totalContributed: totalContributed,
      totalMarketValue: totalMarketValue,
      totalGainLoss: totalGainLoss,
      overallReturnPct: overallReturnPct,
      untrackedCount: untrackedContributions.length,
      untrackedTotal: round2_(untrackedContributions.reduce((s, u) => s + u.amount, 0))
    }
  };
}

/**
 * Adds or updates a row in "Investment Holdings" (auto-creating the formatted sheet
 * with live Google Sheets formulas for Gain/Loss & Return % if it doesn't exist yet).
 */
function FINORA_MOBILE_UPSERT_HOLDING(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  const lock = LockService.getScriptLock();
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const clientReqId = String(req.requestId || '').trim();
    const assetName = String(req.assetName || '').trim();
    const assetType = String(req.assetType || 'NPS / Mutual Fund').trim();
    const matchKeywords = String(req.matchKeywords || '').trim();
    const contributedCost = requestMoney_(req.contributedCost);
    const currentValue = requestMoney_(req.currentValue);
    const notes = String(req.notes || '').trim();
    if (!clientReqId) return buildResponse_(false, 400, null, reqId, warnings, 'requestId is required.');
    if (!assetName) return buildResponse_(false, 400, null, reqId, warnings, 'assetName is required.');

    lock.waitLock(15000);
    const cached = checkIdempotencyCache_(clientReqId);
    if (cached && cached.holdingId) {
      return buildIdempotentReplayResponse_(req, cached, reqId, warnings, lock);
    }

    const ss = openFinoraSpreadsheet_();
    let sheet = ss.getSheetByName(FINORA_SHEET_NAMES.investmentHoldings);
    if (!sheet) {
      sheet = ss.insertSheet(FINORA_SHEET_NAMES.investmentHoldings);
      sheet.getRange(1, 1, 1, 10).setValues([[
        'Holding ID', 'Asset Name', 'Asset Type', 'Match Keywords',
        'Ledger Contributions (Cost)', 'Current Market Value', 'Gain / Loss', 'Return (%)',
        'Valuation Updated At', 'Notes'
      ]]);
      sheet.getRange(1, 1, 1, 10).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }

    const values = sheet.getDataRange().getValues();
    const holdingIdReq = String(req.holdingId || '').trim();
    let targetRow = -1;
    for (let r = 1; r < values.length; r++) {
      const idCell = String(values[r][0] || '').trim();
      const nameCell = String(values[r][1] || '').trim();
      if ((holdingIdReq && idCell === holdingIdReq) || nameCell.toLowerCase() === assetName.toLowerCase()) {
        targetRow = r + 1;
        break;
      }
    }

    const holdingId = holdingIdReq || ('HLD-' + Utilities.getUuid().slice(0, 8).toUpperCase());
    const nowDate = Utilities.formatDate(new Date(), FINORA_TIMEZONE, 'yyyy-MM-dd HH:mm');
    const isNew = targetRow === -1;
    if (isNew) targetRow = Math.max(2, sheet.getLastRow() + 1);

    const formulaGain = '=F' + targetRow + '-E' + targetRow;
    const formulaRet = '=IF(E' + targetRow + '>0,(F' + targetRow + '-E' + targetRow + ')/E' + targetRow + '*100,0)';
    sheet.getRange(targetRow, 1, 1, 10).setValues([[
      literalSheetValue_(holdingId), literalSheetValue_(assetName), literalSheetValue_(assetType), literalSheetValue_(matchKeywords),
      contributedCost, currentValue, formulaGain, formulaRet,
      nowDate, literalSheetValue_(notes)
    ]]);

    const actor = String(Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || 'webapp-owner');
    appendChangeLogRows_(ss, [{
      txnId: holdingId,
      targetTable: FINORA_SHEET_NAMES.investmentHoldings,
      actor: actor,
      field: isNew ? 'CREATE_HOLDING' : 'UPDATE_VALUATION',
      oldValue: '',
      newValue: assetName + ' Value=' + currentValue + ' Cost=' + contributedCost,
      reason: String(req.reason || 'Updated Investment Holding via FINORA Web App').trim(),
      requestId: clientReqId
    }], warnings);

    checkAndRecordRequestId_(clientReqId, { holdingId: holdingId });
    SpreadsheetApp.flush();

    // Mutation is flushed and receipt recorded; do not hold write lock during read-only analytics.
    if (lock.hasLock()) lock.releaseLock();
    const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP({
      sessionTicket: req.sessionTicket,
      period: req.period,
      viewMode: req.viewMode
    });
    return buildResponse_(true, 200, {
      holdingId: holdingId,
      bootstrap: bootstrapRes.success ? bootstrapRes.data : null
    }, reqId, warnings, null);
  } catch (err) {
    console.error('FINORA_MOBILE_UPSERT_HOLDING [' + reqId + '] failed: ' + err.message);
    return buildResponse_(false, 400, null, reqId, warnings, safeErrorMessage_(err));
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/**
 * Reads Config (A1:AC1, 3 side-by-side tables separated by blank spacer columns K and Q):
 * - Account Resolution (A1:J1, cols 0..9)
 * - Live Account Balances (L1:P1, cols 11..15)
 * - Recurring Commitments (R1:AC1, cols 17..28)
 */
function readConfigSheet_(ss, warnings, verifyBalances) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.config);
  if (!sheet) {
    warnings.push('Config sheet not found; account baselines and recurring obligations unavailable.');
    return { accountResolution: [], baselines: [], obligations: [] };
  }
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return { accountResolution: [], baselines: [], obligations: [] };

  const headerRow = values[0];
  const colCount = headerRow.length;

  const idxAccRes = buildHeaderIndex_(headerRow, 0, Math.min(9, colCount - 1));
  const cResBank = findCol_(idxAccRes, ['bank'], 0, colCount);
  const cResType = findCol_(idxAccRes, ['account type'], 1, colCount);
  const cResAlias = findCol_(idxAccRes, ['account alias', 'account card', 'account/card', 'alias'], 2, colCount);
  const cResAcc = findCol_(idxAccRes, ['account', 'account code'], 4, colCount);
  const cResCard = findCol_(idxAccRes, ['card name', 'card'], 5, colCount);
  const cResInst = findCol_(idxAccRes, ['instrument'], 6, colCount);
  const cResLimit = findCol_(idxAccRes, ['credit limit', 'card limit', 'limit'], -1, colCount);

  const idxBal = buildHeaderIndex_(headerRow, 11, Math.min(15, colCount - 1));
  const cAccLabel = findCol_(idxBal, ['account label', 'account name', 'label'], 11, colCount);
  const cAccCode = findCol_(idxBal, ['account', 'account code'], 12, colCount);
  const cBase = findCol_(idxBal, ['checkpoint balance', 'baseline balance', 'opening balance', 'baseline'], 13, colCount);
  const cNetLedger = findCol_(idxBal, ['net since checkpoint', 'net ledger', 'ledger net'], 14, colCount);
  const cLive = findCol_(idxBal, ['live balance', 'current balance', 'balance'], 15, colCount);
  // Read both columns in one batch. A formula may simply echo the ledger.
  let balanceFormulas = null;
  if (verifyBalances && cBase >= 0 && cLive >= 0 && typeof sheet.getRange === 'function') {
    try {
      const start = Math.min(cBase, cLive);
      balanceFormulas = sheet.getRange(2, start + 1, values.length - 1, Math.abs(cLive - cBase) + 1).getFormulas();
    } catch (err) { warnings.push('Config balance provenance unavailable. Cash check skipped.'); }
  }
  const cBalLimit = findCol_(idxBal, ['credit limit', 'card limit', 'limit'], -1, colCount);

  const idxRec = buildHeaderIndex_(headerRow, 17, Math.min(28, colCount - 1));
  const cOblig = findCol_(idxRec, ['merchant / obligation', 'merchant / commitment', 'commitment', 'merchant/commitment', 'merchant', 'merchant commitment', 'recurring commitment', 'recurring item', 'obligation', 'name', 'description'], 17, colCount);
  const cObligCat = findCol_(idxRec, ['category'], 18, colCount);
  const cCadence = findCol_(idxRec, ['cadence', 'frequency'], 19, colCount);
  const cTypAmt = findCol_(idxRec, ['typical amount', 'amount'], 20, colCount);
  const cEstMon = findCol_(idxRec, ['estimated monthly', 'monthly estimate'], 21, colCount);
  const cPayAcc = findCol_(idxRec, ['payment account', 'account'], 23, colCount);
  const cNextDate = findCol_(idxRec, ['next payment date', 'next date'], 24, colCount);
  const cVerif = findCol_(idxRec, ['verification status', 'status'], colCount >= 29 ? 28 : -1, colCount);

  const accountResolution = [];
  const baselines = [];
  const obligations = [];
  let baselinesSectionEnded = false;

  for (let r = 1; r < values.length; r++) {
    const row = values[r];

    const resAcc = cResAcc !== -1 ? String(row[cResAcc] || '').trim() : '';
    if (resAcc) {
      accountResolution.push({
        bank: cResBank !== -1 ? String(row[cResBank] || '').trim() : '',
        accountType: cResType !== -1 ? String(row[cResType] || '').trim() : '',
        accountAlias: cResAlias !== -1 ? String(row[cResAlias] || '').trim() : '',
        account: resAcc,
        cardName: cResCard !== -1 ? String(row[cResCard] || '').trim() : '',
        instrument: cResInst !== -1 ? String(row[cResInst] || '').trim() : '',
        creditLimit: cResLimit !== -1 && row[cResLimit] !== '' && row[cResLimit] !== null ? parseNumber_(row[cResLimit]) : null
      });
    }

    const rawAccName = cAccLabel !== -1 ? String(row[cAccLabel] || '').trim() : '';
    const rawAccCode = cAccCode !== -1 ? String(row[cAccCode] || '').trim() : '';
    // Stop reading baselines at the Reconciliation Checkpoints sub-table (or any blank separator after rows).
    if (!baselinesSectionEnded && baselines.length > 0 &&
        ((!rawAccName && !rawAccCode) || /^(?:account code|reconciliation checkpoint)/i.test(rawAccName) || /^checkpoint date$/i.test(rawAccCode))) {
      baselinesSectionEnded = true;
    }
    const accCode = rawAccCode || rawAccName;
    const isBalSummary = /\b(total|subtotal|summary|net worth|grand total)\b/i.test(rawAccName + ' ' + rawAccCode);
    if (!baselinesSectionEnded && accCode && !isBalSummary) {
      const formulas = balanceFormulas && balanceFormulas[r - 1];
      baselines.push({
        independent: Boolean(formulas && formulas[0] === '' && formulas[Math.abs(cLive - cBase)] === '' &&
          Number.isFinite(row[cBase]) && Number.isFinite(row[cLive])),
        accountName: rawAccName || accCode,
        accountCode: accCode,
        baselineBalance: cBase !== -1 && row[cBase] !== '' ? parseNumber_(row[cBase]) : null,
        netLedger: cNetLedger !== -1 && row[cNetLedger] !== '' ? parseNumber_(row[cNetLedger]) : null,
        liveBalance: cLive !== -1 && row[cLive] !== '' ? parseNumber_(row[cLive]) : null,
        creditLimit: cBalLimit !== -1 && row[cBalLimit] !== '' && row[cBalLimit] !== null ? parseNumber_(row[cBalLimit]) : null
      });
    }

    const obligName = cOblig !== -1 ? String(row[cOblig] || '').trim() : '';
    const obligLower = obligName.toLowerCase();
    const isSummaryOblig = /\b(subtotal|total|summary|pipeline|runway|capacity)\b/.test(obligLower) ||
      (obligLower.indexOf('expected loan emi') !== -1 && /\bpending alert\b/.test(obligLower));
    const cadenceRaw = cCadence !== -1 ? String(row[cCadence] || '').trim() : '';
    if (obligName && !isSummaryOblig && cadenceRaw && !/\b(subtotal|total)\b/i.test(cadenceRaw)) {
      obligations.push({
        commitmentId: 'CMT-R' + (r + 1),
        configRow: r + 1,
        name: obligName,
        category: cObligCat !== -1 ? String(row[cObligCat] || '').trim() : '',
        cadence: cadenceRaw,
        typicalAmount: cTypAmt !== -1 ? parseNumber_(row[cTypAmt]) : 0,
        estimatedMonthly: cEstMon !== -1 ? parseNumber_(row[cEstMon]) : 0,
        evidence: cPayAcc !== -1 ? String(row[cPayAcc] || '').trim() : '',
        nextPaymentDate: cNextDate !== -1 ? formatDateCell_(row[cNextDate]) : '',
        verificationStatus: cVerif !== -1 ? String(row[cVerif] || '').trim() : ''
      });
    }
  }

  return { accountResolution: accountResolution, baselines: baselines, obligations: obligations };
}

function readCardSettlementCycles_(ss, warnings) {
  try {
    const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.dashboard);
    if (!sheet || sheet.getLastRow() < 122) return [];
    const values = sheet.getRange('B121:J127').getValues();
    if (values.length < 2) return [];

    const cycles = [];
    for (let r = 1; r < values.length; r++) {
      const monthCell = formatPeriodCell_(values[r][0]);
      if (!monthCell) continue;
      cycles.push({
        cycleMonth: monthCell,
        totalSettled: parseNumber_(values[r][5]),
        payDate: formatDateCell_(values[r][6]),
        status: String(values[r][7] || '').trim(),
        notes: String(values[r][8] || '').trim()
      });
    }
    return cycles.reverse();
  } catch (err) {
    finoraLog_('WARN', 'readCardSettlementCycles_', '', 'Failed reading Dashboard card cycles', { err: err.message });
    if (warnings) warnings.push('Dashboard card cycles could not be read: ' + safeErrorMessage_(err));
    return [];
  }
}

/**
 * Reads Card Reconciliation Log (A1:Q1, 17 columns).
 */
function readCardReconciliation_(ss, warnings) {
  try {
    const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.cardRecon);
    if (!sheet) return [];
    const values = sheet.getDataRange().getValues();
    if (values.length < 2) return [];

    const colCount = values[0].length;
    const idx = buildHeaderIndex_(values[0]);
    const cDate = findCol_(idx, ['snapshot date', 'date'], 1, colCount);
    const cBank = findCol_(idx, ['bank'], 2, colCount);
    const cCard = findCol_(idx, ['card name', 'card'], 3, colCount);
    const cOut = findCol_(idx, ['actual outstanding', 'outstanding', 'statement balance'], 4, colCount);
    const cLimit = findCol_(idx, ['credit limit', 'card limit', 'limit'], 8, colCount);
    const cAvail = findCol_(idx, ['available limit', 'available credit'], 9, colCount);
    const cStat = findCol_(idx, ['reconciliation status', 'status'], 10, colCount);
    const cVar = findCol_(idx, ['variance', 'reconciliation variance', 'statement variance', 'card variance', 'balance variance', 'diff', 'difference'], 13, colCount);
    const cDynUnbilled = findCol_(idx, ['dynamic unbilled', 'unbilled'], 15, colCount);
    const cLedVar = findCol_(idx, ['ledger variance', 'dynamic variance', 'ledger diff'], 16, colCount);

    const out = [];
    for (let r = Math.max(1, values.length - 25); r < values.length; r++) {
      const row = values[r];
      if (row.every(c => c === '' || c === null)) continue;
      const bankStr = cBank !== -1 ? String(row[cBank] || '').trim() : '';
      const cardStr = cCard !== -1 ? String(row[cCard] || '').trim() : 'Card';
      const snapDate = formatDateCell_(cDate !== -1 ? row[cDate] : null);
      const actualOut = cOut !== -1 ? round2_(parseNumber_(row[cOut])) : 0;
      const creditLimit = cLimit !== -1 && row[cLimit] !== '' && row[cLimit] !== null ? round2_(parseNumber_(row[cLimit])) : null;
      const availLimit = cAvail !== -1 && row[cAvail] !== '' && row[cAvail] !== null ? round2_(parseNumber_(row[cAvail])) : null;
      const dynUnbilled = cDynUnbilled !== -1 && row[cDynUnbilled] !== '' && row[cDynUnbilled] !== null ? round2_(parseNumber_(row[cDynUnbilled])) : null;
      const statusStr = cStat !== -1 ? String(row[cStat] || '').trim() : '';
      const varNum = cLedVar !== -1 && row[cLedVar] !== '' ? parseNumber_(row[cLedVar]) : (cVar !== -1 ? parseNumber_(row[cVar]) : 0);

      out.push({
        'Card': (bankStr ? bankStr + ' ' : '') + cardStr,
        'Snapshot': snapDate,
        'Outstanding': formatNum_(actualOut),
        'Status': statusStr,
        'Variance': formatNum_(varNum),
        _bank: bankStr,
        _cardName: cardStr,
        _snapshotDate: snapDate,
        _actualOutstanding: actualOut,
        _creditLimit: creditLimit,
        _availableLimit: availLimit,
        _dynamicUnbilled: dynUnbilled,
        _status: statusStr
      });
    }
    return out.reverse();
  } catch (err) {
    finoraLog_('WARN', 'readCardReconciliation_', '', 'Failed reading Card Reconciliation Log', { err: err.message });
    if (warnings) warnings.push('Card Reconciliation Log could not be read: ' + safeErrorMessage_(err));
    return [];
  }
}

/**
 * Reads Savings Sweep Log (A1:K1, 11 columns) and distinguishes logged bank savings sweeps
 * from Investments (SIP) and Internal Transfers so items are never mislabeled.
 */
function readSavingsSweeps_(ss, transactions) {
  const out = [];
  const linkedTxnIds = {};
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.savingsSweep);

  if (sheet) {
    const values = sheet.getDataRange().getValues();
    if (values.length >= 2) {
      const colCount = values[0].length;
      const idx = buildHeaderIndex_(values[0]);
      const cId = findCol_(idx, ['sweep id', 'id'], 0, colCount);
      const cDate = findCol_(idx, ['date'], 1, colCount);
      const cSrc = findCol_(idx, ['source account', 'source', 'from account'], 3, colCount);
      const cDest = findCol_(idx, ['destination account', 'destination', 'to account'], 4, colCount);
      const cAmt = findCol_(idx, ['amount'], 5, colCount);
      const cType = findCol_(idx, ['sweep type', 'type'], 6, colCount);
      const cOutId = findCol_(idx, ['outflow txn id'], 7, colCount);
      const cInId = findCol_(idx, ['inflow txn id'], 8, colCount);
      const cStatus = findCol_(idx, ['sweep status', 'status'], 9, colCount);

      for (let r = values.length - 1; r >= 1 && out.length < 15; r--) {
        const row = values[r];
        if (row.every(c => c === '' || c === null)) continue;
        const outId = cOutId !== -1 ? String(row[cOutId] || '').trim() : '';
        const inId = cInId !== -1 ? String(row[cInId] || '').trim() : '';
        if (outId) linkedTxnIds[outId] = true;
        if (inId) linkedTxnIds[inId] = true;

        const srcAcc = cSrc !== -1 ? String(row[cSrc] || '').trim() : '';
        const destAcc = cDest !== -1 ? String(row[cDest] || 'Savings Sweep').trim() : 'Savings Sweep';
        const sweepType = cType !== -1 ? String(row[cType] || '').trim() : '';
        if (sweepType.toLowerCase() === 'card_payment') continue;
        const status = cStatus !== -1 ? String(row[cStatus] || 'Recorded').trim() : 'Recorded';

        out.push({
          sweepId: cId !== -1 ? String(row[cId] || '').trim() : '',
          transactionId: outId || inId || '',
          entryKind: 'savings_sweep',
          badgeLabel: 'Savings Sweep',
          date: formatDateCell_(cDate !== -1 ? row[cDate] : null),
          merchant: srcAcc ? (srcAcc + ' → ' + destAcc) : destAcc,
          amount: parseNumber_(cAmt !== -1 ? row[cAmt] : 0),
          statusLabel: status + (sweepType ? (' · ' + sweepType) : '')
        });
      }
    }
  }

  let txnAdditions = 0;
  transactions.forEach(t => {
    if (t.isExcluded || linkedTxnIds[t.transactionId]) return;
    if (t.txnType === 'card_payment' || t.isCardPayment) return;
    if (txnAdditions >= 15) return;
    const isInv = t.isInvestment || t.txnType === 'investment';
    const isXfer = Boolean(t.isInternalTransfer);
    if (isInv || isXfer) {
      txnAdditions++;
      out.push({
        transactionId: t.transactionId,
        entryKind: isInv ? 'investment_sip' : 'internal_transfer',
        badgeLabel: isInv ? 'Investment (SIP)' : 'Internal Transfer',
        date: t.dateStr,
        merchant: t.merchantDisplay,
        amount: round2_(Math.abs(t.signedAmount)),
        statusLabel: (t.accountLabel || 'Account') + (t.category ? (' · ' + t.category) : '')
      });
    }
  });

  return out;
}

/**
 * Reads Source Log (A1:V1, 22 columns).
 * Security: Never reads or exposes Sender (Col D), Subject (Col E), or Raw Body (Col F) in bootstrap/review.
 */
function readSources_(ss, warnings) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.sources);
  if (!sheet) {
    warnings.push('Source Log sheet not found; source evidence details unavailable.');
    return [];
  }
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const colCount = values[0].length;
  const idx = buildHeaderIndex_(values[0]);
  const cId = findCol_(idx, ['source id', 'id'], 0, colCount);
  const cRec = findCol_(idx, ['received at', 'timestamp', 'date'], 1, colCount);
  const cChan = findCol_(idx, ['source type', 'channel', 'source'], 2, colCount);
  const cHash = findCol_(idx, ['source hash', 'message hash', 'hash'], 6, colCount);
  const cStatus = findCol_(idx, ['parse status', 'status'], 8, colCount);
  const cAmt = findCol_(idx, ['extracted amount', 'amount'], 9, colCount);
  const cTxnId = findCol_(idx, ['linked transaction id', 'linked txn id', 'transaction id', 'txn id', 'matched transaction id', 'matched txn id'], 15, colCount);
  const cErr = findCol_(idx, ['processing error', 'error', 'error message'], 17, colCount);
  const cArch = findCol_(idx, ['archived', 'is archived', 'archive', 'archive status'], 18, colCount);

  const out = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (row.every(c => c === '' || c === null)) continue;
    out.push({
      rowNum: r + 1,
      sourceId: String(cId !== -1 ? row[cId] : '').trim(),
      sourceHash: String(cHash !== -1 ? row[cHash] : '').trim(),
      transactionId: String(cTxnId !== -1 ? row[cTxnId] : '').trim(),
      channel: String(cChan !== -1 ? row[cChan] : '').trim(),
      parseStatus: String(cStatus !== -1 ? row[cStatus] : '').trim(),
      receivedAt: formatDateCell_(cRec !== -1 ? row[cRec] : null),
      extractedAmount: cAmt !== -1 && row[cAmt] !== '' ? parseNumber_(row[cAmt]) : null,
      processingError: String(cErr !== -1 ? row[cErr] : '').trim(),
      archived: parseBool_(cArch !== -1 ? row[cArch] : false)
    });
  }
  return out;
}

/**
 * Reads Change Log (A1:J1, 10 columns) for a specific Transaction ID.
 */
function readChangeLogForTxn_(ss, txnId, warnings) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.changeLog);
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const colCount = values[0].length;
  const idx = buildHeaderIndex_(values[0]);
  const cTxnId = findCol_(idx, ['transaction id', 'txn id'], 1, colCount);
  const cTs = findCol_(idx, ['changed at', 'timestamp', 'date'], 2, colCount);
  const cTable = findCol_(idx, ['target table', 'table'], 3, colCount);
  const cActor = findCol_(idx, ['actor', 'user', 'changed by'], 4, colCount);
  const cField = findCol_(idx, ['field', 'column'], 5, colCount);
  const cOld = findCol_(idx, ['old value'], 6, colCount);
  const cNew = findCol_(idx, ['new value'], 7, colCount);
  const cReason = findCol_(idx, ['reason'], 8, colCount);
  const cReqId = findCol_(idx, ['request id'], 9, colCount);

  if (cTxnId === -1) return [];
  const out = [];
  for (let r = values.length - 1; r >= 1 && out.length < 20; r--) {
    if (String(values[r][cTxnId] || '').trim() === txnId) {
      const fieldVal = cField !== -1 ? String(values[r][cField] || '') : '';
      const newVal = cNew !== -1 ? String(values[r][cNew] || '') : '';
      const actionLabel = fieldVal === 'ALL' ? 'CREATE' : ((newVal === 'REJECTED_ARCHIVED' || /^rejected/i.test(newVal)) ? 'ARCHIVE' : 'UPDATE');
      out.push({
        timestamp: formatDateCell_(cTs !== -1 ? values[r][cTs] : null),
        targetTable: cTable !== -1 ? String(values[r][cTable] || '') : '',
        actor: cActor !== -1 ? String(values[r][cActor] || '') : '',
        action: actionLabel,
        field: fieldVal,
        oldValue: cOld !== -1 ? String(values[r][cOld] || '') : '',
        newValue: newVal,
        reason: cReason !== -1 ? String(values[r][cReason] || '') : '',
        requestId: cReqId !== -1 ? String(values[r][cReqId] || '') : ''
      });
    }
  }
  return out;
}

/**
 * Reads Rejected & Archive Log (A1:AO1, exact 41-column layout matching Transaction Log).
 */
function readRejectedArchive_(ss, warnings) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.rejectedArchive);
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const colCount = values[0].length;
  const idx = buildHeaderIndex_(values[0]);
  const cId = findCol_(idx, ['transaction id', 'txn id', 'id'], 0, colCount);
  const cDate = findCol_(idx, ['datetime', 'date'], 1, colCount);
  const cAmt = findCol_(idx, ['amount'], 2, colCount);
  const cMerch = findCol_(idx, ['merchant'], 5, colCount);
  const cCat = findCol_(idx, ['category'], 6, colCount);
  const cReason = findCol_(idx, ['review reason', 'reason', 'archive reason'], 20, colCount);
  const cMerchClean = findCol_(idx, ['merchant cleaned'], 34, colCount);

  const out = [];
  for (let r = values.length - 1; r >= 1 && out.length < 50; r--) {
    const row = values[r];
    if (row.every(c => c === '' || c === null)) continue;
    const merchClean = cMerchClean !== -1 ? String(row[cMerchClean] || '').trim() : '';
    const merchRaw = cMerch !== -1 ? String(row[cMerch] || '').trim() : '';
    out.push({
      transactionId: cId !== -1 ? String(row[cId] || '').trim() : '',
      date: formatDateCell_(cDate !== -1 ? row[cDate] : null),
      merchant: merchClean || merchRaw || 'Archived Item',
      amount: cAmt !== -1 ? parseNumber_(row[cAmt]) : 0,
      category: cCat !== -1 ? String(row[cCat] || '').trim() : '',
      reason: cReason !== -1 ? String(row[cReason] || '').trim() : ''
    });
  }
  return out;
}

// ============================================================================
// Header-Resolved Audit Writers & Validators
// ============================================================================

function validateCategoryName_(rawCategory, categoryMap, txnType) {
  const cat = String(rawCategory || '').trim() || 'Uncategorized';
  const low = cat.toLowerCase();
  if (low === 'uncategorized') return 'Uncategorized';
  if (String(txnType || '').trim().toLowerCase() === 'refund' && (low === 'refunds' || low === 'refund')) {
    return categoryMap && categoryMap[low] ? categoryMap[low].name : cat;
  }
  const keys = Object.keys(categoryMap || {});
  if (keys.length > 0 && !categoryMap[low]) {
    throw new Error('Invalid Category "' + cat + '". Must be an active category from the Categories sheet.');
  }
  return categoryMap[low] ? categoryMap[low].name : cat;
}

// Sheet imports tolerate display formatting. Interactive writes must reject
// ambiguous values instead of stripping text and silently changing the amount.
function requestMoney_(value) {
  const raw = typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(raw) || !Number.isSafeInteger(Number(raw.replace('.', '')))) {
    throw new Error('Enter a valid amount with at most two decimal places.');
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(Math.round(n * 100))) throw new Error('Amount exceeds the supported range.');
  return n;
}

function requestDate_(value, fallback) {
  if (value === undefined || value === '') return fallback;
  const date = typeof value === 'string' && normalizeDateStr_(value);
  if (!date) throw new Error('Enter a valid calendar date.');
  return date;
}

function validateCreatePayload_(req, categoryMap, configData) {
  const amount = requestMoney_(req.amount);
  if (!amount || amount <= 0) {
    throw new Error('Amount must be a positive number.');
  }
  const txnType = String(req.txnType || '').trim().toLowerCase();
  if (FINORA_ALLOWED_TXN_TYPES[txnType] !== true) {
    throw new Error('Invalid transaction type: ' + txnType);
  }
  const date = requestDate_(req.date, Utilities.formatDate(new Date(), FINORA_TIMEZONE, 'yyyy-MM-dd'));
  if (req.time !== undefined && req.time !== '' && (typeof req.time !== 'string' ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(req.time.trim()))) throw new Error('Enter a valid time.');
  const time = /^\d{2}:\d{2}(:\d{2})?$/.test(String(req.time || '').trim())
    ? (String(req.time).trim().length === 5 ? String(req.time).trim() + ':00' : String(req.time).trim())
    : Utilities.formatDate(new Date(), FINORA_TIMEZONE, 'HH:mm:ss');
  const merchant = String(req.merchant || '').trim();
  if (!merchant) {
    throw new Error('Merchant / Payee is required.');
  }
  const category = validateCategoryName_(req.category, categoryMap, txnType);
  const budgetMonth = normalizePeriod_(req.budgetMonth) || date.slice(0, 7);
  const incomeMonth = normalizePeriod_(req.incomeMonth) || date.slice(0, 7);

  let accountCode = String(req.accountCode || '').trim();
  let bank = String(req.bank || '').trim();
  let accountType = String(req.accountType || '').trim();
  let cardName = '';
  let instrument = String(req.instrument || 'Manual').trim();

  if (accountCode && configData && configData.accountResolution) {
    const match = configData.accountResolution.find(a => a.account.toLowerCase() === accountCode.toLowerCase());
    if (match) {
      bank = bank || match.bank;
      accountType = accountType || match.accountType;
      cardName = match.cardName || '';
      instrument = match.instrument || instrument;
    }
  }

  return {
    amount: round2_(amount),
    txnType: txnType,
    date: date,
    time: time,
    merchant: merchant,
    category: category,
    accountCode: accountCode,
    bank: bank,
    accountType: accountType,
    cardName: cardName,
    instrument: instrument,
    userNotes: String(req.userNotes || '').trim(),
    referenceNo: String(req.referenceNo || '').trim(),
    budgetMonth: budgetMonth,
    incomeMonth: incomeMonth,
    isRecurring: Boolean(req.isRecurring)
  };
}

function computeSignedAmount_(txnType, absAmount) {
  const val = Math.abs(Number(absAmount) || 0);
  if (txnType === 'income' || txnType === 'refund') return round2_(val);
  return round2_(-val);
}

function applyTypeFlagsToRowArray_(row, idx, newType, colCount, setRowCell, changedFields, hasExplicitInternalTransfer) {
  const cInt = findCol_(idx, ['is internal transfer'], 13, colCount);
  const cInv = findCol_(idx, ['is investment'], 35, colCount);
  const cCard = findCol_(idx, ['is card payment'], 36, colCount);
  const cAmt = findCol_(idx, ['amount'], 2, colCount);
  const cFlow = findCol_(idx, ['flow direction'], 37, colCount);

  if (cInt !== -1 && !hasExplicitInternalTransfer) {
    const nextInt = (newType === 'card_payment' || newType === 'transfer') && parseBool_(row[cInt]);
    if (parseBool_(row[cInt]) !== nextInt) {
      setRowCell(cInt, nextInt);
      if (changedFields) {
        changedFields.push({ field: 'isInternalTransfer', oldValue: String(parseBool_(row[cInt])), newValue: String(nextInt) });
      }
    }
  }
  if (cInv !== -1) setRowCell(cInv, newType === 'investment');
  if (cCard !== -1) setRowCell(cCard, newType === 'card_payment');
  if (cAmt !== -1) {
    const curAmt = parseNumber_(row[cAmt]);
    if (curAmt !== 0) {
      const nextAmt = computeSignedAmount_(newType, Math.abs(curAmt));
      if (nextAmt !== curAmt) {
        setRowCell(cAmt, nextAmt);
        if (changedFields) {
          changedFields.push({ field: 'amount', oldValue: String(curAmt), newValue: String(nextAmt) });
        }
      }
      if (cFlow !== -1) {
        setRowCell(cFlow, nextAmt >= 0 ? 'INFLOW' : 'OUTFLOW');
      }
    }
  }
}

// Sheets interprets leading "=" as a formula even through setValues.
// Preserve external/user text as text; numeric signed amounts stay numeric.
function literalSheetValue_(v) {
  return typeof v === 'string' && /^\s*=/.test(v) ? "'" + v : v;
}

// Optimistic preflight + narrow writes: do not rewrite untouched evidence/formulas.
// This reduces cross-project overwrite risk; separate Apps Script locks do NOT
// make these writes atomic with ingestion. Abort if a touched cell changed.
function writeChangedTxnCells_(sheet,rowNum,original,next,modified,idCol) {
  const cols=Object.keys(modified).filter(k=>modified[k]).map(Number).sort((a,b)=>a-b);
  if (!cols.length) return;
  const range=sheet.getRange(rowNum,1,1,original.length);
  const live=range.getValues()[0], formulas=range.getFormulas()[0];
  const same=(a,b)=>a instanceof Date || b instanceof Date
    ? a instanceof Date && b instanceof Date && a.getTime()===b.getTime()
    : a===b;
  if (idCol<0 || !same(live[idCol],original[idCol])) throw new Error('Transaction row moved. Reload and retry.');
  cols.forEach(c=>{
    if (formulas[c]) throw new Error('Cannot edit a formula-owned transaction field.');
    if (!same(live[c],original[c])) throw new Error('Transaction changed during edit. Reload and retry.');
  });
  let start=cols[0],end=start;
  const write=()=>sheet.getRange(rowNum,start+1,1,end-start+1).setValues([next.slice(start,end+1).map(literalSheetValue_)]);
  for(let j=1;j<cols.length;j++){
    if(cols[j]===end+1) end=cols[j];
    else {write();start=end=cols[j];}
  }
  write();
}

/**
 * Fast single-row lookup in Transaction Log: reads only row 1 headers + the ID column,
 * then fetches just the matching row (avoids full 43-column getDataRange() on every edit).
 */
function findTxnRowById_(sheet, txnId) {
  const lastRow = Math.max(0, Number(sheet.getLastRow()) || 0);
  const colCount = Math.max(0, Number(sheet.getLastColumn()) || 0);
  if (lastRow < 2 || colCount < 1) return null;
  const headers = sheet.getRange(1, 1, 1, colCount).getValues()[0];
  const idx = buildHeaderIndex_(headers);
  const cId = findCol_(idx, ['transaction id', 'txn id', 'id'], 0, colCount);
  if (cId < 0) return null;
  const idColVals = sheet.getRange(2, cId + 1, lastRow - 1, 1).getValues();
  const target = String(txnId || '').trim();
  let rowNum = -1;
  for (let r = 0; r < idColVals.length; r++) {
    if (String(idColVals[r][0] || '').trim() === target) {
      rowNum = r + 2;
      break;
    }
  }
  if (rowNum === -1) return null;
  const originalRow = sheet.getRange(rowNum, 1, 1, colCount).getValues()[0];
  return { headers: headers, idx: idx, colCount: colCount, cId: cId, rowNum: rowNum, originalRow: originalRow };
}

function appendSafeRow_(sheet, row, keyColIndex, ignorableCheckboxCols) {
  const col = Number(keyColIndex) > 0 ? Math.floor(Number(keyColIndex)) : 1;
  const ignoreCols = Array.isArray(ignorableCheckboxCols) ? ignorableCheckboxCols : [];
  const lastUsedRow = Math.max(1, Number(sheet.getLastRow()) || 1);
  let targetRow = lastUsedRow + 1;

  if (lastUsedRow > 1) {
    // Fast path: scan only the key column instead of reading all values + formulas across the entire sheet.
    const keyVals = sheet.getRange(2, col, lastUsedRow - 1, 1).getValues();
    let width = 0;
    for (let r = 0; r < keyVals.length; r++) {
      const key = keyVals[r][0];
      if (!(key === '' || key === null || key === undefined || (typeof key === 'string' && key.trim() === ''))) continue;
      if (!width) width = Math.max(col, row.length, Number(sheet.getLastColumn()) || col);
      const rowRange = sheet.getRange(r + 2, 1, 1, width);
      const rowValues = rowRange.getValues()[0];
      const rowFormulas = rowRange.getFormulas()[0];
      let blank = true;
      for (let c = 0; c < width; c++) {
        if (rowFormulas[c]) { blank = false; break; }
        const val = rowValues[c];
        if (val === '' || val === null || val === undefined || (typeof val === 'string' && val.trim() === '')) continue;
        if (val === false && ignoreCols.indexOf(c + 1) >= 0) continue;
        blank = false;
        break;
      }
      if (blank) {
        targetRow = r + 2;
        break;
      }
    }
  }
  if (targetRow > sheet.getMaxRows()) {
    sheet.insertRowsAfter(sheet.getMaxRows(), targetRow - sheet.getMaxRows());
  }
  sheet.getRange(targetRow, 1, 1, row.length).setValues([row.map(literalSheetValue_)]);
  return targetRow;
}

function appendTxnLogRow_(sheet, d) {
  const lastCol = Math.max(41, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const idx = buildHeaderIndex_(headers);
  const row = new Array(lastCol).fill('');

  const setField = (aliases, fallback, val) => {
    const col = findCol_(idx, aliases, fallback, lastCol);
    if (col !== -1) row[col] = val;
  };

  setField(['transaction id'], 0, d.transactionId);
  setField(['datetime'], 1, d.dateTime);
  setField(['amount'], 2, d.amount);
  setField(['bank'], 3, d.bank);
  setField(['account type'], 4, d.accountType);
  setField(['merchant'], 5, d.merchant);
  setField(['category'], 6, d.category);
  setField(['user notes'], 7, d.userNotes);
  setField(['type'], 8, d.txnType);
  setField(['instrument'], 9, d.instrument);
  setField(['account'], 10, d.account);
  setField(['card name'], 11, d.cardName);
  setField(['is recurring'], 12, d.isRecurring);
  setField(['is internal transfer'], 13, d.isInternalTransfer);
  setField(['needs review'], 14, d.needsReview);
  setField(['counterparty'], 15, d.counterparty);
  setField(['ref no'], 16, d.refNo);
  setField(['schema version'], 18, d.schemaVersion);
  setField(['review status'], 19, d.reviewStatus);
  setField(['review reason'], 20, d.reviewReason);
  setField(['reviewed by'], 21, d.reviewedBy);
  setField(['reviewed at'], 22, d.reviewedAt);
  setField(['rule applied'], 23, d.ruleApplied);
  setField(['rule type'], 24, d.ruleType);
  setField(['category confidence'], 25, d.categoryConfidence);
  setField(['validation flag'], 26, d.validationFlag);
  setField(['created at'], 27, d.createdAt);
  setField(['last updated at'], 28, d.lastUpdatedAt);
  setField(['original text'], 29, d.originalText);
  setField(['source id'], 30, d.sourceId);
  setField(['batch id'], 31, d.batchId);
  setField(['message hash'], 32, d.messageHash);
  setField(['canonical key'], 33, d.canonicalKey);
  setField(['merchant cleaned'], 34, d.merchantCleaned);
  setField(['is investment'], 35, d.isInvestment);
  setField(['is card payment'], 36, d.isCardPayment);
  setField(['flow direction'], 37, d.flowDirection);
  setField(['audit trail'], 38, d.auditTrail);
  setField(['budget month'], 39, d.budgetMonth);
  setField(['income month'], 40, d.incomeMonth);
  // Only populate optional extension columns if their explicit headers exist (NEVER overwrite Col AP Effective Account!)
  setField(['datetime precision', 'date precision'], -1, d.dateTimePrecision);
  setField(['currency'], -1, d.currency);

  // Preserve any trailing ARRAYFORMULA column (such as Col AP Effective Account) by truncating write width before it
  let writeRow = row;
  const effCol = findCol_(idx, ['effective account'], -1, lastCol);
  if (effCol >= 41) {
    let hasArrayFormula = false;
    try {
      const f1 = String(sheet.getRange(1, effCol + 1).getFormula() || '');
      const f2 = sheet.getLastRow() >= 2 ? String(sheet.getRange(2, effCol + 1).getFormula() || '') : '';
      hasArrayFormula = /ARRAYFORMULA/i.test(f1 + ' ' + f2);
    } catch (e) { hasArrayFormula = true; }
    if (hasArrayFormula) {
      writeRow = row.slice(0, effCol);
    } else {
      row[effCol] = d.account || '';
    }
  }

  appendSafeRow_(sheet, writeRow, 1, [13, 14, 15, 36, 37]);
}

/**
 * Writes a Source Type = MANUAL record to Source Log (A1:V1, 22 columns).
 */
function appendSourceLogRow_(ss, data, warnings) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.sources);
  if (!sheet) {
    warnings.push('Source Log sheet not found; manual source entry skipped.');
    return;
  }
  const lastCol = Math.max(22, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const idx = buildHeaderIndex_(headers);
  const row = new Array(lastCol).fill('');

  const setField = (aliases, fallback, val) => {
    const col = findCol_(idx, aliases, fallback, lastCol);
    if (col !== -1) row[col] = val;
  };

  setField(['source id'], 0, data.sourceId);
  setField(['received at'], 1, data.receivedAt);
  setField(['source type', 'channel'], 2, data.sourceType);
  setField(['source hash', 'message hash'], 6, data.sourceHash);
  setField(['parser version'], 7, data.parserVersion);
  setField(['parse status'], 8, data.parseStatus);
  setField(['extracted amount'], 9, data.extractedAmount);
  setField(['extracted date'], 10, data.extractedDate);
  setField(['date precision'], 11, data.datePrecision);
  setField(['account identifier'], 12, data.accountIdentifier);
  setField(['extracted merchant'], 13, data.extractedMerchant);
  setField(['extracted reference no'], 14, data.extractedReferenceNo);
  setField(['linked transaction id', 'linked txn id', 'transaction id', 'txn id'], 15, data.linkedTransactionId);
  setField(['ingested at'], 16, data.ingestedAt);
  setField(['archived', 'is archived', 'archive', 'archive status'], 18, data.archived);
  setField(['notes'], 19, data.notes);
  setField(['request id'], 20, data.requestId);
  setField(['batch id'], 21, data.batchId);

  appendSafeRow_(sheet, row, 1, [19]);
}

/**
 * Batch-appends audit rows to Change Log (A1:J1, 10 columns) in a single sheet write.
 */
function appendChangeLogRows_(ss, items, warnings) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  if (!list.length) return;
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.changeLog);
  if (!sheet) {
    if (warnings) warnings.push('Change Log sheet not found; audit entry skipped.');
    return;
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Change ID', 'Transaction ID', 'Changed At', 'Target Table', 'Actor', 'Field', 'Old Value', 'New Value', 'Reason', 'Request ID']);
  }
  const lastCol = Math.max(10, sheet.getLastColumn());
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const idx = buildHeaderIndex_(headers);

  const cChangeId = findCol_(idx, ['change id'], 0, lastCol);
  const cTxnId = findCol_(idx, ['transaction id', 'txn id'], 1, lastCol);
  const cChangedAt = findCol_(idx, ['changed at'], 2, lastCol);
  const cTable = findCol_(idx, ['target table'], 3, lastCol);
  const cActor = findCol_(idx, ['actor'], 4, lastCol);
  const cField = findCol_(idx, ['field'], 5, lastCol);
  const cOld = findCol_(idx, ['old value'], 6, lastCol);
  const cNew = findCol_(idx, ['new value'], 7, lastCol);
  const cReason = findCol_(idx, ['reason'], 8, lastCol);
  const cReq = findCol_(idx, ['request id'], 9, lastCol);

  const ts = Utilities.formatDate(new Date(), FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
  const rows = list.map(data => {
    const row = new Array(lastCol).fill('');
    const changeId = 'CHG-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    if (cChangeId !== -1) row[cChangeId] = changeId;
    if (cTxnId !== -1) row[cTxnId] = data.txnId;
    if (cChangedAt !== -1) row[cChangedAt] = ts;
    if (cTable !== -1) row[cTable] = data.targetTable || FINORA_SHEET_NAMES.transactions;
    if (cActor !== -1) row[cActor] = data.actor;
    if (cField !== -1) row[cField] = data.field;
    if (cOld !== -1) row[cOld] = data.oldValue;
    if (cNew !== -1) row[cNew] = data.newValue;
    if (cReason !== -1) row[cReason] = data.reason;
    if (cReq !== -1) row[cReq] = data.requestId;
    return row;
  });

  // Change Log is append-only (no checkbox formulas): write straight to lastRow + 1 in O(1).
  const targetRow = Math.max(1, Number(sheet.getLastRow()) || 1) + 1;
  const endRow = targetRow + rows.length - 1;
  if (endRow > sheet.getMaxRows()) {
    sheet.insertRowsAfter(sheet.getMaxRows(), endRow - sheet.getMaxRows());
  }
  sheet.getRange(targetRow, 1, rows.length, lastCol).setValues(rows.map(row => row.map(literalSheetValue_)));
}

/**
 * Appends an audit row to Change Log (A1:J1, 10 columns).
 */
function appendChangeLogRow_(ss, data, warnings) {
  appendChangeLogRows_(ss, [data], warnings);
}

/**
 * Appends the full 41-column Transaction Log row to Rejected & Archive Log (A1:AO1).
 */
function appendRejectedArchiveFullRow_(ss, sourceHeaders, sourceRow, warnings) {
  const sheet = ss.getSheetByName(FINORA_SHEET_NAMES.rejectedArchive);
  if (!sheet) {
    warnings.push('Rejected & Archive Log sheet not found; archive copy skipped.');
    return;
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(sourceHeaders.slice(0, 41));
  }
  const lastCol = Math.max(41, sheet.getLastColumn());
  const archHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const archIdx = buildHeaderIndex_(archHeaders);
  const outRow = new Array(lastCol).fill('');

  for (let i = 0; i < sourceHeaders.length; i++) {
    const norm = normalizeHeaderKey_(sourceHeaders[i]);
    const targetCol = (norm && archIdx[norm] !== undefined) ? archIdx[norm] : (i < lastCol ? i : -1);
    if (targetCol !== -1) {
      outRow[targetCol] = sourceRow[i];
    }
  }
  const cArchivedAt = archIdx['archived at'] !== undefined ? archIdx['archived at'] : archIdx['archivedat'];
  if (cArchivedAt !== undefined && cArchivedAt >= 0 && cArchivedAt < lastCol && !String(outRow[cArchivedAt] || '').trim()) {
    outRow[cArchivedAt] = Utilities.formatDate(new Date(), FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
  }
  appendSafeRow_(sheet, outRow, 1, [13, 14, 15, 36, 37]);
}

/**
 * Removes restored transaction rows from Rejected & Archive Log so they do not remain duplicated.
 */
/**
 * Synchronizes any linked Source Log CONFLICT / DUPLICATE_CANDIDATE rows when the
 * associated canonical Transaction Log row is resolved or archived via the Queue.
 */
function relinkDuplicateSourcesToSurvivor_(ss, duplicateTxnId, canonicalTxnId, actor, reason, clientReqId, warnings) {
  try {
    const srcSheet = ss.getSheetByName(FINORA_SHEET_NAMES.sources);
    if (!srcSheet || srcSheet.getLastRow() < 2) return;
    const values = srcSheet.getDataRange().getValues();
    const colCount = values[0].length;
    const idx = buildHeaderIndex_(values[0]);
    const cSrcId = findCol_(idx, ['source id', 'id'], 0, colCount);
    const cSrcType = findCol_(idx, ['source type', 'channel'], 2, colCount);
    const cStatus = findCol_(idx, ['parse status', 'status'], 8, colCount);
    const cLinked = findCol_(idx, ['linked txn id', 'linked transaction id', 'transaction id', 'txn id', 'matched transaction id', 'matched txn id'], 15, colCount);
    const cErr = findCol_(idx, ['processing error'], 17, colCount);
    const cArch = findCol_(idx, ['archived flag', 'archived', 'is archived', 'archive', 'archive status'], 18, colCount);
    if (cLinked === -1 || cStatus === -1) return;

    const survivorChannels = {};
    for (let r = 1; r < values.length; r++) {
      if (String(values[r][cLinked] || '').trim() !== canonicalTxnId) continue;
      const st = String(values[r][cStatus] || '').trim().toUpperCase();
      if (['ACCEPTED', 'RECONCILED', 'DUPLICATE_SUPPRESSED'].includes(st) && cSrcType !== -1) {
        survivorChannels[normalizeSourceChannel_(values[r][cSrcType]).toUpperCase()] = true;
      }
    }

    const changeItems = [];
    for (let r = 1; r < values.length; r++) {
      if (String(values[r][cLinked] || '').trim() !== duplicateTxnId) continue;
      const rowNum = r + 1;
      const srcId = cSrcId !== -1 ? String(values[r][cSrcId] || '').trim() : ('SRC-ROW-' + rowNum);
      const curStatus = String(values[r][cStatus] || '').trim().toUpperCase();
      const channel = cSrcType !== -1 ? normalizeSourceChannel_(values[r][cSrcType]).toUpperCase() : '';
      const eligible = ['ACCEPTED', 'RECONCILED', 'DUPLICATE_SUPPRESSED', 'DUPLICATE_CANDIDATE', 'CONFLICT'].includes(curStatus);
      const nextStatus = !eligible ? curStatus :
        ((channel === 'SMS' || channel === 'EMAIL') && !survivorChannels[channel] ? 'RECONCILED' : 'DUPLICATE_SUPPRESSED');
      if (eligible && (channel === 'SMS' || channel === 'EMAIL')) survivorChannels[channel] = true;
      srcSheet.getRange(rowNum, cLinked + 1).setValue(canonicalTxnId);
      srcSheet.getRange(rowNum, cStatus + 1).setValue(nextStatus);
      if (eligible && cErr !== -1) srcSheet.getRange(rowNum, cErr + 1).setValue('');
      if (cArch !== -1) srcSheet.getRange(rowNum, cArch + 1).setValue(nextStatus !== 'RECONCILED');
      changeItems.push({
        txnId: canonicalTxnId,
        targetTable: FINORA_SHEET_NAMES.sources,
        actor: actor,
        field: 'Linked Txn ID / Parse Status',
        oldValue: duplicateTxnId + ' / ' + curStatus,
        newValue: canonicalTxnId + ' / ' + nextStatus,
        reason: 'Duplicate ' + duplicateTxnId + ' archived; evidence relinked (' + srcId + '): ' + reason,
        requestId: clientReqId
      });
    }
    if (changeItems.length) appendChangeLogRows_(ss, changeItems, warnings);
  } catch (err) {
    finoraLog_('WARN', 'relinkDuplicateSourcesToSurvivor_', '', 'Failed relinking duplicate sources', { duplicateTxnId, canonicalTxnId, err: err.message });
    if (warnings) warnings.push('Duplicate Source Log relink warning: ' + safeErrorMessage_(err));
  }
}

function syncLinkedConflictSourcesBatch_(ss, txnIds, newStatus, archiveFlag, actor, reason, clientReqId, warnings, includeAllStatuses) {
  try {
    const idList = Array.isArray(txnIds) ? txnIds.map(x => String(x || '').trim()).filter(Boolean) : [];
    if (!idList.length) return;
    const idSet = {};
    idList.forEach(id => { idSet[id] = true; });

    const srcSheet = ss.getSheetByName(FINORA_SHEET_NAMES.sources);
    if (!srcSheet || srcSheet.getLastRow() < 2) return;
    const values = srcSheet.getDataRange().getValues();
    const colCount = values[0].length;
    const idx = buildHeaderIndex_(values[0]);
    const cSrcId = findCol_(idx, ['source id', 'id'], 0, colCount);
    const cStatus = findCol_(idx, ['parse status', 'status'], 8, colCount);
    const cLinked = findCol_(idx, ['linked txn id', 'linked transaction id', 'transaction id', 'txn id', 'matched transaction id', 'matched txn id'], 15, colCount);
    const cArch = findCol_(idx, ['archived flag', 'archived', 'is archived', 'archive', 'archive status'], 18, colCount);
    if (cLinked === -1 || cStatus === -1) return;

    const changeItems = [];
    for (let r = 1; r < values.length; r++) {
      const linkedVal = String(values[r][cLinked] || '').trim();
      if (!idSet[linkedVal]) continue;
      const curStatus = String(values[r][cStatus] || '').trim().toUpperCase();
      if (includeAllStatuses) {
        if (curStatus === 'SUPERSEDED') continue;
      } else if (curStatus !== 'CONFLICT' && curStatus !== 'DUPLICATE_CANDIDATE') {
        continue;
      }

      const rowNum = r + 1;
      const srcId = cSrcId !== -1 ? String(values[r][cSrcId] || '').trim() : ('SRC-ROW-' + rowNum);
      srcSheet.getRange(rowNum, cStatus + 1).setValue(newStatus);
      if (archiveFlag && cArch !== -1) {
        srcSheet.getRange(rowNum, cArch + 1).setValue(true);
      }
      changeItems.push({
        txnId: srcId,
        targetTable: FINORA_SHEET_NAMES.sources,
        actor: actor,
        field: 'parseStatus',
        oldValue: curStatus,
        newValue: newStatus,
        reason: 'Synced with ' + linkedVal + ': ' + reason,
        requestId: clientReqId
      });
    }
    if (changeItems.length) {
      appendChangeLogRows_(ss, changeItems, warnings);
    }
  } catch (err) {
    finoraLog_('WARN', 'syncLinkedConflictSourcesBatch_', '', 'Failed syncing linked source conflicts', { count: (txnIds || []).length, err: err.message });
    if (warnings) warnings.push('Linked Source Log conflict sync warning: ' + safeErrorMessage_(err));
  }
}

function syncLinkedConflictSources_(ss, txnId, newStatus, archiveFlag, actor, reason, clientReqId, warnings, includeAllStatuses) {
  syncLinkedConflictSourcesBatch_(ss, [txnId], newStatus, archiveFlag, actor, reason, clientReqId, warnings, includeAllStatuses);
}

function cleanupRejectedArchiveRow_(ss, txnId, warnings) {
  const archSheet = ss.getSheetByName(FINORA_SHEET_NAMES.rejectedArchive);
  if (!archSheet || archSheet.getLastRow() < 2) return;
  const values = archSheet.getDataRange().getValues();
  const idx = buildHeaderIndex_(values[0]);
  const cId = findCol_(idx, ['transaction id', 'txn id', 'id'], 0, values[0].length);
  if (cId === -1) return;

  let removed = 0;
  for (let r = values.length - 1; r >= 1; r--) {
    if (String(values[r][cId] || '').trim() === txnId) {
      archSheet.deleteRow(r + 1);
      removed++;
    }
  }
  if (removed === 0 && warnings) {
    warnings.push('No matching row found in Rejected & Archive Log for ' + txnId + '.');
  }
}

function checkIdempotencyCache_(clientReqId) {
  const raw = CacheService.getScriptCache().get('finora_req_' + clientReqId);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

/**
 * Records a compact idempotency receipt in CacheService (< 1 KB) so large bootstrap
 * payloads never trigger silent cache eviction or 100 KB size rejections.
 *
 * @param {string} clientReqId - Client-supplied requestId.
 * @param {Object} compactPayload - Compact receipt ({ transactionId, sourceId, changedCount }).
 * @returns {Object|null} Existing cached receipt if already recorded, otherwise null.
 */
function checkAndRecordRequestId_(clientReqId, compactPayload) {
  const existing = checkIdempotencyCache_(clientReqId);
  if (existing) return existing;
  bumpMobileCacheEpoch_();
  try {
    const json = JSON.stringify(compactPayload);
    if (json.length < 95000) {
      CacheService.getScriptCache().put('finora_req_' + clientReqId, json, FINORA_IDEMPOTENCY_TTL_SEC);
    }
  } catch (e) {
    console.warn('Idempotency cache skip: ' + e.message);
  }
  return null;
}

function buildIdempotentReplayResponse_(req, cached, reqId, warnings, lock) {
  if (lock && typeof lock.hasLock === 'function' && lock.hasLock()) {
    try { lock.releaseLock(); } catch (e) {}
  }
  if (req.receiptOnly === true && (cached.transactionId || cached.queueId || typeof cached.updatedCount === 'number')) return buildResponse_(true, 200, Object.assign({}, cached, { idempotentReplay: true, receiptOnly: true }), reqId, warnings, null);
  const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP({
    sessionTicket: req.sessionTicket,
    period: req.period,
    viewMode: req.viewMode
  });
  return buildResponse_(true, 200, Object.assign({}, cached, {
    idempotentReplay: true,
    bootstrap: bootstrapRes.success ? bootstrapRes.data : null
  }), reqId, warnings, null);
}

// ============================================================================
// Helpers & Sanitizers
// ============================================================================

function sanitizeTransactionSummary_(t) {
  return {
    transactionId: t.transactionId,
    date: t.dateStr,
    time: t.timeStr,
    signedAmount: round2_(t.signedAmount),
    currency: t.currency,
    txnType: t.txnType,
    merchant: t.merchantDisplay,
    category: t.category,
    accountLabel: t.accountLabel,
    reviewStatus: t.reviewStatus || 'OK',
    datePrecision: t.datePrecision
  };
}

function sanitizeTransactionFull_(t) {
  return {
    transactionId: t.transactionId,
    date: t.dateStr,
    time: t.timeStr,
    period: t.period,
    budgetMonth: t.budgetMonth || t.period,
    incomeMonth: t.incomeMonth || t.period,
    signedAmount: round2_(t.signedAmount),
    currency: t.currency,
    txnType: t.txnType,
    merchant: t.merchantDisplay,
    merchantRaw: t.merchantRaw,
    merchantCleaned: t.merchantCleaned,
    category: t.category,
    bank: t.bank,
    accountType: t.accountType,
    accountCode: t.accountCode,
    accountLabel: t.accountLabel,
    instrument: t.instrument,
    purpose: t.purpose,
    userNotes: t.purpose,
    mindfulTag: extractMindfulTag_(t.purpose),
    counterparty: t.counterparty || '',
    referenceNo: t.referenceNo,
    availableBalanceAfter: t.availableBalanceAfter,
    isInternalTransfer: t.isInternalTransfer,
    isInvestment: t.isInvestment,
    isCardPayment: t.isCardPayment,
    isRecurring: t.isRecurring,
    needsReview: t.needsReview,
    reviewStatus: t.reviewStatus || 'OK',
    reviewReason: t.reviewReason || '',
    ruleApplied: t.ruleApplied || '',
    ruleType: t.ruleType || '',
    categoryConfidence: t.categoryConfidence,
    validationFlag: t.validationFlag || 'VALID',
    datePrecision: t.datePrecision,
    verifiedByGemini: t.verifiedByGemini || '',
    sourceChannel: t.sourceChannel || 'Unknown',
    isUnmappedAccount: Boolean(t.isUnmappedAccount),
    isExcluded: t.isExcluded,
    accountingClass: classifyTransaction_(t)
  };
}

function buildResponse_(success, status, data, requestId, warnings, error) {
  return {
    success: Boolean(success),
    status: status,
    data: data,
    meta: {
      requestId: requestId,
      generatedAt: Utilities.formatDate(new Date(), FINORA_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX"),
      timeZone: FINORA_TIMEZONE,
      warnings: warnings || []
    },
    error: error || null
  };
}

/**
 * Normalizes a header label by stripping casing, punctuation, slashes, and underscores.
 *
 * @param {*} val - Raw header cell value.
 * @returns {string} Normalized alphanumeric space-separated key.
 */
function normalizeHeaderKey_(val) {
  return String(val || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function buildHeaderIndex_(headerRow, startCol, endCol) {
  const map = {};
  const start = startCol !== undefined ? Math.max(0, startCol) : 0;
  const end = endCol !== undefined ? Math.min(headerRow.length - 1, endCol) : headerRow.length - 1;
  for (let i = start; i <= end; i++) {
    const norm = normalizeHeaderKey_(headerRow[i]);
    if (norm && map[norm] === undefined) map[norm] = i;
  }
  return map;
}

function findCol_(idx, aliases, fallbackIdx, colCount) {
  for (let i = 0; i < aliases.length; i++) {
    const key = normalizeHeaderKey_(aliases[i]);
    if (key && idx[key] !== undefined) return idx[key];
  }
  if (fallbackIdx !== undefined && fallbackIdx >= 0 && (colCount === undefined || fallbackIdx < colCount)) {
    return fallbackIdx;
  }
  return -1;
}

function formatRawCellForAudit_(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, FINORA_TIMEZONE, 'yyyy-MM-dd');
  }
  return String(val).trim();
}

function normalizeViewMode_(val) {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'datetime' || s === 'budget_month' || s === 'income_month') return s;
  return 'budget_month';
}

function normalizeTxnType_(rawType, signedAmount) {
  if (rawType === 'income' || rawType === 'salary') return 'income';
  if (rawType === 'card_payment' || rawType === 'card payment' || rawType === 'credit card payment') return 'card_payment';
  if (rawType === 'refund' || rawType === 'cashback') return 'refund';
  if (rawType === 'transfer' || rawType === 'internal transfer') return 'transfer';
  if (rawType === 'investment' || rawType === 'savings') return 'investment';
  if (rawType === 'expense' || rawType === 'debit') return 'expense';
  return signedAmount > 0 ? 'income' : 'expense';
}

function getCurrentPeriodKolkata_() {
  return Utilities.formatDate(new Date(), FINORA_TIMEZONE, 'yyyy-MM');
}

function normalizePeriod_(val) {
  const s = String(val || '').trim();
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? s : null;
}

function normalizeDateStr_(val) {
  const s = String(val || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const date = new Date(s + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === s ? s : null;
}

function shiftPeriod_(period, deltaMonths) {
  const parts = period.split('-');
  const totalMonths = Number(parts[0]) * 12 + (Number(parts[1]) - 1) + deltaMonths;
  const year = Math.floor(totalMonths / 12);
  const month = (totalMonths % 12 + 12) % 12 + 1;
  return year + '-' + (month < 10 ? '0' + month : String(month));
}

function formatPeriodShort_(period) {
  const parts = period.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return months[Number(parts[1]) - 1] + ' ' + parts[0].slice(2);
}

function formatPeriodCell_(val) {
  if (!val) return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, FINORA_TIMEZONE, 'yyyy-MM');
  }
  const s = String(val).trim();
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return s;

  const mmmYyyy = s.match(/^([A-Za-z]{3,9})[\s\-]+(\d{4})$/);
  if (mmmYyyy) {
    const monthMap = {
      jan: '01', january: '01',
      feb: '02', february: '02',
      mar: '03', march: '03',
      apr: '04', april: '04',
      may: '05',
      jun: '06', june: '06',
      jul: '07', july: '07',
      aug: '08', august: '08',
      sep: '09', sept: '09', september: '09',
      oct: '10', october: '10',
      nov: '11', november: '11',
      dec: '12', december: '12'
    };
    const mNum = monthMap[mmmYyyy[1].toLowerCase()];
    if (mNum) return mmmYyyy[2] + '-' + mNum;
  }

  const d = formatDateCell_(s);
  return d ? d.slice(0, 7) : '';
}

function formatDateCell_(val) {
  if (!val) return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, FINORA_TIMEZONE, 'yyyy-MM-dd');
  }
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})/);
  if (dmy) return dmy[3] + '-' + dmy[2] + '-' + dmy[1];
  const parsed = new Date(s);
  return !isNaN(parsed.getTime()) ? Utilities.formatDate(parsed, FINORA_TIMEZONE, 'yyyy-MM-dd') : '';
}

function formatTimeCell_(val) {
  if (!val) return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, FINORA_TIMEZONE, 'HH:mm:ss');
  }
  const s = String(val).trim();
  const match = s.match(/(\d{2}:\d{2}:\d{2})/);
  return match ? match[1] : '';
}

function collectAvailablePeriodsAllModes_(transactions, currentPeriod) {
  const set = {};
  set[currentPeriod] = true;
  transactions.forEach(t => {
    if (t.period) set[t.period] = true;
    if (t.budgetMonth) set[t.budgetMonth] = true;
    if (t.incomeMonth) set[t.incomeMonth] = true;
  });
  return Object.keys(set).sort().reverse().slice(0, 24);
}

function parseBool_(val) {
  if (val === true) return true;
  return String(val || '').trim().toUpperCase() === 'TRUE';
}

function parseNumber_(val) {
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const cleaned = String(val || '').replace(/[^0-9.-]/g, '');
  const num = Number(cleaned);
  return isNaN(num) ? 0 : num;
}

function formatNum_(n) {
  return '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
}

function round2_(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function clampInt_(val, min, max, fallback) {
  const n = parseInt(val, 10);
  if (isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function isPlainObject_(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function safeErrorMessage_(err) {
  const msg = (err && err.message ? String(err.message) : 'Unexpected server error.').replace(/AIza[0-9A-Za-z_-]{20,}/g,'[redacted]').replace(/([?&]key=)[^&\s]+/gi,'$1[redacted]');
  return msg.length > 180 ? msg.slice(0, 180) + '...' : msg;
}

// ============================================================================
// Verification Tests
// ============================================================================

function testMobileBootstrap() {
  console.log('Running testMobileBootstrap...');
  const ticket = issueSessionTicket_();
  const res = FINORA_MOBILE_GET_BOOTSTRAP({ sessionTicket: ticket });
  if (!res || !res.success) {
    throw new Error('FINORA_MOBILE_GET_BOOTSTRAP failed: ' + (res ? res.error : 'Empty response'));
  }
  const p = res.data.period;
  const k = res.data.periodAnalytics.datetime[p].kpis;
  console.log(
    'Bootstrap OK. Period: ' + p + ', Txns: ' + k.transactionCount +
    ', Income: ' + k.eligibleIncome + ', NetSpend: ' + k.netConsumption +
    ', Surplus: ' + k.operatingSurplus + ', Alerts: ' + res.data.review.totalCount
  );
  return res.data;
}

function testMobileSections() {
  console.log('Running testMobileSections...');
  const ticket = issueSessionTicket_();
  const sections = ['spend', 'trends', 'accounts', 'review', 'search'];
  sections.forEach(sec => {
    const res = FINORA_MOBILE_GET_SECTION({ sessionTicket: ticket, section: sec, months: 6, limit: 10 });
    if (!res || !res.success) {
      throw new Error('Section "' + sec + '" failed: ' + (res ? res.error : 'Empty response'));
    }
    console.log('Section "' + sec + '" OK.');
  });
  return { success: true, tested: sections };
}

function testTransactionDetail() {
  console.log('Running testTransactionDetail...');
  const ticket = issueSessionTicket_();
  const badRes = FINORA_MOBILE_GET_TRANSACTION_DETAIL({ sessionTicket: ticket });
  if (!badRes || badRes.success || badRes.status !== 400) {
    throw new Error('Expected 400 validation error when transactionId is omitted.');
  }

  const searchRes = FINORA_MOBILE_GET_SECTION({ sessionTicket: ticket, section: 'search', limit: 1 });
  if (!searchRes || !searchRes.success || !searchRes.data.items.length) {
    throw new Error('No sample canonical transaction found in Transaction Log.');
  }

  const sampleId = searchRes.data.items[0].transactionId;
  const res = FINORA_MOBILE_GET_TRANSACTION_DETAIL({ sessionTicket: ticket, transactionId: sampleId });
  if (!res || !res.success || !res.data || res.data.transactionId !== sampleId) {
    throw new Error('Detail lookup failed for "' + sampleId + '": ' + (res ? res.error : 'Empty response'));
  }

  console.log('TransactionDetail OK. ID: ' + res.data.transactionId);
  return res.data;
}

function testPrivacySettings() {
  console.log('Running testPrivacySettings...');
  const sampleAcc = {
    period: '2026-11',
    eligibleIncome: 125000,
    grossExpenses: 18000,
    refunds: 500,
    netConsumption: 17500,
    eligibleInvestments: 25000,
    cardSettlements: 12000,
    operatingSurplus: 82500
  };
  const redacted = redactIncomeAccounting_(sampleAcc);
  if (redacted.eligibleIncome !== null || redacted.operatingSurplus !== null) {
    throw new Error('redactIncomeAccounting_ failed.');
  }
  const currentSettings = getMobilePrivacySettings_();
  console.log('PrivacySettings OK. hideIncome: ' + currentSettings.hideIncome + ', maskDefault: ' + currentSettings.maskDefault);
  return { success: true, currentSettings: currentSettings };
}

/**
 * End-to-End CRUD, Idempotency, Audit Log, and Accounting Rule Verification.
 * Creates a synthetic manual transaction, tests idempotent replay, updates fields,
 * archives to Rejected & Archive Log, restores, verifies accounting rules, and cleans up.
 */
function testEndToEndCrudAndAccounting() {
  console.log('Running testEndToEndCrudAndAccounting...');
  const ticket = issueSessionTicket_();
  const period = getCurrentPeriodKolkata_();
  const createReqId = 'e2e-create-' + Utilities.getUuid();
  const updateReqId = 'e2e-update-' + Utilities.getUuid();
  const archiveReqId = 'e2e-archive-' + Utilities.getUuid();
  const restoreReqId = 'e2e-restore-' + Utilities.getUuid();
  let createdId = '';

  try {
    // 1. CREATE + IDEMPOTENCY CHECK
    const createRes = FINORA_MOBILE_CREATE_TXN({
      sessionTicket: ticket,
      requestId: createReqId,
      period: period,
      viewMode: 'datetime',
      txnType: 'expense',
      amount: 250,
      merchant: 'E2E Test Tiffin',
      category: 'Food & dining',
      date: period + '-01',
      budgetMonth: period,
      incomeMonth: period,
      userNotes: 'E2E CRUD verification row',
      isRecurring: false
    });
    if (!createRes || !createRes.success || !createRes.data || !createRes.data.transactionId) {
      throw new Error('CREATE failed: ' + (createRes ? createRes.error : 'no response'));
    }
    createdId = createRes.data.transactionId;

    // Replay same requestId -> must return same transactionId without duplicating
    const replayRes = FINORA_MOBILE_CREATE_TXN({
      sessionTicket: ticket,
      requestId: createReqId,
      period: period,
      viewMode: 'datetime',
      txnType: 'expense',
      amount: 250,
      merchant: 'E2E Test Tiffin',
      category: 'Food & dining',
      date: period + '-01',
      budgetMonth: period,
      incomeMonth: period,
      userNotes: 'E2E CRUD verification row',
      isRecurring: false
    });
    if (!replayRes || !replayRes.success || replayRes.data.transactionId !== createdId) {
      throw new Error('Idempotency replay failed for CREATE.');
    }
    const matchingTxns = (replayRes.data.bootstrap.transactions || []).filter(t => t.transactionId === createdId);
    if (matchingTxns.length !== 1) {
      throw new Error('Expected exactly 1 transaction row for ' + createdId + ', found ' + matchingTxns.length);
    }

    // 2. UPDATE + CHANGE LOG VERIFICATION
    const updateRes = FINORA_MOBILE_UPDATE_TXN({
      sessionTicket: ticket,
      requestId: updateReqId,
      transactionId: createdId,
      period: period,
      viewMode: 'datetime',
      reason: 'E2E update verification',
      updates: {
        merchantCleaned: 'E2E Verified Tiffin',
        userNotes: 'Updated notes via E2E test',
        isRecurring: true
      }
    });
    if (!updateRes || !updateRes.success || updateRes.data.changedCount < 2) {
      throw new Error('UPDATE failed or changedCount < 2: ' + (updateRes ? updateRes.error : 'no response'));
    }

    const detailRes = FINORA_MOBILE_GET_TRANSACTION_DETAIL({
      sessionTicket: ticket,
      transactionId: createdId
    });
    if (!detailRes || !detailRes.success) {
      throw new Error('DETAIL lookup failed after update.');
    }
    const hasManualSource = (detailRes.data.evidenceSummary || []).some(s => s.channel === 'MANUAL');
    if (!hasManualSource) {
      throw new Error('Expected linked MANUAL Source Log entry for ' + createdId);
    }
    const hasUpdateAudit = (detailRes.data.changeHistory || []).some(c => c.reason === 'E2E update verification');
    if (!hasUpdateAudit) {
      throw new Error('Expected Change Log entry for UPDATE on ' + createdId);
    }

    // 3. ARCHIVE + RESTORE SYMMETRY VERIFICATION
    const archRes = FINORA_MOBILE_ARCHIVE_TXN({
      sessionTicket: ticket,
      requestId: archiveReqId,
      transactionId: createdId,
      period: period,
      viewMode: 'datetime',
      reason: 'E2E archive test'
    });
    if (!archRes || !archRes.success) {
      throw new Error('ARCHIVE failed: ' + (archRes ? archRes.error : 'no response'));
    }
    const archivedFound = (archRes.data.bootstrap.archivedItems || []).some(a => a.transactionId === createdId);
    if (!archivedFound) {
      throw new Error('Archived transaction not found in Rejected & Archive Log.');
    }

    const restRes = FINORA_MOBILE_RESTORE_TXN({
      sessionTicket: ticket,
      requestId: restoreReqId,
      transactionId: createdId,
      period: period,
      viewMode: 'datetime',
      reason: 'E2E restore test'
    });
    if (!restRes || !restRes.success) {
      throw new Error('RESTORE failed: ' + (restRes ? restRes.error : 'no response'));
    }
    const stillArchived = (restRes.data.bootstrap.archivedItems || []).some(a => a.transactionId === createdId);
    if (stillArchived) {
      throw new Error('Restored transaction still present in Rejected & Archive Log.');
    }

    // 4. ACCOUNTING INVARIANT CHECK + PERIOD PARSER CHECK
    if (formatPeriodCell_('Sep 2026') !== '2026-09') {
      throw new Error('formatPeriodCell_("Sep 2026") failed.');
    }
    const sampleAgg = aggregatePeriodsByMode_([
      { period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: 100000, txnType: 'income', categoryKey: 'income', isExcluded: false },
      { period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: -12000, txnType: 'expense', categoryKey: 'food & dining', isExcluded: false },
      { period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: 2000, txnType: 'refund', categoryKey: 'food & dining', isExcluded: false },
      { period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: -12000, txnType: 'card_payment', categoryKey: 'credit card payments', isCardPayment: true, isExcluded: false },
      { period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: -50000, txnType: 'transfer', categoryKey: 'transfers', isInternalTransfer: true, isExcluded: false },
      { period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: -15000, txnType: 'investment', categoryKey: 'investment & savings', isInvestment: true, isExcluded: false }
    ], ['2026-11'], 'datetime').byPeriod['2026-11'];

    if (
      sampleAgg.eligibleIncome !== 100000 ||
      sampleAgg.netConsumption !== 10000 ||
      sampleAgg.cardSettlements !== 12000 ||
      sampleAgg.internalTransfers !== 50000 ||
      sampleAgg.eligibleInvestments !== 15000 ||
      sampleAgg.operatingSurplus !== 75000
    ) {
      throw new Error('Accounting invariant mismatch: ' + JSON.stringify(sampleAgg));
    }

    console.log('testEndToEndCrudAndAccounting PASSED for ' + createdId);
    return { success: true, verifiedTxnId: createdId, accountingCheck: sampleAgg };
  } finally {
    if (createdId) {
      try {
        const ss = openFinoraSpreadsheet_();
        const sheetsToClean = [
          FINORA_SHEET_NAMES.transactions,
          FINORA_SHEET_NAMES.rejectedArchive,
          FINORA_SHEET_NAMES.changeLog
        ];
        sheetsToClean.forEach(name => {
          const sh = ss.getSheetByName(name);
          if (!sh || sh.getLastRow() < 2) return;
          const vals = sh.getDataRange().getValues();
          const idx = buildHeaderIndex_(vals[0]);
          const cTxn = findCol_(idx, ['transaction id', 'txn id'], name === FINORA_SHEET_NAMES.changeLog ? 1 : 0, vals[0].length);
          if (cTxn === -1) return;
          for (let r = vals.length - 1; r >= 1; r--) {
            if (String(vals[r][cTxn] || '').trim() === createdId) {
              sh.deleteRow(r + 1);
            }
          }
        });
        const srcSh = ss.getSheetByName(FINORA_SHEET_NAMES.sources);
        if (srcSh && srcSh.getLastRow() >= 2) {
          const sVals = srcSh.getDataRange().getValues();
          const sIdx = buildHeaderIndex_(sVals[0]);
          const cLinked = findCol_(sIdx, ['linked transaction id', 'linked txn id', 'transaction id', 'txn id'], 15, sVals[0].length);
          const cNotes = findCol_(sIdx, ['notes'], 19, sVals[0].length);
          for (let r = sVals.length - 1; r >= 1; r--) {
            const linkedMatch = cLinked !== -1 && String(sVals[r][cLinked] || '').trim() === createdId;
            const noteMatch = cNotes !== -1 && String(sVals[r][cNotes] || '').trim() === 'E2E CRUD verification row';
            if (linkedMatch || noteMatch) {
              srcSh.deleteRow(r + 1);
            }
          }
        }
      } catch (cleanupErr) {
        console.warn('E2E cleanup warning for ' + createdId + ': ' + cleanupErr.message);
      }
    }
  }
}


/**
 * Automated Financial Accuracy & Reconciliation Test Suite.
 * Independently verifies:
 *   1. Eligible Income vs Opening Balance / Family Pass-Through / Reimbursements isolation.
 *   2. Operating Surplus = Eligible Income - Net Consumption - Debt Service - Investments (zero EMI omission!).
 *   3. Sankey Pool Inflows === Pool Outflows (reconciled === true).
 *   4. Zero double-counting of Credit Card purchases + Card Bill Settlements in Consumption or Debt Burden.
 *   5. Partial-Month Equivalent MTD comparison window accuracy.
 *   6. Account-Wise Transaction Intelligence totals match ledger with zero double-counting.
 */
function testFinancialAccuracyReconciliation() {
  console.log('Running FINORA testFinancialAccuracyReconciliation...');
  const sampleTxns = [
    { transactionId: 'T1', dateStr: '2026-10-30', period: '2026-10', budgetMonth: '2026-11', incomeMonth: '2026-10', signedAmount: 130000, txnType: 'income', category: 'Income', categoryKey: 'income', accountCode: 'BANK_A', accountType: 'Savings Account', accountLabel: 'Bank A', merchantDisplay: 'Employer', isExcluded: false },
    { transactionId: 'T2', dateStr: '2026-11-01', period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: 50000, txnType: 'income', category: 'Opening Balance', categoryKey: 'opening balance', accountCode: 'BANK_A', accountType: 'Savings Account', accountLabel: 'Bank A', merchantDisplay: 'Opening', isExcluded: false },
    { transactionId: 'T3', dateStr: '2026-11-01', period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: -22000, txnType: 'expense', category: 'Housing & utilities', categoryKey: 'housing & utilities', accountCode: 'BANK_A', accountType: 'Savings Account', accountLabel: 'Bank A', merchantDisplay: 'Rent', isRecurring: true, isExcluded: false },
    { transactionId: 'T4', dateStr: '2026-11-02', period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: -10000, txnType: 'expense', category: 'Shopping', categoryKey: 'shopping', accountCode: 'CARD_1', accountType: 'Credit Card', accountLabel: 'Card 1', merchantDisplay: 'Store X', isExcluded: false },
    { transactionId: 'T5', dateStr: '2026-11-03', period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: 2000, txnType: 'refund', category: 'Shopping', categoryKey: 'shopping', accountCode: 'CARD_1', accountType: 'Credit Card', accountLabel: 'Card 1', merchantDisplay: 'Store X', isExcluded: false },
    { transactionId: 'T6', dateStr: '2026-11-05', period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: -8000, txnType: 'card_payment', category: 'Credit card payments', categoryKey: 'credit card payments', accountCode: 'BANK_A', accountType: 'Savings Account', accountLabel: 'Bank A', cardName: 'Card 1', merchantDisplay: 'Card 1 Bill', isCardPayment: true, isExcluded: false },
    { transactionId: 'T7', dateStr: '2026-11-05', period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: -5000, txnType: 'expense', category: 'Debt Service', categoryKey: 'debt service', accountCode: 'BANK_A', accountType: 'Savings Account', accountLabel: 'Bank A', merchantDisplay: 'Home Loan EMI', isRecurring: true, isExcluded: false },
    { transactionId: 'T8', dateStr: '2026-11-06', period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: -30000, txnType: 'investment', category: 'Investment & savings', categoryKey: 'investment & savings', accountCode: 'BANK_A', accountType: 'Savings Account', accountLabel: 'Bank A', merchantDisplay: 'Mutual Fund SIP', isInvestment: true, isExcluded: false },
    { transactionId: 'T9', dateStr: '2026-11-07', period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: -15000, txnType: 'transfer', category: 'Transfers', categoryKey: 'transfers', accountCode: 'BANK_A', accountType: 'Savings Account', accountLabel: 'Bank A', merchantDisplay: 'Self Transfer', isInternalTransfer: true, isExcluded: false },
    { transactionId: 'T10', dateStr: '2026-11-08', period: '2026-11', budgetMonth: '2026-11', incomeMonth: '2026-11', signedAmount: -99999, txnType: 'expense', category: 'Shopping', categoryKey: 'shopping', accountCode: 'CARD_1', accountType: 'Credit Card', accountLabel: 'Card 1', merchantDisplay: 'Dup', isExcluded: true }
  ];

  const agg = aggregatePeriodsByMode_(sampleTxns, ['2026-11'], 'budget_month').byPeriod['2026-11'];
  if (agg.eligibleIncome !== 130000) throw new Error('Expected eligibleIncome=130000 (excl Opening Balance), got ' + agg.eligibleIncome);
  if (agg.netConsumption !== 30000) throw new Error('Expected netConsumption=30000 (22k+10k-2k refund), got ' + agg.netConsumption);
  if (agg.debtService !== 5000) throw new Error('Expected debtService=5000, got ' + agg.debtService);
  if (agg.eligibleInvestments !== 30000) throw new Error('Expected eligibleInvestments=30000, got ' + agg.eligibleInvestments);
  if (agg.cardSettlements !== 8000) throw new Error('Expected cardSettlements=8000, got ' + agg.cardSettlements);
  if (agg.internalTransfers !== 15000) throw new Error('Expected internalTransfers=15000, got ' + agg.internalTransfers);
  if (agg.retainedCash !== 95000) throw new Error('Expected retainedCash=95000 (130k-30k-5k), got ' + agg.retainedCash);
  if (agg.operatingSurplus !== 65000) throw new Error('Expected operatingSurplus=65000 (130k-30k-5k-30k), got ' + agg.operatingSurplus);

  const monthTxns = sampleTxns.filter(t => t.budgetMonth === '2026-11' && !t.isExcluded);
  const cats = buildCategoryBreakdown_(monthTxns, {});
  const merch = buildTopMerchants_(monthTxns);
  const sankey = buildSankeyData_(monthTxns, agg, cats, merch, false);
  if (!sankey.reconciled || sankey.totalIn !== 130000 || sankey.totalOut !== 130000) {
    throw new Error('Sankey failed reconciliation: in=' + sankey.totalIn + ', out=' + sankey.totalOut);
  }

  const accs = buildAccountSummaries_(sampleTxns, [], [], []);
  const accIntel = buildAccountIntelligence_(sampleTxns, accs, [], [], [], ['2026-11'], false);
  const card1 = accIntel.creditCards.find(c => c.accountCode === 'CARD_1');
  if (!card1 || card1.actualSpending !== 8000) {
    throw new Error('Card 1 net spending mismatch (expected 8000 after 2k refund), got ' + (card1 ? card1.actualSpending : 'missing'));
  }

  console.log('FINORA testFinancialAccuracyReconciliation PASSED (all 10 invariants reconciled).');
  return { success: true, verifiedMetrics: agg, sankeyIn: sankey.totalIn, sankeyOut: sankey.totalOut };
}

// BEGIN YUTORI ACCESS
// Generated from asish312/YUTORI/universe by scripts/universe.mjs. Do not edit.
// Additional project restriction. This never grants access to a workbook.
function parseWorldEmails_(raw) {
  const text = String(raw === null || raw === undefined ? '' : raw).trim();
  if (!text) return { valid: true, restricted: false, users: [] };
  const entries = text
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  const valid =
    entries.length > 0 &&
    entries.every((email) => /^[^\s@,;*]+@[^\s@,;*]+\.[^\s@,;*]+$/.test(email));
  return {
    valid,
    restricted: true,
    users: valid ? entries.filter((email, i) => entries.indexOf(email) === i) : []
  };
}

function requireWorldAccess_() {
  let raw = '';
  try {
    raw = String(
      PropertiesService.getScriptProperties().getProperty('WORLD_ALLOWED_USERS') || ''
    ).trim();
  } catch (_) {
    throw Error('Access restricted. This account cannot open this world.');
  }
  const policy = parseWorldEmails_(raw);
  if (!policy.restricted) return;
  const active = String(Session.getActiveUser().getEmail() || '')
    .trim()
    .toLowerCase();
  if (!policy.valid || !active || !policy.users.includes(active)) {
    throw Error('Access restricted. This account cannot open this world.');
  }
}

function worldEscapeHtml_(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Unified HTTPS-only redirect URL for unauthorized web-app visitors.
function worldUnauthRedirectUrl_(fallbackUrl) {
  const isHttps = (url) => /^https:\/\/[^\s"'<>`]+$/i.test(url);
  try {
    const raw = String(
      PropertiesService.getScriptProperties().getProperty('UNAUTH_REDIRECT_URL') || ''
    ).trim();
    if (raw && isHttps(raw)) return raw;
  } catch (_) {}
  const fallback = String(fallbackUrl || '').trim();
  return fallback && isHttps(fallback) ? fallback : '';
}

// Shared HtmlService-safe unauthorized redirect (or restricted) card.
// Never pass emails, credentials, or raw exception messages into options.
function worldUnauthorizedPage_(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const appName = String(opts.appName || 'App').trim() || 'App';
  const safeName = worldEscapeHtml_(appName);
  const safeHint = worldEscapeHtml_(opts.hint || 'This account does not have access.');
  const safeCode = worldEscapeHtml_(opts.code || 'AUTH-DENIED');
  const safeReqId = worldEscapeHtml_(opts.reqId || '');
  const accent = /^#[0-9a-f]{6}$/i.test(String(opts.accent || '')) ? opts.accent : '#34F5C5';
  const redirectUrl = opts.redirectUrl
    ? /^https:\/\/[^\s"'<>`]+$/i.test(String(opts.redirectUrl).trim())
      ? String(opts.redirectUrl).trim()
      : ''
    : worldUnauthRedirectUrl_(opts.fallbackUrl);
  const metaRefresh = '';
  const bodyAction = redirectUrl
    ? '<p>Opening the public ' +
      safeName +
      ' demo\u2026 If it does not open automatically, tap below.</p><a class="btn" href="' +
      worldEscapeHtml_(redirectUrl) +
      '" target="_top" rel="noopener noreferrer">' +
      worldEscapeHtml_(opts.buttonLabel || 'Open public ' + appName + ' demo') +
      '</a>'
    : '<p>Sign in with an authorized Google account or contact the owner.</p>';
  const redirectScript = redirectUrl
    ? '<script>(function(){var target=' +
      JSON.stringify(redirectUrl).replace(/</g, '\\u003c') +
      ';try{if(window.top&&window.top!==window){window.top.location.replace(target);}}catch(_){}})();</script>'
    : '';
  const html =
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
    metaRefresh +
    '<title>' +
    safeName +
    (redirectUrl ? ' — Redirecting' : ' — Access restricted') +
    '</title>' +
    '<style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;min-height:100vh;background:radial-gradient(ellipse at top,#10203a,#070B14 70%);color:#F1F5F9;font:15px/1.6 system-ui,-apple-system,sans-serif}body{padding:24px;display:flex;align-items:center;justify-content:center}.card{max-width:420px;width:100%;padding:28px;border:1px solid rgba(255,255,255,.14);border-radius:18px;background:rgba(13,21,38,.92);box-shadow:0 20px 50px rgba(0,0,0,.45)}h1{margin:0 0 8px;font-size:1.35rem;color:' +
    accent +
    '}p{margin:8px 0;color:#CBD5E1}.btn{display:inline-block;margin-top:16px;padding:11px 18px;border-radius:10px;background:' +
    accent +
    ';color:#070B14;font-weight:600;text-decoration:none}.meta{margin-top:14px;font:12px ui-monospace,monospace;color:#94A3B8}</style>' +
    '</head><body><main class="card">' +
    '<h1>' +
    (redirectUrl ? 'Redirecting to ' + safeName : safeName) +
    '</h1>' +
    '<p>' +
    safeHint +
    '</p>' +
    bodyAction +
    '<p class="meta">Ref: ' +
    safeCode +
    (safeReqId ? ' · ' + safeReqId : '') +
    '</p></main>' +
    redirectScript +
    '</body></html>';
  return HtmlService.createHtmlOutput(html)
    .setTitle(safeName + (redirectUrl ? ' — Redirecting' : ' — Access restricted'))
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT)
    .addMetaTag(
      'viewport',
      'width=device-width, initial-scale=1, maximum-scale=5, viewport-fit=cover'
    );
}

// Return only destinations and opted-in dates/redacted pulses, never identities or credentials.
function worldLinks_(hideSky) {
  const properties = PropertiesService.getScriptProperties();
  return encodeURIComponent(
    JSON.stringify({
      sky: hideSky ? {} : worldSync_(),
      yutori: properties.getProperty('YUTORI_URL'),
      family: properties.getProperty('GROWINGTOGETHER_URL'),
      finora: properties.getProperty('FINORA_URL')
    })
  );
}

// Optional library calls are isolated from sign-in and normal business logic.
// The account must be explicitly enabled in this app and the library.
function worldSync_(kind, collect) {
  try {
    if (typeof UniverseSky === 'undefined') return {};
    const address = String(
      PropertiesService.getScriptProperties().getProperty('WORLD_SYNC_EMAIL') || ''
    )
      .trim()
      .toLowerCase();
    if (!address || address !== String(Session.getActiveUser().getEmail()).trim().toLowerCase())
      return {};
    if (!kind) return worldSnapshot_(UniverseSky.snapshot());
    const dates = collect();
    if (Array.isArray(dates)) UniverseSky.publish(kind, dates);
  } catch (_) {
    console.warn('Universe sync unavailable. Check library permissions and settings.');
  }
  return {};
}

// Optional owner-only redacted Life Pulse publisher (status/booleans/counts only).
function worldPulse_(world, collect) {
  try {
    if (typeof UniverseSky === 'undefined' || typeof UniverseSky.publishPulse !== 'function')
      return false;
    const address = String(
      PropertiesService.getScriptProperties().getProperty('WORLD_SYNC_EMAIL') || ''
    )
      .trim()
      .toLowerCase();
    if (!address || address !== String(Session.getActiveUser().getEmail()).trim().toLowerCase())
      return false;
    const payload = collect();
    if (payload && typeof payload === 'object') {
      UniverseSky.publishPulse(world, payload);
      return true;
    }
  } catch (_) {
    console.warn('Universe pulse unavailable. Check library permissions and settings.');
  }
  return false;
}

// Check the library boundary again before any data reaches a template or guide.
// Old or malformed library versions cannot add arbitrary fields to the page.
function worldSnapshot_(raw) {
  const result = {};
  const today = new Date().toISOString().slice(0, 10);
  function validDay(day) {
    if (
      typeof day !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      day.slice(0, 4) !== today.slice(0, 4)
    )
      return false;
    const date = new Date(day + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
  }
  for (const kind of ['habit', 'memory', 'win']) {
    if (Array.isArray(raw?.[kind])) result[kind] = [...new Set(raw[kind].filter(validDay))].sort();
  }
  const pulse = {};
  const count = (n) => Number.isInteger(n) && n >= 0 && n <= 9999;
  const { family, yutori, finora } = raw?.pulse || {};
  if (family?.updatedAt === today && typeof family.careDueSoon === 'boolean')
    pulse.family = { updatedAt: today, careDueSoon: family.careDueSoon };
  if (
    yutori?.updatedAt === today &&
    typeof yutori.habitObservedToday === 'boolean' &&
    count(yutori.openCount)
  )
    pulse.yutori = {
      updatedAt: today,
      habitObservedToday: yutori.habitObservedToday,
      openCount: yutori.openCount
    };
  if (
    finora?.updatedAt === today &&
    ['calm', 'watch', 'review'].includes(finora.status) &&
    count(finora.reviewCount)
  )
    pulse.finora = { updatedAt: today, status: finora.status, reviewCount: finora.reviewCount };
  if (Object.keys(pulse).length) result.pulse = pulse;
  return result;
}
// END YUTORI ACCESS
