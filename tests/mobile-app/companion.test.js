/**
 * Automated verification suite for FINORA Living Companion (Phases 0-5).
 * Syntax-checks Apps Script + HTML scripts and executes unit/behavior tests
 * against the real backend and frontend companion implementations.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function extractMainScript(html) {
  const matches = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)];
  let best = '';
  for (const m of matches) {
    const body = m[1] || '';
    if (body.length > best.length) best = body;
  }
  return best;
}

function testSyntax() {
  const gsFiles = [
    'src/mobile-app/code.gs',
    'src/mobile-app/MobileDataService.gs',
    'src/mobile-app/AIAdvisor.gs',
    'src/transaction-engine/TransactionEngine.gs',
    'tests/mobile-app/VerificationSuite.gs',
    'tests/transaction-engine/PreflightTests.gs'
  ];
  for (const f of gsFiles) {
    new vm.Script(read(f), { filename: f });
  }

  const indexHtml = read('src/mobile-app/Index.html');
  // Simulate Apps Script HtmlService template scriptlet parsing (all <? ... ?> blocks must be closed and valid JS)
  const scriptletRe = /<\?(!?=)?([\s\S]*?)\?>/g;
  const matchedTags = [...indexHtml.matchAll(scriptletRe)];
  assert.strictEqual(matchedTags.length, 2, 'Expected exactly 2 Apps Script template scriptlets in Index.html');
  for (const m of matchedTags) {
    new vm.Script('(' + m[2].trim() + ')', { filename: 'Index.html#scriptlet' });
  }
  const strippedOfScriptlets = indexHtml.replace(scriptletRe, '');
  assert.ok(!strippedOfScriptlets.includes('<?') && !strippedOfScriptlets.includes('?>'), 'Unclosed or stray <? / ?> template token found in Index.html');

  const mainScript = extractMainScript(indexHtml).replace(/'<\?= sessionTicket \?>'/g, "'test-ticket'");
  new vm.Script(mainScript, { filename: 'src/mobile-app/Index.html' });
  console.log('[PASS] Syntax & Apps Script template validation across all .gs and .html scripts');
}

function testBackendParsers() {
  const aiAdvisorCode = read('src/mobile-app/AIAdvisor.gs');
  const mdsCode = read('src/mobile-app/MobileDataService.gs');

  const propStore = {};
  const cacheStore = {};
  const sandbox = {
    console,
    JSON,
    Math,
    Date,
    Object,
    Array,
    String,
    Number,
    Boolean,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (Object.prototype.hasOwnProperty.call(propStore, k) ? propStore[k] : null)
      })
    },
    CacheService: {
      getUserCache: () => ({
        get: k => cacheStore[k] || null,
        put: (k, v) => { cacheStore[k] = v; }
      })
    },
    Utilities: {
      formatDate: () => '2026-12-09T02:00:00+05:30',
      getUuid: () => '12345678-1234-1234-1234-123456789012',
      computeDigest: () => [1, 2, 3, 4, 5, 6],
      DigestAlgorithm: { MD5: 'MD5' }
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(mdsCode + '\n' + aiAdvisorCode, sandbox);

  // 1. Default config & clamping
  const cfgDefault = sandbox.parseCompanionConfigFromContext_([]);
  assert.strictEqual(cfgDefault.enabled, true);
  assert.strictEqual(cfgDefault.character, 'mindful_panda');
  assert.strictEqual(cfgDefault.idleCompanionEnabled, false);
  assert.strictEqual(cfgDefault.idleDelaySeconds, 45);
  assert.strictEqual(cfgDefault.promptCooldownMinutes, 15);

  const cfgClamped = sandbox.parseCompanionConfigFromContext_([
    {
      key: 'FINORA Companion Config',
      value: JSON.stringify({
        idleDelaySeconds: 2,
        promptCooldownMinutes: 999,
        animationIntensity: 'invalid',
        reducedMotion: 'always',
        greetings: ['Hi there']
      })
    }
  ]);
  assert.strictEqual(cfgClamped.idleDelaySeconds, 15);
  assert.strictEqual(cfgClamped.promptCooldownMinutes, 120);
  assert.strictEqual(cfgClamped.animationIntensity, 'balanced');
  assert.strictEqual(cfgClamped.reducedMotion, 'always');
  assert.deepStrictEqual(cfgClamped.greetings, ['Hi there']);

  // 2. Server lock-off via Script Property
  propStore.PFIS_COMPANION_ENABLED = 'FALSE';
  const cfgLocked = sandbox.parseCompanionConfigFromContext_([]);
  assert.strictEqual(cfgLocked.enabled, false);
  assert.strictEqual(cfgLocked.serverLockedOff, true);
  const bootLocked = sandbox.getCompanionBootSettingsSafe_();
  assert.strictEqual(bootLocked.enabled, false);
  assert.strictEqual(bootLocked.serverLockedOff, true);
  delete propStore.PFIS_COMPANION_ENABLED;

  // 3. Cache boot settings & preferences
  sandbox.cacheCompanionBootConfig_({ enabled: true, animationIntensity: 'subtle', greetings: ['Cached hi'] });
  const bootCached = sandbox.getCompanionBootSettingsSafe_();
  assert.strictEqual(bootCached.animationIntensity, 'subtle');
  assert.deepStrictEqual(bootCached.greetings, ['Cached hi']);

  const prefs = sandbox.parseCompanionPreferencesFromContext_([
    {
      key: 'FINORA Companion Preferences',
      value: JSON.stringify({
        tone: 'concise_direct',
        preferredPromptTypes: ['discover', 'bad_type'],
        learningInterests: ['investing', 'bad_interest'],
        consentGrantedAt: '2026-12-09T01:00:00Z',
        notes: [{ id: 'n1', text: 'Explain with bullet points', savedAt: '2026-12-09' }]
      })
    }
  ]);
  assert.strictEqual(prefs.tone, 'concise_direct');
  assert.deepStrictEqual(prefs.preferredPromptTypes, ['discover']);
  assert.deepStrictEqual(prefs.learningInterests, ['investing']);
  assert.strictEqual(prefs.notes.length, 1);

  const promptBlock = sandbox.formatCompanionPrefsForPrompt_([
    { key: 'FINORA Companion Preferences', value: JSON.stringify(prefs) }
  ]);
  assert.ok(promptBlock.includes('concise_direct'));
  assert.ok(promptBlock.includes('Explain with bullet points'));

  // 4. Owner access fail-closed & allowlist tests
  const sessionState = { effective: 'owner@example.com', active: '' };
  sandbox.Session = {
    getEffectiveUser: () => ({ getEmail: () => sessionState.effective }),
    getActiveUser: () => ({ getEmail: () => sessionState.active })
  };
  assert.throws(() => sandbox.assertOwnerAccess_(), /Unauthorized/, 'Empty active user must fail closed');
  sessionState.active = 'stranger@example.com';
  assert.throws(() => sandbox.assertOwnerAccess_(), /Unauthorized/, 'Mismatched user must be rejected');
  propStore.PFIS_ALLOWED_EMAILS = 'partner@example.com';
  assert.throws(() => sandbox.assertOwnerAccess_(), /PFIS_ALLOWED_EMAILS/, 'Unlisted user must be rejected');
  sessionState.active = 'partner@example.com';
  assert.doesNotThrow(() => sandbox.assertOwnerAccess_(), 'Allowlisted email should be permitted');
  delete propStore.PFIS_ALLOWED_EMAILS;
  sessionState.active = 'owner@example.com';
  assert.doesNotThrow(() => sandbox.assertOwnerAccess_(), 'Owner email should be permitted');

  // 5. Accounting classification, wealth precompute, integrity waterfall & type-flag updates
  const sanitizedConsumption = sandbox.sanitizeTransactionFull_({
    transactionId: 'T-1', dateStr: '2026-12-01', timeStr: '10:00:00', period: '2026-12',
    signedAmount: -22000, currency: 'INR', txnType: 'transfer', category: 'Housing & utilities',
    categoryKey: 'housing & utilities', isInternalTransfer: false, isInvestment: false,
    isCardPayment: false, isExcluded: false, merchantDisplay: 'Apt Rent', purpose: 'Monthly rent'
  });
  assert.strictEqual(sanitizedConsumption.accountingClass, 'consumption', 'P2A rent transfer should classify as consumption');

  const sanitizedDebt = sandbox.sanitizeTransactionFull_({
    transactionId: 'T-2', dateStr: '2026-12-05', timeStr: '09:00:00', period: '2026-12',
    signedAmount: -15000, currency: 'INR', txnType: 'expense', category: 'Debt Service',
    categoryKey: 'debt service', isInternalTransfer: false, isInvestment: false,
    isCardPayment: false, isExcluded: false, merchantDisplay: 'Home Loan EMI', purpose: ''
  });
  assert.strictEqual(sanitizedDebt.accountingClass, 'debt_service', 'Debt Service expense should classify as debt_service');

  const wealthBase = sandbox.precomputeWealthBase_(
    [{ group: 'Bank Account', balanceVerification: 'Verified', signedPosition: 100000 }],
    [{ verificationStatus: 'CONFIRMED', estimatedMonthly: 25000 }],
    [
      { period: '2026-11', signedAmount: -20000, txnType: 'investment', isInvestment: true, isExcluded: false },
      { period: '2026-11', signedAmount: -30000, txnType: 'expense', categoryKey: 'food & dining', isExcluded: false }
    ]
  );
  const wealthFinal = sandbox.finalizeWealthIntelligence_(
    wealthBase,
    { eligibleIncome: 100000, netConsumption: 30000, debtService: 10000, eligibleInvestments: 20000 },
    false
  );
  assert.strictEqual(wealthFinal.trackedNetWorth, 120000);
  assert.strictEqual(wealthFinal.savingsRatePct, 60);

  const baseIntegrity = sandbox.buildDataIntegritySummary_([], [], { groups: {} }, null, [], []);
  const gapIntegrity = sandbox.applyWaterfallToIntegrity_(baseIntegrity, { liveConfigBalance: 10500, expectedClosing: 10000 });
  assert.strictEqual(gapIntegrity.isReconciled, false);
  assert.strictEqual(gapIntegrity.urgentActionableCount, 1);

  const mockHeaders = ['Transaction ID', 'DateTime', 'Amount', 'Bank', 'Account Type', 'Merchant', 'Category', 'User Notes', 'Type', 'Instrument', 'Account', 'Card Name', 'Is Recurring', 'Is Internal Transfer'];
  const mockIdx = sandbox.buildHeaderIndex_(mockHeaders);
  const mockRow = ['T-9', '2026-12-01', -500, 'Bank', 'Savings', 'Card Bill', 'Credit card payments', '', 'card_payment', 'UPI', 'BANK_A', '', false, true];
  const flagChanges = [];
  const setCell = (col, val) => { mockRow[col] = val; };
  sandbox.applyTypeFlagsToRowArray_(mockRow, mockIdx, 'income', mockHeaders.length, setCell, flagChanges, false);
  assert.strictEqual(mockRow[13], false, 'Switching from card_payment to income must clear isInternalTransfer');
  assert.strictEqual(mockRow[2], 500, 'Switching from expense/card_payment to income must flip amount sign');
  assert.ok(flagChanges.some(c => c.field === 'amount'), 'Sign flip must be recorded in changedFields');

  // 6. TransactionEngine HTTP authorization fail-closed tests
  const teCode = read('src/transaction-engine/TransactionEngine.gs');
  const teProps = {};
  const teSandbox = {
    console, JSON, Math, Date, Object, Array, String, Number, Boolean, Error, RegExp,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (Object.prototype.hasOwnProperty.call(teProps, k) ? teProps[k] : null)
      })
    },
    Utilities: { getUuid: () => '12345678-1234-1234-1234-123456789012' }
  };
  vm.createContext(teSandbox);
  vm.runInContext(teCode, teSandbox);
  assert.throws(
    () => teSandbox.pfisAuthorize({}, 'ingest', { isHttp: true }),
    /WEB_APP_SECRET/,
    'HTTP request must fail closed when WEB_APP_SECRET is unset'
  );
  assert.doesNotThrow(
    () => teSandbox.pfisAuthorize({}, 'health', { isHttp: true }),
    'Health endpoint should remain accessible without secret when unset'
  );
  teProps.WEB_APP_SECRET = 'super-secret-123';
  assert.throws(() => teSandbox.pfisAuthorize({ token: 'wrong' }, 'ingest', { isHttp: true }), /Unauthorized/);
  assert.doesNotThrow(() => teSandbox.pfisAuthorize({ token: 'super-secret-123' }, 'ingest', { isHttp: true }));

  console.log('[PASS] Backend companion config, auth, accounting & TransactionEngine tests');
}

function makeMockElement(id) {
  const attrs = {};
  const classes = new Set();
  const listeners = {};
  const el = {
    id,
    innerHTML: '',
    textContent: '',
    value: '',
    checked: false,
    hidden: false,
    style: {},
    clientWidth: 420,
    classList: {
      add: (...c) => c.forEach(x => classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      toggle: (c, force) => {
        if (force === undefined) classes.has(c) ? classes.delete(c) : classes.add(c);
        else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains: c => classes.has(c)
    },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    removeAttribute: k => { delete attrs[k]; },
    getAttribute: k => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
    addEventListener: (ev, fn) => { listeners[ev] = listeners[ev] || []; listeners[ev].push(fn); },
    removeEventListener: () => {},
    querySelector: sel => (sel === '.panda-svg' && el.innerHTML.includes('panda-svg') ? makeMockElement('svg') : null),
    contains: () => false,
    appendChild: () => {},
    remove: () => {},
    scrollIntoView: () => {},
    _listeners: listeners
  };
  return el;
}

function testFrontendCompanion() {
  const indexHtml = read('src/mobile-app/Index.html');
  const script = extractMainScript(indexHtml);
  const startMarker = '// FINORA LIVING COMPANION ENGINE (Phases 0 - 5)';
  const idx = script.indexOf(startMarker);
  assert.ok(idx !== -1, 'Companion module marker missing in Index.html');
  const companionSlice = script.slice(idx);

  const elements = {
    finoraCompanionBootJson: makeMockElement('finoraCompanionBootJson'),
    finoraCompanionWrap: makeMockElement('finoraCompanionWrap'),
    companionBubble: makeMockElement('companionBubble'),
    companionPopover: makeMockElement('companionPopover'),
    btnCopilot: makeMockElement('btnCopilot'),
    companionOrbNest: makeMockElement('companionOrbNest'),
    companionWalleMount: makeMockElement('companionWalleMount'),
    companionEveMount: makeMockElement('companionEveMount'),
    finoraFloatingLabel: makeMockElement('finoraFloatingLabel'),
    sheetBackdrop: makeMockElement('sheetBackdrop'),
    fsChartModal: makeMockElement('fsChartModal'),
    cmdPaletteBackdrop: makeMockElement('cmdPaletteBackdrop'),
    companionBootStage: makeMockElement('companionBootStage'),
    companionBootTrack: makeMockElement('companionBootTrack'),
    companionBootActor: makeMockElement('companionBootActor'),
    companionBootPanda: makeMockElement('companionBootPanda'),
    companionBootCaption: makeMockElement('companionBootCaption'),
    companionBootCapsule: makeMockElement('companionBootCapsule')
  };
  const docAttrs = {};
  const storage = {};
  const toasts = [];
  const intervals = [];

  const docListeners = {};
  const sandbox = {
    console,
    Math,
    Date,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    setTimeout,
    clearTimeout,
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: () => {},
    localStorage: {
      getItem: k => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); },
      removeItem: k => { delete storage[k]; }
    },
    document: {
      visibilityState: 'visible',
      activeElement: { tagName: 'BODY', isContentEditable: false },
      documentElement: {
        setAttribute: (k, v) => { docAttrs[k] = String(v); },
        removeAttribute: k => { delete docAttrs[k]; },
        getAttribute: k => docAttrs[k] || null
      },
      getElementById: id => elements[id] || null,
      querySelector: sel => (sel === '.desktop-sidebar' ? { getBoundingClientRect: () => ({ width: 236, right: 236 }) } : null),
      querySelectorAll: () => [elements.companionOrbNest],
      addEventListener: (ev, fn) => { docListeners[ev] = docListeners[ev] || []; docListeners[ev].push(fn); },
      removeEventListener: () => {}
    },
    window: { google: null },
    COMPANION_BOOT_INJECTED: { enabled: true, loadingSequence: true, animationIntensity: 'balanced' },
    state: {
      tab: 'home',
      period: '2026-12',
      viewMode: 'budget_month',
      masked: true,
      liveMotion: true,
      bulkMode: false,
      askThread: [],
      askPromptsHidden: false,
      activeChartContext: null,
      bootstrap: {
        period: '2026-12',
        privacy: { hideIncome: false, aiEnabled: true },
        transactions: [{ id: 'TXN-SECRET-1', amount: 98765, merchant: 'SecretMerchant' }],
        forecast: { lowest30dBalance: 42000, shortfallRisk: false },
        dataIntegrity: { actionableLooseEndsCount: 0 },
        review: { countsByType: {} }
      }
    },
    prefersReducedMotion: () => false,
    isLiveMotionEnabled: () => true,
    isAiEnabled: () => true,
    getActiveAnalytics: () => ({
      kpis: { eligibleIncome: 150000, netConsumption: 32000, eligibleInvestments: 25000 },
      wealth: { emergencyReserveMonthsCommitted: 4.2, liquidAssets: 250000 },
      categories: [{ category: 'Food & dining', netConsumption: 12000 }]
    }),
    getAllActionableReviewTxns: () => [],
    getMerchantIntelligenceCache: () => ({ rotCandidates: [] }),
    formatPeriodLongLabel: () => 'Dec 2026',
    esc: s => String(s || ''),
    escAttr: s => String(s || ''),
    maskText: s => (sandbox.state.masked ? String(s || '').replace(/₹[\d,]+/g, '••••') : String(s || '')),
    fmtAmt: v => (sandbox.state.masked ? '••••' : ('₹' + v)),
    showToast: (lvl, title, msg) => toasts.push({ lvl, title, msg }),
    openSheet: () => {},
    closeSheet: () => {},
    switchTab: () => {},
    navigateFromGuide: () => {},
    filterLedgerByCat: () => {},
    openAskPfisSheet: () => {},
    askPfisQuick: () => {},
    openChartGuideSheet: () => {},
    openPhilosophyPrioritiesSheet: () => {},
    renderAskThread: () => {},
    getChartGuideSpec: k => ({ title: k, why: 'Test chart explanation.' })
  };
  sandbox.window.document = sandbox.document;
  sandbox.window.localStorage = sandbox.localStorage;

  vm.createContext(sandbox);
  vm.runInContext(companionSlice, sandbox);

  const ctrl = sandbox.window.FINORA_COMPANION_CTRL;
  assert.ok(ctrl, 'FINORA_COMPANION_CTRL should be defined');
  ctrl.init();
  assert.strictEqual(ctrl.isActive(), true);
  assert.strictEqual(docAttrs['data-companion-active'], 'true');

  // Phase 0: 10-Animation Soft-3D SVG rig + sleeping garden + sidebar safe-bounds clamping
  const svg = ctrl._test.buildPandaSvg('test');
  ['pSkin_test', 'pBelly_test', 'pPatch_test', 'pNose_test', 'pBlush_test', 'panda-leg-l', 'panda-leg-r', 'panda-head-grp', 'panda-arm-l', 'panda-arm-r', 'panda-eyes-happy', 'panda-mouth-yawn', 'panda-prop-sleep-garden', 'panda-prop-dup', 'panda-prop-think', 'panda-prop-capsule', 'panda-prop-mag', 'panda-prop-leaf', 'panda-prop-zzz', 'panda-prop-sparkle'].forEach(cls => {
    assert.ok(svg.includes(cls), 'Missing soft-3D SVG rig part: ' + cls);
  });
  assert.ok(indexHtml.includes('max-height: 960px'), 'Chat prompts-wrap must not clip at 260px');
  const clamped = ctrl._test.clampDockCoords(10, 20);
  assert.ok(clamped.left >= 248, 'Panda left coord must never overlap 236px desktop sidebar: got ' + clamped.left);
  assert.ok(clamped.top >= 74, 'Panda top coord must clear topbar: got ' + clamped.top);

  ctrl.notifyEvent('txn_saved');
  assert.strictEqual(elements.companionOrbNest.getAttribute('data-panda-mood'), 'celebrate');

  ctrl.notifyEvent('error');
  assert.notStrictEqual(elements.companionOrbNest.getAttribute('data-panda-mood'), 'celebrate', 'Panda must NEVER celebrate errors');

  ctrl.notifyEvent('duplicate_detected');
  assert.strictEqual(elements.companionOrbNest.getAttribute('data-panda-mood'), 'thinking');

  ctrl.notifyEvent('needs_review');
  assert.strictEqual(elements.companionOrbNest.getAttribute('data-panda-mood'), 'thinking');
  assert.strictEqual(elements.companionOrbNest.getAttribute('data-panda-sub'), 'review');
  assert.strictEqual(ctrl.registerTap(), false);
  assert.strictEqual(ctrl.registerTap(), false);
  assert.strictEqual(ctrl.registerTap(), true, '3rd rapid tap should trigger playful roll');
  assert.strictEqual(elements.companionOrbNest.getAttribute('data-panda-mood'), 'playful');

  // Option A (Executive Minimal): loading stage stays clean while hiding bottom-right dock pill until synced
  const loadHtml = ctrl.renderLoadingStoryHtml();
  assert.strictEqual(loadHtml, '');
  ctrl.startLoadingSequence();
  assert.strictEqual(docAttrs['data-companion-loading'], 'true', 'Bottom-right dock pill must stay hidden during loading');

  // Tiny Brain & Working Memory: records tabs, categories, charts & exposes context line
  ctrl.recordObservation('tab', 'Insights');
  ctrl.recordObservation('category', 'Food & dining');
  ctrl.recordObservation('chart', 'Runway Gauge');
  const mem = ctrl.getWorkingMemory();
  assert.strictEqual(mem.lastTab, 'Insights');
  assert.ok(mem.recentTopics.includes('Chart: Runway Gauge'));
  assert.ok(mem.recentTopics.includes('Category: Food & dining'));
  assert.ok(ctrl.getBrainContextLine().includes('Remembered:'));

  // Fast-load handoff does not block and clears loading dock suppression
  let handedOff = false;
  ctrl.handoffLoadingToDock(elements.companionBootStage, () => { handedOff = true; });
  assert.ok(elements.companionBootStage.classList.contains('is-exiting'));
  assert.strictEqual(docAttrs['data-companion-loading'], undefined, 'Bottom-right Panda should unlock after handoff');

  // Phase 3: Surprise Me respects masked mode & returns all 4 categories
  ['discover', 'explore', 'lighten_up', 'teach_me'].forEach(act => {
    const item = ctrl._test.pickSurprise(act);
    assert.ok(item && item.title && item.body, 'Surprise item missing fields for ' + act);
  });

  // Popover renders with masked amounts AND stays open when detached button click bubbles to document
  ctrl.openSurprise('discover');
  assert.strictEqual(elements.companionPopover.hidden, false);
  assert.ok(!elements.companionPopover.innerHTML.includes('25000'));
  if (docListeners.click && docListeners.click[0]) {
    // Simulate detached button click (isConnected === false) and external Surprise click
    docListeners.click[0]({ target: { isConnected: false } });
    assert.strictEqual(elements.companionPopover.hidden, false);
  }

  // Surprise Me directly inside chat window appends user + Panda messages
  ctrl.postSurpriseInChat('teach_me');
  assert.strictEqual(sandbox.state.askThread.length, 2);
  assert.strictEqual(sandbox.state.askThread[1].data.model, 'Panda');

  // Phase 4: Idle suppression checks
  ctrl.applyBootstrapConfig({
    companionConfig: { enabled: true, idleCompanionEnabled: true, proactivePromptsEnabled: true, idleDelaySeconds: 15 }
  });
  ctrl.closePopover();
  assert.strictEqual(ctrl._test.isIdlePromptSuppressed(), false);

  // Typing in INPUT must suppress idle prompts
  sandbox.document.activeElement = { tagName: 'INPUT', isContentEditable: false };
  assert.strictEqual(ctrl._test.isIdlePromptSuppressed(), true);
  sandbox.document.activeElement = { tagName: 'BODY', isContentEditable: false };

  // Open dialog must suppress idle prompts
  elements.sheetBackdrop.classList.add('open');
  assert.strictEqual(ctrl._test.isIdlePromptSuppressed(), true);
  elements.sheetBackdrop.classList.remove('open');

  // Bulk mode must suppress idle prompts
  sandbox.state.bulkMode = true;
  assert.strictEqual(ctrl._test.isIdlePromptSuppressed(), true);
  sandbox.state.bulkMode = false;

  // Active scroll must suppress idle prompts
  ctrl._test.markActivity(true);
  assert.strictEqual(ctrl._test.isIdlePromptSuppressed(), true);

  // Clean teardown
  ctrl.destroy();
  assert.strictEqual(elements.companionOrbNest.innerHTML, '');

  // Ensure handoff callback fired cleanly
  setTimeout(() => {
    assert.strictEqual(handedOff, true);
    console.log('[PASS] Frontend FINORA Living Companion Phases 0-5 tests');
  }, 200);
}

function runFullScriptScenario(opts) {
  const o = opts || {};
  const indexHtml = read('src/mobile-app/Index.html');
  const fullScript = extractMainScript(indexHtml).replace(/'<\?= sessionTicket \?>'/g, "'test-ticket'");
  assert.ok(!fullScript.includes('<!--'), 'Main <script> should not contain HTML <!-- comments');
  assert.ok(!indexHtml.includes('<script type="application/json"'), 'Boot config should use attribute-escaped container rather than <script type="application/json">');
  const elCache = {};
  const getEl = id => {
    if (!elCache[id]) {
      elCache[id] = makeMockElement(id);
      elCache[id].getContext = () => ({
        setTransform: () => {}, clearRect: () => {}, beginPath: () => {},
        arc: () => {}, fill: () => {}
      });
    }
    if (id === 'finoraCompanionBootJson') {
      elCache[id].setAttribute('data-boot', '{"enabled":true,"loadingSequence":true}');
      elCache[id].textContent = '';
    }
    return elCache[id];
  };
  const docListeners = {};
  const winListeners = {};
  const docAttrs = {};
  const storage = {};
  const sandbox = {
    console, Math, Date, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Promise, Intl, Set, Map,
    encodeURIComponent, decodeURIComponent,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    localStorage: o.throwStorage ? {
      getItem: () => { throw new Error('SecurityError: storage denied'); },
      setItem: () => { throw new Error('SecurityError: storage denied'); },
      removeItem: () => { throw new Error('SecurityError: storage denied'); }
    } : {
      getItem: k => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); },
      removeItem: k => { delete storage[k]; }
    },
    history: { state: null, pushState: () => {}, replaceState: () => {} },
    location: { hash: '', href: 'https://script.google.com/macros/s/test/exec' },
    navigator: { userAgent: 'node' },
    document: {
      readyState: o.readyState || 'loading',
      visibilityState: 'visible',
      activeElement: { tagName: 'BODY', isContentEditable: false },
      body: makeMockElement('body'),
      head: Object.assign(makeMockElement('head'), { appendChild: () => {} }),
      documentElement: {
        setAttribute: (k, v) => { docAttrs[k] = String(v); },
        removeAttribute: k => { delete docAttrs[k]; },
        getAttribute: k => docAttrs[k] || null,
        style: { setProperty: () => {} }
      },
      createElement: tag => Object.assign(makeMockElement(tag), {
        getContext: () => ({
          setTransform: () => {}, clearRect: () => {}, beginPath: () => {},
          arc: () => {}, fill: () => {}
        })
      }),
      getElementById: getEl,
      querySelector: sel => (o.nullQuerySelector ? null : makeMockElement(sel)),
      querySelectorAll: () => [],
      addEventListener: (ev, fn) => { docListeners[ev] = docListeners[ev] || []; docListeners[ev].push(fn); },
      removeEventListener: () => {}
    }
  };
  sandbox.window = sandbox;
  sandbox.window.innerWidth = 1280;
  sandbox.window.innerHeight = 800;
  sandbox.window.devicePixelRatio = 1;
  sandbox.window.scrollY = 0;
  sandbox.window.scrollTo = () => {};
  sandbox.window.addEventListener = (ev, fn) => { winListeners[ev] = winListeners[ev] || []; winListeners[ev].push(fn); };
  sandbox.window.google = {
    script: {
      run: {
        withSuccessHandler: function () { return this; },
        withFailureHandler: function () { return this; },
        PFIS_MOBILE_GET_BOOTSTRAP: () => { sandbox.__bootCalled = true; },
        PFIS_MOBILE_GET_AI_BRIEF: () => {}
      }
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(fullScript, sandbox);
  if ((o.readyState || 'loading') === 'loading') {
    assert.ok(docListeners.DOMContentLoaded && docListeners.DOMContentLoaded.length > 0, 'DOMContentLoaded listener missing');
    docListeners.DOMContentLoaded.forEach(fn => fn());
  }
  assert.strictEqual(docAttrs['data-companion-active'], 'true', 'data-companion-active should be true after boot');
  assert.strictEqual(sandbox.__bootCalled, true, 'PFIS_MOBILE_GET_BOOTSTRAP should have been called on boot');
  assert.ok(elCache.mainView && elCache.mainView.innerHTML.includes('finoraLoaderStage'), 'mainView should contain clean skeleton loader');
  assert.ok(elCache.mainView.innerHTML.includes('loaderPctBadge'), 'mainView loader should include loaderPctBadge');
  assert.strictEqual(vm.runInContext('state.ledgerPageSize', sandbox), 10, 'Default Transactions page size should be 10');
  // Opening Philosophy & Priorities during loading (state.bootstrap === null) must not throw
  assert.doesNotThrow(() => {
    vm.runInContext('state.bootstrap = null; openPhilosophyPrioritiesSheet();', sandbox);
  }, 'openPhilosophyPrioritiesSheet should not throw while state.bootstrap is null');
  // Personality presets map cleanly to getPersonalityMood
  vm.runInContext('FINORA_COMPANION_CTRL.setPersonality("sleepy");', sandbox);
  assert.strictEqual(vm.runInContext('FINORA_COMPANION_CTRL.getPersonalityMood();', sandbox), 'quiet');
  vm.runInContext('FINORA_COMPANION_CTRL.setPersonality("curious");', sandbox);
  assert.strictEqual(vm.runInContext('FINORA_COMPANION_CTRL.getPersonalityMood();', sandbox), 'curious');
  // Chart guide uses unified Panda naming (no FINORA AI) & askPfisQuick immediate mode works
  vm.runInContext('state.period = "2026-12"; openChartGuideSheet("flow");', sandbox);
  assert.ok(elCache.sheetFooter && elCache.sheetFooter.innerHTML.includes('Deep Dive with Panda'), 'Chart guide should use Deep Dive with Panda');
  assert.ok(!elCache.sheetFooter.innerHTML.includes('FINORA AI'), 'Rendered sheet footer should not show stale FINORA AI branding');
  assert.doesNotThrow(() => {
    vm.runInContext('askPfisQuick("Test summary", { autoType: false });', sandbox);
  }, 'askPfisQuick with autoType: false should execute cleanly');
  // Test interactive story-driven Continue Story / Ask Follow-Up flow
  assert.strictEqual(typeof sandbox.openBriefFollowUpStory, 'function', 'openBriefFollowUpStory should exist');
  const thread = vm.runInContext('state.period = "2026-12"; openBriefFollowUpStory(); state.askThread;', sandbox);
  assert.ok(thread.length === 2, 'openBriefFollowUpStory should seed user + Panda story turns');
  assert.strictEqual(thread[1].data.model, 'Panda Storyteller');
  assert.ok(Array.isArray(thread[1].data.followUpQuestions) && thread[1].data.followUpQuestions.length >= 3, 'Should provide interactive story follow-up branches');
  // Static close button uses single × (no Done × duplicate) and zero FINORA AI user labels remain in JS templates
  const srcAfterBtnClose = indexHtml.match(/id="btnCloseSheet"[^>]*>([^<]+)</);
  assert.ok(srcAfterBtnClose && srcAfterBtnClose[1].trim() === '×', '#btnCloseSheet should render single × close button');
  assert.ok(!indexHtml.includes('Deep Dive with FINORA AI'), 'Deep Dive with FINORA AI should be replaced');
  // Light theme contrast, fonts, synchronized loader, distinguishable palettes, and account-filtered analytics
  assert.ok(indexHtml.includes('[data-theme="light"] .ai-brief-card'), 'Light theme override missing for .ai-brief-card');
  assert.ok(indexHtml.includes('Plus Jakarta Sans') && indexHtml.includes('Outfit'), 'Stylish fonts Outfit and Plus Jakarta Sans should be configured');
  assert.strictEqual(typeof vm.runInContext('FINORA_BOOT_CONSTRUCTOR.revealStage', sandbox), 'function', 'FINORA_BOOT_CONSTRUCTOR.revealStage should be exposed');
  assert.strictEqual(vm.runInContext('FINORA_COMPANION_CTRL.cyclePersonality()', sandbox), 'playful', 'cyclePersonality from curious should advance to playful');
  const darkPalette = vm.runInContext('state.theme = "dark"; getChartThemeColors()', sandbox);
  const lightPalette = vm.runInContext('state.theme = "light"; getChartThemeColors()', sandbox);
  assert.notStrictEqual(darkPalette.mint, darkPalette.sky, 'Mint and Sky series colors must be distinguishable');
  assert.notStrictEqual(darkPalette.mint, lightPalette.mint, 'Light theme chart colors must differ from neon dark mint');
  const filteredKpi = vm.runInContext(`
    state.period = "2026-12";
    state.viewMode = "budget_month";
    state.bootstrap = {
      metadata: { accounts: [{ code: "ACC_A", label: "Bank A" }, { code: "ACC_B", label: "Card B" }] },
      recentPeriods: ["2026-12"],
      periodAnalytics: { budget_month: { "2026-12": { kpis: { netConsumption: 900 }, categories: [] } } },
      trajectoryByMode: { budget_month: { months: [{ period: "2026-12", label: "Dec 2026", income: 0, netSpend: 900, investments: 0 }] } },
      transactions: [
        { accountCode: "ACC_A", period: "2026-12", budgetMonth: "2026-12", txnType: "expense", signedAmount: -400, category: "Food", merchant: "Cafe", isExcluded: false },
        { accountCode: "ACC_B", period: "2026-12", budgetMonth: "2026-12", txnType: "expense", signedAmount: -500, category: "Travel", merchant: "Cab", isExcluded: false }
      ]
    };
    state.filterAccount = "ACC_A";
    getActiveAnalytics().kpis.netConsumption;
  `, sandbox);
  assert.strictEqual(filteredKpi, 400, 'getActiveAnalytics should recompute filtered KPIs for state.filterAccount');
  const filteredTrajSpend = vm.runInContext('getActiveTrajectory().months[0].netSpend', sandbox);
  assert.strictEqual(filteredTrajSpend, 400, 'getActiveTrajectory should recompute filtered trajectory for state.filterAccount');
  assert.ok(elCache.askChatThread && !elCache.askChatThread.innerHTML.includes('>🐼 Panda<'), 'Chat bubbles should use clean panda-reply-tag without duplicate panda emoji');
  // Data Health badge minimalism & urgent review highlighting + #REF! filtering
  vm.runInContext(`
    applyBootstrapData({
      period: "2026-12", viewMode: "budget_month", availablePeriods: ["2026-12"], recentPeriods: ["2026-12"],
      metadata: { accounts: [{ code: "ACC_A", label: "Bank A" }, { code: "#REF!", label: "#REF!" }] },
      transactions: [{ transactionId: "T1", accountCode: "ACC_A", period: "2026-12", budgetMonth: "2026-12", txnType: "expense", signedAmount: -100, needsReview: true, isExcluded: false }],
      dataIntegrity: { actionableLooseEndsCount: 18, urgentActionableCount: 3, criticalCount: 0 },
      review: { items: [{ transactionId: "T1", needsReview: true }] },
      periodAnalytics: { budget_month: { "2026-12": { kpis: { netConsumption: 100 }, categories: [], waterfall: {}, healthScore: { score: 80, grade: "Strong" }, story: {} } } },
      trajectoryByMode: { budget_month: { months: [] } }
    }, {});
  `, sandbox);
  assert.strictEqual(elCache.sideTrustBadge.textContent, '', '#sideTrustBadge should stay number-free in the navigation bar');
  assert.strictEqual(elCache.sideTrustBadge.style.display, 'inline-block', '#sideTrustBadge should show subtle dot when checks need attention');
  assert.strictEqual(elCache.reconBadgeText.textContent, '3 to Fix', '#reconBadgeText should show clear "3 to Fix" label');
  assert.strictEqual(elCache.mobReviewBadge.textContent, '', '#mobReviewBadge should stay number-free in bottom nav');
  assert.strictEqual(elCache.mobReviewBadge.style.display, 'inline-block', '#mobReviewBadge dot should show when reviews exist');
  assert.ok(elCache.accountFilterSelect && !elCache.accountFilterSelect.innerHTML.includes('#REF!'), '#accountFilterSelect must omit #REF! entries');
  vm.runInContext(`
    applyBootstrapData({
      period: "2026-12", viewMode: "budget_month", availablePeriods: ["2026-12"], recentPeriods: ["2026-12"],
      metadata: { accounts: [{ code: "ACC_A", label: "Bank A" }] },
      transactions: [],
      dataIntegrity: { actionableLooseEndsCount: 0, urgentActionableCount: 0, criticalCount: 0 },
      review: { items: [] },
      periodAnalytics: { budget_month: { "2026-12": { kpis: { netConsumption: 0 }, categories: [], waterfall: {}, healthScore: { score: 90, grade: "Strong" }, story: {} } } },
      trajectoryByMode: { budget_month: { months: [] } }
    }, {});
  `, sandbox);
  assert.strictEqual(elCache.sideTrustBadge.textContent, '', '#sideTrustBadge should stay number-free when clean');
  assert.strictEqual(elCache.sideTrustBadge.style.display, 'none', '#sideTrustBadge dot should hide when clean');
  assert.strictEqual(elCache.mobReviewBadge.style.display, 'none', '#mobReviewBadge should hide when 0 reviews remain');
  // escJsAttr escapes apostrophes, quotes, backslashes, and newlines safely for inline onclick="..."
  const escapedJs = vm.runInContext('escJsAttr("McDonald\'s \\\\ test\\n\');alert(1)//")', sandbox);
  assert.ok(!escapedJs.includes("'") && escapedJs.includes("\\&#39;"), 'escJsAttr must neutralize single quotes inside HTML-decoded JS literals');
  assert.ok(!escapedJs.includes('\n') && escapedJs.includes('\\n'), 'escJsAttr must escape newlines');

  // Account-filtered analytics preserves debt_service & MTD partial window
  const filteredDebtAndMtd = vm.runInContext(`
    state.period = "2026-12";
    state.viewMode = "budget_month";
    state.bootstrap = {
      metadata: { accounts: [{ code: "BANK_A", label: "Bank A" }] },
      recentPeriods: ["2026-12", "2026-11"],
      periodAnalytics: {
        budget_month: {
          "2026-12": { previousPeriod: "2026-11", isPartialMonth: true, comparisonMeta: { elapsedDays: 5 }, kpis: { netConsumption: 500 }, categories: [] }
        }
      },
      trajectoryByMode: { budget_month: { months: [] } },
      transactions: [
        { accountCode: "BANK_A", date: "2026-12-02", period: "2026-12", budgetMonth: "2026-12", txnType: "expense", category: "Food", signedAmount: -500, isExcluded: false, accountingClass: "consumption" },
        { accountCode: "BANK_A", date: "2026-12-03", period: "2026-12", budgetMonth: "2026-12", txnType: "expense", category: "Debt Service", signedAmount: -1000, isExcluded: false, accountingClass: "debt_service" },
        { accountCode: "BANK_A", date: "2026-11-04", period: "2026-11", budgetMonth: "2026-11", txnType: "expense", category: "Food", signedAmount: -300, isExcluded: false, accountingClass: "consumption" },
        { accountCode: "BANK_A", date: "2026-11-20", period: "2026-11", budgetMonth: "2026-11", txnType: "expense", category: "Food", signedAmount: -900, isExcluded: false, accountingClass: "consumption" }
      ]
    };
    state.filterAccount = "BANK_A";
    ({ cur: getActiveAnalytics().kpis, prevEq: getActiveAnalytics().previousEquivalentKpis });
  `, sandbox);
  assert.strictEqual(filteredDebtAndMtd.cur.debtService, 1000, 'Account filter must count debt_service separately from consumption');
  assert.strictEqual(filteredDebtAndMtd.cur.netConsumption, 500, 'Account filter consumption must exclude debt_service');
  assert.strictEqual(filteredDebtAndMtd.prevEq.netConsumption, 300, 'Partial-month account filter must use MTD-equivalent prior window');

  // Privacy hygiene guard: no residual personal tokens in src/ or tests/
  const leakFiles = [
    'src/mobile-app/AIAdvisor.gs',
    'src/mobile-app/MobileDataService.gs',
    'src/mobile-app/Index.html',
    'src/transaction-engine/TransactionEngine.gs',
    'tests/transaction-engine/PreflightTests.gs'
  ];
  const leakPattern = /\b(H610|Sarada|Susil|KUMARPAN|RGDA|FROOTLEHFZ|PFIS_PREVIEW_202611)\b/i;
  leakFiles.forEach(f => {
    const m = read(f).match(leakPattern);
    assert.strictEqual(m, null, 'Potential personal identifier leaked in ' + f + ': ' + (m && m[0]));
  });

  // Async AI Brief slot patching (no full-page renderHomeTab refresh) & typewriter helper
  const briefRes = vm.runInContext(`
    state.tab = "home";
    state.period = "2026-12";
    state.viewMode = "budget_month";
    state.aiBriefCache = {};
    state.aiBriefLoading = {};
    let fullRenderCalls = 0;
    const origRenderHome = renderHomeTab;
    renderHomeTab = function() { fullRenderCalls++; };
    let capturedSuccess = null;
    window.google.script.run.withSuccessHandler = function(fn) { capturedSuccess = fn; return this; };
    window.google.script.run.withFailureHandler = function() { return this; };
    window.google.script.run.PFIS_MOBILE_GET_AI_BRIEF = function() {};
    const slotEl = document.getElementById("homeAiBriefSlot");
    requestAiBriefIfNeeded(true);
    const loadingHtml = slotEl.innerHTML;
    capturedSuccess({
      success: true,
      data: {
        source: "gemini",
        model: "gemini-2.5-flash",
        headline: "Steady cash flow with strong savings discipline.",
        whatHappened: ["Spend stayed within budget."],
        whyItHappened: ["Fixed rent cleared on schedule."],
        whatHappensNext: ["30-day runway remains above 3 months."]
      }
    });
    renderHomeTab = origRenderHome;
    ({ fullRenderCalls, loadingHtml, finalHtml: slotEl.innerHTML });
  `, sandbox);
  assert.strictEqual(briefRes.fullRenderCalls, 0, 'AI Brief generation must NOT trigger full renderHomeTab() page refresh');
  assert.ok(briefRes.loadingHtml.includes('skeleton-line'), 'AI Brief loading state should render shimmer skeleton inside #homeAiBriefSlot');
  assert.ok(briefRes.finalHtml.includes('homeAiHeadlineText') && briefRes.finalHtml.includes('brief-reveal-step'), 'AI Brief arrival should patch #homeAiBriefSlot in-place with typewriter headline and staggered sections');

  vm.runInContext('typewriteIntoElement(document.getElementById("homeAiHeadlineText"), "Hello FINORA", { prefix: "✦ ", instant: true });', sandbox);
  assert.strictEqual(elCache.homeAiHeadlineText.textContent, '✦ Hello FINORA');
}

function testFullScriptBoot() {
  runFullScriptScenario({ readyState: 'loading', throwStorage: false });
  runFullScriptScenario({ readyState: 'complete', throwStorage: true, nullQuerySelector: true });
  console.log('[PASS] Full Index.html script execution, restricted-storage & late-readyState boot tests');
}

testSyntax();
testBackendParsers();
testFrontendCompanion();
testFullScriptBoot();
