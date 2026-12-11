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

test('explicit legacy compatibility remains unchanged pending migration', () => {
  const { ctx } = harness({ PFIS_ALLOW_UNAUTHENTICATED: 'TRUE' });
  const result = ctx.pfisRouteRequest({ action: 'health' }, 'GET', { isHttp: true });
  assert.equal(result.success, true);
  const read = ctx.pfisRouteRequest({ action: 'gettransaction', isReviewNeeded: true }, 'POST', { isHttp: true });
  assert.equal(read.error, 'REVIEW_FLAG_NOT_ALLOWED_FOR_ACTION');
});

test('authorized runtime error still uses diagnostic path', () => {
  const { ctx, calls } = harness({ WEB_APP_SECRET: 'synthetic-secret' });
  const result = ctx.pfisRouteRequest({ action: 'ingest', token: 'synthetic-secret' }, 'POST', { isHttp: true });
  assert.equal(result.error, 'SERVER_ERROR');
  assert.equal(calls.lock, 1);
  assert.equal(calls.diagnostic, 1);
});
