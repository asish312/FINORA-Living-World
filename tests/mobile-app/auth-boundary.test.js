const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..', '..');
const codeSrc = fs.readFileSync(path.join(ROOT, 'src/mobile-app/code.gs'), 'utf8');
const mdsSrc = fs.readFileSync(path.join(ROOT, 'src/mobile-app/MobileDataService.gs'), 'utf8');

function createHarness(opts = {}) {
  const props = Object.assign({}, opts.props || {});
  const session = Object.assign({ effective: 'owner@example.com', active: 'owner@example.com' }, opts.session || {});
  const logs = [];
  const cache = new Map();
  const sheetState = {
    name: 'FINORA_ACCESS_LOG',
    rows: opts.existingRows ? opts.existingRows.map(r => r.slice()) : []
  };
  let lockCalls = 0;
  let flushCalls = 0;
  let templateRendered = false;

  const mockSheet = {
    getLastRow: () => sheetState.rows.length,
    getRange: (row, col, numRows, numCols) => ({
      getValues: () => [sheetState.rows[row - 1].slice(col - 1, col - 1 + numCols)]
    }),
    appendRow: row => {
      sheetState.rows.push(row.slice());
    },
    deleteRows: (startRow, count) => {
      sheetState.rows.splice(startRow - 1, count);
    }
  };

  const ctx = vm.createContext({
    console: {
      log: msg => logs.push({ level: 'LOG', msg }),
      warn: msg => logs.push({ level: 'WARN', msg }),
      error: msg => logs.push({ level: 'ERROR', msg })
    },
    Date,
    JSON,
    Math,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    Utilities: {
      getUuid: () => '12345678-abcd-ef01-2345-678901234567',
      formatDate: () => '2026-12-24T20:45:00+05:30'
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: key => {
          if (opts.throwProps) throw new Error('props unavailable');
          return Object.prototype.hasOwnProperty.call(props, key) ? props[key] : null;
        }
      })
    },
    Session: {
      getEffectiveUser: () => ({ getEmail: () => session.effective }),
      getActiveUser: () => ({ getEmail: () => session.active })
    },
    CacheService: {
      getUserCache: () => ({
        get: key => (cache.has(key) ? cache.get(key) : null),
        put: (key, val) => { cache.set(key, val); }
      })
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => {
          lockCalls++;
          return opts.lockAcquired !== false;
        },
        hasLock: () => opts.lockAcquired !== false,
        releaseLock: () => {}
      })
    },
    SpreadsheetApp: {
      flush: () => { flushCalls++; },
      openById: () => ({
        getSheetByName: name => (name === sheetState.name && sheetState.rows.length ? mockSheet : null),
        insertSheet: name => {
          sheetState.name = name;
          return mockSheet;
        }
      })
    },
    HtmlService: {
      XFrameOptionsMode: { DEFAULT: 'DEFAULT' },
      createHtmlOutput: html => ({
        html,
        title: '',
        setTitle(t) { this.title = t; return this; },
        setXFrameOptionsMode() { return this; },
        addMetaTag() { return this; }
      }),
      createTemplateFromFile: () => {
        if (opts.throwTemplate) throw new Error('Template missing');
        return {
          evaluate() {
            templateRendered = true;
            return ctx.HtmlService.createHtmlOutput('<html>ok</html>');
          }
        };
      }
    }
  });

  vm.runInContext(mdsSrc, ctx, { filename: 'MobileDataService.gs' });
  vm.runInContext(codeSrc, ctx, { filename: 'code.gs' });
  if (props.SPREADSHEET_ID === undefined && props.FINORA_SPREADSHEET_ID === undefined) {
    props.FINORA_SPREADSHEET_ID = 'synthetic-sheet-id';
  }
  return {
    ctx,
    props,
    session,
    logs,
    cache,
    sheetState,
    stats: () => ({ lockCalls, flushCalls, templateRendered })
  };
}

