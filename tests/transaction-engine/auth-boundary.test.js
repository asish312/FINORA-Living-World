const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const source = fs.readFileSync(path.join(__dirname, '../../src/transaction-engine/TransactionEngine.gs'), 'utf8');

function harness(settings, authFailure = false) {
  const calls = { workbook: 0, lock: 0, diagnostic: 0 };
  const ctx = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => {
        if (authFailure && key === 'WEB_APP_SECRET') throw new Error('synthetic auth service failure');
        return settings[key] || '';
      }
    }) },
    Utilities: { getUuid: () => 'synthetic-request' },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: text => ({ setMimeType: () => text })
    },
    console: { warn() {}, error() {}, log() {} },
    SpreadsheetApp: { openById() { calls.workbook++; throw new Error('unexpected workbook access'); } },
    LockService: { getScriptLock() { calls.lock++; throw new Error('unexpected lock'); } }
  });
  vm.runInContext(source, ctx);
  const realDiagnostic = ctx.pfisLogUnhandledRequestError;
  ctx.pfisLogUnhandledRequestError = (...args) => {
    calls.diagnostic++;
    return realDiagnostic(...args);
  };
  return { ctx, calls };
}

for (const [name, settings, token, authFailure] of [
  ['missing credential', { WEB_APP_SECRET: 'synthetic-secret' }, '', false],
  ['wrong credential', { WEB_APP_SECRET: 'synthetic-secret' }, 'wrong', false],
  ['missing configured secret, fail closed', {}, '', false],
  ['legacy flag cannot bypass authentication', { PFIS_ALLOW_UNAUTHENTICATED: 'TRUE' }, '', false],
  ['array token is rejected', { WEB_APP_SECRET: 'synthetic-secret' }, ['synthetic-secret'], false],
  ['numeric token is rejected', { WEB_APP_SECRET: '123456' }, 123456, false],
  ['boolean token is rejected', { WEB_APP_SECRET: 'true' }, true, false],
  ['auth service unavailable', { WEB_APP_SECRET: 'synthetic-secret' }, 'synthetic-secret', true]
]) {
  test(name + ': no workbook, lock or diagnostic access', () => {
    const { ctx, calls } = harness(settings, authFailure);
    for (const action of ['ingest', 'update', 'gettransaction', 'validateschema']) {
      const result = ctx.pfisRouteRequest({
        action, token, sourceType: 'SMS', originalText: '=SYNTHETIC()', requestId: 'test'
      }, 'POST', { isHttp: true });
      assert.equal(result.success, false);
      assert.equal(result.error, 'UNAUTHORIZED');
      assert.equal(result.errorLoggedToSheet, false);
      assert.equal(result.sourceLogLogged, false);
      assert.equal(result.changeLogLogged, false);
    }
    assert.deepEqual(calls, { workbook: 0, lock: 0, diagnostic: 0 });
  });
}

test('valid credential preserves health contract', () => {
  const { ctx, calls } = harness({ WEB_APP_SECRET: 'synthetic-secret' });
  const result = ctx.pfisRouteRequest({ action: 'health', token: 'synthetic-secret' }, 'GET', { isHttp: true });
  assert.equal(result.success, true);
  assert.equal(result.engineVersion, 'v1.0.0');
  assert.deepEqual(calls, { workbook: 0, lock: 0, diagnostic: 0 });
});

test('unconfigured health/ping remain read-only', () => {
  const { ctx, calls } = harness({ PFIS_ALLOW_UNAUTHENTICATED: 'TRUE' });
  for (const action of ['health', 'ping']) {
    const result = JSON.parse(ctx.doGet({ parameter: { action } }));
    assert.equal(result.success, true);
  }
  assert.deepEqual(calls, { workbook: 0, lock: 0, diagnostic: 0 });
});

