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
  assert.ok(indexHtml.includes("const FINORA_UI_BUILD = '2026-12-12-guide-nav-1'") && read('src/mobile-app/AIAdvisor.gs').includes("build:'2026-12-12-guide-nav-1'"), 'Build markers match');
  const nav = indexHtml.slice(indexHtml.indexOf('function runCinematicPageFade('), indexHtml.indexOf('function switchTab('));
  assert.ok(nav.includes('renderCallback();') && !nav.includes('setTimeout'), 'Navigation has no decorative timeout');
  assert.ok(indexHtml.includes('.view-animate.dir-tab     { animation: none; }') && indexHtml.includes("if (dir !== 'tab' && isLiveMotionEnabled())"), 'Routine tabs do not stagger or fade');
  assert.ok(indexHtml.includes('renderPromptJourneyHtml(false)') && indexHtml.includes('renderPromptJourneyHtml(true)'), 'Guide and Assistant share prompts');
  const draft = indexHtml.slice(indexHtml.indexOf('function openPromptJourneyDraft('), indexHtml.indexOf('function renderGuideTab()'));
  assert.ok(draft.includes('input.value = question') && !draft.includes('submitAskFinora('), 'Curated prompts require explicit Send');
  assert.ok(indexHtml.includes('.FINORA_MOBILE_SYSTEM_CHECK('), 'Settings uses authenticated diagnostics');
  // Simulate Apps Script HtmlService template scriptlet parsing (all <? ... ?> blocks must be closed and valid JS)
  const scriptletRe = /<\?(!?=)?([\s\S]*?)\?>/g;
  const matchedTags = [...indexHtml.matchAll(scriptletRe)];
  assert.strictEqual(matchedTags.length, 4, 'Expected four Apps Script template scriptlets in Index.html');
  for (const m of matchedTags) {
    new vm.Script('(' + m[2].trim() + ')', { filename: 'Index.html#scriptlet' });
  }
  const strippedOfScriptlets = indexHtml.replace(scriptletRe, '');
  assert.ok(!strippedOfScriptlets.includes('<?') && !strippedOfScriptlets.includes('?>'), 'Unclosed or stray <? / ?> template token found in Index.html');

  const mainScript = extractMainScript(indexHtml).replace(/'<\?= sessionTicket \?>'/g, "'test-ticket'");
  new vm.Script(mainScript, { filename: 'src/mobile-app/Index.html' });

  // Verify every foo_() helper call in mobile-app .gs files resolves to a defined function (except known local consts like isSheetErr_)
  const combinedGs = read('src/mobile-app/MobileDataService.gs') + '\n' + read('src/mobile-app/AIAdvisor.gs');
  const gsDefs = new Set([...combinedGs.matchAll(/(?:function\s+|const\s+|let\s+)([A-Za-z0-9_]+)\s*(?:\(|=\s*(?:function|\([^)]*\)\s*=>|[A-Za-z0-9_]+\s*=>))/g)].map(m => m[1]));
  const gsCalls = [...combinedGs.matchAll(/\b([a-zA-Z0-9]+_)\s*\(/g)].map(m => m[1]);
  const unresolvedHelpers = [...new Set(gsCalls.filter(c => !gsDefs.has(c)))];
  assert.deepStrictEqual(unresolvedHelpers, [], 'Undefined GS helper function(s) referenced: ' + unresolvedHelpers.join(', '));

  const welcomeSandbox={Session:{getActiveUser:()=>({getEmail:()=> 'sample.person123@example.invalid'})}};
  vm.createContext(welcomeSandbox);
  vm.runInContext(read('src/mobile-app/code.gs'),welcomeSandbox);
  assert.strictEqual(welcomeSandbox.getWelcomeDisplayName_(),'Sample');
  assert.strictEqual(welcomeSandbox.deriveWelcomeName_('alex123@example.invalid'),'Alex');
  assert.strictEqual(welcomeSandbox.deriveWelcomeName_('finance@example.invalid'),'');
  assert.strictEqual(welcomeSandbox.deriveWelcomeName_('12345@example.invalid'),'');
  assert.strictEqual(welcomeSandbox.deriveWelcomeName_('<script>@example.invalid'),'');
  welcomeSandbox.Session.getActiveUser=()=>({getEmail:()=>''});
  assert.strictEqual(welcomeSandbox.getWelcomeDisplayName_(),'');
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
        put: (k, v) => { cacheStore[k] = v; },
        getAll: keys => {
          const res = {};
          (keys || []).forEach(k => { if (Object.prototype.hasOwnProperty.call(cacheStore, k)) res[k] = cacheStore[k]; });
          return res;
        },
        putAll: obj => {
          Object.keys(obj || {}).forEach(k => { cacheStore[k] = obj[k]; });
        }
      }),
      getScriptCache: () => ({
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

  // Phase 3A: server-owned evidence scope, privacy, accounting and failure modes.
  const tx=(id,amount,type,category,extra={})=>Object.assign({
    transactionId:id,signedAmount:amount,txnType:type,category:category,categoryKey:category.toLowerCase(),
    merchantDisplay:'Synthetic merchant',accountCode:'TEST-A',currency:'INR',dateStr:'2026-12-05',
    period:'2026-12',budgetMonth:'2026-12',incomeMonth:'2026-12',sortTs:10,
    datePrecision:'DATE_ONLY',timeStr:'00:00:00',purpose:'private note',referenceNo:'private reference'
  },extra);
  const rows=[
    tx('T1',1000,'income','Salary'),tx('T2',-200,'expense','Food'),
    tx('T3',-100,'card_payment','Credit Card Payments'),tx('T4',-150,'investment','Investment & Savings'),
    tx('T5',-50,'expense','Debt Service'),tx('T6',-60,'transfer','Transfers',{isInternalTransfer:true}),
    tx('T7',20,'refund','Food'),tx('T8',-900,'expense','Food',{isExcluded:true}),
    tx('T9',-40,'expense','Food',{accountCode:'TEST-B',needsReview:true}),
    tx('T10',-30,'expense','Food',{period:'2026-11',dateStr:'2026-11-30',budgetMonth:'2026-12',incomeMonth:'2026-11'})
  ];
  const scope=sandbox.normalizeIntelligenceScope_({period:'2026-12',viewMode:'budget_month',accountCode:'TEST-A',limit:2});
  const build=(data=rows,sc=scope,privacy={hideIncome:false},warnings=[])=>sandbox.buildIntelligenceEvidence_(data,sc,privacy,'2026-12-12T01:00:00+05:30','synthetic-snapshot',warnings);
  const evidence=build();
  assert.strictEqual(evidence.status,'available');
  assert.strictEqual(evidence.metrics.netConsumption,210);
  assert.strictEqual(evidence.metrics.operatingSurplus,590);
  assert.strictEqual(evidence.metrics.cardSettlements,100);
  assert.strictEqual(evidence.metrics.internalTransfers,60);
  const external = tx('EXT',-60,'transfer','Transfers',{isInternalTransfer:false});
  assert.strictEqual(sandbox.classifyTransaction_(external), 'external_transfer');
  assert.strictEqual(build([external]).metrics.internalTransfers,0);
  assert.strictEqual(build([external]).metrics.netConsumption,0);
  assert.strictEqual(evidence.metrics.transactionCount,8);
  assert.strictEqual(evidence.coverage.excludedVisibleRows,1);
  assert.strictEqual(evidence.coverage.evidenceTruncated,true);
  assert.strictEqual(evidence.coverage.periodComplete,false);
  assert.strictEqual(evidence.evidence.length,2);
  assert.strictEqual(evidence.evidence[0].time,null);
  assert.ok(!JSON.stringify(evidence).includes('private note')&&!JSON.stringify(evidence).includes('private reference'));
  const hidden=build(rows,Object.assign({},scope,{limit:50}),{hideIncome:true});
  assert.strictEqual(hidden.metrics.eligibleIncome,null);
  assert.strictEqual(hidden.metrics.operatingSurplus,null);
  assert.ok(!hidden.evidence.some(t=>t.id==='T1'));
  assert.strictEqual(hidden.coverage.eligibleVisibleRows,7);
  const dateMode=build(rows,Object.assign({},scope,{viewMode:'datetime'}));
  assert.strictEqual(dateMode.metrics.netConsumption,180);
  const incomeMode=build(rows,Object.assign({},scope,{viewMode:'income_month'}));
  assert.strictEqual(incomeMode.metrics.netConsumption,180);
  const other=build(rows,Object.assign({},scope,{accountCode:'TEST-B'}));
  assert.strictEqual(other.coverage.reviewRequiredVisibleRows,1);
  assert.strictEqual(other.evidence[0].reviewStatus,'NEEDS_REVIEW');
  assert.strictEqual(build(rows,Object.assign({},scope,{period:'2020-01'})).status,'no_records');
  assert.strictEqual(build(rows,Object.assign({},scope,{accountCode:'unknown'})).metrics,null);
  assert.strictEqual(build(rows.concat(tx('T11',-10,'expense','Food',{currency:'USD'}))).status,'mixed_currency');
  const dup=build(rows.concat(tx('T2',-10,'expense','Food')));
  assert.strictEqual(dup.status,'incomplete');assert.strictEqual(dup.metrics,null);assert.strictEqual(dup.evidence.length,0);
  assert.strictEqual(build(rows.concat(tx('',-1,'expense','Food'))).status,'incomplete');
  assert.strictEqual(build(rows.concat(tx('T11',NaN,'expense','Food'))).status,'incomplete');
  assert.strictEqual(build(rows,scope,{hideIncome:false},['degraded read']).metrics,null);
  for(const req of [{period:'2026-13'},{period:'2026-12',viewMode:'invalid'},{period:'2026-12',limit:51},{period:'2026-12',limit:'2'},{period:'2026-12',accountCode:{}}]) assert.strictEqual(sandbox.normalizeIntelligenceScope_(req),null);
  // Exercise the real public endpoint with controlled workbook/auth mocks; no live data.
  const originalAuth=sandbox.verifyRequestAuth_,originalOpen=sandbox.openFinoraSpreadsheet_,originalRead=sandbox.readTransactions_;
  let readCount=0;
  try {
    sandbox.verifyRequestAuth_=req=>{if(req.sessionTicket!=='test-ticket')throw Error('unauthorized');};
    sandbox.openFinoraSpreadsheet_=()=>({});
    sandbox.readTransactions_=()=>{readCount++;return rows;};
    const req={sessionTicket:'test-ticket',period:'2026-12',viewMode:'budget_month',accountCode:'TEST-A',limit:2,snapshot:{eligibleIncome:999999},transactions:[tx('FAKE',999999,'income','Salary')]};
    assert.strictEqual(sandbox.FINORA_MOBILE_INVESTIGATE_LEDGER({period:'2026-12'}).success,false);
    assert.strictEqual(sandbox.FINORA_MOBILE_INVESTIGATE_LEDGER(Object.assign({},req,{limit:99})).status,400);
    assert.strictEqual(readCount,0);
    const response=sandbox.FINORA_MOBILE_INVESTIGATE_LEDGER(req);
    assert.strictEqual(response.success,true);assert.strictEqual(response.data.metrics.eligibleIncome,1000);
    assert.strictEqual(readCount,1);assert.ok(!JSON.stringify(response).includes('FAKE'));
  } finally {
    sandbox.verifyRequestAuth_=originalAuth;sandbox.openFinoraSpreadsheet_=originalOpen;sandbox.readTransactions_=originalRead;
  }
  console.log('[PASS] Phase 3A server-owned evidence, scope, privacy, accounting & authorization');
  // Phase 3A.5: strict raw ledger reads reject malformed inputs before normalized amounts can become zero.
  const header=['Transaction ID','DateTime','Amount','Bank','Account Type','Merchant','Category','User Notes','Type','Instrument','Account','Card Name','Is Recurring','Is Internal Transfer','Needs Review','Counterparty','Ref No','Balance After','Unused','Review Status','Review Reason','Unused 2','Unused 3','Rule Applied','Rule Type','Category Confidence','Validation Flag','Unused 4','Unused 5','Unused 6','Source ID','Unused 7','Message Hash','Unused 8','Merchant Cleaned','Is Investment','Is Card Payment','Unused 9','Unused 10','Budget Month','Income Month','DateTime Precision','Currency'];
  const rawRow=header.map(()=>'' ); Object.assign(rawRow,{0:'R-100',1:'2026-12-05',2:-200,5:'Test merchant',6:'Food',8:'expense',10:'TEST-A',19:'Approved',26:'VALID',39:'2026-12',40:'2026-12',41:'DATE_ONLY',42:'INR'});
  const workbook=values=>({getSheetByName:()=>({getDataRange:()=>({getValues:()=>values})})});
  let rawWarnings=[];
  const strictRows=sandbox.readTransactions_(workbook([header,rawRow]),rawWarnings,true);
  assert.strictEqual(strictRows.length,1);
  assert.strictEqual(strictRows[0].accountCode,'TEST-A','Unrelated AP metadata cannot override the account');
  const extendedHeader=header.concat('Effective Account');
  const extendedRow=rawRow.concat('TEST-OVERRIDE');
  assert.strictEqual(sandbox.readTransactions_(workbook([extendedHeader,extendedRow]),[],true)[0].accountCode,'TEST-OVERRIDE');
  assert.strictEqual(rawWarnings.length,0);
  for(const mutation of [{2:'bad amount'},{2:''},{1:'2026-02-30'},{0:''}]){
    rawWarnings=[];sandbox.readTransactions_(workbook([header,Object.assign(rawRow.slice(),mutation)]),rawWarnings,true);
    assert.ok(rawWarnings.length>0,'Strict read should flag invalid raw cell');
  }
  rawWarnings=[];sandbox.readTransactions_(workbook([header,rawRow,rawRow]),rawWarnings,true);assert.ok(rawWarnings.length);
  rawWarnings=[];const badHeaders=header.slice();badHeaders[2]='Unrecognized Amount';assert.strictEqual(sandbox.readTransactions_(workbook([badHeaders,rawRow]),rawWarnings,true).length,0);assert.ok(rawWarnings.length);
  // Exact server-owned numeric references, category/merchant drivers and fair MTD comparison.
  const comparativeRows=rows.concat(tx('NOV1',-100,'expense','Food',{period:'2026-11',dateStr:'2026-11-05',budgetMonth:'2026-11',incomeMonth:'2026-11'}),tx('NOV2',-900,'expense','Food',{period:'2026-11',dateStr:'2026-11-28',budgetMonth:'2026-11',incomeMonth:'2026-11'}));
  const richEvidence=build(comparativeRows,Object.assign({},scope,{limit:50}));
  richEvidence.intelligence=sandbox.buildAiIntelligence_(comparativeRows,richEvidence,{},'What changed?');
  const facts=richEvidence.intelligence.facts;
  assert.strictEqual(facts['current.netConsumption'].value,210);
  assert.strictEqual(facts['previous.netConsumption'].value,100);
  assert.strictEqual(facts['delta.netConsumption'].value,110);
  assert.strictEqual(facts['delta.consumptionPct'].value,110);
  assert.strictEqual(facts['category.0'].value,210);
  assert.strictEqual(richEvidence.intelligence.context.comparison.window,'equivalent month-to-date');
  assert.ok(sandbox.renderAiGroundedText_('Look at [[fact:current.netConsumption]]',richEvidence).includes('INR 210'));
  for(const claim of ['Spent ₹999','Spent 999','[[fact:invented]]','[[fact:current.netConsumption]'])assert.throws(()=>sandbox.renderAiGroundedText_(claim,richEvidence));
  const origConfig=sandbox.readConfigSheet_,origCard=sandbox.readCardReconciliation_,origAccounts=sandbox.buildAccountSummaries_,origForecast=sandbox.buildCashFlowForecast_,origRunway=sandbox.buildSalaryBurnDown_;
  try {
    sandbox.readConfigSheet_=()=>({baselines:[],accountResolution:[],obligations:[{name:'Synthetic commitment'}]});
    sandbox.readCardReconciliation_=()=>[];
    sandbox.buildAccountSummaries_=()=>[{group:'Bank',configLiveBalance:30000}];
    sandbox.buildCashFlowForecast_=()=>({actualTodayLiquid:30000,lowestProjectedBalance:18000,lowestProjectedDate:'2027-01-01',lowest30dBalance:20000,minOperatingBuffer:15000,assumptions:{estimatedMonthlySalary:10000,estimatedDailyVariableSpend:100,confirmedMonthlyCommitments:4000,unconfirmedMonthlyPipeline:0},milestones:[],upcomingEvents:[],weatherDays:Array.from({length:30},(_,i)=>({dayOffset:i+1,balance:i<14?20000:25000}))});
    sandbox.buildSalaryBurnDown_=()=>({safeDailyAllowance:200,remainingUnpaidCommitments:4000,remainingSafePool:4000});
    const household=build(rows,Object.assign({},scope,{accountCode:'',limit:50}));
    const decision=sandbox.buildAiIntelligence_(rows,household,{},'Can I buy something for ₹6000?');
    assert.strictEqual(decision.context.forecastStatus,'estimate_from_config_and_ledger');
    assert.strictEqual(decision.facts['scenario.low30'].value,14000);
    assert.strictEqual(decision.facts['scenario.bufferGap'].value,1000);
    assert.strictEqual(decision.facts['scenario.delay15.low30'].value,19000);
    assert.strictEqual(decision.facts['scenario.delay15.bufferGap'].value,0);
    assert.strictEqual(sandbox.buildAiIntelligence_(rows,household,{},'',6000).facts['scenario.purchase'].value,6000);
    assert.strictEqual(decision.facts['scenario.purchase'].provenance,'USER_ASSUMPTION');
    assert.strictEqual(sandbox.buildAiIntelligence_(rows,household,{},'Can I buy for ₹6 lakh?').facts['scenario.purchase'],undefined);
    assert.strictEqual(sandbox.buildAiIntelligence_(rows,richEvidence,{},'Can I spend ₹6000?').facts['forecast.liquid'],undefined);
    sandbox.buildAccountSummaries_=()=>[{group:'Bank',configLiveBalance:null}];
    assert.strictEqual(sandbox.buildAiIntelligence_(rows,household,{},'Can I buy for ₹6000?').context.forecastStatus,'unavailable');
  } finally {
    sandbox.readConfigSheet_=origConfig;sandbox.readCardReconciliation_=origCard;sandbox.buildAccountSummaries_=origAccounts;sandbox.buildCashFlowForecast_=origForecast;sandbox.buildSalaryBurnDown_=origRunway;
  }
  console.log('[PASS] Phase 3A.5 raw ledger integrity, deterministic comparisons, numeric grounding and scenario arithmetic');
  // All three actual Gemini RPCs use only the server ledger and explicit selectors.
  const aiOriginal={auth:sandbox.verifyRequestAuth_,open:sandbox.openFinoraSpreadsheet_,read:sandbox.readTransactions_,privacy:sandbox.getMobilePrivacySettings_,config:sandbox.getGeminiConfig_,call:sandbox.callGeminiJson_};
  let aiCalls=0, ledgerReads=0, sent='', aiPrivacy={hideIncome:false,aiEnabled:true};
  let modelReply={headline:'Ledger observation',verdict:'Ledger observation',twoSentenceStory:'Ledger observation. Scope is limited.',citedTransactionIds:['T2','T2'],whatHappened:['Observed expense'],dataBasis:'Verified Ledger',confidence:'High',proposedEdits:[{target:'UPDATE_TXN',transactionId:'T2'}]};
  try {
    sandbox.verifyRequestAuth_=req=>{if(req.sessionTicket!=='test-ticket')throw Error('unauthorized');};
    sandbox.openFinoraSpreadsheet_=()=>({});
    sandbox.readTransactions_=()=>{ledgerReads++;return rows;};
    sandbox.getMobilePrivacySettings_=()=>aiPrivacy;
    sandbox.getGeminiConfig_=()=>({apiKey:'synthetic-key',model:'test-model'});
    sandbox.callGeminiJson_=(cfg,system,prompt)=>{aiCalls++;sent=prompt;return JSON.stringify(modelReply);};
    const req={sessionTicket:'test-ticket',period:'2026-12',viewMode:'budget_month',accountCode:'TEST-A',question:'Explain my spending',
      chartKey:'sankey',snapshot:{fake:'CLIENT_SECRET',eligibleIncome:999999},chartData:{fake:'CHART_SECRET'},conversationHistory:[{text:'HISTORY_SECRET'}],chartContext:{summary:'CONTEXT_SECRET'}};
    for(const fn of ['FINORA_MOBILE_GET_AI_BRIEF','FINORA_MOBILE_ASK_AI','FINORA_MOBILE_EXPLAIN_CHART']){
      const out=sandbox[fn](req);
      assert.strictEqual(out.success,true,fn+': '+out.error);
      assert.strictEqual(out.data.dataBasis,'AI Interpretation · Server ledger evidence');
      assert.strictEqual(out.data.confidence,'Estimate');
      assert.strictEqual(out.data.evidenceBasis.scope.accountCode,'TEST-A');
      assert.strictEqual(out.data.citedTransactionIds.join(','),'T2');
      assert.ok(sent.includes('"eligibleIncome":1000'));
      for(const secret of ['CLIENT_SECRET','CHART_SECRET','HISTORY_SECRET','CONTEXT_SECRET','private note','private reference','999999'])assert.ok(!sent.includes(secret),secret+' must not be sent to model');
      if(fn==='FINORA_MOBILE_ASK_AI')assert.strictEqual(out.data.proposedEdits.length,0);
    }
    assert.strictEqual(ledgerReads,3);assert.strictEqual(aiCalls,3);
    modelReply.verdict='See [[fact:current.netConsumption]]';modelReply.navigateTo='ledger';
    const grounded=sandbox.FINORA_MOBILE_ASK_AI(Object.assign({},req,{priorQuestions:['Earlier question about food']}));
    assert.strictEqual(grounded.success,true);assert.ok(grounded.data.verdict.includes('INR 210'));assert.strictEqual(grounded.data.suggestedAction.target,'ledger');assert.ok(sent.includes('Earlier question about food'));
    modelReply.verdict='Invented spend of ₹999';assert.strictEqual(sandbox.FINORA_MOBILE_ASK_AI(req).success,false);
    modelReply.verdict='Ledger observation';modelReply.navigateTo='javascript:bad';assert.strictEqual(sandbox.FINORA_MOBILE_ASK_AI(req).data.suggestedAction,null);
    modelReply.citedTransactionIds=['T9']; // real row, outside selected account
    assert.strictEqual(sandbox.FINORA_MOBILE_ASK_AI(req).status,422);
    modelReply.citedTransactionIds=['FAKE'];
    assert.strictEqual(sandbox.FINORA_MOBILE_EXPLAIN_CHART(req).status,422);
    modelReply.citedTransactionIds=[];
    assert.strictEqual(sandbox.FINORA_MOBILE_EXPLAIN_CHART(req).data.citedTransactionIds.length,0);
    const before=aiCalls;
    assert.strictEqual(sandbox.FINORA_MOBILE_EXPLAIN_CHART(Object.assign({},req,{chartKey:'forecast'})).status,422);
    assert.strictEqual(sandbox.FINORA_MOBILE_ASK_AI(Object.assign({},req,{accountCode:'unknown'})).status,422);
    assert.strictEqual(sandbox.FINORA_MOBILE_ASK_AI(Object.assign({},req,{period:'invalid'})).status,400);
    assert.strictEqual(sandbox.FINORA_MOBILE_ASK_AI(Object.assign({},req,{sessionTicket:''})).success,false);
    aiPrivacy={hideIncome:true,aiEnabled:true};
    assert.strictEqual(sandbox.FINORA_MOBILE_ASK_AI(req).status,403);
    aiPrivacy={hideIncome:false,aiEnabled:false};
    assert.strictEqual(sandbox.FINORA_MOBILE_GET_AI_BRIEF(req).status,403);
    const independent=sandbox.FINORA_MOBILE_GET_INTELLIGENCE(req);
    assert.strictEqual(independent.success,true);assert.strictEqual(independent.data.intelligence.facts['current.netConsumption'].value,210);
    assert.strictEqual(sandbox.FINORA_MOBILE_GET_INTELLIGENCE(Object.assign({},req,{purchaseAmount:'6000'})).status,400);
    aiPrivacy={hideIncome:true,aiEnabled:false};
    const privateIndependent=sandbox.FINORA_MOBILE_GET_INTELLIGENCE(req);
    assert.strictEqual(privateIndependent.success,true);assert.strictEqual(privateIndependent.data.intelligence,undefined);assert.strictEqual(privateIndependent.data.metrics.eligibleIncome,null);
    assert.strictEqual(aiCalls,before,'Invalid scopes, disabled AI and privacy mode cannot call provider');
    aiPrivacy={hideIncome:false,aiEnabled:true};
    sandbox.callGeminiJson_=()=>{aiPrivacy={hideIncome:true,aiEnabled:true};return JSON.stringify(modelReply);};
    assert.strictEqual(sandbox.FINORA_MOBILE_ASK_AI(req).status,409);
  } finally {
    sandbox.verifyRequestAuth_=aiOriginal.auth;sandbox.openFinoraSpreadsheet_=aiOriginal.open;sandbox.readTransactions_=aiOriginal.read;
    sandbox.getMobilePrivacySettings_=aiOriginal.privacy;sandbox.getGeminiConfig_=aiOriginal.config;sandbox.callGeminiJson_=aiOriginal.call;
  }
  console.log('[PASS] Phase 3A.4 grounded AI endpoints, citation boundaries, privacy and fail-closed paths');
  const diagnosticAuth=sandbox.assertOwnerAccess_, diagnosticCfg=sandbox.getGeminiConfig_, diagnosticPrivacy=sandbox.getMobilePrivacySettings_, diagnosticBrief=sandbox.FINORA_MOBILE_GET_AI_BRIEF, diagnosticTicket=sandbox.issueSessionTicket_;
  try {
    let reads=0;
    sandbox.assertOwnerAccess_=()=>{throw Error('Unauthorized');};
    sandbox.getGeminiConfig_=()=>{reads++;return {apiKey:'synthetic-secret'};};
    assert.throws(()=>sandbox.testAiAdvisor(),/Unauthorized/);assert.strictEqual(reads,0);
    sandbox.assertOwnerAccess_=()=>{};
    sandbox.getMobilePrivacySettings_=()=>({hideIncome:true,aiEnabled:true});
    sandbox.issueSessionTicket_=()=>{throw Error('must not issue ticket');};
    assert.strictEqual(sandbox.testAiAdvisor().tested,false);
    sandbox.getMobilePrivacySettings_=()=>({hideIncome:false,aiEnabled:true});
    sandbox.issueSessionTicket_=()=>'synthetic-ticket';
    sandbox.FINORA_MOBILE_GET_AI_BRIEF=()=>({success:true,status:200,data:{headline:'PRIVATE FINANCIAL DATA'}});
    const report=sandbox.testAiAdvisor();
    assert.strictEqual(report.success,true);assert.ok(!JSON.stringify(report).includes('PRIVATE FINANCIAL DATA'));assert.ok(!JSON.stringify(report).includes('synthetic-secret'));
  } finally {sandbox.assertOwnerAccess_=diagnosticAuth;sandbox.getGeminiConfig_=diagnosticCfg;sandbox.getMobilePrivacySettings_=diagnosticPrivacy;sandbox.FINORA_MOBILE_GET_AI_BRIEF=diagnosticBrief;sandbox.issueSessionTicket_=diagnosticTicket;}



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
  propStore.FINORA_COMPANION_ENABLED = 'FALSE';
  const cfgLocked = sandbox.parseCompanionConfigFromContext_([]);
  assert.strictEqual(cfgLocked.enabled, false);
  assert.strictEqual(cfgLocked.serverLockedOff, true);
  const bootLocked = sandbox.getCompanionBootSettingsSafe_();
  assert.strictEqual(bootLocked.enabled, false);
  assert.strictEqual(bootLocked.serverLockedOff, true);
  delete propStore.FINORA_COMPANION_ENABLED;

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
  propStore.FINORA_ALLOWED_EMAILS = 'partner@example.com';
  assert.throws(() => sandbox.assertOwnerAccess_(), /FINORA_ALLOWED_EMAILS/, 'Unlisted user must be rejected');
  sessionState.active = 'partner@example.com';
  assert.doesNotThrow(() => sandbox.assertOwnerAccess_(), 'Allowlisted email should be permitted');
  propStore.WORLD_ALLOWED_USERS='owner@example.com';
  assert.throws(()=>sandbox.assertOwnerAccess_(),/Access restricted/);
  propStore.WORLD_ALLOWED_USERS='owner@example.com, PARTNER@example.com ';
  assert.doesNotThrow(()=>sandbox.assertOwnerAccess_());
  sessionState.active='';
  propStore.FINORA_ALLOW_EMPTY_ACTIVE_USER='TRUE';
  assert.throws(()=>sandbox.assertOwnerAccess_(),/Access restricted/);
  delete propStore.FINORA_ALLOW_EMPTY_ACTIVE_USER;
  delete propStore.WORLD_ALLOWED_USERS;
  delete propStore.FINORA_ALLOWED_EMAILS;
  sessionState.active = 'owner@example.com';
  assert.doesNotThrow(() => sandbox.assertOwnerAccess_(), 'Owner email should be permitted');

  // Phase 1: narrow writes and literal spreadsheet values.
  assert.strictEqual(sandbox.literalSheetValue_('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.strictEqual(sandbox.literalSheetValue_(-500), -500);
  const writes=[];
  let liveRow=['T1','old','protected',10];
  let formulaRow=['','','=A1',''];
  const narrowSheet={getRange:(r,c,h,w)=>({getValues:()=>[liveRow.slice()],getFormulas:()=>[formulaRow.slice()],setValues:vals=>writes.push({c,w,vals})})};
  sandbox.writeChangedTxnCells_(narrowSheet,2,liveRow.slice(),['T1','=text','protected',20],{1:true,3:true},0);
  assert.strictEqual(writes.length,2);
  assert.strictEqual(writes[0].vals[0][0],"'=text");
  assert.throws(()=>sandbox.writeChangedTxnCells_(narrowSheet,2,liveRow.slice(),['T1','old','new',10],{2:true},0),/formula-owned/);
  const stale=liveRow.slice(); liveRow[1]='newer';
  assert.throws(()=>sandbox.writeChangedTxnCells_(narrowSheet,2,stale,['T1','next','protected',10],{1:true},0),/changed during edit/);
  assert.strictEqual(writes.length,2,'conflict must not write');
  sessionState.effective='';
  assert.throws(()=>sandbox.assertOwnerAccess_(),/Unauthorized/);
  sessionState.effective='owner@example.com';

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
  const gapIntegrity = sandbox.applyWaterfallToIntegrity_(baseIntegrity, { reconciliationGap: 500, differences: 1 });
  assert.strictEqual(gapIntegrity.isReconciled, false);
  assert.strictEqual(gapIntegrity.urgentActionableCount, 0, 'Bank cash timing variance should not inflate urgent "to Fix" transaction count');

  const mockHeaders = ['Transaction ID', 'DateTime', 'Amount', 'Bank', 'Account Type', 'Merchant', 'Category', 'User Notes', 'Type', 'Instrument', 'Account', 'Card Name', 'Is Recurring', 'Is Internal Transfer'];
  const mockIdx = sandbox.buildHeaderIndex_(mockHeaders);
  const mockRow = ['T-9', '2026-12-01', -500, 'Bank', 'Savings', 'Card Bill', 'Credit card payments', '', 'card_payment', 'UPI', 'BANK_A', '', false, true];
  const flagChanges = [];
  const setCell = (col, val) => { mockRow[col] = val; };
  sandbox.applyTypeFlagsToRowArray_(mockRow, mockIdx, 'income', mockHeaders.length, setCell, flagChanges, false);
  assert.strictEqual(mockRow[13], false, 'Switching from card_payment to income must clear isInternalTransfer');
  assert.strictEqual(mockRow[2], 500, 'Switching from expense/card_payment to income must flip amount sign');
  assert.ok(flagChanges.some(c => c.field === 'amount'), 'Sign flip must be recorded in changedFields');

  // 5b. Gemini verification summary, AI Action Queue & AI Run Log parsers
  const gemSummary = sandbox.summarizeGeminiVerification_([
    { verifiedByGemini: 'Verified (Email)', isExcluded: false },
    { verifiedByGemini: 'SMS_ONLY (Checked)', isExcluded: false },
    { verifiedByGemini: 'Pending Email', isExcluded: false },
    { verifiedByGemini: '', isExcluded: false },
    { verifiedByGemini: 'Verified (Email)', isExcluded: true }
  ], 2);
  assert.strictEqual(gemSummary.verifiedEmailCount, 1);
  assert.strictEqual(gemSummary.smsCheckedCount, 1);
  assert.strictEqual(gemSummary.pendingEmailCount, 1);
  assert.strictEqual(gemSummary.uncheckedCount, 1);
  assert.strictEqual(gemSummary.pendingQueueCount, 2);

  const mockQueueSheet = {
    getLastRow: () => 3,
    getDataRange: () => ({
      getValues: () => [
        ['Queue ID', 'Run ID', 'Queued At (IST)', 'Action Type', 'Transaction ID', 'Canonical Txn ID', 'Field', 'Old Value', 'New Value', 'Reason', 'Evidence / Source Ref', 'Status', 'Executed At (IST)', 'Script Notes'],
        ['AQ-001', 'RUN-1', '2026-12-10 08:00', 'FIELD_UPDATE', 'TXN-10', '', 'Category', 'Uncategorized', 'Utilities', 'Matched utility pattern', 'Email ref 1', 'PENDING', '', 'Awaiting tap'],
        ['AQ-000', 'RUN-0', '2026-12-09 08:00', 'ARCHIVE_DUPLICATE', 'TXN-09', 'TXN-08', 'Validation Flag', 'VALID', 'REJECTED', 'Duplicate SMS+Email', 'Email ref 0', 'EXECUTED', '2026-12-09 09:00', 'Auto applied']
      ]
    })
  };
  const mockRunSheet = {
    getLastRow: () => 2,
    getDataRange: () => ({
      getValues: () => [
        ['Run ID', 'Run Date (IST)', 'Run Status', 'Rows Scanned', 'Email Verified', 'Auto-Fixed', 'Flagged / Needs Tap', 'Pending Watchlist', 'Rule Proposals', 'Key Insights / Notes'],
        ['RUN-1', '2026-12-10 08:05', 'COMPLETED', 42, 35, 2, 1, 'TXN-11', '', 'All primary utility bills matched email statements.']
      ]
    })
  };
  const mockSs = {
    getSheetByName: name => {
      if (name === 'AI Action Queue') return mockQueueSheet;
      if (name === 'AI Run Log') return mockRunSheet;
      return null;
    }
  };
  const parsedQueue = sandbox.readAiActionQueue_(mockSs, []);
  const parsedRuns = sandbox.readAiRunLog_(mockSs, []);
  assert.strictEqual(parsedQueue.length, 2);
  assert.strictEqual(parsedQueue[0].queueId, 'AQ-000');
  assert.strictEqual(parsedQueue[1].queueId, 'AQ-001');
  assert.strictEqual(parsedQueue[1].isPending, true);
  assert.strictEqual(parsedRuns.length, 1);
  assert.strictEqual(parsedRuns[0].runId, 'RUN-1');
  assert.strictEqual(parsedRuns[0].emailVerified, 35);
  assert.ok(String(wealthFinal.basisNote || '').includes('Contributions'), 'Wealth basisNote must clarify contributions vs returns');

  // 5c. Chunked CacheService roundtrip & epoch invalidation
  const bigFastPayload = { period: '2026-12', transactions: Array.from({ length: 1200 }, (_, i) => ({ transactionId: 'T-' + i, note: 'sample-synthetic-row-' + i })) };
  const wroteFast = sandbox.writeChunkedFastCache_('finora_test_chunk', bigFastPayload);
  const readFast = sandbox.readChunkedFastCache_('finora_test_chunk');
  assert.strictEqual(wroteFast, true, 'Large fast overview payload should chunk across CacheService keys');
  assert.ok(readFast && readFast.transactions.length === 1200, 'readChunkedFastCache_ must reassemble chunked payload accurately');
  const epBefore = sandbox.getMobileCacheEpoch_();
  sandbox.bumpMobileCacheEpoch_();
  const epAfter = sandbox.getMobileCacheEpoch_();
  assert.notStrictEqual(epAfter, epBefore, 'bumpMobileCacheEpoch_ must change epoch to invalidate cached fast boots');

  // 5d. Data Health noise suppression, Investment Holdings summary, Dynamic Prompts & Proposed Edits sanitizer
  const reviewSuppressed = sandbox.buildReviewCases_(
    [{ transactionId: 'T-OK', sourceId: 'SRC-DONE', reviewStatus: 'Approved', validationFlag: 'VALID', needsReview: false, isExcluded: false, txnType: 'refund', category: 'Refunds', categoryKey: 'refunds', dateStr: '2026-12-08', signedAmount: 200 }],
    [
      { sourceId: 'SRC-DONE', parseStatus: 'PARSE_FAILED', archived: false, processingError: 'Old error' },
      { sourceId: 'SRC-OPEN', parseStatus: 'PARSE_FAILED', archived: false, processingError: 'Real failure' }
    ],
    { refunds: true },
    false
  );
  assert.strictEqual(reviewSuppressed.groups.source_parse_failure.length, 1, 'Source Log PARSE_FAILED linked to Approved/VALID txn must be suppressed');
  assert.strictEqual(reviewSuppressed.groups.source_parse_failure[0].sourceId, 'SRC-OPEN');

  const invIntegrity = sandbox.buildDataIntegritySummary_(
    [
      { transactionId: 'T-INV', txnType: 'investment', isInvestment: true, reviewStatus: 'Approved', validationFlag: 'VALID', needsReview: false, isExcluded: false, accountCode: '', accountLabel: '', signedAmount: 6853, merchantDisplay: 'Unspecified', categoryKey: 'investment & savings', category: 'Investment & savings', dateStr: '2026-12-07' },
      { transactionId: 'T-EXP', txnType: 'expense', isInvestment: false, reviewStatus: 'Approved', validationFlag: 'VALID', needsReview: false, isExcluded: false, accountCode: '', accountLabel: '', signedAmount: -500, merchantDisplay: 'Cafe Demo', categoryKey: 'food & dining', category: 'Food & dining', dateStr: '2026-12-08' }
    ],
    [], { groups: {} }, null, [], []
  );
  const unmappedGroupTest = invIntegrity.structuredGroups.find(g => g.key === 'unmapped_accounts');
  assert.strictEqual(unmappedGroupTest.count, 1, 'Approved external investment rows without bank accountCode must not trigger Unmapped Account alerts');
  assert.strictEqual(unmappedGroupTest.items[0].transactionId, 'T-EXP');

  const mockHoldingsSs = {
    getSheetByName: name => (name === 'Investment Holdings' ? {
      getLastRow: () => 2,
      getDataRange: () => ({
        getValues: () => [
          ['Holding ID', 'Asset Name', 'Asset Type', 'Match Keywords', 'Ledger Contributions (Cost)', 'Current Market Value', 'Gain / Loss', 'Return (%)', 'Valuation Updated At', 'Notes'],
          ['HLD-1', 'NPS Tier-1', 'NPS', 'NPS,Protean', 0, 7500, 647, 9.4, '2026-12-10', 'Synthetic test']
        ]
      })
    } : null)
  };
  const portSummary = sandbox.buildHoldingsPortfolioSummary_(mockHoldingsSs, [
    { transactionId: 'T-NPS1', txnType: 'investment', isInvestment: true, isExcluded: false, merchantDisplay: 'Protean NPS', signedAmount: 6853, dateStr: '2026-12-07', category: 'Investment & savings', accountCode: '' },
    { transactionId: 'T-SIP2', txnType: 'investment', isInvestment: true, isExcluded: false, merchantDisplay: 'Index SIP', signedAmount: -5000, dateStr: '2026-12-05', category: 'Investment & savings', accountCode: 'BANK_A' }
  ], []);
  assert.strictEqual(portSummary.holdings[0].contributedCost, 6853);
  assert.strictEqual(portSummary.holdings[0].gainLoss, 647);
  assert.strictEqual(portSummary.untrackedContributions.length, 1, 'Unmatched SIP should surface in untrackedContributions');

  const dynPrompt = sandbox.formatConfigurablePromptAddendum_([
    { key: 'AI Prompt — Global Rules', value: 'Keep currency concise.' },
    { key: 'AI Prompt — Ask Panda Rules', value: 'Suggest holdings tracking for NPS.' }
  ], 'ask');
  assert.ok(dynPrompt.includes('Keep currency concise.') && dynPrompt.includes('Suggest holdings tracking for NPS.'));

  const sanitizedEdits = sandbox.sanitizeProposedEdits_([
    { target: 'UPDATE_TXN', label: 'Update NPS', transactionId: '202612-048', updates: { merchantCleaned: 'Protean NPS', badField: 'drop' }, reason: 'Clean' },
    { target: 'UPDATE_TXN', label: 'Reject unverified ID', transactionId: '999999-999', updates: { category: 'Food' }, reason: 'Nope' },
    { target: 'UPSERT_HOLDING', label: 'Track NPS', assetName: 'Protean NPS', contributedCost: 6853, currentValue: 7100 },
    { target: 'BULK_DISMISS_SOURCES', label: 'Clear stale', clearAllFailed: true }
  ], {}, 'Update 202612-048 merchant to Protean NPS');
  assert.strictEqual(sanitizedEdits.length, 3, 'Unverified/unmentioned transaction ID edit must be dropped while explicit ID, holding & bulk cleanup pass');
  assert.strictEqual(sanitizedEdits[0].updates.badField, undefined, 'Disallowed field names must be stripped from UPDATE_TXN');

  // Execute FINORA_MOBILE_BULK_RESOLVE_SOURCES against mocked sheets
  const srcTable = [
    ['Source ID', 'Received At', 'Source Type', 'Sender', 'Subject', 'Raw Body', 'Source Hash', 'Parser Version', 'Parse Status', 'Extracted Amount', 'Extracted Date', 'Extracted Date Precision', 'Extracted Account/Card Identifier', 'Extracted Merchant', 'Extracted Reference No', 'Linked Txn ID', 'Ingested At', 'Processing Error', 'Archived Flag', 'Notes'],
    ['SRC-LNK', '2026-12-08', 'EMAIL', '', '', '', 'h1', 'v1', 'PARSE_FAILED', '', '', '', '', '', '', '', '', 'err', false, ''],
    ['SRC-NOISE', '2026-11-29', 'EMAIL', '', '', '', 'h2', 'v1', 'PARSE_FAILED', '', '', '', '', '', '', '', '', 'err', false, ''],
    ['SRC-DONE', '2026-11-01', 'EMAIL', '', '', '', 'h3', 'v1', 'PARSE_FAILED', '', '', '', '', '', '', '', '', 'err', true, 'already']
  ];
  const txnTable = [
    ['Transaction ID', 'DateTime', 'Amount', 'Bank', 'Account Type', 'Merchant', 'Category', 'User Notes', 'Type', 'Instrument', 'Account', 'Card Name', 'Is Recurring', 'Is Internal Transfer', 'Needs Review', 'Counterparty', 'Ref No', 'Balance', 'Source Email', 'Parser Version', 'Review Status', 'Review Reason', 'Reviewed By', 'Reviewed At', 'Rule Applied', 'Rule Type', 'Category Confidence', 'Validation Flag', 'Created At', 'Last Updated At', 'Source ID'],
    ['202612-047', '2026-12-08 00:35:27', 232, 'Amazon Pay', 'Wallet', 'Amazon', 'Refunds', '', 'refund', 'Wallet', 'WAL_A', '', false, false, false, '', '', '', '', '', 'Approved', '', '', '', '', '', 1, 'VALID', '2026-12-08', '2026-12-08', 'SRC-LNK']
  ];
  const changeRows = [];
  const createdSheets = {};
  const makeMockSheet = (rows, extra) => Object.assign({
    getLastRow: () => rows.length,
    getLastColumn: () => rows[0].length,
    getMaxRows: () => Math.max(1000, rows.length),
    insertRowsAfter: () => {},
    setFrozenRows: () => {},
    getDataRange: () => ({ getValues: () => rows, getFormulas: () => rows.map(r => r.map(() => '')) }),
    getRange: (r, c, nr, nc) => ({
      getValues: () => rows.slice(r - 1, r - 1 + (nr || 1)).map(row => row.slice(c - 1, c - 1 + (nc || 1))),
      getFormulas: () => rows.slice(r - 1, r - 1 + (nr || 1)).map(row => row.slice(c - 1, c - 1 + (nc || 1)).map(() => '')),
      setValue: v => { rows[r - 1][c - 1] = v; },
      setValues: arr => { arr.forEach((rowVals, idx) => { while (rows.length < r + idx) rows.push([]); rowVals.forEach((val, j) => { rows[r - 1 + idx][c - 1 + j] = val; }); }); },
      setFontWeight: () => {}
    }),
    appendRow: r => { rows.push(r); changeRows.push(r); }
  }, extra || {});
  const changeTable = [['Change ID', 'Timestamp', 'Transaction ID', 'Target Table', 'Actor', 'Action', 'Field', 'Old Value', 'New Value', 'Reason', 'Request ID']];
  const bulkMockSs = {
    getUrl: () => 'https://example.invalid/sheet',
    getSheetByName: name => {
      if (name === 'Source Log') return makeMockSheet(srcTable);
      if (name === 'Transaction Log') return makeMockSheet(txnTable);
      if (name === 'Change Log') return makeMockSheet(changeTable);
      if (name === 'Categories') return makeMockSheet([['Category Name'], ['Refunds']]);
      return createdSheets[name] || null;
    },
    insertSheet: name => {
      const sh = makeMockSheet([['Holding ID', 'Asset Name', 'Asset Type', 'Match Keywords', 'Ledger Contributions (Cost)', 'Current Market Value', 'Gain / Loss', 'Return (%)', 'Valuation Updated At', 'Notes']]);
      createdSheets[name] = sh;
      return sh;
    }
  };
  const bulkTicket = 'bulk-test-ticket';
  cacheStore['finora_ticket_' + bulkTicket] = '1';
  sandbox.LockService = { getScriptLock: () => ({ waitLock: () => {}, hasLock: () => true, releaseLock: () => {} }) };
  sandbox.Session = { getActiveUser: () => ({ getEmail: () => 'owner@example.com' }), getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) };
  sandbox.SpreadsheetApp = { flush: () => {}, openById: () => bulkMockSs };
  propStore.FINORA_SPREADSHEET_ID = 'mock-id';
  sandbox.FINORA_MOBILE_GET_BOOTSTRAP = () => ({ success: true, data: { period: '2026-12', transactions: [] } });
  const bulkRes = sandbox.FINORA_MOBILE_BULK_RESOLVE_SOURCES({
    sessionTicket: bulkTicket,
    requestId: 'req-bulk-1',
    clearAllFailed: true
  });
  assert.strictEqual(bulkRes.success, true, 'FINORA_MOBILE_BULK_RESOLVE_SOURCES must succeed cleanly: ' + bulkRes.error);
  assert.strictEqual(bulkRes.data.updatedCount, 2, 'Should archive only the 2 unarchived PARSE_FAILED rows');
  assert.strictEqual(srcTable[1][8], 'RESOLVED', 'Linked failed source must resolve to RESOLVED');
  assert.strictEqual(srcTable[2][8], 'NON_FINANCIAL_IGNORED', 'Unlinked failed source must become NON_FINANCIAL_IGNORED');
  assert.strictEqual(srcTable[1][18], true);
  assert.strictEqual(srcTable[2][18], true);

  // Execute FINORA_MOBILE_UPSERT_HOLDING auto-creating Investment Holdings with formulas
  const holdRes = sandbox.FINORA_MOBILE_UPSERT_HOLDING({
    sessionTicket: bulkTicket,
    requestId: 'req-hold-1',
    assetName: 'Protean NPS',
    assetType: 'NPS',
    matchKeywords: 'Protean,NPS',
    contributedCost: 6853,
    currentValue: 7200,
    notes: '=Test NPS valuation'
  });
  assert.strictEqual(holdRes.success, true, 'FINORA_MOBILE_UPSERT_HOLDING must succeed cleanly: ' + holdRes.error);
  assert.ok(createdSheets['Investment Holdings'], 'FINORA_MOBILE_UPSERT_HOLDING should auto-create Investment Holdings tab');
  const hRows = createdSheets['Investment Holdings'].getDataRange().getValues();
  assert.strictEqual(hRows[1][1], 'Protean NPS');
  assert.strictEqual(hRows[1][9], "'=Test NPS valuation");
  assert.strictEqual(hRows[1][6], '=F2-E2');
  assert.strictEqual(hRows[1][7], '=IF(E2>0,(F2-E2)/E2*100,0)');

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
    () => teSandbox.finoraAuthorize({}, 'ingest', { isHttp: true }),
    /WEB_APP_SECRET/,
    'HTTP request must fail closed when WEB_APP_SECRET is unset'
  );
  assert.doesNotThrow(
    () => teSandbox.finoraAuthorize({}, 'health', { isHttp: true }),
    'Health endpoint should remain accessible without secret when unset'
  );
  teProps.WEB_APP_SECRET = 'super-secret-123';
  assert.throws(() => teSandbox.finoraAuthorize({ token: 'wrong' }, 'ingest', { isHttp: true }), /Unauthorized/);
  assert.doesNotThrow(() => teSandbox.finoraAuthorize({ token: 'super-secret-123' }, 'ingest', { isHttp: true }));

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
    querySelectorAll: () => [],
    focus: () => {},
    getClientRects: () => [{}],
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
  const identityStart=script.indexOf('    function finoraCompassSvg('),identityEnd=script.indexOf('    function workspaceAssemblyHtml(',identityStart);
  assert.ok(identityStart>=0&&identityEnd>identityStart,'Shared compass identity missing');
  const companionSlice = script.slice(identityStart,identityEnd)+'\n'+script.slice(idx);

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
    openAskFinoraSheet: () => {},
    askFinoraQuick: () => {},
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
  assert.strictEqual(ctrl.getFloatingPreference(), false, 'Existing companion configuration does not opt in to floating UI');
  assert.strictEqual(docAttrs['data-floating-companion'], 'false');
  ctrl.togglePopover();
  assert.strictEqual(elements.companionPopover.hidden, true, 'Hidden companion cannot open a floating popover');
  assert.strictEqual(ctrl._test.isIdlePromptSuppressed(), true);
  ctrl.setFloatingPreference(true);
  assert.strictEqual(storage.finora_floating_companion_v1, 'true');
  assert.strictEqual(docAttrs['data-floating-companion'], 'true');
  ctrl.setFloatingPreference(false);
  assert.strictEqual(docAttrs['data-floating-companion'], 'false');
  ctrl.setFloatingPreference(true); // Exercise the optional legacy dock below.
  assert.strictEqual(docAttrs['data-finora-identity'],'compass','Compass should be default');
  assert.strictEqual((sandbox.finoraCompassSvg().match(/class="finora-compass-petal"/g)||[]).length,4);
  const dims={totalAllocated:100,dimensions:[{key:'security',sharePct:50},{key:'growth',sharePct:25},{key:'living',sharePct:25},{key:'giving',sharePct:0}]};
  const intensity=sandbox.finoraCompassAllocations(dims,false);
  assert.ok(intensity.security>intensity.growth&&intensity.growth>intensity.giving);
  assert.equal(sandbox.finoraCompassAllocations(dims,true).security,.18);
  assert.equal(sandbox.finoraCompassAllocations({totalAllocated:100,dimensions:[]},false).security,.18);
  sandbox.setFinoraIdentityMode('classic');assert.strictEqual(docAttrs['data-finora-identity'],'classic');
  sandbox.setFinoraIdentityMode('minimal');assert.strictEqual(docAttrs['data-finora-identity'],'minimal');
  assert.ok(sandbox.renderAssistantIdentity('hero','minimal','processing').includes('data-assistant-visual="minimal"'));
  assert.ok(sandbox.renderAssistantIdentity('compact','classic','ready').includes('finora-classic-mark'));
  assert.ok(sandbox.renderAssistantIdentity('hero','compass','idle').includes('finora-compass-svg'));
  assert.ok(sandbox.renderAssistantIdentity('hero','invalid','invalid').includes('data-assistant-state="idle"'));
  sandbox.state.askBusy=true;assert.strictEqual(sandbox.assistantVisualState(),'processing');
  sandbox.state.askBusy=false;sandbox.state.askVisualState='ready';assert.strictEqual(sandbox.assistantVisualState(),'ready');
  sandbox.setAssistantMotionPreference(false);assert.strictEqual(docAttrs['data-assistant-motion'],'false');
  sandbox.setAssistantMotionPreference(true);assert.strictEqual(docAttrs['data-assistant-motion'],'true');
  assert.strictEqual(ctrl._test.loadMergedConfig({idleDelaySeconds:1},true).idleDelaySeconds,15,'Incoming preferences still use bounds');
  assert.strictEqual(ctrl._test.loadMergedConfig({enabled:true,serverLockedOff:true},true).enabled,false,'Server lock must win');
  assert.ok(Array.isArray(ctrl._test.loadMergedPrefs({notes:null},true).notes),'Incoming notes are normalized');
  sandbox.setFinoraIdentityMode('compass');assert.strictEqual(docAttrs['data-finora-identity'],'compass');

  // Phase 0: 10-Animation Soft-3D SVG rig + sleeping garden + sidebar safe-bounds clamping
  const svg = ctrl._test.buildPandaSvg('test');
  ['pSkin_test', 'pBelly_test', 'pPatch_test', 'pNose_test', 'pBlush_test', 'panda-leg-l', 'panda-leg-r', 'panda-head-grp', 'panda-arm-l', 'panda-arm-r', 'panda-eyes-happy', 'panda-mouth-yawn', 'panda-prop-sleep-garden', 'panda-prop-dup', 'panda-prop-think', 'panda-prop-capsule', 'panda-prop-mag', 'panda-prop-leaf', 'panda-prop-zzz', 'panda-prop-sparkle'].forEach(cls => {
    assert.ok(svg.includes(cls), 'Missing soft-3D SVG rig part: ' + cls);
  });
  assert.ok(indexHtml.includes('max-height: 960px'), 'Chat prompts-wrap must not clip at 260px');
  const clamped = ctrl._test.clampDockCoords(10, 20);
  assert.ok(clamped.left >= 248, 'Panda left coord must never overlap 236px desktop sidebar: got ' + clamped.left);
  assert.ok(clamped.top >= 74, 'Panda top coord must clear topbar: got ' + clamped.top);
  const originalQuery = sandbox.document.querySelector;
  const originalRoot = sandbox.document.documentElement;
  const dock = elements.finoraCompanionWrap;
  dock.offsetWidth=56; dock.offsetHeight=56;
  dock.getBoundingClientRect=()=>({left:parseFloat(dock.style.left)||1000,top:parseFloat(dock.style.top)||600,width:56,height:56});
  sandbox.window.innerWidth=1280; sandbox.window.innerHeight=800;
  originalRoot.clientWidth=1264; originalRoot.clientHeight=800;
  sandbox.document.querySelector=sel => ({
    '.desktop-sidebar': {width:236,right:236},
    '.topbar': {height:80,bottom:80},
    '.fab': {left:1196,right:1244,top:732,bottom:780,width:48,height:48}
  }[sel] ? {getBoundingClientRect:()=>({
    '.desktop-sidebar': {width:236,right:236},
    '.topbar': {height:80,bottom:80},
    '.fab': {left:1196,right:1244,top:732,bottom:780,width:48,height:48}
  }[sel])} : null);
  const leftEdge=ctrl._test.clampDockCoords(-1000,-1000,dock);
  const rightEdge=ctrl._test.clampDockCoords(9000,9000,dock);
  assert.ok(leftEdge.left>=252 && leftEdge.top>=92,'Desktop dock must avoid sidebar and header');
  assert.ok(rightEdge.left+56<=1244,'Desktop dock must avoid scrollbar and preserve 20px margin');
  assert.ok(rightEdge.top+56<=720,'Dock must not cover quick add');
  const home=ctrl._test.dockHomeCoords(dock);
  assert.strictEqual(home.left,1124,'Guardian home should sit 16px left of quick add');
  assert.ok(Math.abs(home.top+28-756)<=8,'Guardian should align with quick add center');
  const button=elements.btnCopilot;
  ctrl.resetDockPos();
  const emit=(event,props={})=>(button._listeners[event]||[]).forEach(fn=>fn(Object.assign({pointerId:1,pointerType:'mouse',button:0,isPrimary:true,clientX:home.left+28,clientY:home.top+28,cancelable:true,preventDefault(){}},props)));
  emit('pointerdown');
  emit('pointermove',{clientX:home.left+28-400,clientY:home.top+28-250});
  emit('pointerup');
  assert.strictEqual(parseFloat(dock.style.left),home.left-400,'Drag should stay exactly where released, no edge snap');
  assert.strictEqual(parseFloat(dock.style.top),home.top-250);
  assert.strictEqual(ctrl.wasRecentlyDragged(),true,'Drag must suppress accidental chat opening');
  assert.strictEqual(ctrl._test.maybeReturnDockHome(Date.now()+10000),false,'Do not return before idle delay');
  emit('pointerenter');
  assert.strictEqual(ctrl._test.maybeReturnDockHome(Date.now()+65000),false,'Never relocate while pointer is hovering');
  emit('pointerleave');
  assert.strictEqual(ctrl._test.maybeReturnDockHome(Date.now()+65000),true,'Return home after assistant inactivity');
  assert.strictEqual(parseFloat(dock.style.left),home.left);
  assert.strictEqual(parseFloat(dock.style.top),home.top);

  sandbox.window.innerWidth=360; sandbox.window.innerHeight=640;
  originalRoot.clientWidth=360; originalRoot.clientHeight=640;
  sandbox.document.querySelector=sel=>sel==='.bottom-nav'?{getBoundingClientRect:()=>({height:64,top:576})}:null;
  const mobileEdge=ctrl._test.clampDockCoords(9000,9000,dock);
  assert.ok(mobileEdge.left+56<=340 && mobileEdge.top+56<=556,'Mobile dock stays within safe visible viewport above bottom navigation');
  sandbox.window.visualViewport={width:320,height:450,offsetLeft:0,offsetTop:0};
  const zoomed=ctrl._test.clampDockCoords(9000,9000,dock);
  assert.ok(zoomed.left+56<=300 && zoomed.top+56<=430,'Dock honors visual viewport');
  delete sandbox.window.visualViewport; delete sandbox.window.innerWidth; delete sandbox.window.innerHeight;
  delete originalRoot.clientWidth; delete originalRoot.clientHeight;
  sandbox.document.querySelector=originalQuery;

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
  assert.strictEqual(sandbox.state.askThread[1].data.model, 'FINORA Assistant');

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
  const storage = Object.assign({}, o.initialStorage || {});
  const sandbox = {
    performance,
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
        FINORA_MOBILE_GET_BOOTSTRAP: () => { sandbox.__bootCalled = true; },
        FINORA_MOBILE_GET_AI_BRIEF: () => {}
      }
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(fullScript, sandbox);
  if ((o.readyState || 'loading') === 'loading') {
    assert.ok(docListeners.DOMContentLoaded && docListeners.DOMContentLoaded.length > 0, 'DOMContentLoaded listener missing');
    docListeners.DOMContentLoaded.forEach(fn => fn());
  }
  assert.strictEqual(docAttrs['data-surface'], o.expectedSurface || 'obsidian', 'Default Obsidian Black; saved surface preferences must win');
  assert.strictEqual(docAttrs['data-theme'], o.expectedTheme || 'dark', 'Saved light preference must win');
  assert.strictEqual(vm.runInContext('state.surfaceTheme', sandbox), o.expectedSurface || 'obsidian');
  assert.strictEqual(vm.runInContext('(() => { const saved=state.surfaceTheme; const result=applySurfaceTheme("invalid"); applySurfaceTheme(saved); return result; })()', sandbox), 'obsidian', 'Invalid surface falls back to Obsidian Black');
  assert.strictEqual(docAttrs['data-companion-active'], 'true', 'data-companion-active should be true after boot');
  assert.strictEqual(sandbox.__bootCalled, true, 'FINORA_MOBILE_GET_BOOTSTRAP should have been called on boot');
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
  // Chart guide uses unified Panda naming (no FINORA AI) & askFinoraQuick immediate mode works
  vm.runInContext('state.period = "2026-12"; openChartGuideSheet("flow");', sandbox);
  assert.ok(elCache.sheetFooter && elCache.sheetFooter.innerHTML.includes('Ask FINORA'), 'Chart guide should use approved Ask FINORA label');
  assert.ok(!elCache.sheetFooter.innerHTML.includes('FINORA AI'), 'Rendered sheet footer should not show stale FINORA AI branding');
  assert.doesNotThrow(() => {
    vm.runInContext('askFinoraQuick("Test summary", { autoType: false });', sandbox);
  }, 'askFinoraQuick with autoType: false should execute cleanly');
  // Test interactive story-driven Continue Story / Ask Follow-Up flow
  assert.strictEqual(typeof sandbox.openBriefFollowUpStory, 'function', 'openBriefFollowUpStory should exist');
  const thread = vm.runInContext('state.period = "2026-12"; openBriefFollowUpStory(); state.askThread;', sandbox);
  assert.ok(thread.length === 2, 'openBriefFollowUpStory should seed user + Panda story turns');
  assert.strictEqual(thread[1].data.model, 'FINORA Assistant');
  assert.ok(Array.isArray(thread[1].data.followUpQuestions) && thread[1].data.followUpQuestions.length >= 3, 'Should provide interactive story follow-up branches');
  // Static close button uses single × (no Done × duplicate) and zero FINORA AI user labels remain in JS templates
  const srcAfterBtnClose = indexHtml.match(/id="btnCloseSheet"[^>]*>([^<]+)</);
  assert.ok(srcAfterBtnClose && srcAfterBtnClose[1].trim() === '×', '#btnCloseSheet should render single × close button');
  assert.ok(!indexHtml.includes('Deep Dive with FINORA AI'), 'Deep Dive with FINORA AI should be replaced');
  // Light theme contrast, fonts, synchronized loader, distinguishable palettes, and account-filtered analytics
  assert.ok(indexHtml.includes('[data-theme="light"] .ai-brief-card'), 'Light theme override missing for .ai-brief-card');
  assert.ok(indexHtml.includes('family=Inter:') && indexHtml.includes('family=Manrope:') && indexHtml.includes('family=JetBrains+Mono:'), 'Phase 2 font system should be configured');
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
    'tests/transaction-engine/PreflightTests.gs',
    'prompts/gemini/daily-transaction-verifier.md'
  ];
  const leakPattern = /\b(H610|Sarada|Susil|KUMARPAN|RGDA|FROOTLEHFZ|FINORA_PREVIEW_202611|1_XynqCifa)\b/i;
  leakFiles.forEach(f => {
    const content = read(f);
    const m = content.match(leakPattern);
    assert.strictEqual(m, null, 'Potential personal identifier leaked in ' + f + ': ' + (m && m[0]));
    assert.strictEqual(/monthly\s+sip\s+growth/i.test(content), false, 'Misleading SIP growth terminology found in ' + f);
  });

  // Financial Rhythm phases (IST), Gemini badges, Story Transparency, Live Clock separation, AI Action Queue UI
  const uiChecks = vm.runInContext(`
    const rMorning = getFinancialRhythmPhase(new Date('2026-12-10T03:00:00Z')); // 08:30 IST
    const rAfternoon = getFinancialRhythmPhase(new Date('2026-12-10T08:45:00Z')); // 14:15 IST
    const rEvening = getFinancialRhythmPhase(new Date('2026-12-10T13:30:00Z')); // 19:00 IST
    const rNight = getFinancialRhythmPhase(new Date('2026-12-10T18:00:00Z')); // 23:30 IST
    const badgeEmail = renderGeminiVerificationBadge({ verifiedByGemini: 'Verified (Email)' });
    const badgeSms = renderGeminiVerificationBadge({ verifiedByGemini: 'SMS_ONLY (Checked)' });
    const badgePend = renderGeminiVerificationBadge({ verifiedByGemini: 'Pending Email' });

    state.tab = 'home';
    state.period = '2026-12';
    state.viewMode = 'budget_month';
    state.bootstrap = {
      period: '2026-12',
      viewMode: 'budget_month',
      metadata: { generatedAt: '2026-12-10T14:09:00+05:30', accounts: [] },
      recentPeriods: ['2026-12'],
      periodAnalytics: {
        budget_month: {
          '2026-12': {
            previousPeriod: '2026-11',
            isPartialMonth: true,
            comparisonMeta: { label: 'vs Nov 26 · Days 1–10 MTD', elapsedDays: 10 },
            healthScore: { score: 80, grade: 'Strong' },
            salaryBurn: { safeDailyAllowance: 3000 },
            kpis: { eligibleIncome: 100000, netConsumption: 30000, debtService: 0, eligibleInvestments: 20000, operatingSurplus: 50000 },
            wealth: { emergencyReserveMonthsCommitted: 3.5 },
            categories: [],
            story: { summary: 'Balanced month', headline: 'Strong surplus', chapters: [] }
          }
        }
      },
      trajectoryByMode: { budget_month: { months: [] } },
      forecast: { shortfallRisk: false, lowestExpectedBalance: 50000, alerts: [] },
      dataIntegrity: {
        parseSuccessPct: 100, actionableLooseEndsCount: 1, urgentActionableCount: 1, structuredGroups: [],
        geminiVerification: { verifiedEmailCount: 12, smsCheckedCount: 3, pendingEmailCount: 1, uncheckedCount: 0, pendingQueueCount: 1 }
      },
      aiQueue: {
        pendingCount: 1,
        executedCount: 1,
        latestRun: { runId: 'RUN-9', runDate: '2026-12-10 08:05', runStatus: 'COMPLETED', rowsScanned: 16, autoFixed: 1, insights: 'Matched utility invoice via email.' },
        items: [
          { queueId: 'AQ-1', actionType: 'FIELD_UPDATE', transactionId: 'TXN-99', field: 'Category', oldValue: 'Uncategorized', newValue: 'Utilities', reason: 'Utility reference detected', evidenceRef: 'Email alert', status: 'PENDING', isPending: true }
        ]
      },
      review: { groups: {} },
      transactions: [
        { transactionId: 'TXN-99', merchant: 'Demo Electric', category: 'Uncategorized', date: '2026-12-10', period: '2026-12', budgetMonth: '2026-12', txnType: 'expense', signedAmount: -1200, needsReview: true, validationFlag: 'PROVISIONAL', verifiedByGemini: 'Pending Email', reviewReason: 'Confirm purpose' }
      ],
      archivedItems: []
    };
    applyBootstrapData(state.bootstrap, state.bootstrap.metadata);
    const freshnessText = document.getElementById('freshnessLabel').textContent;
    const horizonHtml = document.getElementById('mainView').innerHTML;
    setTemporaryHomeView('classic');
    const homeHtml = document.getElementById('mainView').innerHTML;
    renderIntegrityTab();
    const trustHtml = document.getElementById('mainView').innerHTML;
    closeSheet();
    const cleanAfterSheetClose = document.body.classList.contains('has-open-overlay');
    openCommandPalette();
    const overlayOpenHasCls = document.body.classList.contains('has-open-overlay');
    closeCommandPalette();
    const overlayClosedHasCls = document.body.classList.contains('has-open-overlay');
    ({ rMorning, rAfternoon, rEvening, rNight, badgeEmail, badgeSms, badgePend, freshnessText, horizonHtml, homeHtml, trustHtml, cleanAfterSheetClose, overlayOpenHasCls, overlayClosedHasCls });
  `, sandbox);
  assert.ok(uiChecks.horizonHtml.includes('horizon-stage') && uiChecks.horizonHtml.includes('Classic Overview'), 'Default start view must render Horizon with one-click return to Classic');
  assert.strictEqual(uiChecks.cleanAfterSheetClose, false, 'Closing sheet must clear body.has-open-overlay when no other overlays are open');
  assert.strictEqual(uiChecks.rMorning, 'morning');
  assert.strictEqual(uiChecks.rAfternoon, 'afternoon');
  assert.strictEqual(uiChecks.rEvening, 'evening');
  assert.strictEqual(uiChecks.rNight, 'night');
  assert.ok(uiChecks.badgeEmail.includes('Email Verified'));
  assert.ok(uiChecks.badgeSms.includes('SMS Checked'));
  assert.ok(uiChecks.badgePend.includes('Pending Email'));
  assert.ok(uiChecks.freshnessText.startsWith('Last sync 14:09 IST'), 'Top bar freshness must be labeled Last sync HH:MM IST');
  const compactCases=[
    ['Data OK','Last sync 01:46 IST','Data OK','ok'],
    ['Data OK','Cached · Syncing…','Syncing','sync'],
    ['Data OK','History incomplete · Refresh','Retry','warn'],
    ['3 to Fix','Syncing history…','3 fix · Sync','warn'],
    ['2 Unmapped','Last sync 01:46 IST','2 map','warn'],
    ['3 to Fix','History incomplete · Refresh','3 fix · Retry','warn']
  ];
  for(const [health,freshness,label,tone] of compactCases){
    const result=vm.runInContext('getCompactDataStatus('+JSON.stringify(health)+','+JSON.stringify(freshness)+')',sandbox);
    assert.strictEqual(result.text,label);
    assert.strictEqual(result.tone,tone);
  }
  assert.ok(uiChecks.trustHtml.includes('dataHealthSyncDetail'), 'Mobile freshness details must remain accessible in Data Health');

  assert.ok(uiChecks.homeHtml.includes('id="storyLiveClockTime"') && uiChecks.homeHtml.includes('static-mint-dot'), 'Story banner must show live clock with static mint dot');
  assert.ok(uiChecks.homeHtml.includes('prov-strip-card') && uiChecks.homeHtml.includes('5 classifications'), 'Story Transparency must be collapsible');
  assert.ok(uiChecks.homeHtml.includes('finora-story-equation'), 'Overview must render the deterministic cash bridge');
  assert.ok(uiChecks.homeHtml.includes('phase2-proof') && uiChecks.homeHtml.includes('phase2-equation'), 'Evidence and equation must remain accessible via disclosure');
  const livingChecks = vm.runInContext(
    '(() => {' +
    'const k = {eligibleIncome:100000,netConsumption:30000,debtService:10000,eligibleInvestments:20000,operatingSurplus:40000};' +
    'const savedMask = state.masked; state.masked=false;' +
    'const normal = buildCashBridgeHtml(k,false); const hidden = buildCashBridgeHtml(k,true);' +
    'state.masked=true; const masked = buildCashBridgeHtml(k,false); state.masked=savedMask;' +
    'const previousDensity=getAmbientDensity(); setAmbientDensity("balanced"); const density=getAmbientDensity();' +
    'setAmbientDensity("invalid"); const afterInvalid=getAmbientDensity(); setAmbientDensity(previousDensity);' +
    'const previousSurface=state.surfaceTheme; const slate=applySurfaceTheme("slate"); applySurfaceTheme(previousSurface);' +
    'return {normal,hidden,masked,density,afterInvalid,slate}; })()', sandbox);
  assert.ok(livingChecks.normal.includes('has-debt') && livingChecks.normal.includes('Debt service'), 'Debt must have a separate visual deduction when present');
  assert.ok(livingChecks.normal.includes('40,000') && livingChecks.normal.includes('not bank balance'), 'Period cash flow must be labeled separately from account balance');
  assert.ok(livingChecks.hidden.includes('Private') && !livingChecks.hidden.includes('1,00,000') && !livingChecks.hidden.includes('40,000'), 'Income privacy must hide income and derived surplus');
  assert.ok(!livingChecks.masked.includes('1,00,000') && !livingChecks.masked.includes('40,000') && livingChecks.masked.includes('••••'), 'Mask must cover new visual cash amounts');
  assert.strictEqual(livingChecks.density, 'balanced');
  assert.strictEqual(livingChecks.afterInvalid, 'balanced');
  assert.strictEqual(livingChecks.slate, 'slate');
  assert.ok(rawHtmlForLivingChecks().includes('id="btnSettingsMobile"'), 'Mobile settings must be discoverable');
  assert.ok(rawHtmlForLivingChecks().includes('panda-presence-face'), 'Companion must contain quiet presence layer');
  assert.strictEqual((rawHtmlForLivingChecks().match(/class="presence-particle"/g)||[]).length,9,'Guardian must have exactly nine depth-layered particles');
  assert.ok(rawHtmlForLivingChecks().includes('[data-companion-intensity="subtle"] #btnCopilot .presence-particle:nth-child(n+4)'),'Subtle limits motes to three');
  assert.ok(rawHtmlForLivingChecks().includes('[data-companion-intensity="balanced"] #btnCopilot .presence-particle:nth-child(n+7)'),'Balanced limits motes to six');
  assert.ok(rawHtmlForLivingChecks().includes('body.finora-page-hidden #btnCopilot .panda-presence-field'),'Hidden pages suppress motes');
  assert.ok(rawHtmlForLivingChecks().includes('@keyframes presenceGather'),'Real processing state must gather particles');
  assert.ok(rawHtmlForLivingChecks().includes('function showAssistantHome()') && rawHtmlForLivingChecks().includes('function showAssistantConversation()'),'Assistant navigation must preserve the conversation');
  assert.ok(rawHtmlForLivingChecks().includes('function executeAssistantLocalAction(key)'),'Deterministic discovery CTA must have an actual action');
  assert.ok(rawHtmlForLivingChecks().includes('function renderAssistantGuardian()'),'Chat and dock must share guardian visual language');
  assert.ok(rawHtmlForLivingChecks().includes('let overlayScrollLock = null'),'Modal scroll lock must preserve background position');
  assert.strictEqual(vm.runInContext('buildWelcomeGreeting("Alex",9,false)',sandbox),'Good morning, Alex.');
  assert.strictEqual(vm.runInContext('buildWelcomeGreeting("Alex",14,false)',sandbox),'Good afternoon, Alex.');
  assert.strictEqual(vm.runInContext('buildWelcomeGreeting("Alex",18,false)',sandbox),'Good evening, Alex.');
  assert.strictEqual(vm.runInContext('buildWelcomeGreeting("Alex",23,false)',sandbox),'Welcome back, Alex.');
  assert.strictEqual(vm.runInContext('buildWelcomeGreeting("Alex",9,true)',sandbox),'Good morning.');
  assert.strictEqual(vm.runInContext('buildWelcomeGreeting("",23,false)',sandbox),'Welcome back.');
  assert.ok(rawHtmlForLivingChecks().includes('runWelcomeGreetingOnce(welcomeGreeting)'),'Successful Overview must render personalized welcome without delaying boot');
  assert.ok(rawHtmlForLivingChecks().includes('finora_arrival_seen_v1') && rawHtmlForLivingChecks().includes('arrival-leaving'), 'Greeting must be session-scoped and dismissible');
  assert.ok(rawHtmlForLivingChecks().includes('const contextual = trail.length > 1'), 'Navigation should preserve meaningful drilldown without repeating primary tabs');
  assert.strictEqual(vm.runInContext('getPandaPresence({forecast:{shortfallRisk:true}}).kind',sandbox),'risk');
  assert.strictEqual(vm.runInContext('getPandaPresence({dataIntegrity:{urgentActionableCount:1}}).kind',sandbox),'review');
  assert.strictEqual(vm.runInContext('getPandaPresence({}).kind',sandbox),'quiet');
  assert.strictEqual(vm.runInContext('getPandaPresence({isPartialHistory:true,forecast:{shortfallRisk:true}}).kind',sandbox),'quiet');
  assert.strictEqual(vm.runInContext('getPandaPresence({aiQueue:{items:[{isPending:true}]}}).kind',sandbox),'review');
  function rawHtmlForLivingChecks() { return read('src/mobile-app/Index.html'); }

  assert.ok(uiChecks.trustHtml.includes('Gemini Daily Verifier') && uiChecks.trustHtml.includes('aqPurpose_AQ-1') && uiChecks.trustHtml.includes('revPurpose_TXN-99'), 'Trust Centre must render Gemini Verifier, AI Action Queue Purpose field & pending review Purpose input');
  assert.strictEqual(uiChecks.overlayOpenHasCls, true, 'Opening command palette must set body.has-open-overlay');
  assert.strictEqual(uiChecks.overlayClosedHasCls, false, 'Closing command palette must clear body.has-open-overlay');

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
    window.google.script.run.FINORA_MOBILE_GET_AI_BRIEF = function() {};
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
  assert.ok(briefRes.loadingHtml.includes('skeleton-line') && briefRes.loadingHtml.includes('Live Verified Pulse'), 'AI Brief loading state should render compact Live Verified Pulse inside #homeAiBriefSlot');
  assert.ok(briefRes.loadingHtml.includes('AI queue pending tap'), 'AI Brief loading state should surface live AI queue status instead of blank boxes');
  assert.ok(!briefRes.loadingHtml.includes('width:82%'), 'AI Brief loading state should omit tall multi-column grey skeleton placeholders');
  assert.ok(briefRes.finalHtml.includes('homeAiHeadlineText') && briefRes.finalHtml.includes('brief-reveal-step'), 'AI Brief arrival should patch #homeAiBriefSlot in-place with typewriter headline and staggered sections');

  vm.runInContext('typewriteIntoElement(document.getElementById("homeAiHeadlineText"), "Hello FINORA", { prefix: "✦ ", instant: true });', sandbox);
  assert.strictEqual(elCache.homeAiHeadlineText.textContent, '✦ Hello FINORA');

  // Non-blocking fonts, ECharts preload, double-render fix & Two-Phase Async Progressive Boot
  const rawHtml = read('src/mobile-app/Index.html');
  assert.ok(rawHtml.includes('rel="preload" as="script"') && rawHtml.includes('echarts@5.6.0'), 'ECharts should preload asynchronously in <head>');
  assert.ok(rawHtml.includes('media="print" onload="this.media=\'all\'"'), 'Google Fonts stylesheet must be non-blocking');
  ['dark', 'light'].forEach(th => {
    ['morning', 'afternoon', 'evening', 'night'].forEach(ph => {
      const sel = `[data-theme="${th}"][data-rhythm="${ph}"] body`;
      assert.ok(rawHtml.includes(sel), 'Missing Financial Rhythm CSS rule: ' + sel);
    });
  });
  assert.ok(!/data-rhythm="(?:morning|afternoon|evening|night)"\]\s*body\s*\{[^}]*at\s+1[0-8]%\s+0%/i.test(rawHtml), 'Financial Rhythm backdrop must stay clear of the top-left navbar seam');
  assert.ok(!/\[data-rhythm=[^\]]+\][^{]*\{[^}]*\b(?:width|height|padding|margin|border-radius|position|top|left|right|bottom|font-size)\s*:/i.test(rawHtml), 'data-rhythm rules must never alter layout geometry or dimensions');
  assert.ok(!/\.side-nav-btn\s*\{[^}]*transition\s*:\s*all\b/i.test(rawHtml), '.side-nav-btn must not use transition: all');
  assert.ok(/\[data-theme="light"\]\s*body\s*\{[^}]*background-attachment:\s*fixed[^}]*transition:\s*background-color 600ms ease,\s*background-image 600ms ease/s.test(rawHtml), '[data-theme="light"] body must define fixed background attachment and smooth background transition');
  assert.ok(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*transition-duration:\s*0\.01ms/s.test(rawHtml), 'prefers-reduced-motion must disable transitions cleanly');
  assert.ok(/html,\s*body\s*\{[^}]*overflow-x:\s*clip/s.test(rawHtml), 'html, body must use overflow-x: clip so desktop sidebar position: sticky works when scrolling');
  assert.ok(rawHtml.includes('[data-theme="light"] .mfj-card') && rawHtml.includes('rgba(15, 23, 42, 0.06)'), 'Light theme cards must use consistent slate box-shadow instead of dark shadows');
  const rhythmPrefTest = vm.runInContext(`
    const prevPref = state.rhythmPref;
    setRhythmPref('evening');
    const forced = getFinancialRhythmPhase(new Date('2026-12-10T03:30:00Z')); // 09:00 IST morning
    setRhythmPref('auto');
    const autoMorning = getFinancialRhythmPhase(new Date('2026-12-10T03:30:00Z'));
    setRhythmPref(prevPref || 'auto');
    ({ forced, autoMorning });
  `, sandbox);
  assert.strictEqual(rhythmPrefTest.forced, 'evening', 'setRhythmPref should override time-of-day mood when manually chosen');
  assert.strictEqual(rhythmPrefTest.autoMorning, 'morning', 'auto mode should resolve IST time-of-day mood');

  const asyncBootRes = vm.runInContext(`
    // Double-render fix: ECharts onload calls initChartsForActiveTab, NOT renderActiveTab
    const savedMotion = state.liveMotion;
    state.liveMotion = false;
    let homeRendersOnEchartsLoad = 0;
    const savedRenderHome = renderHomeTab;
    renderHomeTab = function() { homeRendersOnEchartsLoad++; savedRenderHome(); };
    state.tab = 'home';
    state.echartsReady = true;

    // Simulate Phase 1 (FINORA_MOBILE_GET_OVERVIEW_FAST) -> immediate Overview -> Phase 2 (FINORA_MOBILE_GET_BOOTSTRAP)
    let phase1Cb = null;
    let phase2Cb = null;
    window.google.script.run.withSuccessHandler = function(fn) { this._nextSuccess = fn; return this; };
    window.google.script.run.withFailureHandler = function() { return this; };
    window.google.script.run.FINORA_MOBILE_GET_OVERVIEW_FAST = function() { phase1Cb = this._nextSuccess; };
    window.google.script.run.FINORA_MOBILE_GET_BOOTSTRAP = function() { phase2Cb = this._nextSuccess; };

    const bootFixture=state.bootstrap;state.bootstrap=null;
    loadBootstrap('2026-12', 'budget_month');
    const preSyncHtml = document.getElementById('mainView').innerHTML;
    const partialPayload = JSON.parse(JSON.stringify(bootFixture));
    partialPayload.isPartialHistory = true;
    partialPayload.transactions = partialPayload.transactions.slice(0, 1);
    phase1Cb({ success: true, data: partialPayload, meta: { generatedAt: '2026-12-10T14:09:00+05:30', cacheHit: true } });
    const afterPhase1Renders = homeRendersOnEchartsLoad;
    const afterPhase1Fresh = document.getElementById('freshnessLabel').textContent;
    const hydratedBeforeP2 = state.historyHydrated;

    const fullPayload = JSON.parse(JSON.stringify(partialPayload));
    fullPayload.isPartialHistory = false;
    fullPayload.transactions = [
      partialPayload.transactions[0],
      { transactionId: 'TXN-100', merchant: 'Demo Grocery', category: 'Food', date: '2026-11-15', period: '2026-11', budgetMonth: '2026-11', txnType: 'expense', signedAmount: -450 }
    ];
    phase2Cb({ success: true, data: fullPayload, meta: { generatedAt: '2026-12-10T14:10:00+05:30' } });
    const afterPhase2Renders = homeRendersOnEchartsLoad;
    const afterPhase2Fresh = document.getElementById('freshnessLabel').textContent;
    const hydratedAfterP2 = state.historyHydrated;

    state.liveMotion = savedMotion;
    renderHomeTab = savedRenderHome;
    delete window.google.script.run.FINORA_MOBILE_GET_OVERVIEW_FAST;
    ({ preSyncHtml, afterPhase1Renders, afterPhase1Fresh, hydratedBeforeP2, afterPhase2Renders, afterPhase2Fresh, hydratedAfterP2 });
  `, sandbox);
  assert.ok(asyncBootRes.preSyncHtml.includes('storyLiveClockTime') && asyncBootRes.preSyncHtml.includes('loadStep1') && asyncBootRes.preSyncHtml.includes('Security'), 'Initial loading skeleton should show live IST clock, 3-step stages, and FINORA dimensions immediately');
  const openDivCount = (asyncBootRes.preSyncHtml.match(/<div\b/g) || []).length;
  const closeDivCount = (asyncBootRes.preSyncHtml.match(/<\/div>/g) || []).length;
  assert.strictEqual(openDivCount, closeDivCount, 'startAnimatedLoader HTML must have balanced <div> tags (' + openDivCount + ' open vs ' + closeDivCount + ' close)');
  assert.strictEqual(asyncBootRes.afterPhase1Renders, 1, 'Phase 1 fast overview should paint Home once');
  assert.ok(/Syncing history|Cached · Syncing/.test(asyncBootRes.afterPhase1Fresh), 'Phase 1 should indicate background history sync and cache status');
  assert.strictEqual(asyncBootRes.hydratedBeforeP2, false);
  assert.strictEqual(asyncBootRes.afterPhase2Renders, 1, 'Phase 2 background hydration must NOT re-render/flash Overview DOM if user is still on Home');
  assert.strictEqual(asyncBootRes.afterPhase2Fresh, 'Last sync 14:10 IST', 'Phase 2 should update compact freshness label');
  assert.strictEqual(elCache.freshnessLabel.title, '2 txns', 'Transaction count must remain in freshness details');
  assert.strictEqual(asyncBootRes.hydratedAfterP2, true);

  // Accounts Investment Holdings UI, Data Health bulk clear button & Panda Prompt-to-Edit Apply card
  const featureUi = vm.runInContext(`
    state.bootstrap.accounts = {
      banksAndWallets: [],
      creditCards: [],
      cardReconciliation: [],
      savingsSweeps: [],
      investmentHoldings: {
        sheetExists: true,
        holdings: [{ holdingId: 'H-1', assetName: 'Protean NPS', assetType: 'NPS', contributedCost: 6853, currentValue: 7200, gainLoss: 347, returnPct: 5.06, matchedTxnCount: 1 }],
        untrackedContributions: [{ transactionId: 'T-2', date: '2026-12-05', merchant: 'Index SIP', amount: 5000, category: 'Investment & savings', isExternalCredit: false }],
        summary: { totalContributed: 6853, totalMarketValue: 7200, totalGainLoss: 347, overallReturnPct: 5.06, untrackedCount: 1 }
      }
    };
    renderAccountsTab();
    const accHtml = document.getElementById('mainView').innerHTML;

    state.bootstrap.dataIntegrity.structuredGroups = [
      { key: 'parsing_failures', isActionable: true, items: [{ caseId: 'SRC-1', sourceId: 'SRC-1', date: '2026-12-01', title: 'EMAIL Capture', reason: 'Old alert' }] }
    ];
    renderIntegrityTab();
    const trustClearHtml = document.getElementById('mainView').innerHTML;

    state.askThread = [
      { role: 'user', text: 'Update Protean NPS' },
      { role: 'assistant', data: { verdict: 'Ready to update.', bullets: [], proposedEdits: [{ target: 'UPDATE_TXN', label: 'Rename 202612-048', transactionId: '202612-048', updates: { merchantCleaned: 'Protean NPS' } }] } }
    ];
    renderAskThread(true);
    const askApplyHtml = document.getElementById('askChatThread').innerHTML;
    ({ accHtml, trustClearHtml, askApplyHtml });
  `, sandbox);
  assert.ok(featureUi.accHtml.includes('Investment Holdings &amp; SIP / NPS Valuation') && featureUi.accHtml.includes('+ Track Value'), 'Accounts tab should render Investment Holdings & untracked SIP CTA');
  assert.ok(featureUi.trustClearHtml.includes('Clear Stale Parse Alerts (1)'), 'Data Health must show 1-tap Clear Stale Parse Alerts button when parse alerts exist');
  assert.ok(featureUi.askApplyHtml.includes('Proposed Sheet Edit:') && featureUi.askApplyHtml.includes('Apply Change'), 'Ask Panda must render 1-tap Apply Change card for proposedEdits');
}