test('invalid FINORA_ALLOWED_EMAILS fails closed with FN-AUTH-01 and redirects', () => {
  for (const bad of ['not-an-email', '*@example.com', 'valid@example.com, bad', ',,,']) {
    const h = createHarness({ props: { FINORA_ALLOWED_EMAILS: bad } });
    assert.throws(() => h.ctx.assertOwnerAccess_(), err => err.authCode === 'FN-AUTH-01' && /Unauthorized/.test(err.message));
    const res = h.ctx.doGet({ parameter: {} });
    assert.equal(res.title, 'FINORA — Redirecting');
    assert.match(res.html, /https:\/\/finora\.hello-ishavipanda\.workers\.dev\//);
    assert.match(res.html, /FN-AUTH-01/);
    assert.equal(h.stats().templateRendered, false);
  }
});

test('unreadable Script Properties fail closed with FN-AUTH-01', () => {
  const h = createHarness({ throwProps: true });
  assert.throws(() => h.ctx.assertOwnerAccess_(), err => err.authCode === 'FN-AUTH-01');
});

test('empty active user fails closed with FN-AUTH-02 even with FINORA_ALLOW_EMPTY_ACTIVE_USER=TRUE', () => {
  const h = createHarness({
    props: { FINORA_ALLOW_EMPTY_ACTIVE_USER: 'TRUE' },
    session: { effective: 'owner@example.com', active: '' }
  });
  assert.throws(() => h.ctx.assertOwnerAccess_(), err => err.authCode === 'FN-AUTH-02');
  const res = h.ctx.doGet({ parameter: {} });
  assert.equal(res.title, 'FINORA — Redirecting');
  assert.match(res.html, /FN-AUTH-02/);
  assert.match(res.html, /window\.top\.location\.replace/);
  assert.match(res.html, /target="_top"/);
});

test('unlisted user with FINORA_ALLOWED_EMAILS fails with FN-AUTH-03 and does not leak email in logs or HTML', () => {
  const h = createHarness({
    props: { FINORA_ALLOWED_EMAILS: 'partner@example.com, FAMILY@example.com ' },
    session: { effective: 'owner@example.com', active: 'intruder.secret@other.example' }
  });
  assert.throws(() => h.ctx.assertOwnerAccess_(), err => err.authCode === 'FN-AUTH-03' && /FINORA_ALLOWED_EMAILS/.test(err.message));
  const res = h.ctx.doGet({ parameter: {} });
  assert.equal(res.title, 'FINORA — Redirecting');
  assert.match(res.html, /https:\/\/finora\.hello-ishavipanda\.workers\.dev\//);
  assert.match(res.html, /FN-AUTH-03/);
  assert.doesNotMatch(res.html, /intruder\.secret/);
  assert.ok(h.logs.every(l => !l.msg.includes('intruder.secret')));
  assert.equal(h.stats().templateRendered, false);
});

test('owner-only mode rejects non-owner with FN-AUTH-04 and redirects', () => {
  const h = createHarness({
    session: { effective: 'owner@example.com', active: 'stranger@example.com' }
  });
  assert.throws(() => h.ctx.assertOwnerAccess_(), err => err.authCode === 'FN-AUTH-04');
  const res = h.ctx.doGet({ parameter: {} });
  assert.equal(res.title, 'FINORA — Redirecting');
  assert.match(res.html, /FN-AUTH-04/);
});

test('WORLD_ALLOWED_USERS denial redirects with FN-AUTH-05', () => {
  const h = createHarness({
    props: { WORLD_ALLOWED_USERS: 'owner@example.com' },
    session: { effective: 'owner@example.com', active: 'other@example.com' }
  });
  assert.throws(() => h.ctx.assertOwnerAccess_(), /Access restricted/);
  const res = h.ctx.doGet({ parameter: {} });
  assert.equal(res.title, 'FINORA — Redirecting');
  assert.match(res.html, /FN-AUTH-05/);
});

test('UNAUTH_REDIRECT_URL takes precedence over legacy FINORA_UNAUTH_REDIRECT_URL and validates https', () => {
  const unified = createHarness({
    props: {
      UNAUTH_REDIRECT_URL: 'https://unified.example/go',
      FINORA_UNAUTH_REDIRECT_URL: 'https://legacy.example/go'
    },
    session: { effective: 'owner@example.com', active: 'stranger@example.com' }
  });
  assert.match(unified.ctx.doGet({ parameter: {} }).html, /https:\/\/unified\.example\/go/);

  const custom = createHarness({
    props: { FINORA_UNAUTH_REDIRECT_URL: 'https://example.com/welcome' },
    session: { effective: 'owner@example.com', active: 'stranger@example.com' }
  });
  assert.match(custom.ctx.doGet({ parameter: {} }).html, /https:\/\/example\.com\/welcome/);

  for (const unsafe of ['javascript:alert(1)', 'http://insecure.example/', 'https://bad"url<x>']) {
    const h = createHarness({
      props: { FINORA_UNAUTH_REDIRECT_URL: unsafe },
      session: { effective: 'owner@example.com', active: 'stranger@example.com' }
    });
    const html = h.ctx.doGet({ parameter: {} }).html;
    assert.match(html, /https:\/\/finora\.hello-ishavipanda\.workers\.dev\//);
    assert.doesNotMatch(html, /javascript:/i);
  }
});

test('non-auth render error shows Load Error page instead of redirecting', () => {
  const h = createHarness({ throwTemplate: true });
  const res = h.ctx.doGet({ parameter: {} });
  assert.equal(res.title, 'FINORA — Error');
  assert.match(res.html, /FINORA — Load Error/);
  assert.doesNotMatch(res.html, /window\.top\.location\.replace/);
});

test('authorized owner and allowlisted users render app and log only when FINORA_ACCESS_LOG=TRUE', () => {
  const noLog = createHarness({
    props: { FINORA_ALLOWED_EMAILS: 'partner@example.com' },
    session: { effective: 'owner@example.com', active: 'partner@example.com' }
  });
  const okRes = noLog.ctx.doGet({ parameter: {} });
  assert.equal(noLog.stats().templateRendered, true);
  assert.equal(noLog.sheetState.rows.length, 0);
  assert.equal(noLog.stats().lockCalls, 0);
  assert.equal(okRes.html, '<html>ok</html>');

  const withLog = createHarness({
    props: { FINORA_ACCESS_LOG: 'TRUE', FINORA_ALLOWED_EMAILS: 'partner@example.com' },
    session: { effective: 'owner@example.com', active: 'partner@example.com' }
  });
  withLog.ctx.doGet({ parameter: {} });
  assert.equal(withLog.stats().templateRendered, true);
  assert.equal(withLog.sheetState.rows.length, 2);
  assert.deepEqual(Array.from(withLog.sheetState.rows[0]), ['Opened at', 'Google account', 'Access', 'Event']);
  assert.equal(withLog.sheetState.rows[1][1], 'partner@example.com');
  assert.equal(withLog.sheetState.rows[1][2], 'allowed');
  assert.equal(withLog.sheetState.rows[1][3], 'App opened');
  assert.equal(withLog.stats().flushCalls, 1);
});

test('access log sanitizes formula prefixes, skips mismatched headers, and caps rows at 2000', () => {
  const h = createHarness({
    props: { FINORA_ACCESS_LOG: 'TRUE' },
    existingRows: [
      ['Opened at', 'Google account', 'Access', 'Event'],
      ...Array.from({ length: 2000 }, (_, i) => [new Date(i), 'old@example.com', 'owner', 'App opened'])
    ]
  });
  assert.equal(h.ctx.logAuthorizedAccess_({ email: '=BAD()', role: '+admin' }), true);
  assert.equal(h.sheetState.rows.length, 2001);
  assert.equal(h.sheetState.rows[2000][1], "'=BAD()");
  assert.equal(h.sheetState.rows[2000][2], "'+admin");

  const mismatch = createHarness({
    props: { FINORA_ACCESS_LOG: 'TRUE' },
    existingRows: [['Wrong', 'Header', 'Cols', 'Here']]
  });
  assert.equal(mismatch.ctx.logAuthorizedAccess_({ email: 'owner@example.com', role: 'owner' }), false);
  assert.equal(mismatch.sheetState.rows.length, 1);
});

test('appsscript.json pins USER_DEPLOYING and MYSELF', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/mobile-app/appsscript.json'), 'utf8'));
  assert.equal(manifest.webapp.executeAs, 'USER_DEPLOYING');
  assert.equal(manifest.webapp.access, 'MYSELF');
});

test('FINORA rename preserves prior allowlists, privacy flags and a single context tab',()=>{
  const h=createHarness();
  const old=vm.runInContext('FINORA_LEGACY_PROPERTY_PREFIX',h.ctx);
  assert.notEqual(old,'FINORA_');
  h.props[old+'ALLOWED_EMAILS']='bad-address';
  assert.throws(()=>h.ctx.assertOwnerAccess_(),err=>err.authCode==='FN-AUTH-01');
  h.props[old+'HIDE_INCOME']='TRUE';
  h.props[old+'AI_ENABLED']='FALSE';
  assert.equal(h.ctx.getMobilePrivacySettings_().hideIncome,true);
  assert.equal(h.ctx.getMobilePrivacySettings_().aiEnabled,false);
  h.props.FINORA_HIDE_INCOME='FALSE';
  assert.equal(h.ctx.getMobilePrivacySettings_().hideIncome,false);
  const sheets={[old+'Context']:{label:'existing'}};
  const book={getSheetByName:n=>sheets[n]||null};
  assert.equal(h.ctx.finoraContextSheet_(book).label,'existing');
  sheets.FINORA_Context={label:'current'};
  assert.equal(h.ctx.finoraContextSheet_(book).label,'current');
});