test('HTTP entry points reject spoofed email and missing secret even with legacy flag', () => {
  const { ctx, calls } = harness({ PFIS_ALLOW_UNAUTHENTICATED: 'TRUE' });
  const payload = { action: 'ingest', email: 'owner@example.invalid', sourceType: 'SMS',
    originalText: 'synthetic' };
  const result = JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(payload) } }));
  const read = JSON.parse(ctx.doGet({ parameter: { action: 'gettransaction', email: payload.email } }));
  for (const response of [result, read]) {
    assert.equal(response.error, 'UNAUTHORIZED');
    assert.equal(response.nextAction, 'SHOW_ERROR');
    assert.equal(response.errorLoggedToSheet, false);
  }
  assert.deepEqual(calls, { workbook: 0, lock: 0, diagnostic: 0 });
});

test('valid configured token retains GET mutation denial and review flag contract', () => {
  const { ctx, calls } = harness({ WEB_APP_SECRET: 'synthetic-secret' });
  const get = JSON.parse(ctx.doGet({ parameter: { action: 'ingest', token: 'synthetic-secret' } }));
  assert.equal(get.error, 'METHOD_NOT_ALLOWED');
  const read = ctx.pfisRouteRequest({ action: 'gettransaction', token: 'synthetic-secret',
    isReviewNeeded: true }, 'POST', { isHttp: true });
  assert.equal(read.error, 'REVIEW_FLAG_NOT_ALLOWED_FOR_ACTION');
  assert.deepEqual(calls, { workbook: 0, lock: 0, diagnostic: 0 });
});

test('internal editor/preflight route can still run without configured secret', () => {
  const { ctx, calls } = harness({});
  const result = ctx.pfisRouteRequest({ action: 'gettransaction', isReviewNeeded: true }, 'POST');
  assert.equal(result.error, 'REVIEW_FLAG_NOT_ALLOWED_FOR_ACTION');
  assert.deepEqual(calls, { workbook: 0, lock: 0, diagnostic: 0 });
});

test('configured health/ping still require the matching token', () => {
  const { ctx, calls } = harness({ WEB_APP_SECRET: 'synthetic-secret' });
  const result = JSON.parse(ctx.doGet({ parameter: { action: 'health' } }));
  assert.equal(result.error, 'UNAUTHORIZED');
  assert.deepEqual(calls, { workbook: 0, lock: 0, diagnostic: 0 });
});

test('authorized runtime error still uses diagnostic path', () => {
  const { ctx, calls } = harness({ WEB_APP_SECRET: 'synthetic-secret' });
  const result = ctx.pfisRouteRequest({ action: 'ingest', token: 'synthetic-secret' }, 'POST', { isHttp: true });
  assert.equal(result.error, 'SERVER_ERROR');
  assert.equal(calls.lock, 1);
  assert.equal(calls.diagnostic, 1);
});

test('authenticated ingest and update reach unchanged handlers and release write lock', () => {
  const { ctx, calls } = harness({ WEB_APP_SECRET: 'synthetic-secret' });
  let releases = 0;
  ctx.LockService.getScriptLock = () => ({
    tryLock: () => true, releaseLock: () => { releases++; }
  });
  ctx.pfisAssertSchema = () => true;
  ctx.pfisIngestSource = (params, id) => ({ success: true, status: 'ACCEPTED',
    requestId: id, nextAction: 'SHOW_RECEIPT', transactionId: 'synthetic-001' });
  ctx.pfisApplyClientReviewIntent = result => result;
  ctx.pfisUpdateTransaction = (params, id) => ({ success: true, status: 'UPDATED',
    requestId: id, nextAction: 'SHOW_RECEIPT', transactionId: params.transactionId });
  for (const [action, status] of [['ingest', 'ACCEPTED'], ['update', 'UPDATED']]) {
    const result = JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({
      action, token: 'synthetic-secret', transactionId: 'synthetic-001', requestId: 'mock-1'
    }) } }));
    assert.equal(result.success, true);
    assert.equal(result.status, status);
    assert.equal(result.requestId, 'mock-1');
    assert.equal(result.transactionId, 'synthetic-001');
    assert.equal(result.nextAction, 'SHOW_RECEIPT');
  }
  assert.equal(releases, 2);
  assert.deepEqual(calls, { workbook: 0, lock: 0, diagnostic: 0 });
});