function testFullScriptBoot() {
  runFullScriptScenario({ readyState: 'loading', throwStorage: false });
  runFullScriptScenario({ readyState: 'complete', throwStorage: true, nullQuerySelector: true });
  runFullScriptScenario({ readyState: 'loading', initialStorage: { finora_surface_theme: 'cosmic', finora_theme: 'light' }, expectedSurface: 'cosmic', expectedTheme: 'light' });
  console.log('[PASS] Full Index.html script execution, restricted-storage & late-readyState boot tests');
}

testSyntax();
testBackendParsers();
testFrontendCompanion();
testFullScriptBoot();


function testIntelligentSimplicity() {
  const html=read('src/mobile-app/Index.html');
  const section=(a,b)=>{const i=html.indexOf('    function '+a+'('),j=html.indexOf('    function '+b+'(',i);assert.ok(i>=0&&j>i);return html.slice(i,j);};
  const sandbox={};
  vm.createContext(sandbox);
  vm.runInContext(section('discoveryNorm','resetDiscoveryLedger')+
    section('finoraWealthDelta','openFinoraProtection')+
    section('finoraRatios','openFinoraBrief')+
    section('finoraLoan','openFinoraCalculators'),sandbox);
  const rows=[
    {transactionId:'1',merchant:'Cafe Juniper',period:'2026-12',budgetMonth:'2026-12',incomeMonth:'2026-12',accountCode:'A',txnType:'expense',signedAmount:-500},
    {transactionId:'2',period:'2026-11',budgetMonth:'2026-12',incomeMonth:'2026-11',accountCode:'A',txnType:'expense'},
    {transactionId:'3',period:'2026-12',accountCode:'B',txnType:'expense'},
    {transactionId:'4',period:'2026-12',accountCode:'A',txnType:'income'},
    {transactionId:'5',period:'2026-12',accountCode:'A',isExcluded:true},
    {transactionId:'6',period:'2026-12',accountCode:'A',reviewStatus:'Rejected - Duplicate'},
    {transactionId:'7',period:'2026-12',accountCode:'A',txnType:'refund',accountingClass:'reimbursement'}
  ];
  const b={transactions:rows,privacy:{hideIncome:true}};
  assert.deepStrictEqual(Array.from(sandbox.discoveryRows(b,'2026-12','budget_month','A'),x=>x.transactionId),['1','2']);
  assert.deepStrictEqual(Array.from(sandbox.discoveryRows(b,'2026-12','income_month','A'),x=>x.transactionId),['1']);
  assert.deepStrictEqual(Array.from(sandbox.discoveryRows(b,'2026-12','income_month','A','history'),x=>x.transactionId),['1','2'],'All history must retain privacy and account filtering');
  const items=[{title:'Cafe Juniper',kind:'Transactions',amount:-500,sub:'Food',keywords:'TXN-1'},{title:'Cafe Juniper',kind:'Merchants',keywords:'merchant'},{title:'Financial Weather',kind:'Tools',keywords:'forecast',suggest:true}];
  assert.equal(sandbox.discoveryRank(items,'junipre',false).length,2);
  assert.equal(sandbox.discoveryRank(items,'Cafe Juniper',false)[0].kind,'Merchants');
  assert.equal(sandbox.discoveryRank(items,'₹500',false)[0].kind,'Transactions');
  assert.equal(sandbox.discoveryRank(items,'500',true).length,0);
  assert.equal(sandbox.discoveryRank(items,'',false)[0].title,'Financial Weather');
  assert.equal(sandbox.finoraRatios({eligibleIncome:0,netConsumption:100},{}).consumption,null);
  assert.equal(sandbox.finoraRatios({eligibleIncome:1000,netConsumption:250},{}).consumption,25);
  const tx=[{isRecurring:true,accountingClass:'consumption',merchant:'Rent',date:'2026-12-01',signedAmount:-2000,accountCode:'A',currency:'INR'},{isRecurring:true,accountingClass:'consumption',merchant:'Rent',date:'2026-11-01',signedAmount:-1800,accountCode:'A',currency:'INR'},{isRecurring:true,accountingClass:'consumption',merchant:'Rent',date:'2026-12-02',signedAmount:-100,accountCode:'B',currency:'INR'}];
  assert.equal(sandbox.finoraRecurring(tx)[0].previous,1800);
  assert.equal(sandbox.finoraRecurring(tx).length,2);
  assert.equal(sandbox.finoraInsuranceEvents([{name:'Health insurance',nextPaymentDate:'2026-12-20',verificationStatus:'UNCONFIRMED'},{name:'Life insurance',nextPaymentDate:'2026-12-25',verificationStatus:'CONFIRMED'}]).length,1);
  const movement=sandbox.finoraWealthDelta([{period:'2026-11',liquidAssets:100,trackedInvestments:100,liabilities:30,netWorth:170},{period:'2026-12',liquidAssets:120,trackedInvestments:130,liabilities:20,netWorth:230}]);
  assert.equal(movement.total,60);assert.equal(movement.residual,0);
  const loan=sandbox.finoraLoan(100000,12,5000,1000);
  assert.ok(loan.saved>0&&loan.accelerated.months<loan.base.months);
  assert.equal(sandbox.finoraLoan(100000,12,1000,0),null);
  assert.equal(sandbox.finoraLoan(100000,0,10000,0).base.months,10);
  assert.ok(Math.abs(sandbox.finoraXirr([{time:0,amount:-10000},{time:31536000000,amount:11200}])-.12)<1e-8);
  assert.equal(sandbox.finoraXirr([{time:0,amount:-100},{time:1,amount:10},{time:2,amount:100}]),null);
  assert.ok(html.includes("btnSearch').addEventListener('click', () => openCommandPalette())"));
  assert.ok(html.includes('html:not([data-floating-companion="true"]) #finoraCompanionWrap{display:none!important}'));
  assert.ok(html.includes('finora-discover-mobile-label">Find / Ask'));
  assert.ok(html.includes('finora-chat-compass') && html.includes('data-orb-mirror="true"'));
  assert.ok(html.includes('id="btnFab" aria-label="Add manual transaction"'));
  assert.ok(html.includes('Floating companion') && html.includes('setFloatingPreference'));
  assert.ok(html.includes('Intelligence & Companion') && html.includes('id="finoraAssistantMotion"'));
  assert.ok(html.includes('id="askWelcomeIdentity"') && html.includes('id="askHeaderIdentity"'));
  assert.ok(html.includes('textarea id="eNotes"') && html.includes("document.getElementById('eNotes').value=String(tLocal.userNotes||'')"));
  assert.ok(html.includes("userNotes: document.getElementById('eNotes').value") && html.includes('id="eReason"') && html.includes('id="btnArchiveTxn"'));
  assert.ok(html.includes('items[finoraDiscoveryActive]?.click()'),'Enter should open the highlighted result');
  assert.ok(html.includes('handleFinoraDiscoveryKey')&&html.includes('aria-activedescendant')&&html.includes('visualViewport'),'Search must support keyboard navigation and mobile viewport');
  assert.ok(html.includes('plan_weather')&&html.includes('home_flow_journey')&&html.includes('flow_heatmap'));
  console.log('[PASS] Intelligent Simplicity search scope, privacy, deterministic financial calculations and preserved chart destinations');
}
testIntelligentSimplicity();


function testWorkspaceShell() {
  const html = read('src/mobile-app/Index.html');
  const start = html.indexOf('    function renderWorkspaceAccountShortcuts()');
  const end = html.indexOf('    function getAccountLabelForCode(', start);
  assert.ok(start >= 0 && end > start);
  function element() {
    return {
      children: [], dataset: {}, hidden: false,
      set textContent(value) { this.text = value; this.children = []; },
      get textContent() { return this.text || ''; },
      get childElementCount() { return this.children.length; },
      appendChild(child) { this.children.push(child); },
      addEventListener(name, fn) { this[name] = fn; }
    };
  }
  const shell = element(), list = element(), opened = [];
  const sandbox = {
    state: { bootstrap: null, masked: false },
    document: {
      getElementById: id => id === 'workspaceAccountShortcuts' ? shell : list,
      createElement: element
    },
    getNormalizedAccountGroups: () => ({ all: [
      { accountCode: 'A', label: 'Sample <bank>', group: 'Bank Account' },
      { accountCode: 'A', label: 'Duplicate', group: 'Bank Account' },
      { accountCode: 'C', label: 'Sample card', group: 'Credit Card' },
      { accountCode: '', label: 'Invalid', group: 'Other' }
    ] }),
    openAccountDetailSheet: code => opened.push(code)
  };
  vm.createContext(sandbox);
  vm.runInContext(html.slice(start, end), sandbox);
  sandbox.renderWorkspaceAccountShortcuts();
  assert.equal(shell.hidden, true);
  sandbox.state.bootstrap = { privacy: { hideIncome: false } };
  sandbox.renderWorkspaceAccountShortcuts();
  assert.equal(shell.hidden, false);
  assert.deepStrictEqual(list.children.map(x=>x.children[0].textContent),['Bank Account (1)','Credit Card (1)']);
  const firstButton=list.children[0].children[1];
  assert.equal(firstButton.textContent,'Sample <bank>');
  firstButton.click();
  assert.deepStrictEqual(opened, ['A']);
  sandbox.renderWorkspaceAccountShortcuts();
  assert.strictEqual(list.children[0].children[1], firstButton, 'Repeated rendering must retain focusable elements');
  sandbox.state.masked = true;
  sandbox.renderWorkspaceAccountShortcuts();
  assert.equal(shell.hidden, true);
  assert.equal(list.childElementCount, 0);
  sandbox.state.masked = false;
  sandbox.renderWorkspaceAccountShortcuts();
  assert.equal(list.childElementCount, 2);
  sandbox.state.bootstrap.privacy.hideIncome = true;
  sandbox.renderWorkspaceAccountShortcuts();
  assert.equal(shell.hidden, true);
  assert.equal(list.childElementCount, 0);
  assert.ok(html.includes('id="workspaceToolbarTitle"') && html.includes("b.setAttribute('aria-current', 'page')"));
  assert.ok(html.includes('renderWorkspaceAccountShortcuts();'));
  assert.ok(html.includes('home_flow_journey') && html.includes('flow_heatmap') && html.includes('plan_weather'));
  console.log('[PASS] Workspace account shortcut grouping, deduplication, routing, focus and privacy');
}
testWorkspaceShell();


function testWorkspaceContextNavigation() {
  const html = read('src/mobile-app/Index.html');
  const start = html.indexOf('    function openWorkspaceSection(');
  const end = html.indexOf('    function getAccountLabelForCode(', start);
  assert.ok(start >= 0 && end > start);
  const events = [];
  const sandbox = {
    state: { bootstrap: {}, tab: 'ledger', accountGroupFilter: 'cards' },
    document: { querySelector: selector => selector.includes('missing') ? null : {} },
    CARD_DISPLAY_LABELS: {home_flow_journey:'Money Flow Journey'},
    getTabDisplayName: tab => tab,
    openExecutiveReportSheet: () => events.push('report'),
    resetDiscoveryLedger: () => {events.push('reset'); sandbox.state.ledgerScope='month';},
    switchTab: (tab, explicit) => events.push([tab, explicit]),
    setAccountGroupFilter: group => {sandbox.state.accountGroupFilter=group;events.push(group);},
    showToast: (...args) => events.push(args[0]),
    pushNavHistory: opts => events.push(opts.cardKey),
    scrollToAnalyticsCard: key => events.push('scroll:'+key)
  };
  vm.createContext(sandbox);
  vm.runInContext(html.slice(start,end),sandbox);
  sandbox.openWorkspaceSection('ledger:review');
  assert.equal(sandbox.state.ledgerQuickChip,'review');
  assert.equal(sandbox.state.ledgerScope,'all');
  assert.deepStrictEqual(events.slice(),['reset',['ledger',true]]);
  events.length=0;
  sandbox.openWorkspaceSection('ledger:all');
  assert.equal(sandbox.state.ledgerScope,'month');
  assert.equal(sandbox.state.ledgerQuickChip,'all');
  events.length=0;
  sandbox.state.tab='accounts';
  sandbox.openWorkspaceSection('acc_banks_v7');
  assert.deepStrictEqual(events.slice(),['all','acc_banks_v7','scroll:acc_banks_v7']);
  assert.equal(sandbox.state.activeCardFocus,'acc_banks_v7');
  events.length=0;
  sandbox.openWorkspaceSection('acc_missing');
  assert.deepStrictEqual(events.slice(),['info']);
  events.length=0;
  sandbox.openWorkspaceSection('invalid"><script>');
  assert.deepStrictEqual(events.slice(),[]);
  sandbox.openWorkspaceSection('report');
  assert.deepStrictEqual(events.slice(),['report']);
  sandbox.state.bootstrap=null;
  sandbox.openWorkspaceSection('report');
  assert.deepStrictEqual(events.slice(),['report']);
  const links = [...html.matchAll(/onclick="openWorkspaceSection\('([^']+)'\)"/g)].map(m=>m[1]);
  assert.equal(links.length,24);
  for(const key of links.filter(k=>k.includes('_'))) {
    assert.ok(html.includes('data-card-key="'+key+'"') || html.includes("renderCollapsibleCard('"+key+"'") || html.includes("'"+key+"',"),'Missing existing destination '+key);
  }
  assert.ok(html.includes('.side-nav-btn.active + .workspace-subnav'));
  console.log('[PASS] Context navigation, existing destinations, ledger scope and history');
}
testWorkspaceContextNavigation();


function testWorkspaceExpansion() {
  const html=read('src/mobile-app/Index.html');
  const source=read('src/mobile-app/workspace/Workspace.js');
  const start=html.indexOf('    // Intelligent Workspace / Phase 1A: isolated account shortcuts.');
  const end=html.indexOf('    function getAccountLabelForCode(code) {',start);
  assert.equal(html.slice(start,end),source,'Generated Apps Script workspace must match editable module');
  const state={};
  const sandbox={state,localStorage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}},document:{getElementById:()=>null}};
  vm.createContext(sandbox);
  vm.runInContext(source,sandbox);
  const b={dataIntegrity:{urgentActionableCount:2,actionableLooseEndsCount:5},forecast:{shortfallRisk:true,upcomingEvents:[{kind:'commitment',date:'2026-12-10'},{kind:'commitment',date:'2026-12-15'}]}};
  assert.deepStrictEqual(Array.from(sandbox.workspaceNoticeModel(b,'Sync complete',true,'2026-12-13'),x=>x.key),['review:2','mapping:3','forecast-risk','commitment:2026-12-15']);
  assert.deepStrictEqual(Array.from(sandbox.workspaceNoticeModel({...b,isPartialHistory:true},'History incomplete',true),x=>x.key),['sync-failed','review:2','mapping:3']);
  assert.equal(sandbox.workspaceNoticeModel({...b,privacy:{hideIncome:true}},'',true).length,2);
  assert.equal(sandbox.workspaceNoticeModel(b,'',false).length,2);
  assert.equal(sandbox.workspaceNoticeModel(null,'Sync error',false)[0].key,'sync-failed');
  assert.equal(sandbox.workspaceWidgetPrefs().story,true);
  state.workspaceSavedViews=[{chip:'expense',scope:'month',secret:'must not persist'},{chip:'invalid',scope:'all'}];
  assert.equal(JSON.stringify(sandbox.workspaceSavedViews()),'[{"chip":"expense","scope":"month"}]');
  const rows=[{merchant:'B',signedAmount:5,currency:'INR'},{merchant:'A',signedAmount:-20,currency:'INR'}];
  assert.equal(sandbox.workspaceSortLedger(rows,'amount',false)[0].merchant,'A');
  assert.equal(sandbox.workspaceSortLedger(rows,'amount',true)[0].merchant,'B');
  assert.equal(sandbox.workspaceEffectiveSort([rows[0],{currency:'USD'}],'amount',false),'newest');
  assert.equal(sandbox.workspaceSortLedger(rows,'merchant',true)[0].merchant,'A');
  const csv='date,description,amount,currency\r\n2026-12-01,"Shop, ""sample""",-50.25,INR\r\n2026-12-01,"Shop, ""sample""",-50.25,INR\r\n2026-02-30,Invalid,-3,INR\r\n2026-12-02,Other,2.00,USD';
  const preview=sandbox.workspaceStatementPreview(csv);
  assert.equal(preview.total,4);assert.equal(preview.valid,3);assert.equal(preview.invalid,1);assert.equal(preview.duplicates,1);
  assert.deepStrictEqual(Array.from(preview.currencies),['INR','USD']);
  assert.throws(()=>sandbox.workspaceStatementPreview('date,description,amount,currency\n2026-12-01,"unclosed,5,INR'));
  assert.throws(()=>sandbox.workspaceStatementPreview('a,b\n1,2'));
  assert.ok(!source.slice(source.indexOf('    function workspaceParseCsv(')).includes('google.script.run'));
  assert.ok(html.includes('workspace-settings-group')&&html.includes('workspace-mobile-list')&&html.includes('workspace-table-desktop'));
  console.log('[PASS] Workspace notification evidence, privacy, preferences, saved views, sorting, local CSV and source synchronization');
}
testWorkspaceExpansion();

function testResponsiveWorkspaceRefinement(){
  const html=read('src/mobile-app/Index.html');
  const begin=html.indexOf('    function workspaceAnalyticsGroups()');
  const end=html.indexOf('    function renderWorkspaceAnalyticsNav()',begin);
  assert.ok(begin>=0&&end>begin);
  const sandbox={};vm.createContext(sandbox);vm.runInContext(html.slice(begin,end),sandbox);
  const groups=sandbox.workspaceAnalyticsGroups();
  assert.equal(groups.length,7);
  const keys=Array.from(groups).flatMap(g=>Array.from(g.keys));
  assert.equal(keys.length,new Set(keys).size);
  ['flow_canvas_v8','flow_heatmap','flow_cat_breakdown','flow_trajectory','flow_pivot','flow_wealth_prog'].forEach(k=>assert.ok(keys.includes(k)));
  assert.equal(sandbox.workspaceAnalyticsGroup('flow_heatmap').id,'calendar');
  assert.equal(sandbox.workspaceAnalyticsGroup('').id,'cash');
  const m=sandbox.workspaceCategoryComparison({'2026-10':{categories:[{category:'Food',netConsumption:50}]},'2026-11':{categories:[{category:'Food',netConsumption:70},{category:'Rent',netConsumption:200}]},'2026-12':{categories:[{category:'Food',netConsumption:100}]}},'2026-11');
  assert.deepStrictEqual(Array.from(m.periods),['2026-10','2026-11']);
  assert.equal(m.rows.find(r=>r.name==='Food').total,120);
  assert.equal(m.rows.find(r=>r.name==='Rent').total,200);
  assert.ok(html.includes('isAccountWorkspace:true')&&html.includes('workspace-account-overview'));
  assert.ok(html.includes('class="workspace-analytics-grid')||html.includes('grid-cards workspace-analytics-grid'));
  assert.ok(html.includes('if(state.masked||nums.length<2)return'));
  assert.ok(html.includes('aria-label="Ask FINORA"'));
  console.log('[PASS] Focused analytics groups, category comparison, responsive account workspace and assistant naming');
}
testResponsiveWorkspaceRefinement();

function testExperienceRefinement(){
 const html=read('src/mobile-app/Index.html'),source=read('src/mobile-app/workspace/Workspace.js');
 const sandbox={state:{},localStorage:{getItem:()=>null},document:{getElementById:()=>null}};vm.createContext(sandbox);vm.runInContext(source,sandbox);
 const data={aiQueue:{items:[{isPending:true},{isPending:false}]},dataIntegrity:{urgentActionableCount:0,actionableLooseEndsCount:0,isReconciled:false},forecast:{upcomingEvents:[{kind:'commitment',date:'2027-01-01'}]}};
 const far=sandbox.workspaceNoticeModel(data,'Sync complete',true,'2026-12-13');
 assert.equal(far.find(n=>n.action==='verifier').priority,'action');
 assert.equal(far.find(n=>n.key==='balance-check').priority,'info');
 assert.equal(far.find(n=>n.kind==='Upcoming').priority,'info');
 assert.equal(sandbox.workspaceAttentionCount(far,new Set(far.map(n=>n.key))),1,'Reading cannot clear pending approval');
 const near=sandbox.workspaceNoticeModel(data,'Sync complete',true,'2026-12-30');
 assert.equal(near.find(n=>n.kind==='Upcoming').priority,'reminder');
 assert.equal(sandbox.workspaceAttentionCount(near,new Set()),2);
 assert.equal(sandbox.workspaceAttentionCount(near,new Set(['commitment:2027-01-01'])),1);
 assert.equal(sandbox.workspaceNoticeModel(data,'Sync complete',true,'2026-12-30',0).find(n=>n.kind==='Upcoming').priority,'info');
 assert.ok(!html.includes('const progressMilestones = ['));
 assert.ok(html.includes('workspaceAssemblyHtml()')&&html.includes('workspaceOverviewExtras')&&html.includes('refreshWorkspaceOverviewExtras();'));
 assert.ok(html.includes('workspace-sidebar-main')&&html.includes('workspace-account-group-details'));
 assert.ok(html.includes('workspaceVerifierQueue'));
 console.log('[PASS] Evidence-driven attention, reminders, unresolved approvals and honest assembly');
}
testExperienceRefinement();

function testUnifiedAskAndMutationReceipts(){
 const html=read('src/mobile-app/Index.html'), gs=read('src/mobile-app/MobileDataService.gs');
 const section=(source,a,b)=>{const i=source.indexOf('function '+a+'('),j=source.indexOf('function '+b+'(',i+1);assert.ok(i>=0&&j>i);return source.slice(i,j);};
 const state={bootstrap:null,masked:false,mutationReconcilePending:false},calls=[],notice={hidden:true};
 let seq=0;
 const box={state,isAiEnabled:()=>true,generateUuid:()=>String(++seq),document:{getElementById:()=>notice},loadBootstrap:(...args)=>calls.push(args),applyBootstrapData:()=>{throw Error('receipt must not apply stale bootstrap')}};
 vm.createContext(box);
 vm.runInContext(section(html,'finoraDiscoverAiAllowed','setFinoraDiscoverMode')+section(html,'finoraMutationRequestId','openQueueItemDrawer'),box);
 assert.equal(box.finoraDiscoverAiAllowed(),false);
 state.bootstrap={privacy:{}};assert.equal(box.finoraDiscoverAiAllowed(),true);
 state.masked=true;assert.equal(box.finoraDiscoverAiAllowed(),false);state.masked=false;
 state.bootstrap.privacy.hideIncome=true;assert.equal(box.finoraDiscoverAiAllowed(),false);state.bootstrap.privacy.hideIncome=false;
 state.period='2026-12';state.viewMode='budget_month';
 const id=box.finoraMutationRequestId('review:1',{purpose:'sample'});
 assert.equal(box.finoraMutationRequestId('review:1',{purpose:'sample'}),id);
 assert.notEqual(box.finoraMutationRequestId('review:1',{purpose:'different'}),id);
 box.refreshBootstrapFromAction({data:{receiptOnly:true}});
 assert.equal(state.mutationReconcilePending,true);assert.equal(notice.hidden,false);assert.equal(box.finoraDiscoverAiAllowed(),false);
 assert.equal(calls.length,1);assert.equal(calls[0][2].fullOnly,true);assert.equal(calls[0][2].forceRefresh,true);
 box.finoraSetReconcilePending(false);assert.equal(notice.hidden,true);
 for(const name of ['FINORA_MOBILE_UPDATE_TXN','FINORA_MOBILE_RESOLVE_AI_ACTION','FINORA_MOBILE_BULK_UPDATE_TXNS']){
   const start=gs.indexOf('function '+name+'('),next=gs.indexOf('\nfunction ',start+1),body=gs.slice(start,next);
   assert.ok(body.indexOf('SpreadsheetApp.flush()')<body.indexOf('if (req.receiptOnly === true)'),name+' must flush before compact receipt');
   assert.ok(body.indexOf('if (req.receiptOnly === true)')<body.indexOf('const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP'),name+' must bypass full bootstrap when opted in');
 }
 assert.ok(html.includes('finoraAccountGroupSummary(ai,grp)')&&html.includes('finoraCardHeaderActions(badgeHtml)'));
 assert.ok(html.includes('finoraDiscoverAsk(question)')&&html.includes('inp.value=q;inp.focus();'));
 console.log('[PASS] Unified Ask FINORA privacy gates, receipt request reuse, refresh state and preserved write ordering');
}
testUnifiedAskAndMutationReceipts();


// Keyboard routing must remain deterministic and never trigger writes or AI.
function testFinoraKeyboardAccessibility() {
  const html=read('src/mobile-app/Index.html');
  const start=html.indexOf('    function finoraKeyboardHandler(e){');
  const end=html.indexOf('    function openFinoraKeyboardGuide()',start);
  assert.ok(start>=0&&end>start);
  const source=html.slice(start,end);
  const run=(key,options={},modal=null,editable=false)=>{
    const calls=[];
    const target={closest:()=>editable?{}:null,matches:q=>q.startsWith('[role="button"]'),click:()=>calls.push('activate')};
    const box={
      e:{key,target,preventDefault:()=>calls.push('prevent'),...options},
      finoraTopModal:()=>modal?{id:modal}:null,
      finoraTrapTab:()=>calls.push('trap'),
      closeCommandPalette:()=>calls.push('close command'),
      closeFullScreenChart:()=>calls.push('close chart'),
      closeSheet:()=>calls.push('close sheet'),
      openCommandPalette:()=>calls.push('open command'),
      openFinoraChartNavigator:()=>calls.push('open charts'),
      window:{FINORA_COMPANION_CTRL:{closePopover:()=>calls.push('close companion')}}
    };
    vm.runInNewContext(source+'\nfinoraKeyboardHandler(e);',box);
    return calls.filter(x=>x!=='prevent');
  };
  assert.deepStrictEqual(run('k',{ctrlKey:true}),['open command']);
  assert.deepStrictEqual(run('k',{metaKey:true},'cmdPaletteBackdrop'),['close command']);
  assert.deepStrictEqual(run('Escape',{},'cmdPaletteBackdrop'),['close command']);
  assert.deepStrictEqual(run('Escape',{},'fsChartModal'),['close chart']);
  assert.deepStrictEqual(run('Escape',{},'sheetBackdrop'),['close sheet']);
  assert.deepStrictEqual(run('Tab',{},'sheetBackdrop'),['trap']);
  assert.deepStrictEqual(run('G',{altKey:true,shiftKey:true}),['open charts']);
  assert.deepStrictEqual(run(' '),['activate']);
  assert.deepStrictEqual(run('G',{altKey:true,shiftKey:true},null,true),[]);
  assert.deepStrictEqual(run('k',{ctrlKey:true},'sheetBackdrop'),[]);
  assert.deepStrictEqual(run('Enter',{isComposing:true}),[]);
  assert.deepStrictEqual(run('k',{ctrlKey:true,repeat:true}),[]);
  assert.ok(html.includes('finoraInertBranches')&&html.includes('finoraModalReturns'));
  assert.ok(html.includes('id="mfjNodeIncome" role="button" tabindex="0"'));
  assert.ok(html.includes("finoraDiscoveryKind='Charts'"));
  assert.ok(html.includes('finora-skip-link'));
  console.log('[PASS] Keyboard routing, topmost dismissal, typing guards and chart access source contract');
}
testFinoraKeyboardAccessibility();

function testGate0BackendFixes() {
  const mdsCode = read('src/mobile-app/MobileDataService.gs');
  const aiCode = read('src/mobile-app/AIAdvisor.gs');
  const verCode = read('tests/mobile-app/VerificationSuite.gs');
  const box = {
    console, JSON, Math, Date, Object, Array, String, Number, Boolean, RegExp, Map, Set, Error,
    Utilities: { formatDate: (d) => new Date(d).toISOString().slice(0, 10), getUuid: () => '12345678-1234-1234-1234-123456789012', computeDigest: () => [1,2,3,4], DigestAlgorithm: { MD5: 'MD5' } },
    Session: { getActiveUser: () => ({ getEmail: () => 'owner@example.invalid' }), getEffectiveUser: () => ({ getEmail: () => 'owner@example.invalid' }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => null }) },
    CacheService: { getUserCache: () => ({ get: () => null, put: () => {}, getAll: () => ({}), putAll: () => {} }), getScriptCache: () => ({ get: () => null, put: () => {} }) }
  };
  vm.createContext(box);
  vm.runInContext(mdsCode + '\n' + aiCode, box);

  // 1. hideIncome must NOT leak hidden inflows into reconciliationGap
  const wfTxns = [
    { transactionId: 'T-1', period: '2026-12', activePeriod: '2026-12', txnType: 'income', category: 'Income', categoryKey: 'income', signedAmount: 85000, accountCode: 'BANK_A', accountType: 'Savings Account', isExcluded: false },
    { transactionId: 'T-2', period: '2026-12', activePeriod: '2026-12', txnType: 'expense', category: 'Food & dining', categoryKey: 'food & dining', signedAmount: -5000, accountCode: 'BANK_A', accountType: 'Savings Account', isExcluded: false }
  ];
  const wfAccts = [{ accountCode: 'BANK_A', group: 'Bank Account', signedPosition: 80000 }];
  const wf = box.buildWaterfallData_({}, wfAccts, [], true, wfTxns, '2026-12');
  assert.strictEqual(wf.reconciliationGap, null);
  assert.deepStrictEqual(Array.from(wf.steps), []);
  assert.doesNotMatch(JSON.stringify(wf), /85000|80000/);
  const base = box.buildDataIntegritySummary_([], [], {groups:{}}, null, [], []);
  const masked = box.applyWaterfallToIntegrity_(base, wf);
  assert.strictEqual(masked.reconciliationGap, null);
  assert.strictEqual(masked.isReconciled, null);
  assert.strictEqual(base.isReconciled, null);

  // November's reconstructed closing is 85,000. December's 5,000 debit
  // must not appear as a variance in November, even in a different view.
  const earlier = {...wfTxns[0], period:'2026-11', activePeriod:'2026-11'};
  const rows = [earlier, wfTxns[1], {...earlier,isExcluded:true}];
  const bank = {accountCode:'BANK_A',baselineBalance:0,liveBalance:80000,independent:true};
  const bridge = (config, records=rows, accounts=wfAccts) =>
    box.buildWaterfallData_({}, accounts, config, false, records, '2026-11');
  const historic = bridge([bank]);
  assert.strictEqual(historic.expectedClosing,85000);
  assert.strictEqual(historic.reconciliationGap,0);
  assert.strictEqual(box.applyWaterfallToIntegrity_(base,historic).isReconciled,true);
  for (const config of [[], [{...bank,independent:false}], [{...bank,liveBalance:null}],
                         [{...bank,baselineBalance:null}], [bank,bank]]) {
    assert.strictEqual(bridge(config).reconciliationGap,null);
  }
  const mismatch = bridge([{...bank,liveBalance:79800}],rows,[{...wfAccts[0],signedPosition:79800}]);
  assert.strictEqual(mismatch.reconciliationGap,-200);
  const diff = box.applyWaterfallToIntegrity_(base,mismatch);
  assert.strictEqual(diff.isReconciled,false);
  assert.strictEqual(diff.urgentActionableCount,0);
  assert.strictEqual(diff.structuredGroups.find(g=>g.key==='reconciliation_differences').count,1);
  const cancelling = bridge([{...bank,liveBalance:79800},{...bank,accountCode:'W',liveBalance:200}],
    rows,[{...wfAccts[0],signedPosition:79800},{accountCode:'W',group:'Wallet',signedPosition:200}]);
  assert.strictEqual(cancelling.reconciliationGap,0);
  assert.strictEqual(box.applyWaterfallToIntegrity_(base,cancelling).isReconciled,false);
  const card = {accountCode:'BANK_CC',group:'Credit Card',signedPosition:-6000};
  const shifted = bridge([bank],[earlier,{...wfTxns[1],activePeriod:'2026-11'},
    {...earlier,accountCode:'BANK_CC',signedAmount:-6000}],wfAccts.concat(card));
  assert.strictEqual(shifted.expectedClosing,80000);
  assert.strictEqual(shifted.reconciliationGap,0);

  // Exercise the actual serialized fast and full responses. Sheet readers
  // return synthetic rows and no private account or network is required.
  const ctx = {
    transactions: [
      {...earlier, transactionId:'PRIVATE_ID', merchantDisplay:'PRIVATE_PAYROLL', needsReview:true},
      {...wfTxns[1], dateStr:'2026-12-02', merchantDisplay:'Cafe', availableBalanceAfter:85000},
      {...earlier, transactionId:'PRIVATE_OTHER', txnType:'transfer', categoryKey:'other', signedAmount:71234}
    ],
    configAccounts:[],configBaselines:[bank],categoryMap:{},sources:[],recurringObligations:[],rules:[],
    monthlySummary:[{period:'2026-11',income:85000}],dashboardCalc:[{amount:85000}],holidayCalendar:[]
  };
  const app = {...box};
  vm.createContext(app);
  vm.runInContext(mdsCode, app);
  const sheets = {getSheetByName:()=>null, getUrl:()=> 'https://example.invalid'};
  app.loadWorkbookContext_ = () => JSON.parse(JSON.stringify(ctx));
  app.getCurrentPeriodKolkata_ = () => '2026-12';
  app.verifyRequestAuth_ = () => {};
  app.getMobilePrivacySettings_ = () => ({hideIncome:true});
  app.openFinoraSpreadsheet_ = () => sheets;
  const safe = data => assert.doesNotMatch(JSON.stringify(data), /85000|71234|PRIVATE_/);
  for (const fastOverviewOnly of [true,false]) {
    const payload = app.buildBootstrapPayload_(sheets, {}, 'datetime', {hideIncome:true},
      '2026-12', '2026-12', [], {fastOverviewOnly});
    safe(payload);
    assert.strictEqual(payload.transactions.length,1);
    assert.strictEqual(payload.transactions[0].signedAmount,-5000);
    assert.strictEqual(payload.transactions[0].availableBalanceAfter,null);
    assert.strictEqual(payload.periodAnalytics.datetime['2026-12'].kpis.eligibleIncome,null);
    assert.strictEqual(payload.dataIntegrity.isReconciled,null);
    assert.strictEqual(payload.accounts.banksAndWallets[0].baselineBalance,null);
  }
  for (const section of ['spend','trends','search','review','accounts']) {
    const reply = app.FINORA_MOBILE_GET_SECTION({section,period:'2026-12'});
    assert.strictEqual(reply.status,200,section);
    safe(reply);
  }
  const visible = app.FINORA_MOBILE_GET_TRANSACTION_DETAIL({transactionId:'T-2'});
  assert.strictEqual(visible.status,200);
  safe(visible);
  assert.strictEqual(app.FINORA_MOBILE_GET_TRANSACTION_DETAIL({transactionId:'PRIVATE_ID'}).status,403);
  app.openFinoraSpreadsheet_ = () => { throw new Error('Source access should be blocked before workbook I/O'); };
  assert.strictEqual(app.FINORA_MOBILE_GET_SOURCE_DETAIL({sourceId:'synthetic'}).status,403);

  for (const value of [true, null, [], {}, '2abc5', '=1+1', '1.005', '1e6', Infinity, NaN, 1e18]) {
    assert.throws(() => app.requestMoney_(value));
  }
  assert.strictEqual(app.requestMoney_('-12.50'), -12.5);
  assert.strictEqual(app.requestMoney_(0), 0);
  assert.strictEqual(app.normalizeDateStr_('2024-02-29'), '2024-02-29');
  assert.throws(() => app.requestDate_('2026-02-29','2026-01-01'));
  assert.throws(() => app.validateCreatePayload_({amount:1,txnType:'expense',time:'25:20'}, {}, {}), /valid time/);
  assert.strictEqual(app.FINORA_MOBILE_GET_SECTION({section:'constructor'}).status,400);

  // 2. classifyTransaction_ negation guard
  assert.strictEqual(box.classifyTransaction_({ txnType: 'expense', merchantDisplay: 'Shop', purpose: 'not an internal transfer', categoryKey: 'shopping', signedAmount: -200, isExcluded: false }), 'consumption');

  // 3. readConfigSheet_ handles Merchant / Obligation, 26-col safety, and ignores derived Expected Loan EMI pointer
  const cfgHeaders = ['Bank','Account Type','Account/Card Suffix','Merchant Contains','Account','Card Name','Instrument','Is Internal','Priority','Text Pattern','','Account Name','Account Code','Baseline Balance','Net Ledger Activity','Live Balance','','Merchant / Obligation','Category','Cadence','Typical Amount','Estimated Monthly','Estimated Annual','Payment Account / Evidence','Next Payment Date','Payment Mode','Start Date','End Date','Verification Status'];
  const cfgRow1 = ['Axis','Savings Account','','','AXIS_SAVINGS','Axis','Net Banking','N',1,'','','Axis','AXIS_SAVINGS',1000,0,1000,'','Rent','Housing & utilities','Monthly',22000,22000,264000,'AXIS_SAVINGS','2026-12-01','UPI','','','Confirmed'];
  const cfgRow2 = ['','','','','','','','','','','','','','','','','','Expected Loan EMI (Pending Alert)','Unconfirmed','Monthly',33000,33000,396000,'Excluded','','','','','Unconfirmed'];
  const fakeSs = { getSheetByName: () => ({ getDataRange: () => ({ getValues: () => [cfgHeaders, cfgRow1, cfgRow2] }) }) };
  const cfgParsed = box.readConfigSheet_(fakeSs, []);
  for (const formula of ['', '=N2+O2']) {
    const configSheet = fakeSs.getSheetByName();
    configSheet.getRange = () => ({ getFormulas: () => [['', '=SUM(A1)', formula], ['', '', '']] });
    const parsed = box.readConfigSheet_({getSheetByName:()=>configSheet}, [], true);
    assert.strictEqual(parsed.baselines[0].independent, formula === '');
  }
  assert.strictEqual(cfgParsed.obligations.length, 1);
  assert.strictEqual(cfgParsed.obligations[0].name, 'Rent');
  assert.strictEqual(cfgParsed.obligations[0].verificationStatus, 'Confirmed');

  // 4. buildSpendSection_ honors budget_month viewMode
  const spendCtx = {
    transactions: [
      { transactionId: 'S1', period: '2026-11', budgetMonth: '2026-12', incomeMonth: '2026-11', txnType: 'expense', category: 'Food & dining', categoryKey: 'food & dining', merchantDisplay: 'Cafe', signedAmount: -400, sortTs: 1, isExcluded: false }
    ],
    categoryMap: {}
  };
  const spendOut = box.buildSpendSection_(spendCtx, '2026-12', { viewMode: 'budget_month' }, false, 'budget_month');
  assert.strictEqual(spendOut.kpis.netConsumption, 400);

  // 5. AIAdvisor grounded hygiene/habits/ruleProposals
  const aiRows = [
    { transactionId: 'A1', dateStr: '2026-12-01', period: '2026-12', budgetMonth: '2026-12', txnType: 'expense', category: 'Food & dining', categoryKey: 'food & dining', merchantDisplay: 'Tea Stall', signedAmount: -50, datePrecision: 'DATE_ONLY', ruleApplied: '', userNotes: '', currency: 'INR', isExcluded: false },
    { transactionId: 'A2', dateStr: '2026-12-02', period: '2026-12', budgetMonth: '2026-12', txnType: 'expense', category: 'Food & dining', categoryKey: 'food & dining', merchantDisplay: 'Tea Stall', signedAmount: -60, datePrecision: 'DATETIME', ruleApplied: '', userNotes: '', currency: 'INR', isExcluded: false },
    { transactionId: 'A3', dateStr: '2026-12-03', period: '2026-12', budgetMonth: '2026-12', txnType: 'expense', category: 'Food & dining', categoryKey: 'food & dining', merchantDisplay: 'Tea Stall', signedAmount: -40, datePrecision: 'DATETIME', ruleApplied: '', userNotes: 'snack', currency: 'INR', isExcluded: false }
  ];
  const aiEv = {
    scope: { period: '2026-12', viewMode: 'budget_month', accountCode: '' },
    observedAt: '2026-12-15T12:00:00+05:30',
    coverage: { currency: 'INR', reviewRequiredVisibleRows: 0 },
    metrics: { eligibleIncome: 0, grossExpenses: 150, refunds: 0, netConsumption: 150, eligibleInvestments: 0, debtService: 0, cardSettlements: 0, internalTransfers: 0, retainedCash: -150, operatingSurplus: -150, transactionCount: 3 },
    evidence: []
  };
  const aiInt = box.buildAiIntelligence_(aiRows, aiEv, { getSheetByName: () => null }, '', null);
  assert.strictEqual(aiInt.facts['hygiene.dateOnlyCount'].value, 1);
  assert.strictEqual(aiInt.facts['hygiene.blankNotesExpenses'].value, 2);
  assert.strictEqual(aiInt.facts['habits.smallRepeatCount'].value, 3);
  assert.strictEqual(aiInt.facts['habits.smallRepeatTotal'].value, 150);
  assert.strictEqual(aiInt.context.ruleProposals[0].merchant, 'Tea Stall');
  const conflicted=box.buildAiIntelligence_([...aiRows,{...aiRows[0],transactionId:'A4',category:'Shopping',purpose:'Gift'}],aiEv,{getSheetByName:()=>null},'',null);
  assert.ok(!conflicted.context.ruleProposals,'Conflicting merchant categories must not yield a rule candidate');
  assert.strictEqual(conflicted.facts['hygiene.blankNotesExpenses'].value,2,'Canonical purpose field must count as a note');

  // 6. VerificationSuite normalizeViewMode_ alignment
  assert.ok(verCode.includes("normalizeViewMode_('other') !== 'budget_month'"));
  console.log('[PASS] Gate 0 backend privacy, Config schema, viewMode, and AIAdvisor intelligence checks');
}
testGate0BackendFixes();

function testFinoraReviewedVisualModels(){
  const html=read('src/mobile-app/Index.html');
  const source=html.slice(html.indexOf('    function finoraScopedChartRows('),html.indexOf('    function renderFinoraAllocationHorizon('));
  const box={classifyClientTxn:t=>t.accountingClass,isClientOperatingConsumption:t=>t.accountingClass==='consumption'};
  vm.createContext(box);vm.runInContext(source,box);
  const tx=(date,amount,cls,extra={})=>({date,period:date.slice(0,7),budgetMonth:'2026-02',currency:'INR',accountCode:'A',signedAmount:amount,accountingClass:cls,merchant:'Sample',...extra});
  const rows=[tx('2026-01-31',-200,'investment'),tx('2026-02-03',-100,'consumption'),tx('2026-02-03',-25,'consumption',{isRecurring:true}),tx('2026-02-05',40,'refund'),tx('2026-02-05',-999,'card_settlement'),tx('2026-02-06',-50,'consumption',{accountCode:'B'}),tx('2026-02-07',-900,'consumption',{isExcluded:true})];
  const scoped=box.finoraScopedChartRows({transactions:rows},'2026-02','budget_month','A',false);
  assert.equal(scoped.reason,'');assert.equal(scoped.rows.length,5);
  const m=box.finoraRecordedOutflowModel(scoped.rows);
  assert.deepStrictEqual(Array.from(m.labels),['2026-01-31','2026-02-03','2026-02-05']);
  assert.deepStrictEqual(Array.from(m.committed),[200,225,225]);
  assert.deepStrictEqual(Array.from(m.other),[0,100,100]);
  assert.deepStrictEqual(Array.from(m.refunds),[0,0,40]);
  assert.equal(box.finoraRecordedOutflowModel([tx('2026-02-30',-1,'consumption')]),null);
  assert.ok(box.finoraScopedChartRows({transactions:rows,isPartialHistory:true},'2026-02','budget_month','',false).reason);
  assert.ok(box.finoraScopedChartRows({transactions:rows},'2026-02','budget_month','',true).reason);
  assert.ok(box.finoraScopedChartRows({transactions:[...rows,tx('2026-02-03',-2,'consumption',{currency:'USD'})]},'2026-02','budget_month','',false).reason);
  const merchants=box.finoraMerchantRhythmModel(scoped.rows);assert.equal(merchants[0].count,2);assert.equal(merchants[0].total,125);
  const good={eligibleIncome:1000,netConsumption:400,debtService:100,eligibleInvestments:200,operatingSurplus:300};
  assert.equal(box.finoraAllocationModel(good).scale,1000);
  assert.equal(box.finoraAllocationModel({...good,netConsumption:900,operatingSurplus:-200}).scale,1200);
  assert.equal(box.finoraAllocationModel({...good,eligibleIncome:null}),null);
  assert.equal(box.finoraAllocationModel({...good,operatingSurplus:500}),null);
  console.log('[PASS] Reviewed visual models: real dates, scope, partial/mixed/masked gating, refunds and allocation identity');
}
testFinoraReviewedVisualModels();

function testLivingCreativeLayers() {
  const html = read('src/mobile-app/Index.html');
  assert.ok(html.includes('id="finoraAtmosphereLayer"'), 'Index.html should mount #finoraAtmosphereLayer');
  assert.ok(html.includes('id="finoraHorizonRoot"'), 'Index.html should mount #finoraHorizonRoot');
  assert.ok(html.includes('.finora-atmosphere-layer') && html.includes('@keyframes finoraAtmoDrift'), 'Atmosphere CSS drift rules should exist');
  assert.ok(html.includes('.finora-horizon-arc') && html.includes('[data-theme="light"] .finora-horizon-root'), 'Living horizon CSS with light theme attenuation should exist');

  const fullScript = extractMainScript(html).replace(/'<\?= sessionTicket \?>'/g, "'test-ticket'");
  const elCache = {};
  const makeMockCanvasCtx = () => {
    const ops = { clears: 0, arcs: 0, strokes: 0, fills: 0 };
    return {
      _ops: ops,
      setTransform: () => {},
      clearRect: () => { ops.clears++; },
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      bezierCurveTo: () => {},
      arc: () => { ops.arcs++; },
      stroke: () => { ops.strokes++; },
      fill: () => { ops.fills++; }
    };
  };
  const getEl = id => {
    if (!elCache[id]) {
      elCache[id] = makeMockElement(id);
      const mockCtx = makeMockCanvasCtx();
      elCache[id]._mockCtx = mockCtx;
      elCache[id].width = 640;
      elCache[id].height = 360;
      elCache[id].getContext = () => mockCtx;
      elCache[id]._testAttrs = {};
      elCache[id].setAttribute = function (k, v) { this._testAttrs[k] = String(v); };
      elCache[id].getAttribute = function (k) { return Object.prototype.hasOwnProperty.call(this._testAttrs, k) ? this._testAttrs[k] : null; };
    }
    if (id === 'finoraCompanionBootJson') {
      elCache[id].setAttribute('data-boot', '{"enabled":true,"loadingSequence":false}');
      elCache[id].textContent = '';
    }
    return elCache[id];
  };

  let reducedMotionMatches = false;
  const docAttrs = {};
  const rootStyleProps = {};
  const docBody = makeMockElement('body');
  docBody.classList = {
    _set: new Set(),
    add: s => docBody.classList._set.add(s),
    remove: s => docBody.classList._set.delete(s),
    toggle: (s, force) => (force ? docBody.classList._set.add(s) : docBody.classList._set.delete(s)),
    contains: s => docBody.classList._set.has(s)
  };
  const docListeners = {};
  const box = {
    console, Math, Date, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Promise, Intl, Set, Map,
    encodeURIComponent, decodeURIComponent,
    setTimeout: () => 1, clearTimeout: () => {},
    setInterval: () => 1, clearInterval: () => {},
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
    matchMedia: q => ({ matches: /prefers-reduced-motion/i.test(String(q)) ? reducedMotionMatches : false, addEventListener: () => {} }),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    history: { state: null, pushState: () => {}, replaceState: () => {} },
    location: { hash: '', href: 'https://script.google.com/macros/s/test/exec' },
    navigator: { userAgent: 'node' },
    document: {
      readyState: 'loading',
      visibilityState: 'visible',
      activeElement: { tagName: 'BODY', isContentEditable: false },
      body: docBody,
      head: Object.assign(makeMockElement('head'), { appendChild: () => {} }),
      documentElement: {
        setAttribute: (k, v) => { docAttrs[k] = String(v); },
        removeAttribute: k => { delete docAttrs[k]; },
        getAttribute: k => docAttrs[k] || null,
        style: { setProperty: (k, v) => { rootStyleProps[k] = String(v); } }
      },
      createElement: tag => {
        const el = makeMockElement(tag);
        const mockCtx = makeMockCanvasCtx();
        el._mockCtx = mockCtx;
        el.getContext = () => mockCtx;
        el._testAttrs = {};
        el.setAttribute = function (k, v) { this._testAttrs[k] = String(v); };
        el.getAttribute = function (k) { return Object.prototype.hasOwnProperty.call(this._testAttrs, k) ? this._testAttrs[k] : null; };
        return el;
      },
      getElementById: getEl,
      querySelector: () => makeMockElement('q'),
      querySelectorAll: () => [],
      addEventListener: (ev, fn) => { docListeners[ev] = docListeners[ev] || []; docListeners[ev].push(fn); },
      removeEventListener: () => {}
    }
  };
  box.window = box;
  box.window.innerWidth = 1280;
  box.window.innerHeight = 800;
  box.window.devicePixelRatio = 1;
  box.window.scrollY = 0;
  box.window.scrollTo = () => {};
  box.window.addEventListener = () => {};
  box.window.google = { script: { run: { withSuccessHandler() { return this; }, withFailureHandler() { return this; }, FINORA_MOBILE_GET_BOOTSTRAP() {}, FINORA_MOBILE_GET_AI_BRIEF() {} } } };

  vm.createContext(box);
  vm.runInContext(fullScript, box);
  docListeners.DOMContentLoaded.forEach(fn => fn());

  const makeBoot = (over = {}) => Object.assign({
    period: '2026-12',
    viewMode: 'budget_month',
    isPartialHistory: false,
    privacy: { hideIncome: false, maskDefault: false },
    dataIntegrity: { isReconciled: true, urgentActionableCount: 0 },
    forecast: { shortfallRisk: false, lowest30dBalance: 80000, upcomingEvents: [] },
    transactions: [],
    periodAnalytics: {}
  }, over);
  const makeAna = (over = {}) => Object.assign({
    kpis: { eligibleIncome: 100000, netConsumption: 40000, debtService: 0, eligibleInvestments: 20000, operatingSurplus: 40000 },
    wealth: { emergencyReserveMonthsCommitted: 3.5 },
    salaryBurn: { remainingSafePool: 25000 },
    healthScore: { score: 85, grade: 'Strong' }
  }, over);

  // 1. Atmosphere state derivation across unknown, healthy, watch, risk, calm
  const atmoRes = vm.runInContext(`(() => {
    const healthyBoot = ${JSON.stringify(makeBoot())};
    const healthyAna = ${JSON.stringify(makeAna())};
    return {
      noBoot: computeFinancialAtmosphereState(null, healthyAna),
      partial: computeFinancialAtmosphereState(${JSON.stringify(makeBoot({ isPartialHistory: true }))}, healthyAna),
      hideIncome: computeFinancialAtmosphereState(${JSON.stringify(makeBoot({ privacy: { hideIncome: true, maskDefault: false } }))}, healthyAna),
      maskedOpt: computeFinancialAtmosphereState(healthyBoot, healthyAna, { masked: true }),
      noAna: computeFinancialAtmosphereState(healthyBoot, null),
      riskShortfall: computeFinancialAtmosphereState(${JSON.stringify(makeBoot({ forecast: { shortfallRisk: true } }))}, healthyAna),
      riskNegSurplus: computeFinancialAtmosphereState(healthyBoot, ${JSON.stringify(makeAna({ kpis: { eligibleIncome: 40000, netConsumption: 50000, debtService: 0, eligibleInvestments: 0, operatingSurplus: -10000 } }))}),
      riskLowRunway: computeFinancialAtmosphereState(healthyBoot, ${JSON.stringify(makeAna({ wealth: { emergencyReserveMonthsCommitted: 0.6 } }))}),
      watchUnreconciled: computeFinancialAtmosphereState(${JSON.stringify(makeBoot({ dataIntegrity: { isReconciled: false } }))}, healthyAna),
      watchHighSpend: computeFinancialAtmosphereState(healthyBoot, ${JSON.stringify(makeAna({ kpis: { eligibleIncome: 100000, netConsumption: 92000, debtService: 0, eligibleInvestments: 0, operatingSurplus: 8000 } }))}),
      healthy: computeFinancialAtmosphereState(healthyBoot, healthyAna),
      calm: computeFinancialAtmosphereState(healthyBoot, ${JSON.stringify(makeAna({ kpis: { eligibleIncome: 50000, netConsumption: 20000, debtService: 0, eligibleInvestments: 30000, operatingSurplus: 0 } }))})
    };
  })()`, box);
  assert.strictEqual(atmoRes.noBoot, 'unknown');
  assert.strictEqual(atmoRes.partial, 'unknown');
  assert.strictEqual(atmoRes.hideIncome, 'unknown');
  assert.strictEqual(atmoRes.maskedOpt, 'unknown');
  assert.strictEqual(atmoRes.noAna, 'unknown');
  assert.strictEqual(atmoRes.riskShortfall, 'risk');
  assert.strictEqual(atmoRes.riskNegSurplus, 'risk');
  assert.strictEqual(atmoRes.riskLowRunway, 'risk');
  assert.strictEqual(atmoRes.watchUnreconciled, 'watch');
  assert.strictEqual(atmoRes.watchHighSpend, 'watch');
  assert.strictEqual(atmoRes.healthy, 'healthy');
  assert.strictEqual(atmoRes.calm, 'calm');

  // 2. Privacy & partial history never falsely show healthy after full bootstrap sync
  vm.runInContext(`
    state.period = '2026-12';
    state.viewMode = 'budget_month';
    state.maskInitialized = true;
    state.masked = true;
    state.bootstrap = ${JSON.stringify(makeBoot({
      periodAnalytics: { budget_month: { '2026-12': makeAna() } }
    }))};
    syncFinancialAtmosphere();
  `, box);
  assert.strictEqual(docAttrs['data-atmosphere'], 'unknown', 'Masked UI state must yield unknown atmosphere, never healthy');

  vm.runInContext(`
    state.masked = false;
    state.bootstrap.isPartialHistory = true;
    syncFinancialAtmosphere();
  `, box);
  assert.strictEqual(docAttrs['data-atmosphere'], 'unknown', 'Partial history must yield unknown atmosphere');

  vm.runInContext(`
    state.bootstrap.isPartialHistory = false;
    syncFinancialAtmosphere();
  `, box);
  assert.strictEqual(docAttrs['data-atmosphere'], 'healthy', 'Clean unmasked reconciled period should sync healthy atmosphere');

  // 3. Horizon visibility across tabs & overlays + rhythm integration + light attenuation
  vm.runInContext(`state.tab = 'home'; setRhythmPref('evening'); syncFinancialHorizon();`, box);
  assert.strictEqual(elCache.finoraHorizonRoot.getAttribute('data-visible'), 'true');
  assert.strictEqual(elCache.finoraHorizonRoot.getAttribute('data-rhythm-phase'), 'evening');

  vm.runInContext(`state.tab = 'analytics'; state.activeCardFocus = 'flow_canvas_v8'; syncFinancialHorizon();`, box);
  assert.strictEqual(elCache.finoraHorizonRoot.getAttribute('data-visible'), 'true', 'Horizon visible on Analytics cash-flow group');

  vm.runInContext(`state.activeCardFocus = 'flow_heatmap'; syncFinancialHorizon();`, box);
  assert.strictEqual(elCache.finoraHorizonRoot.getAttribute('data-visible'), 'false', 'Horizon hidden on non-cash dense calendar view');

  vm.runInContext(`state.tab = 'ledger'; syncFinancialHorizon();`, box);
  assert.strictEqual(elCache.finoraHorizonRoot.getAttribute('data-visible'), 'false', 'Horizon hidden on ledger view');

  vm.runInContext(`state.tab = 'home'; document.body.classList.add('has-open-overlay'); syncFinancialHorizon();`, box);
  assert.strictEqual(elCache.finoraHorizonRoot.getAttribute('data-visible'), 'false', 'Horizon hidden while modal overlay open');
  vm.runInContext(`document.body.classList.remove('has-open-overlay'); syncFinancialHorizon();`, box);
  assert.strictEqual(elCache.finoraHorizonRoot.getAttribute('data-visible'), 'true');

  // 4. Reduced motion & liveMotion=false stop atmospheric, horizon, and Money River movement
  vm.runInContext(`state.liveMotion = false; applyLiveMotionState();`, box);
  assert.strictEqual(docAttrs['data-atmosphere-motion'], 'false');
  assert.strictEqual(elCache.finoraAtmosphereLayer.getAttribute('data-motion'), 'static');
  assert.strictEqual(elCache.finoraHorizonRoot.getAttribute('data-motion'), 'static');

  const sankeySample = {
    totalIn: 100000,
    nodes: [
      { name: 'In: Salary', group: 'income' },
      { name: 'Allocation Pool', group: 'pool' },
      { name: 'Food & dining', group: 'category' },
      { name: 'Investments & Sweeps', group: 'investment' }
    ],
    links: [
      { source: 'In: Salary', target: 'Allocation Pool', value: 100000, flowType: 'income' },
      { source: 'Allocation Pool', target: 'Food & dining', value: 25000, flowType: 'expense' },
      { source: 'Allocation Pool', target: 'Investments & Sweeps', value: 35000, flowType: 'investment' }
    ]
  };
  const stoppedRiver = vm.runInContext(`renderMoneyRiverParticles(document.getElementById('testRiverCanvas'), ${JSON.stringify(sankeySample)}, null)`, box);
  assert.strictEqual(stoppedRiver.animated, false);
  assert.strictEqual(stoppedRiver.particlesDrawn, 0);

  // Restore live motion, then verify prefers-reduced-motion also stops movement
  reducedMotionMatches = true;
  vm.runInContext(`state.liveMotion = true; applyLiveMotionState();`, box);
  assert.strictEqual(docAttrs['data-atmosphere-motion'], 'false', 'prefers-reduced-motion must stop atmosphere motion even when liveMotion is true');
  const reducedRiver = vm.runInContext(`renderMoneyRiverParticles(document.getElementById('testRiverCanvas'), ${JSON.stringify(sankeySample)}, null)`, box);
  assert.strictEqual(reducedRiver.animated, false, 'prefers-reduced-motion must stop Money River particle animation');

  // 5. Living Money Streams hover path-isolation, flow state & unchanged chart keys/groups
  reducedMotionMatches = false;
  const riverFlow = vm.runInContext(`(() => {
    state.liveMotion = true;
    applyLiveMotionState();
    const sData = ${JSON.stringify(sankeySample)};
    const summary = syncMoneyRiverFlowState(sData);
    const canvas = document.getElementById('testRiverCanvas');
    const baseDraw = renderMoneyRiverParticles(canvas, sData, null);
    const nodeHover = setMoneyRiverHoverState({ dataType: 'node', name: 'Food & dining' });
    const nodeDraw = renderMoneyRiverParticles(canvas, sData, nodeHover);
    const edgeHover = setMoneyRiverHoverState({ dataType: 'edge', data: { source: 'Allocation Pool', target: 'Investments & Sweeps' } });
    const edgeDraw = renderMoneyRiverParticles(canvas, sData, edgeHover);
    const groups = workspaceAnalyticsGroups();
    setMoneyRiverHoverState(null);
    return { summary, baseDraw, nodeDraw, edgeDraw, groupCount: groups.length, cashKeys: groups[0].keys };
  })()`, box);

  assert.strictEqual(riverFlow.summary.totalFlow, 100000);
  assert.ok(riverFlow.summary.importantNodes['In: Salary'] > 0 && riverFlow.summary.importantNodes['Allocation Pool'] > 0);
  assert.strictEqual(riverFlow.baseDraw.animated, true);
  assert.strictEqual(riverFlow.baseDraw.activePathCount, 3);
  assert.strictEqual(riverFlow.nodeDraw.activePathCount, 1, 'Hovering leaf node should restrict active stream particles to connected edge');
  assert.strictEqual(riverFlow.nodeDraw.dimmedPathCount, 2, 'Unrelated streams should be dimmed');
  assert.strictEqual(riverFlow.edgeDraw.activePathCount, 1, 'Hovering single edge should spotlight only that stream');
  assert.ok(riverFlow.edgeDraw.particlesDrawn > 0, 'Active hovered stream must render path-local particles');
  assert.strictEqual(riverFlow.groupCount, 7, 'Existing 7 workspace analytics groups must remain unchanged');
  assert.deepStrictEqual(Array.from(riverFlow.cashKeys), ['flow_canvas_v8', 'flow_waterfall'], 'Cash flow chart keys must remain unchanged');

  // Destroy horizon cleanup check
  vm.runInContext(`destroyFinancialHorizon();`, box);
  assert.strictEqual(elCache.finoraHorizonRoot.getAttribute('data-visible'), 'false');

  // 6. Living Ideology 4-lens derivation, privacy gating, partial history & HTML render checks
  const ideologyChecks = vm.runInContext(`(() => {
    const ph = {
      activePriorities: [{ id: 'p1', title: 'Growth SIPs', dimension: 'Growth', detail: '' }],
      plannedExperiences: [{ id: 'e1', title: 'Family Trip', dimension: 'Living', targetAmount: 40000, timeline: '6m' }]
    };
    const fullBoot = ${JSON.stringify(makeBoot({
      transactions: [
        { transactionId: 'T1', date: '2026-12-05', budgetMonth: '2026-12', txnType: 'expense', signedAmount: -3000, userNotes: 'Groceries for home', category: 'Groceries' },
        { transactionId: 'T2', date: '2026-12-06', budgetMonth: '2026-12', txnType: 'expense', signedAmount: -1000, userNotes: '', category: 'Food' }
      ]
    }))};
    const fullAna = ${JSON.stringify(makeAna({
      period: '2026-12',
      spendIntel: { recurringVsOneTime: { recurringAmount: 30000, oneTimeAmount: 10000 }, oneOffExceptions: { count: 0, total: 0 }, quietSpending: { monthlyTotal: 0 } },
      mindful: { dimensions: [{ key: 'growth', label: 'Growth', amount: 45000, sharePct: 45 }, { key: 'living', label: 'Living', amount: 30000, sharePct: 30 }] }
    }))};
    const healthy = computeLivingIdeologyModel(fullBoot, fullAna, { philosophy: ph, masked: false });
    const html = renderLivingIdeologyCompass(fullBoot, fullAna);
    const maskedModel = computeLivingIdeologyModel(fullBoot, fullAna, { philosophy: ph, masked: true });
    const partialModel = computeLivingIdeologyModel(${JSON.stringify(makeBoot({ isPartialHistory: true }))}, fullAna, { philosophy: ph, masked: false });
    const hideIncModel = computeLivingIdeologyModel(${JSON.stringify(makeBoot({ privacy: { hideIncome: true, maskDefault: false } }))}, fullAna, { philosophy: ph, masked: false });
    const riskModel = computeLivingIdeologyModel(${JSON.stringify(makeBoot({ dataIntegrity: { isReconciled: false, urgentActionableCount: 2 }, forecast: { shortfallRisk: true } }))}, ${JSON.stringify(makeAna({ kpis: { eligibleIncome: 40000, netConsumption: 50000, operatingSurplus: -10000, eligibleInvestments: 0 } }))}, { philosophy: ph, masked: false });
    const timingDipModel = computeLivingIdeologyModel(${JSON.stringify(makeBoot({ forecast: { shortfallRisk: true } }))}, fullAna, { philosophy: ph, masked: false });
    return { healthy, html, maskedModel, partialModel, hideIncModel, riskModel, timingDipModel };
  })()`, box);

  assert.strictEqual(ideologyChecks.healthy.meta.purposeClarityPct, 75, '3000 noted out of 4000 should equal 75% purpose clarity');
  assert.strictEqual(ideologyChecks.healthy.lenses.length, 4);
  assert.strictEqual(ideologyChecks.healthy.lenses[1].metric, '75% steady baseline');
  assert.strictEqual(ideologyChecks.healthy.lenses[2].metric, 'Led by Growth (45%)');
  assert.strictEqual(ideologyChecks.healthy.lenses[3].metric, '1 mo → Family Trip');
  assert.strictEqual(ideologyChecks.healthy.stance.tone, 'strong');
  assert.ok(ideologyChecks.html.includes('id="finoraIdeologyCompass"') && ideologyChecks.html.includes('data-lens="imagination"'));
  assert.strictEqual(ideologyChecks.maskedModel.lenses[0].metric, 'Privacy masked');
  assert.strictEqual(ideologyChecks.maskedModel.stance.tone, 'neutral');
  assert.strictEqual(ideologyChecks.partialModel.lenses[3].metric, 'Full history pending');
  assert.strictEqual(ideologyChecks.hideIncModel.lenses[2].metric, 'Income private');
  assert.strictEqual(ideologyChecks.hideIncModel.lenses[3].metric, 'Privacy gated');
  assert.strictEqual(ideologyChecks.riskModel.lenses[0].tone, 'watch');
  assert.strictEqual(ideologyChecks.riskModel.lenses[3].metric, 'Protect buffer first');
  assert.strictEqual(ideologyChecks.timingDipModel.lenses[3].metric, '30d timing dip ahead');

  console.log('[PASS] Living creative layers: Financial Atmosphere, Horizon, Money Streams hover isolation, privacy & reduced-motion tests');
}
testLivingCreativeLayers();

function testReviewStateSyncAndQueueSelfHeal() {
  const mdsCode = read('src/mobile-app/MobileDataService.gs');
  const aiCode = read('src/mobile-app/AIAdvisor.gs');
  const propStore = {};
  const cacheStore = {};
  const sandbox = {
    console, JSON, Math, Date, Object, Array, String, Number, Boolean, RegExp, Error, Set, Map,
    Utilities: {
      getUuid: () => 'sync-uuid-12345678',
      formatDate: (d, tz, fmt) => {
        const dt = d instanceof Date ? d : new Date(d);
        const ist = new Date(dt.getTime() + 330 * 60000).toISOString();
        if (fmt === 'yyyy-MM-dd HH:mm:ss') return ist.slice(0, 10) + ' ' + ist.slice(11, 19);
        if (fmt && fmt.indexOf("yyyy-MM-dd'T'") === 0) return ist.slice(0, 19) + '+05:30';
        return ist.slice(0, 10);
      }
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (Object.prototype.hasOwnProperty.call(propStore, k) ? propStore[k] : null),
        setProperty: (k, v) => { propStore[k] = String(v); }
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: k => (Object.prototype.hasOwnProperty.call(cacheStore, k) ? cacheStore[k] : null),
        put: (k, v) => { cacheStore[k] = String(v); },
        remove: k => { delete cacheStore[k]; }
      }),
      getUserCache: () => ({
        get: k => (Object.prototype.hasOwnProperty.call(cacheStore, k) ? cacheStore[k] : null),
        put: (k, v) => { cacheStore[k] = String(v); },
        remove: k => { delete cacheStore[k]; }
      })
    },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, hasLock: () => true, releaseLock: () => {} }) },
    Session: {
      getActiveUser: () => ({ getEmail: () => 'owner@example.com' }),
      getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' })
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(mdsCode + '\n' + aiCode, sandbox);

  const txHeaders = [
    'Transaction ID', 'DateTime', 'Amount', 'Bank', 'Account Type', 'Merchant', 'Category',
    'User Notes', 'Type', 'Instrument', 'Account', 'Card Name', 'Is Recurring', 'Is Internal Transfer',
    'Needs Review', 'Counterparty', 'Ref No', 'Balance After', 'Schema Version', 'Review Status',
    'Review Reason', 'Reviewed By', 'Reviewed At', 'Rule Applied', 'Rule Type', 'Category Confidence',
    'Validation Flag', 'Created At', 'Last Updated At', 'Original Text', 'Source ID', 'Batch ID',
    'Message Hash', 'Canonical Key', 'Merchant Cleaned', 'Is Investment', 'Is Card Payment',
    'Flow Direction', 'Audit Trail', 'Budget Month', 'Income Month'
  ];
  const makeRow = (over = {}) => {
    const row = Array(txHeaders.length).fill('');
    row[0] = over.id || 'TXN-1';
    row[1] = '2026-12-10 10:00:00';
    row[2] = -350;
    row[3] = 'Axis Bank';
    row[5] = over.merchant || 'Old Merchant';
    row[6] = 'Food & dining';
    row[8] = 'expense';
    row[14] = over.needsReview !== undefined ? over.needsReview : true;
    row[19] = over.reviewStatus || 'Pending';
    row[26] = over.validationFlag || 'NEEDS_REVIEW';
    row[30] = over.sourceId || 'SRC-1';
    row[34] = over.merchantCleaned || 'old merchant';
    row[39] = '2026-12';
    row[40] = '2026-12';
    return row;
  };
  const txRows = [
    txHeaders,
    makeRow({ id: 'TXN-Q1', merchant: 'Raw Shop', needsReview: true, reviewStatus: 'Pending', validationFlag: 'NEEDS_REVIEW', merchantCleaned: 'raw shop' }),
    makeRow({ id: 'TXN-HEAL', merchant: 'Blue Tokai!', needsReview: false, reviewStatus: 'Approved', validationFlag: 'NEEDS_REVIEW', merchantCleaned: 'stale clean', sourceId: 'SRC-HEAL' }),
    makeRow({ id: 'TXN-DUP', merchant: 'Raw Shop', needsReview: true, reviewStatus: 'Pending', validationFlag: 'DUPLICATE_CANDIDATE', merchantCleaned: 'raw shop', sourceId: 'SRC-DUP' })
  ];
  const qHeaders = [
    'Queue ID', 'Run ID', 'Queued At IST', 'Action Type', 'Transaction ID', 'Canonical Txn ID',
    'Field', 'Old Value', 'New Value', 'Reason', 'Evidence Source Ref', 'Status', 'Executed At IST', 'Script Notes'
  ];
  const qRows = [
    qHeaders,
    ['AQ-1', 'RUN-1', '2026-12-15 10:00:00', 'FIELD_UPDATE', 'TXN-Q1', '', 'merchant', 'Raw Shop', 'Blue Tokai Coffee!', 'Clean merchant', 'SRC-1', 'PENDING', '', ''],
    ['AQ-2', 'RUN-1', '2026-12-15 10:01:00', 'ENRICH_NOTE', 'TXN-Q1', '', '', '', '[AI] Morning brew', 'Gmail receipt match', 'SRC-1', 'PENDING', '', ''],
    ['AQ-3', 'RUN-1', '2026-12-15 10:02:00', 'ARCHIVE_DUPLICATE', 'TXN-DUP', 'TXN-Q1', '', '', '', 'Exact UTR duplicate', 'SRC-DUP', 'PENDING', '', '']
  ];
  const changeRows = [['Change ID', 'Transaction ID', 'Changed At', 'Target Table', 'Actor', 'Field', 'Old Value', 'New Value', 'Reason', 'Request ID']];
  const srcRows = [
    ['Source ID', 'Received At', 'Source Type', 'Sender', 'Subject', 'Raw Body', 'Source Hash', 'Parser Version', 'Parse Status', 'Extracted Amount', 'Extracted Date', 'Extracted Date Precision', 'Extracted Account/Card Identifier', 'Extracted Merchant', 'Extracted Reference No', 'Linked Txn ID', 'Ingested At', 'Processing Error', 'Archived Flag', 'Notes', 'Request ID', 'Batch ID'],
    ['SRC-1', '2026-12-10', 'SMS', '', '', 'SMS alert', 'H1', '1.0', 'ACCEPTED', -350, '2026-12-10', 'DATETIME', '', 'Raw Shop', 'UTR1', 'TXN-Q1', '2026-12-10', '', false, '', '', ''],
    ['SRC-DUP', '2026-12-10', 'EMAIL', '', '', 'Email alert', 'H2', '1.0', 'DUPLICATE_CANDIDATE', -350, '2026-12-10', 'DATETIME', '', 'Raw Shop', 'UTR1', 'TXN-DUP', '2026-12-10', 'dup', false, '', '', '']
  ];
  const makeMockSheet = rows => ({
    _rows: rows,
    getLastRow: () => rows.length,
    getLastColumn: () => rows[0].length,
    getMaxRows: () => 500,
    getMaxColumns: () => rows[0].length,
    insertRowsAfter: () => {},
    deleteRow: rowNum => { rows.splice(rowNum - 1, 1); },
    getDataRange: () => ({ getValues: () => rows, getFormulas: () => rows.map(r => r.map(() => '')) }),
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValues: () => rows.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc)),
      getFormulas: () => rows.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc).map(() => '')),
      setValue: v => { rows[r - 1][c - 1] = v; },
      setValues: arr => {
        arr.forEach((rv, i) => {
          while (rows.length < r + i) rows.push([]);
          rv.forEach((val, j) => { rows[r - 1 + i][c - 1 + j] = val; });
        });
      }
    }),
    appendRow: r => rows.push(r)
  });

  const sheets = {
    'Transaction Log': makeMockSheet(txRows),
    'AI Action Queue': makeMockSheet(qRows),
    'Change Log': makeMockSheet(changeRows),
    'Source Log': makeMockSheet(srcRows),
    'Rejected & Archive Log': makeMockSheet([txHeaders]),
    'Categories': makeMockSheet([['Category Name'], ['Food & dining']])
  };
  propStore.FINORA_SPREADSHEET_ID = 'sync-mock';
  cacheStore['finora_ticket_t-sync'] = '1';
  sandbox.SpreadsheetApp = { flush: () => {}, openById: () => ({ getSheetByName: n => sheets[n] || null }) };
  sandbox.FINORA_MOBILE_GET_BOOTSTRAP = () => ({ success: true, data: { period: '2026-12' } });

  // 1. Single consistent clean-row check in buildReviewCases_
  const driftedCases = sandbox.buildReviewCases_(
    [
      { transactionId: 'T-CLEAN', sourceId: 'SRC-C', reviewStatus: 'Approved', needsReview: false, validationFlag: 'VALID', category: 'Food & dining', categoryKey: 'food & dining', txnType: 'expense', dateStr: '2026-12-10', signedAmount: -100 },
      { transactionId: 'T-DRIFT', sourceId: 'SRC-D', reviewStatus: 'Approved', needsReview: false, validationFlag: 'NEEDS_REVIEW', category: 'Food & dining', categoryKey: 'food & dining', txnType: 'expense', dateStr: '2026-12-10', signedAmount: -100 },
      { transactionId: 'T-ARCH', reviewStatus: 'Rejected - Duplicate', needsReview: false, validationFlag: 'DUPLICATE_REJECTED', category: 'Food & dining', categoryKey: 'food & dining', txnType: 'expense', dateStr: '2026-12-10', signedAmount: -100 }
    ],
    [
      { sourceId: 'SRC-C', parseStatus: 'PARSE_FAILED', archived: false },
      { sourceId: 'SRC-D', parseStatus: 'PARSE_FAILED', archived: false }
    ],
    { 'food & dining': true },
    false
  );
  assert.strictEqual(driftedCases.groups.transaction_review.length, 1);
  assert.strictEqual(driftedCases.groups.transaction_review[0].transactionId, 'T-DRIFT', 'Drifted Approved+false+NEEDS_REVIEW must appear in review queue');
  assert.strictEqual(driftedCases.groups.source_parse_failure.length, 1);
  assert.strictEqual(driftedCases.groups.source_parse_failure[0].sourceId, 'SRC-D', 'Only Approved+false+VALID may suppress linked source errors');

  // 2. AI Action Queue execution heals TXN-HEAL, updates Merchant Col F + Cleaned Col AI, and syncs O/T/AA on TXN-Q1
  const res = sandbox.FINORA_MOBILE_RESOLVE_AI_ACTION({
    sessionTicket: 't-sync',
    requestId: 'req-ai-sync-1',
    queueId: 'AQ-1',
    action: 'APPROVE_APPLY',
    confirmReview: true,
    receiptOnly: true
  });
  assert.strictEqual(res.success, true, 'FINORA_MOBILE_RESOLVE_AI_ACTION failed: ' + (res && res.error));
  assert.strictEqual(txRows[1][5], 'Blue Tokai Coffee!', 'Col F Merchant updated');
  assert.strictEqual(txRows[1][34], 'blue tokai coffee', 'Col AI Merchant Cleaned synced via finoraNormalizeMerchant');
  assert.strictEqual(txRows[1][14], false, 'Col O Needs Review synced false');
  assert.strictEqual(txRows[1][19], 'Approved', 'Col T Review Status synced Approved');
  assert.strictEqual(txRows[1][26], 'VALID', 'Col AA Validation Flag synced VALID');

  assert.strictEqual(txRows[2][14], false, 'Self-healed row Needs Review remains false');
  assert.strictEqual(txRows[2][19], 'Approved', 'Self-healed row Review Status remains Approved');
  assert.strictEqual(txRows[2][26], 'VALID', 'Self-healed row Validation Flag corrected to VALID');
  assert.strictEqual(txRows[2][34], 'blue tokai', 'Self-healed row Merchant Cleaned synced to finoraNormalizeMerchant');

  const healLogs = changeRows.filter(r => r[1] === 'TXN-HEAL' && r[5] === 'Validation Flag' && r[6] === 'NEEDS_REVIEW' && r[7] === 'VALID');
  assert.strictEqual(healLogs.length, 1, 'Self-heal must log one Change Log entry');

  // 3. ENRICH_NOTE populates blank User Notes via AI Action Queue without 400 error
  const enrichRes = sandbox.FINORA_MOBILE_RESOLVE_AI_ACTION({
    sessionTicket: 't-sync',
    requestId: 'req-ai-enrich-1',
    queueId: 'AQ-2',
    action: 'APPROVE_APPLY',
    confirmReview: true,
    receiptOnly: true
  });
  assert.strictEqual(enrichRes.success, true, 'ENRICH_NOTE should succeed: ' + (enrichRes && enrichRes.error));
  assert.strictEqual(txRows[1][7], '[AI] Morning brew', 'ENRICH_NOTE should update Col H User Notes');

  // 4. ARCHIVE_DUPLICATE honors Canonical Txn ID, archives duplicate, and relinks Source Log evidence
  const dupRes = sandbox.FINORA_MOBILE_RESOLVE_AI_ACTION({
    sessionTicket: 't-sync',
    requestId: 'req-ai-dup-1',
    queueId: 'AQ-3',
    action: 'APPROVE_APPLY',
    receiptOnly: true
  });
  assert.strictEqual(dupRes.success, true, 'ARCHIVE_DUPLICATE with Canonical Txn ID should succeed: ' + (dupRes && dupRes.error));
  assert.strictEqual(txRows[3][14], false, 'Archived duplicate Col O Needs Review false');
  assert.strictEqual(txRows[3][19], 'Rejected - Duplicate', 'Archived duplicate Col T Review Status');
  assert.strictEqual(txRows[3][26], 'DUPLICATE_REJECTED', 'Archived duplicate Col AA DUPLICATE_REJECTED');
  assert.ok(String(txRows[3][20]).includes('confirmed_duplicate_of:TXN-Q1'), 'Review Reason records survivor ID');
  assert.strictEqual(srcRows[2][15], 'TXN-Q1', 'Source Log Linked Txn ID relinked to surviving Canonical Txn ID');
  assert.strictEqual(srcRows[2][8], 'RECONCILED', 'Distinct channel source relinked to RECONCILED');
  assert.strictEqual(sheets['Rejected & Archive Log']._rows.length, 2, 'Archived row copied to Rejected & Archive Log');

  // 5. Updating merchantCleaned or merchant via FINORA_MOBILE_UPDATE_TXN keeps Col F, Col AI, Audit Trail, and readTransactions_ display in sync
  const updCleanOnly = sandbox.FINORA_MOBILE_UPDATE_TXN({
    sessionTicket: 't-sync',
    requestId: 'req-upd-clean-1',
    transactionId: 'TXN-Q1',
    reason: 'Medplus medicines',
    receiptOnly: true,
    updates: { merchantCleaned: 'Medplus', accountCode: '' }
  });
  assert.strictEqual(updCleanOnly.success, true);
  assert.strictEqual(txRows[1][5], 'Medplus', 'Updating merchantCleaned must also sync Col F Merchant for Sheet/Query views');
  assert.strictEqual(txRows[1][34], 'medplus', 'Col AI Merchant Cleaned normalized');
  assert.ok(String(txRows[1][38]).includes('Updated'), 'Audit Trail appended on edit');

  const parsedBack = sandbox.readTransactions_(
    { getSheetByName: n => sheets[n] || null },
    [],
    false
  );
  const q1Parsed = parsedBack.find(x => x.transactionId === 'TXN-Q1');
  assert.strictEqual(q1Parsed.merchantDisplay, 'Medplus', 'UI display preserves proper case Medplus when Col AI is lowercase medplus');

  // Archive + duplicate archive guard + restore with Audit Trail
  const archRes = sandbox.FINORA_MOBILE_ARCHIVE_TXN({
    sessionTicket: 't-sync',
    requestId: 'req-arch-sync-1',
    transactionId: 'TXN-Q1',
    reason: 'Test archive'
  });
  assert.strictEqual(archRes.success, true);
  const archAgain = sandbox.FINORA_MOBILE_ARCHIVE_TXN({
    sessionTicket: 't-sync',
    requestId: 'req-arch-sync-2',
    transactionId: 'TXN-Q1',
    reason: 'Duplicate archive click'
  });
  assert.strictEqual(archAgain.success, false);
  assert.strictEqual(archAgain.status, 409);

  const restRes = sandbox.FINORA_MOBILE_RESTORE_TXN({
    sessionTicket: 't-sync',
    requestId: 'req-rest-sync-1',
    transactionId: 'TXN-Q1',
    reason: 'Restore test'
  });
  assert.strictEqual(restRes.success, true);
  assert.strictEqual(txRows[1][14], false);
  assert.strictEqual(txRows[1][19], 'Approved');
  assert.strictEqual(txRows[1][26], 'VALID');
  assert.ok(String(txRows[1][38]).includes('RESTORED'), 'Restore appends Audit Trail entry');

  console.log('[PASS] Review-state triplet sync, Merchant Cleaned sync, ENRICH_NOTE, Canonical relink & self-heal checks');
}
testReviewStateSyncAndQueueSelfHeal();

function testUpgradedLoadingScreenContract() {
  const html = fs.readFileSync(path.join(ROOT, 'src/mobile-app/Index.html'), 'utf8');
  assert.ok(html.includes('.boot-progress-mini-fill {\n      display: block;') || html.includes('.boot-progress-mini-fill {\r\n      display: block;'), 'mini boot bar fill renders as block inside span track');
  assert.ok(html.includes('id="finoraBootRailFill"'), 'rainbow top-banner bottom boot rail present');
  assert.ok(html.includes('id="loaderPctBadge"'), 'live percentage badge present');
  assert.ok(html.includes('class="boot-svg-pulse'), 'Money Flow Journey loader SVG includes live pulse paths');
  assert.ok(html.includes('<circle class="health-ring-orbit"'), 'Health ring orbit arc is visible without inheriting opacity:0 from boot-svg-draw');
  assert.ok(html.includes('[data-live-motion="false"] #finoraLoaderStage .health-ring-orbit'), 'Calm Static Mode disables loader orbit motion');
  assert.ok(html.includes('[data-live-motion="false"] #finoraLoaderStage .finora-boot-rail-fill'), 'Calm Static Mode disables loader rail transition');
  console.log('[PASS] Upgraded loading screen CSS/HTML motion & progress contracts');
}
testUpgradedLoadingScreenContract();

function testDataHealthQueueUpgrades() {
  const gs = read('src/mobile-app/MobileDataService.gs');
  const html = read('src/mobile-app/Index.html');

  // Flush-before-receipt invariant on new bulk endpoint
  const bulkStart = gs.indexOf('function FINORA_MOBILE_BULK_RESOLVE_AI_ACTIONS(');
  const bulkNext = gs.indexOf('\nfunction ', bulkStart + 1);
  const bulkBody = gs.slice(bulkStart, bulkNext);
  assert.ok(bulkStart >= 0 && bulkBody.indexOf('SpreadsheetApp.flush()') < bulkBody.indexOf('if (req.receiptOnly === true)'), 'FINORA_MOBILE_BULK_RESOLVE_AI_ACTIONS must flush before compact receipt');
  assert.ok(bulkBody.indexOf('if (req.receiptOnly === true)') < bulkBody.indexOf('const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP'), 'FINORA_MOBILE_BULK_RESOLVE_AI_ACTIONS must bypass bootstrap for receiptOnly');

  const txHeaders = [
    'Transaction ID', 'DateTime', 'Amount', 'Bank', 'Account Type', 'Merchant', 'Category', 'User Notes',
    'Txn Type', 'Instrument', 'Account', 'Card Name', 'Is Recurring', 'Is Internal Transfer', 'Needs Review',
    'Counterparty', 'Ref No', 'Schema Version', 'Batch ID', 'Review Status', 'Review Reason', 'Reviewed By',
    'Reviewed At', 'Rule Applied', 'Rule Type', 'Category Confidence', 'Validation Flag', 'Created At',
    'Last Updated At', 'Original Text', 'Source ID', 'Message Hash', 'Canonical Key', 'Is Investment',
    'Merchant Cleaned', 'Is Card Payment', 'Flow Direction', 'Currency', 'Audit Trail', 'Budget Month', 'Income Month', 'DateTime Precision', 'Verified by Gemini'
  ];
  const blankRow = () => Array(txHeaders.length).fill('');
  const makeRow = o => {
    const r = blankRow();
    r[0] = o.id; r[1] = o.dt || '2026-12-23 12:00:00'; r[2] = o.amount !== undefined ? o.amount : -7098;
    r[3] = o.bank || 'SBI'; r[4] = 'Credit Card'; r[5] = o.merchant || 'R for Rabbit'; r[6] = o.category || 'Shopping';
    r[7] = o.notes || ''; r[8] = 'expense'; r[9] = 'Credit Card'; r[10] = o.account || '';
    r[14] = Boolean(o.needsReview); r[19] = o.reviewStatus || 'Approved'; r[26] = o.validationFlag || 'VALID';
    r[34] = o.merchantCleaned || (o.merchant || 'r for rabbit').toLowerCase(); r[37] = 'INR'; r[39] = '2026-12'; r[40] = '2026-12';
    return r;
  };
  const txRows = [
    txHeaders,
    makeRow({ id: '202612-089', amount: -7098, merchant: 'RFORRABBIT', account: 'SBI_CASHBACK_CC' }),
    makeRow({ id: '202612-090', amount: -7098, merchant: 'R for Rabbit', account: '' }),
    makeRow({ id: '202612-091', amount: -500, merchant: 'Already Done', account: 'SBI_CASHBACK_CC', reviewStatus: 'Rejected - Duplicate', validationFlag: 'DUPLICATE_REJECTED' }),
    makeRow({ id: '202612-092', amount: -320, merchant: 'Coffee Place', account: 'SBI_CASHBACK_CC', notes: '' })
  ];
  const qHeaders = [
    'Queue ID', 'Run ID', 'Queued At IST', 'Action Type', 'Transaction ID', 'Canonical Txn ID',
    'Field', 'Old Value', 'New Value', 'Reason', 'Evidence Source Ref', 'Status', 'Executed At IST', 'Script Notes'
  ];
  const qRows = [qHeaders,
    ['AQ-OLD-PENDING', 'RUN-0', '2026-12-01 09:00:00', 'ARCHIVE_DUPLICATE', '202612-091', '202612-089', '', '', '', 'Already resolved duplicate', '', 'PENDING', '', 'stale obsolete'],
    ['AQ-INSERT', 'RUN-1', '2026-12-24 09:53:00', 'INSERT_TXN', 'NEW', '', 'Transaction', '', '2026-12-23 18:31:56 | -1093.00 | SBI_CASHBACK_CC | FirstClub | Food & dining | Dinner', 'User confirmed unlogged SBI alert', 'Gmail 1a2a2fe7e5c7eccd', 'USER_APPROVED', '', ''],
    ['AQ-DUP-SAFE', 'RUN-1', '2026-12-24 09:53:00', 'ARCHIVE_DUPLICATE', '202612-090', '202612-089', '', '', '', 'Confirmed Order #799884 dup', 'SRC-dup', 'USER_APPROVED', '', ''],
    ['AQ-NOTE-SAFE', 'RUN-1', '2026-12-24 09:54:00', 'ENRICH_NOTE', '202612-092', '', 'User Notes', '', '[AI] Morning latte', 'Receipt match', 'Gmail', 'PENDING', '', '']
  ];
  // Append 65 newer EXECUTED rows to confirm old pending items are never dropped by 60-row cap
  for (let i = 0; i < 65; i++) {
    qRows.push(['AQ-HIST-' + i, 'RUN-H', '2026-12-24 10:00:00', 'ENRICH_NOTE', '202612-089', '', 'User Notes', '', '[AI] Historical', 'Closed', '', 'EXECUTED', '2026-12-24 10:01:00', '']);
  }

  const changeRows = [['Change ID', 'Transaction ID', 'Changed At', 'Target Table', 'Actor', 'Field', 'Old Value', 'New Value', 'Reason', 'Request ID']];
  const srcRows = [['Source ID', 'Received At', 'Source Type', 'Sender', 'Subject', 'Raw Body', 'Source Hash', 'Parser Version', 'Parse Status', 'Extracted Amount', 'Extracted Date', 'Extracted Date Precision', 'Extracted Account/Card Identifier', 'Extracted Merchant', 'Extracted Reference No', 'Linked Txn ID', 'Ingested At', 'Processing Error', 'Archived Flag', 'Notes', 'Request ID', 'Batch ID']];
  const archRows = [txHeaders.slice()];
  const makeMockSheet = rows => ({
    _rows: rows,
    getLastRow: () => rows.length,
    getLastColumn: () => rows[0].length,
    getMaxRows: () => 500,
    getMaxColumns: () => rows[0].length,
    insertRowsAfter: () => {},
    deleteRow: rowNum => { rows.splice(rowNum - 1, 1); },
    getDataRange: () => ({ getValues: () => rows, getFormulas: () => rows.map(r => r.map(() => '')) }),
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValues: () => rows.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc)),
      getFormulas: () => rows.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc).map(() => '')),
      setValue: v => { rows[r - 1][c - 1] = v; },
      setValues: arr => {
        arr.forEach((rv, i) => {
          while (rows.length < r + i) rows.push([]);
          rv.forEach((val, j) => { rows[r - 1 + i][c - 1 + j] = val; });
        });
      }
    }),
    appendRow: rv => { rows.push(rv); }
  });
  const sheets = {
    'Transaction Log': makeMockSheet(txRows),
    'AI Action Queue': makeMockSheet(qRows),
    'Change Log': makeMockSheet(changeRows),
    'Source Log': makeMockSheet(srcRows),
    'Rejected & Archive Log': makeMockSheet(archRows),
    'Categories': makeMockSheet([['Category Name', 'Expense Nature', 'Essentiality', 'Active'], ['Food & dining', 'Discretionary', 'Want', true], ['Shopping', 'Discretionary', 'Want', true]]),
    'Config': makeMockSheet([['Key', 'Value'], ['ACCOUNT_ALIAS|SBI_CASHBACK_CC|SBI|Credit Card|SBI Cashback', 'active']])
  };
  const propStore = {};
  const sandbox = {
    console, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Set, Map,
    Utilities: {
      getUuid: () => 'up-uuid-' + Math.random().toString(16).slice(2, 10),
      formatDate: (d, tz, fmt) => fmt === 'yyyy-MM-dd' ? '2026-12-24' : (fmt === 'yyyyMMdd' ? '20261224' : (fmt === 'yyyyMMddHHmmss' ? '20261224100000' : '2026-12-24 10:00:00'))
    },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, hasLock: () => true, releaseLock: () => {} }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put: () => {}, remove: () => {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => propStore[k] || null, setProperty: (k, v) => { propStore[k] = v; } }) },
    Session: { getActiveUser: () => ({ getEmail: () => 'owner@example.com' }), getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    SpreadsheetApp: {
      flush: () => {},
      openById: () => ({ getSheetByName: n => sheets[n] || null, getUrl: () => 'https://example.com' }),
      getActiveSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null, getUrl: () => 'https://example.com' })
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(gs, sandbox);
  sandbox.verifyRequestAuth_ = () => {};
  sandbox.openFinoraSpreadsheet_ = () => ({ getSheetByName: n => sheets[n] || null, getUrl: () => 'https://example.com' });
  sandbox.readConfigSheet_ = () => ({ accountResolution: [{ account: 'SBI_CASHBACK_CC', bank: 'SBI', accountType: 'Credit Card', cardName: 'SBI Cashback', instrument: 'Credit Card' }] });

  // 1. readAiActionQueue_ retains ALL pending rows even with 65 newer closed rows & marks stale rows
  const parsedQueue = sandbox.readAiActionQueue_(sandbox.openFinoraSpreadsheet_(), []);
  assert.strictEqual(parsedQueue.filter(x => x.isPending).length, 4, 'All 4 open queue rows must be retained despite >60 newer closed rows');
  assert.strictEqual(parsedQueue.filter(x => !x.isPending).length, 60, 'Closed history remains capped at 60');
  assert.strictEqual(parsedQueue.find(x => x.queueId === 'AQ-OLD-PENDING').isStale, true, 'Obsolete pending row flagged isStale');

  // 2. Cross-deduplication removes unmapped alert when ARCHIVE_DUPLICATE is pending for same txn
  const deduped = sandbox.suppressIntegrityItemsCoveredByQueue_({
    actionableLooseEndsCount: 1,
    unresolvedCount: 1,
    structuredGroups: [{ key: 'unmapped_accounts', count: 1, severity: 'Medium', status: 'Needs Mapping', items: [{ transactionId: '202612-090', merchant: 'R for Rabbit' }] }]
  }, parsedQueue.filter(x => x.isPending));
  assert.strictEqual(deduped.actionableLooseEndsCount, 0, 'Duplicate pending in queue must not double-count as unmapped');
  assert.strictEqual(deduped.suppressedByQueueCount, 1);
  assert.strictEqual(deduped.structuredGroups[0].items.length, 0);

  // 3. INSERT_TXN inserts pipe-delimited alert and rejects duplicate retry with 409
  const insRes = sandbox.FINORA_MOBILE_RESOLVE_AI_ACTION({
    sessionTicket: 't-up', requestId: 'req-ins-1', queueId: 'AQ-INSERT', action: 'APPROVE_APPLY', receiptOnly: true
  });
  assert.strictEqual(insRes.success, true, 'INSERT_TXN should succeed: ' + (insRes && insRes.error));
  assert.strictEqual(txRows.length, 6, 'New transaction row appended');
  assert.strictEqual(txRows[5][2], -1093);
  assert.strictEqual(txRows[5][5], 'FirstClub');
  assert.strictEqual(txRows[5][6], 'Food & dining');
  assert.strictEqual(srcRows.length, 2, 'Source Log row appended for INSERT_TXN');
  assert.strictEqual(qRows[2][11], 'EXECUTED', 'INSERT_TXN queue status marked EXECUTED');

  // Reset status to simulate a duplicate INSERT_TXN proposal and verify 409 guard
  qRows.push(['AQ-INSERT-DUP', 'RUN-2', '2026-12-24 10:05:00', 'INSERT_TXN', 'NEW', '', 'Transaction', '', '2026-12-23 18:31:56 | -1093.00 | SBI_CASHBACK_CC | FirstClub | Food & dining | Retry', 'Duplicate alert', 'Gmail', 'PENDING', '', '']);
  const dupInsRes = sandbox.FINORA_MOBILE_RESOLVE_AI_ACTION({
    sessionTicket: 't-up', requestId: 'req-ins-dup', queueId: 'AQ-INSERT-DUP', action: 'APPROVE_APPLY', receiptOnly: true
  });
  assert.strictEqual(dupInsRes.success, false, 'Duplicate INSERT_TXN must be blocked');
  assert.strictEqual(dupInsRes.status, 409);

  // 4. Bulk CLEAN_OBSOLETE marks AQ-OLD-PENDING SUPERSEDED without touching fresh open items
  const cleanRes = sandbox.FINORA_MOBILE_BULK_RESOLVE_AI_ACTIONS({
    sessionTicket: 't-up', requestId: 'req-bulk-clean', action: 'CLEAN_OBSOLETE', receiptOnly: true
  });
  assert.strictEqual(cleanRes.success, true);
  assert.strictEqual(cleanRes.data.supersededCount, 1);
  assert.strictEqual(qRows[1][11], 'SUPERSEDED');

  // 5. Bulk APPLY_SAFE executes safe ARCHIVE_DUPLICATE + ENRICH_NOTE, skips AQ-INSERT-DUP
  const applyRes = sandbox.FINORA_MOBILE_BULK_RESOLVE_AI_ACTIONS({
    sessionTicket: 't-up', requestId: 'req-bulk-safe', action: 'APPLY_SAFE', receiptOnly: true
  });
  assert.strictEqual(applyRes.success, true);
  assert.strictEqual(applyRes.data.appliedCount, 2, 'Safe ARCHIVE_DUPLICATE and ENRICH_NOTE applied');
  assert.strictEqual(applyRes.data.skippedCount, 1, 'INSERT_TXN safely skipped from APPLY_SAFE');
  assert.strictEqual(txRows[2][19], 'Rejected - Duplicate');
  assert.strictEqual(txRows[4][7], '[AI] Morning latte');

  // 6. Bulk DISMISS closes remaining open queue items
  const dismissRes = sandbox.FINORA_MOBILE_BULK_RESOLVE_AI_ACTIONS({
    sessionTicket: 't-up', requestId: 'req-bulk-dismiss', action: 'DISMISS', receiptOnly: true
  });
  assert.strictEqual(dismissRes.success, true);
  assert.strictEqual(dismissRes.data.dismissedCount, 1);

  // 7. Data Health UI renders bulk controls, side-by-side duplicate diff, structured chips & Audit Logs search
  const uiChecks = ['bulkResolveAiQueue', 'Clean Obsolete', 'Apply Safe', 'Archive:', 'Keep:', 'parseSchedulerInsightChips_', 'Audit Logs', 'Search merchant, amount, reason', 'openQuickRuleSheet', 'toggleTrustSelectAll'];
  uiChecks.forEach(token => assert.ok(html.includes(token), 'Index.html should include upgraded Data Health feature: ' + token));

  console.log('[PASS] Data Health INSERT_TXN, queue cross-dedupe, pending retention & bulk resolve upgrades');
}
testDataHealthQueueUpgrades();

function testUpdatePerformanceHotPath() {
  const gs = read('src/mobile-app/MobileDataService.gs');
  for (const name of ['FINORA_MOBILE_UPDATE_TXN', 'FINORA_MOBILE_ARCHIVE_TXN', 'FINORA_MOBILE_RESTORE_TXN']) {
    const start = gs.indexOf('function ' + name + '(');
    const next = gs.indexOf('\nfunction ', start + 1);
    const body = gs.slice(start, next);
    assert.ok(body.indexOf('SpreadsheetApp.flush()') < body.indexOf('if (req.receiptOnly === true)'), name + ' must flush before compact receipt');
    assert.ok(body.indexOf('if (req.receiptOnly === true)') < body.indexOf('const bootstrapRes = FINORA_MOBILE_GET_BOOTSTRAP'), name + ' must bypass full bootstrap for receiptOnly');
    assert.ok(body.includes('findTxnRowById_('), name + ' should use narrow findTxnRowById_ lookup');
  }

  const txHeaders = [
    'Transaction ID', 'DateTime', 'Amount', 'Bank', 'Account Type', 'Merchant', 'Category', 'User Notes',
    'Txn Type', 'Instrument', 'Account', 'Card Name', 'Is Recurring', 'Is Internal Transfer', 'Needs Review',
    'Counterparty', 'Ref No', 'Schema Version', 'Batch ID', 'Review Status', 'Review Reason', 'Reviewed By',
    'Reviewed At', 'Rule Applied', 'Rule Type', 'Category Confidence', 'Validation Flag', 'Created At',
    'Last Updated At', 'Original Text', 'Source ID', 'Message Hash', 'Canonical Key', 'Is Investment',
    'Merchant Cleaned', 'Is Card Payment', 'Flow Direction', 'Currency', 'Audit Trail', 'Budget Month', 'Income Month', 'DateTime Precision', 'Verified by Gemini'
  ];
  const txRows = [txHeaders];
  for (let i = 1; i <= 50; i++) {
    const r = Array(txHeaders.length).fill('');
    r[0] = 'TXN-' + i; r[2] = -100; r[5] = 'Cafe'; r[6] = 'Food & dining'; r[8] = 'expense';
    r[10] = 'SBI_CC'; r[14] = false; r[19] = 'Approved'; r[26] = 'VALID';
    txRows.push(r);
  }
  const chgRows = [['Change ID', 'Transaction ID', 'Changed At', 'Target Table', 'Actor', 'Field', 'Old Value', 'New Value', 'Reason', 'Request ID']];
  for (let i = 1; i <= 200; i++) chgRows.push(['CHG-' + i, 'TXN-1', '2026-12-01', 'Transaction Log', 'a', 'userNotes', '', 'x', 'r', 'q']);

  const stats = { txDataRange: 0, chgBodyReads: 0, srcReads: 0, catReads: 0, cfgReads: 0 };
  const makeSheet = (rows, tag) => ({
    getLastRow: () => rows.length,
    getLastColumn: () => rows[0].length,
    getMaxRows: () => 5000,
    insertRowsAfter: () => {},
    getDataRange: () => {
      if (tag === 'tx') stats.txDataRange++;
      if (tag === 'src') stats.srcReads++;
      if (tag === 'cat') stats.catReads++;
      if (tag === 'cfg') stats.cfgReads++;
      return { getValues: () => rows, getFormulas: () => rows.map(r => r.map(() => '')) };
    },
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValues: () => {
        if (tag === 'chg' && r >= 2) stats.chgBodyReads++;
        if (tag === 'src') stats.srcReads++;
        return rows.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc));
      },
      getFormulas: () => {
        if (tag === 'chg' && r >= 2) stats.chgBodyReads++;
        return rows.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc).map(() => ''));
      },
      setValues: arr => {
        arr.forEach((rv, i) => {
          while (rows.length < r + i) rows.push([]);
          rv.forEach((val, j) => { rows[r - 1 + i][c - 1 + j] = val; });
        });
      }
    }),
    appendRow: rv => { rows.push(rv); }
  });
  const sheets = {
    'Transaction Log': makeSheet(txRows, 'tx'),
    'Change Log': makeSheet(chgRows, 'chg'),
    'Source Log': makeSheet([['Source ID', 'Parse Status']], 'src'),
    'Categories': makeSheet([['Category Name']], 'cat'),
    'Config': makeSheet([['Key', 'Value']], 'cfg')
  };
  const sandbox = {
    console, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Set, Map,
    Utilities: { getUuid: () => 'perf-12345678', formatDate: () => '2026-12-24T13:50:00+05:30' },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, hasLock: () => true, releaseLock: () => {} }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put: () => {}, remove: () => {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => null, setProperty: () => {} }) },
    Session: { getActiveUser: () => ({ getEmail: () => 'owner@example.com' }), getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    SpreadsheetApp: { flush: () => {} }
  };
  vm.createContext(sandbox);
  vm.runInContext(gs, sandbox);
  sandbox.verifyRequestAuth_ = () => {};
  sandbox.openFinoraSpreadsheet_ = () => ({ getSheetByName: n => sheets[n] || null, getUrl: () => 'https://example.com' });

  // Routine note + review approval edit on a non-conflict row should NOT scan full Txn Log, Change Log body, Source Log, Categories, or Config
  const res = sandbox.FINORA_MOBILE_UPDATE_TXN({
    sessionTicket: 't-perf',
    requestId: 'req-perf-1',
    transactionId: 'TXN-42',
    receiptOnly: true,
    reason: 'Added lunch purpose',
    updates: { userNotes: 'Team lunch', reviewStatus: 'Approved', validationFlag: 'VALID', needsReview: false }
  });
  assert.strictEqual(res.success, true);
  assert.strictEqual(res.data.receiptOnly, true);
  assert.strictEqual(txRows[42][7], 'Team lunch');
  assert.strictEqual(chgRows.length, 202, 'Change Log row appended cleanly at tail');
  assert.strictEqual(stats.txDataRange, 0, 'FINORA_MOBILE_UPDATE_TXN must not call full Transaction Log getDataRange()');
  assert.strictEqual(stats.chgBodyReads, 0, 'appendChangeLogRows_ must append directly without scanning Change Log history');
  assert.strictEqual(stats.srcReads, 0, 'Routine edit on non-conflict row must skip scanning Source Log');
  assert.strictEqual(stats.catReads, 0, 'Edit without category change must skip reading Categories');
  assert.strictEqual(stats.cfgReads, 0, 'Edit without account change must skip reading Config');

  // selfHealApprovedReviewRows_ skips full formula read when 0 rows need healing
  let fullFormulaCalls = 0;
  const fakeHealSheet = { getDataRange: () => ({ getFormulas: () => { fullFormulaCalls++; return []; } }) };
  const healedCount = sandbox.selfHealApprovedReviewRows_(sandbox.openFinoraSpreadsheet_(), fakeHealSheet, txRows, sandbox.buildHeaderIndex_(txHeaders), 'test', 'req-h', []);
  assert.strictEqual(healedCount, 0);
  assert.strictEqual(fullFormulaCalls, 0, 'selfHealApprovedReviewRows_ must not call getDataRange().getFormulas() when 0 rows are drifted');

  // parseAiInsertTxnPayload_ returns a clean validation error on malformed JSON
  let jsonErrMsg = '';
  try {
    sandbox.parseAiInsertTxnPayload_('{bad json', 'r', '', {}, null);
  } catch (e) { jsonErrMsg = e.message; }
  assert.ok(jsonErrMsg.includes('INSERT_TXN JSON payload is invalid'), 'Malformed INSERT_TXN JSON must fail gracefully with clear message');

  // Bulk update must not read full-sheet formulas and must skip Source Log when approving non-conflict rows
  const bulkRes = sandbox.FINORA_MOBILE_BULK_UPDATE_TXNS({
    sessionTicket: 't-perf', requestId: 'req-bulk-perf-1', transactionIds: ['TXN-41', 'TXN-42'],
    updates: { approve: true }, reason: 'Bulk approve non-conflicts', receiptOnly: true
  });
  assert.strictEqual(bulkRes.success, true);
  assert.strictEqual(stats.srcReads, 0, 'Bulk approving non-conflict rows must skip Source Log');
  assert.strictEqual(stats.catReads, 0, 'Bulk approving without category update must skip Categories');

  // Verify Index.html handles failure on transaction detail RPC
  const html = read('src/mobile-app/Index.html');
  assert.ok(html.includes('Could not load audit details right now. Please retry.'), 'Transaction detail RPC must include graceful failure handler');
  assert.ok(!gs.includes('const formulas = sheet.getDataRange().getFormulas();'), 'Dead full-sheet getFormulas() removed from FINORA_MOBILE_BULK_UPDATE_TXNS');

  console.log('[PASS] Update hot-path performance (narrow row read, O(1) Change Log append, lazy sheet reads, receiptOnly)');
}
testUpdatePerformanceHotPath();

function testSpreadsheetParityFixes() {
  const gs = read('src/mobile-app/MobileDataService.gs');
  const sandbox = {
    console, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Set, Map,
    Utilities: { getUuid: () => 'parity-1234', formatDate: () => '2027-01-02T18:50:00+05:30' },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, hasLock: () => true, releaseLock: () => {} }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put: () => {}, remove: () => {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => null, setProperty: () => {} }) },
    Session: { getActiveUser: () => ({ getEmail: () => 'owner@example.com' }), getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    SpreadsheetApp: { flush: () => {} }
  };
  vm.createContext(sandbox);
  vm.runInContext(gs, sandbox);
  // 1. Family & Household / Investment & savings transfer rows are excluded from consumption
  assert.strictEqual(sandbox.classifyTransaction_({
    signedAmount: -100000, txnType: 'transfer', categoryKey: 'family & household',
    purpose: 'Repaid emergency money back to family member', isInternalTransfer: false, isExcluded: false
  }), 'external_transfer');
  assert.strictEqual(sandbox.classifyTransaction_({
    signedAmount: -22000, txnType: 'expense', categoryKey: 'housing & utilities',
    purpose: 'H610 Rent', isInternalTransfer: false, isExcluded: false
  }), 'consumption');

  // 2. SBI_PPF is classified as Investment Account and excluded from liquid cash totals
  const baselines = [
    { accountName: 'Axis Savings', accountCode: 'AXIS_SAVINGS', baselineBalance: 41229.26, liveBalance: 41229.26, independent: true },
    { accountName: 'SBI Savings', accountCode: 'SBI_SAVINGS', baselineBalance: 85407.41, liveBalance: 85407.41, independent: true },
    { accountName: 'Pluxee', accountCode: 'PLUXEE_WALLET', baselineBalance: 2891.82, liveBalance: 2891.82, independent: true },
    { accountName: 'Amazon Pay', accountCode: 'AMAZON_PAY_WALLET', baselineBalance: 50, liveBalance: 50, independent: true },
    { accountName: 'SBI PPF Account', accountCode: 'SBI_PPF', baselineBalance: 0, liveBalance: 5000, independent: true }
  ];
  const cfgAccounts = [
    { bank: 'SBI', accountType: 'Savings Account', account: 'SBI_PPF', cardName: 'SBI PPF Account', instrument: 'Net Banking' }
  ];
  const accounts = sandbox.buildAccountSummaries_([], baselines, cfgAccounts, []);
  const ppf = accounts.find(a => a.accountCode === 'SBI_PPF');
  assert.ok(ppf, 'SBI_PPF must remain present in account summaries');
  assert.strictEqual(ppf.group, 'Investment Account', 'SBI_PPF must not be grouped as liquid Bank Account');
  assert.strictEqual(sandbox.isLiquidAccount_(ppf), false);
  const wealth = sandbox.precomputeWealthBase_(accounts, [], []);
  assert.strictEqual(wealth.liquidAssets, 129578.49, 'Liquid cash must exclude SBI_PPF (₹5,000)');
  const wf = sandbox.buildWaterfallData_({}, accounts, baselines, false, [], '2027-01', null);
  assert.strictEqual(wf.liveConfigBalance, 129578.49, 'Waterfall liveConfigBalance must exclude SBI_PPF');

  // 3. readTransactions_ falls back to Col K when Effective Account (Col AP) contains a spreadsheet error (#REF!)
  const headers = Array(42).fill('');
  headers[0] = 'Transaction ID'; headers[1] = 'DateTime'; headers[2] = 'Amount'; headers[3] = 'Bank';
  headers[4] = 'Account Type'; headers[5] = 'Merchant'; headers[6] = 'Category'; headers[8] = 'Type';
  headers[10] = 'Account'; headers[19] = 'Review Status'; headers[26] = 'Validation Flag'; headers[41] = 'Effective Account';
  const badRow = Array(42).fill('');
  badRow[0] = 'TXN-ERR-1'; badRow[1] = '2027-01-02 10:00:00'; badRow[2] = -500; badRow[3] = 'Axis';
  badRow[4] = 'Savings Account'; badRow[5] = 'Test'; badRow[6] = 'Food & dining'; badRow[8] = 'expense';
  badRow[10] = 'AXIS_SAVINGS'; badRow[19] = 'Approved'; badRow[26] = 'VALID'; badRow[41] = '#REF!';
  const fakeSs = {
    getSheetByName: (name) => {
      if (name === 'Transaction Log') return { getDataRange: () => ({ getValues: () => [headers, badRow] }) };
      if (name === 'Monthly Summary') {
        const msH = Array(30).fill('');
        msH[0] = 'Month'; msH[1] = 'Income'; msH[2] = 'Expenses'; msH[3] = 'Net Cash';
        msH[24] = 'Budget Month Salary'; msH[25] = 'Budget Month Other Income';
        msH[26] = 'Total Budget Income'; msH[27] = 'Budget Pre-Sweep Surplus'; msH[29] = 'Dual View Reconciliation';
        const msR = Array(30).fill('');
        msR[0] = '2026-12'; msR[1] = 135233.25; msR[2] = 102627.83; msR[3] = 32605.42;
        msR[24] = 131334.25; msR[25] = 3899.00; msR[26] = 135233.25; msR[27] = -3395.58; msR[29] = 'OK';
        return { getDataRange: () => ({ getValues: () => [msH, msR] }) };
      }
      return null;
    }
  };
  const txns = sandbox.readTransactions_(fakeSs, []);
  assert.strictEqual(txns[0].accountCode, 'AXIS_SAVINGS', 'Must ignore #REF! in Effective Account');

  // 4. readMonthlySummary_ maps live Budget Month headers cleanly without aliasing Other Income to budgetExpenses
  const ms = sandbox.readMonthlySummary_(fakeSs, []);
  assert.strictEqual(ms.length, 1);
  assert.strictEqual(ms[0].budgetMonthSalary, 131334.25);
  assert.strictEqual(ms[0].budgetMonthOtherIncome, 3899);
  assert.strictEqual(ms[0].budgetIncome, 135233.25);
  assert.strictEqual(ms[0].budgetExpenses, null);
  assert.strictEqual(ms[0].budgetSurplus, -3395.58);

  // 5. Index.html Orbit snapshot reads bootstrap.accounts.banksAndWallets & signedPosition, and mirrors family & household guard
  const html = read('src/mobile-app/Index.html');
  assert.ok(html.includes("typeof hit.signedPosition === 'number'"), 'Orbit snapshot must read signedPosition');
  assert.ok(html.includes('rawAccs.banksAndWallets'), 'Orbit snapshot must unwrap bootstrap.accounts.banksAndWallets');
  assert.ok(html.includes("'family & household'"), 'Client classifier must mirror family & household transfer exclusion');

  console.log('[PASS] Spreadsheet parity fixes (PPF liquidity, Family transfer, #REF! guard, Monthly Summary headers, Orbit balances)');
}
testSpreadsheetParityFixes();

function testHorizonCheckpoint4Acceptance() {
  const gs = read('src/mobile-app/MobileDataService.gs');
  const aiGs = read('src/mobile-app/AIAdvisor.gs');
  const html = read('src/mobile-app/Index.html');

  // 1. Foundation contracts: AIAdvisor PPF guard, Sankey Pool Remainder, 3-mo Floor, Radar % captured
  assert.ok(aiGs.includes("a.group!=='Credit Card'&&a.group!=='Investment Account'"), 'AIAdvisor must exclude Investment Account from liquid check');
  assert.ok(gs.includes("const surpNode = 'Pool Remainder (Post-Inv)';"), 'Sankey remainder node must be renamed to Pool Remainder (Post-Inv)');
  assert.ok(gs.includes("label: 'Emergency Floor (3-mo)'"), '5-factor readiness pillar must be clearly named Emergency Floor (3-mo)');
  assert.ok(html.includes("metric: parsePct + '% captured'"), 'Radar Data Accuracy metric must separate capture success from verification');
  assert.ok(html.includes("aria-label=\"Default starting view\""), 'Settings must expose Start with selector');

  // 2. Run pure buildHorizonModel acceptance scenarios directly in VM
  const sandbox = {
    console, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, Set, Map,
    workspacePendingVerifierCount: (b) => Number((b && b.aiQueue && b.aiQueue.pendingCount) || 0),
    getTxnPeriodForView: (t) => t.period
  };
  vm.createContext(sandbox);
  const startIdx = html.indexOf('function formatShortDayLabel_(');
  const endIdx = html.indexOf('function runHorizonAction(');
  assert.ok(startIdx > 0 && endIdx > startIdx, 'Must locate pure buildHorizonModel helpers in Index.html');
  vm.runInContext(html.slice(startIdx, endIdx), sandbox);

  // Feed Horizon the same transaction shape that the live bootstrap delivers.
  const server = vm.createContext({console});
  vm.runInContext(gs, server);
  const txn = (date, accountCode='AXIS_SAVINGS', isExcluded=false) =>
    server.sanitizeTransactionFull_({transactionId:'demo-'+date, dateStr:date, period:date.slice(0,7),
      accountCode, signedAmount:-100, txnType:'expense', categoryKey:'shopping', isExcluded});
  const sampleBootstrap = {
    period: '2027-01',
    isPartialHistory: false,
    privacy: { hideIncome: false },
    dataIntegrity: { urgentActionableCount: 0, actionableLooseEndsCount: 1, isReconciled: null },
    aiQueue: { pendingCount: 0 },
    forecast: {
      shortfallRisk: false,
      upcomingEvents: [
        { date: '2027-01-04', kind: 'commitment', label: 'Demo Utility Bill', commitmentId: 'CMT-1' },
        { date: '2027-01-05', kind: 'commitment', label: 'Demo Loan Payment', commitmentId: 'CMT-2' },
        { date: '2027-01-05', kind: 'commitment', label: 'Demo Streaming', commitmentId: 'CMT-3' },
        { date: '2027-01-29', kind: 'income', label: 'Expected Salary' }
      ]
    },
    transactions: [
      txn('2027-01-02'), txn('2026-12-20'), txn('2026-12-19','SECOND'), txn('2026-12-18','SECOND',true)
    ]
  };

  // A. Two upcoming payment dates + unverified cash -> Check balances CTA, same-date combined
  const mBills = sandbox.buildHorizonModel(sampleBootstrap, { kpis: { eligibleIncome: 100000, operatingSurplus: 20000 } }, { period: '2027-01', today: '2027-01-02', masked: false });
  assert.strictEqual(mBills.headline, '3 payments are scheduled on 4 Jan and 5 Jan.');
  assert.strictEqual(mBills.ctaAction, 'health');
  assert.strictEqual(mBills.ctaLabel, 'Check balances →');
  assert.strictEqual(mBills.routineMapping, 1);
  assert.ok(mBills.qualification.includes('needs verification'));
  assert.strictEqual(mBills.markers[2].label, '2 events', 'Same-date events must combine into one marker');

  // B. Masked mode hides names and pauses external AI briefs
  const mMasked = sandbox.buildHorizonModel(sampleBootstrap, { kpis: {} }, { period: '2027-01', today: '2027-01-02', masked: true });
  assert.ok(!mMasked.headline.includes('Utility') && !mMasked.headline.includes('Loan'));
  assert.ok(mMasked.qualification.includes('external AI briefs are paused'));
  assert.ok(mMasked.markers.slice(1).every(mk => !/Utility|Loan|Salary/.test(mk.label)));

  // C. Urgent review outranks scheduled bills & shortfall risk
  const urgentBoot = Object.assign({}, sampleBootstrap, {
    dataIntegrity: { urgentActionableCount: 2, actionableLooseEndsCount: 3, isReconciled: true },
    forecast: { shortfallRisk: true, upcomingEvents: sampleBootstrap.forecast.upcomingEvents }
  });
  const mUrgent = sandbox.buildHorizonModel(urgentBoot, { kpis: {} }, { period: '2027-01', today: '2027-01-02', masked: false });
  assert.strictEqual(mUrgent.ctaAction, 'health');
  assert.ok(mUrgent.headline.includes('2 transactions need your urgent review'));

  // D. Partial history suppresses forecasts
  const mPartial = sandbox.buildHorizonModel(Object.assign({}, sampleBootstrap, { isPartialHistory: true }), { kpis: {} }, { period: '2027-01', today: '2027-01-02', masked: false });
  assert.strictEqual(mPartial.forecastAllowed, false);
  assert.ok(mPartial.qualification.includes('Syncing full history'));

  // E. Income hidden & account-filtered suppress household forecasts
  const mHidden = sandbox.buildHorizonModel(Object.assign({}, sampleBootstrap, { privacy: { hideIncome: true } }), { kpis: {} }, { period: '2027-01', today: '2027-01-02', masked: false });
  assert.strictEqual(mHidden.forecastAllowed, false);
  const mAcct = sandbox.buildHorizonModel(sampleBootstrap, { kpis: {} }, { period: '2027-01', today: '2027-01-02', filterAccount: 'AXIS_SAVINGS', masked: false });
  assert.strictEqual(mAcct.forecastAllowed, false);

  // F. Historical month uses recorded dates only
  const mHist = sandbox.buildHorizonModel(sampleBootstrap, { kpis: {} }, { period: '2026-12', today: '2027-01-02', masked: false });
  assert.strictEqual(mHist.forecastAllowed, false);
  assert.strictEqual(mHist.ctaAction, 'ledger');
  assert.ok(mHist.markers.every(mk => mk.kind === 'recorded'));
  assert.deepStrictEqual(Array.from(mHist.markers,m=>m.date), ['2026-12-19','2026-12-20']);
  const historicalAccount = sandbox.buildHorizonModel(sampleBootstrap, {}, {period:'2026-12', today:'2027-01-02',filterAccount:'axis_savings'});
  assert.deepStrictEqual(Array.from(historicalAccount.markers,m=>m.date),['2026-12-20']);

  // G. Quiet day with no near payments & reconciled cash
  const quietBoot = Object.assign({}, sampleBootstrap, {
    dataIntegrity: { urgentActionableCount: 0, actionableLooseEndsCount: 0, isReconciled: true },
    forecast: { shortfallRisk: false, upcomingEvents: [{ date: '2027-01-20', kind: 'income', label: 'Expected Salary' }] }
  });
  const mQuiet = sandbox.buildHorizonModel(quietBoot, { kpis: { eligibleIncome: 100000, operatingSurplus: 40000 } }, { period: '2027-01', today: '2027-01-02', masked: false });
  assert.strictEqual(mQuiet.headline, 'Nothing urgent needs your attention today.');
  assert.strictEqual(mQuiet.ctaAction, 'plan');

  // H. Negative surplus surfaces timing explanation when no higher-priority item leads
  const negSurpBoot = Object.assign({}, sampleBootstrap, {
    dataIntegrity: { urgentActionableCount: 0, actionableLooseEndsCount: 0, isReconciled: true },
    forecast: { shortfallRisk: false, upcomingEvents: [] }
  });
  const mNeg = sandbox.buildHorizonModel(negSurpBoot, { kpis: { eligibleIncome: 100000, operatingSurplus: -5000 } }, { period: '2027-01', today: '2027-01-02', masked: false });
  assert.ok(mNeg.headline.includes('above current recorded income'));
  assert.strictEqual(mNeg.ctaAction, 'story_changed');

  // I. Sync error outranks everything
  const mSync = sandbox.buildHorizonModel(urgentBoot, { kpis: {} }, { period: '2027-01', today: '2027-01-02', freshnessText: 'Sync error' });
  assert.strictEqual(mSync.ctaAction, 'refresh');
  assert.ok(!mSync.forecastAllowed && !mSync.markers.some(m=>m.kind==='commitment'));
  assert.doesNotMatch(mPartial.headline,/nothing urgent|all clear/i);
  const incomplete = sandbox.buildHorizonModel({...sampleBootstrap,isPartialHistory:true},{},
    {today:'2027-01-02',freshnessText:'History incomplete · Refresh'});
  assert.equal(incomplete.ctaAction,'refresh');
  assert.doesNotMatch(incomplete.qualification,/syncing full history/i);
  const events = [
    {date:'2027-01-02',kind:'unconfirmed',label:'Possible renewal'},
    {date:'2027-01-03',kind:'income',label:'Salary'}
  ];
  const forecastModel = list => sandbox.buildHorizonModel({...quietBoot,forecast:{upcomingEvents:list}},{},{today:'2027-01-02'});
  const tentative = forecastModel(events);
  assert.equal(tentative.paymentSummary,'');
  assert.match(tentative.markers[0].sub,/unconfirmed/i);
  assert.equal(tentative.markers.filter(m=>m.date==='2027-01-02').length,1);
  const mixed = forecastModel([...events,{date:'2027-01-03',kind:'card_settlement'}]);
  assert.match(mixed.headline,/One payment/);
  assert.equal(mixed.groups.get('2027-01-03').length,2);

  // The home prompt, Cmd/Ctrl+K and recorded flow use the same scope and privacy.
  sandbox.state={viewMode:'budget_month'};
  sandbox.fmtAmt=v=>'INR '+v;
  sandbox.esc=String;
  for (const [from,to] of [
    ['horizonConversation','activeHorizonContext'],['finoraScopedChartRows','finoraRecordedOutflowModel'],
    ['finoraAllocationModel','renderFinoraAllocationHorizon'],['horizonFlowModel','revealFinoraText']
  ]) {
    const start=html.indexOf('function '+from+'('), end=html.indexOf('function '+to+'(');
    assert.ok(start>0 && end>start);
    vm.runInContext(html.slice(start,end),sandbox);
  }
  const fc={...sampleBootstrap.forecast,shortfallRisk:true,lowestProjectedDate:'2027-01-25',
    lowestProjectedBalance:700,minOperatingBuffer:1300};
  const risk=sandbox.buildHorizonModel({...sampleBootstrap,forecast:fc},{},{today:'2027-01-02'});
  const answer=sandbox.horizonConversation(risk,fc);
  assert.match(answer.detail,/3 payments.*expected income on 29 Jan/);
  assert.match(answer.detail,/INR 600 below/);
  assert.match(answer.detail,/Verify/);
  assert.doesNotMatch(sandbox.horizonConversation({...risk,masked:true},fc).detail,/INR|29 Jan|Utility/);
  assert.match(sandbox.horizonConversation(mUrgent,fc).title,/review/);
  assert.doesNotMatch(sandbox.horizonConversation(mMasked,fc).detail,/Utility|Loan/);
  const amounts={eligibleIncome:500,netConsumption:245,debtService:25,eligibleInvestments:50,operatingSurplus:180};
  const boot={transactions:[{period:'2027-01',currency:'INR',accountCode:'a'},{period:'2027-01',currency:'USD',accountCode:'b'}]};
  const flow=(scope={},changes={})=>sandbox.horizonFlowModel(boot,{kpis:{...amounts,...changes}},{...risk,filterAccount:'A',...scope});
  assert.deepStrictEqual(Array.from(flow().ends,x=>x[1]),[245,25,50,180]);
  for(const bad of [{masked:true},{hideIncome:true},{isPartialHistory:true},{syncErr:true},
    {filterAccount:''},{filterAccount:'b'},{period:'2026-12'}]) assert.equal(flow(bad),null);
  assert.equal(flow({},{operatingSurplus:90}),null);
  assert.equal(flow({},{eligibleIncome:0}),null);
  const deficit=sandbox.renderHorizonFlow(flow({},{netConsumption:500,operatingSurplus:-75}));
  assert.match(deficit,/Period deficit/);
  assert.equal((deficit.match(/class="hz-pulse"/g)||[]).length,3,'A deficit is not an income allocation');
  sandbox.state.mutationReconcilePending=true;
  assert.equal(flow(),null);
  console.log('[PASS] Contextual forecast, recorded flow, account scope, privacy and sync guards');


  console.log('[PASS] Checkpoint 4 Horizon acceptance tests (priority order, privacy, partial load, history, negative surplus, labels)');
}
testHorizonCheckpoint4Acceptance();
