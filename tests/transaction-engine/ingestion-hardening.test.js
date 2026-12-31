const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const source = fs.readFileSync(path.join(__dirname, '../../src/transaction-engine/TransactionEngine.gs'), 'utf8');
function setup() {
  const props = {};
  const ctx=vm.createContext({Date,console:{warn(){},log(){},error(){}},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k],setProperty:(k,v)=>{props[k]=v;}})},
    Utilities:{formatDate:(d,z,f)=>{const iso=new Date(d.getTime()+330*60000).toISOString();const day=iso.slice(0,10);
      return ({yyyyMM:day.slice(0,7).replace('-',''),'yyyy-MM-dd':day,yyyy:day.slice(0,4),M:String(Number(day.slice(5,7))),'HH:mm:ss':iso.slice(11,19),'yyyy-MM-dd HH:mm:ss':day+' '+iso.slice(11,19)})[f]||day;}}
  });
  vm.runInContext(source,ctx);
  vm.runInContext('PFIS_RUNTIME_CONFIG_CACHE = []',ctx);
  return {ctx,props};
}
function sheet(rows, formulas = [], name = 'Transaction Log') {
  const calls=[];
  let maxRows=rows.length;
  return {calls,getName:()=>name,getLastRow:()=>rows.length,getLastColumn:()=>rows[0].length,
    getMaxRows:()=>maxRows,insertRowsAfter:(a,b)=>{maxRows+=b;},
    getRange:(r,c,n=1,w=1)=>({
      getValues:()=>{calls.push(['values',r,c,n,w]);return rows.slice(r-1,r-1+n).map(row=>row.slice(c-1,c-1+w));},
      getFormulas:()=>{calls.push(['formulas',r,c,n,w]);return Array.from({length:n},(_,i)=>Array.from({length:w},(_,j)=>(formulas[r-1+i]||[])[c-1+j]||''));},
      getDisplayValue:()=>String(rows[r-1][c-1])
    })
  };
}
test('dense sheet uses narrow key read and no formula scan',()=>{
  const {ctx}=setup(),s=sheet([['ID','Value'],['a','1'],['b','2']]);
  assert.equal(ctx.pfisGetNextAvailableRow(s,1),4);
  assert.deepEqual(s.calls,[['values',2,1,2,1]]);
});
test('partial row and hidden formula are preserved; truly blank row reused',()=>{
  const {ctx}=setup(),s=sheet([['ID','Value'],['','partial'],['',''],['',''],['a','1']],[[],[],['','=IF(TRUE,"","")']]);
  assert.equal(ctx.pfisGetNextAvailableRow(s,1),4);
});
test('documented FALSE checkbox defaults remain safely reusable',()=>{
  const {ctx}=setup();
  const blank=Array(15).fill('');blank[12]=false;blank[13]=false;blank[14]=false;
  const s=sheet([Array(15).fill('header'),blank]);
  assert.equal(ctx.pfisGetNextAvailableRow(s,1),2);
});
test('blank key formula is not reused',()=>{
  const {ctx}=setup(),s=sheet([['ID','Value'],['','']],[[],['=""','']]);
  assert.equal(ctx.pfisGetNextAvailableRow(s,1),3);
});
test('deleted sequence rebuilt above highest archived ID and existing active ID',()=>{
  const {ctx,props}=setup(),active=sheet([['Transaction ID'],['202612-005']]),archive=sheet([['Transaction ID'],['202612-009'],['202611-999']]);
  ctx.pfisGetRequiredSheet=()=>active;ctx.pfisGetSpreadsheet=()=>({getSheetByName:()=>archive});
  const day=ctx.pfisCreateIndiaDate(2026,12,11,0,0,0);
  assert.equal(ctx.pfisGenerateTransactionId(day),'202612-010');
  assert.equal(props.PFIS_TXN_SEQ_202612,'10');
  props.PFIS_TXN_SEQ_202612='20';
  assert.equal(ctx.pfisGenerateTransactionId(day),'202612-021');
});
test('missing optional archive preserves ID generation',()=>{
  const {ctx}=setup(),active=sheet([['Transaction ID'],['202612-005']]);
  ctx.pfisGetRequiredSheet=()=>active;ctx.pfisGetSpreadsheet=()=>({getSheetByName:()=>null});
  assert.equal(ctx.pfisGenerateTransactionId(ctx.pfisCreateIndiaDate(2026,12,11,0,0,0)),'202612-006');
});
test('synthetic workbook never changes production counter',()=>{
  const {ctx,props}=setup(),active=sheet([['Transaction ID'],['202612-005']]),archive=sheet([['Transaction ID'],['202612-009']]);
  ctx.pfisGetRequiredSheet=()=>active;ctx.pfisGetSpreadsheet=()=>({getSheetByName:()=>archive});
  vm.runInContext('PFIS_RUNTIME_SPREADSHEET_OVERRIDE_ID = "synthetic"',ctx);
  props.PFIS_TXN_SEQ_202612='25';
  assert.equal(ctx.pfisGenerateTransactionId(ctx.pfisCreateIndiaDate(2026,12,11,0,0,0)),'202612-010');
  assert.equal(props.PFIS_TXN_SEQ_202612,'25');
});
test('precise-time transactions with conflicting references do not reconcile',()=>{
  const {ctx}=setup(),day=ctx.pfisCreateIndiaDate(2026,12,11,12,0,0);
  const existing={amount:-100,bank:'Axis Bank',merchant:'DEMO SHOP',accountType:'Savings Account',refNo:'REF-A'};
  const prior={extractedDate:day,datePrecision:'DATETIME',extractedMerchant:'DEMO SHOP',extractedReferenceNo:'REF-A',accountIdentifier:'4321'};
  const incoming={amount:-100,bank:'Axis Bank',merchant:'DEMO SHOP',accountType:'Savings Account',datetime:day,datePrecision:'DATETIME',refNo:'REF-B',accountIdentifier:'4321'};
  assert.equal(ctx.pfisAssessCrossCandidate(existing,prior,incoming,incoming.merchant).kind,'CONFLICT');
  incoming.refNo='REF-A';
  assert.equal(ctx.pfisAssessCrossCandidate(existing,prior,incoming,incoming.merchant).kind,'MATCH');
});
test('legacy and modern valid formats remain accepted, malformed financial fields rejected',()=>{
  const {ctx}=setup();
  assert.equal(!!ctx.pfisParseTxnString('2026-12-11| -100 |Axis Bank|Savings Account|UPI|expense|DEMO SHOP|||'),true);
  assert.equal(!!ctx.pfisParseTxnString('2026-12-11|-100|Axis Bank|Savings Account||UPI|expense|DEMO SHOP||||DATE_ONLY'),true);
  for(const raw of ['bad|-100|Axis Bank|Savings Account|UPI|expense|DEMO SHOP|||','2026-12-11|0|Axis Bank|Savings Account|UPI|expense|DEMO SHOP|||','2026-12-11|-100||Savings Account|UPI|expense|DEMO SHOP|||','2026-12-11|-100|Axis Bank'])assert.equal(ctx.pfisParseTxnString(raw),null);
});

test('formula-like input is escaped only at spreadsheet write boundary',()=>{
  const {ctx}=setup();
  for(const value of ['=IMPORTXML("https://example.invalid","//x")','  =1+1','\t=1+1']){
    assert.equal(ctx.pfisLiteralSheetValue_(value),"'"+value);
  }
  const date=new Date('2026-12-12T00:00:00Z');
  for(const value of [-100,0,true,false,'-100','+100','Ordinary merchant',date,''])assert.equal(ctx.pfisLiteralSheetValue_(value),value);
  const raw='=1+1';
  assert.equal(ctx.pfisRowFromObject({rawBody:raw},['rawBody'])[0],raw,'Raw source remains unchanged before write');
  let stored;
  ctx.pfisGetRequiredSheet=()=>({getRange:()=>({setValues:rows=>{stored=rows[0];}})});
  ctx.pfisGetNextAvailableRow=()=>2;
  ctx.pfisInvalidateSourceCache=()=>{};
  ctx.pfisAppendSourceRow({rawBody:raw});
  assert.ok(stored.includes("'"+raw));
  assert.ok(!stored.includes(raw));
});


// Exercise the production pipeline with isolated, fixed-header in-memory sheets.
// No test calls a live Apps Script deployment or writes a production workbook.
function mutableSheet(name, headers, initial = []) {
  const rows = [Array.from(headers), ...initial.map(row => Array.from(row))];
  let width = headers.length;
  let maxRows = 500;
  const get = (r,c) => (rows[r-1] || [])[c-1] ?? '';
  const set = (r,c,v) => {
    while(rows.length<r) rows.push([]);
    rows[r-1][c-1]=v;
  };
  return {
    rows, getName:()=>name, getLastRow:()=>rows.length, getLastColumn:()=>width,
    getMaxRows:()=>maxRows, getMaxColumns:()=>width,
    insertRowsAfter:(a,b)=>{maxRows+=b;},
    insertColumnsAfter:(a,b)=>{width+=b;},
    getRange:(r,c,n=1,w=1)=>{
      const read=()=>Array.from({length:n},(_,i)=>Array.from({length:w},(_,j)=>get(r+i,c+j)));
      return {
        getValues:read, getValue:()=>get(r,c), getDisplayValue:()=>String(get(r,c)),
        getDisplayValues:()=>read().map(row=>row.map(String)),
        getFormulas:()=>Array.from({length:n},()=>Array(w).fill('')),
        setValue:v=>set(r,c,v),
        setValues:values=>{assert.equal(values.length,n);values.forEach((row,i)=>{
          assert.equal(row.length,w);row.forEach((v,j)=>set(r+i,c+j,v));
        });},
        clearContent:()=>{for(let i=0;i<n;i++)for(let j=0;j<w;j++)set(r+i,c+j,'');}
      };
    }
  };
}
function workbook({ruleScope='MERCHANT_OR_COUNTERPARTY', greetingRule=false}={}) {
  const {ctx}=setup();
  const readConst=name=>vm.runInContext(name,ctx);
  const txHeaders=[...readConst('PFIS_TX_HEADERS'),...readConst('PFIS_LEGACY_TX_HEADERS'),'Flow Direction','Audit Trail'];
  const rulesHeaders=[...readConst('PFIS_RULE_HEADERS'),...readConst('PFIS_RULE_OPTIONAL_HEADERS'),
    'Auto Purpose','Purpose Trigger','Calendar Scope','Budget Month Offset','','','','','','Match Scope'];
  const rules=[
    [true,'MERCHANT','','ARJUN TVS','Transportation','','','',false,'','','',1],
    [true,'MERCHANT','','RIVER CAB','Transportation','','','',false,'','','',1]
  ];
  if(greetingRule){
    const row=[true,'MERCHANT','','SAMPLE USER','Transfers','SAMPLE USER','','',false,'transfer','','',0];
    while(row.length<rulesHeaders.length)row.push('');
    row[rulesHeaders.indexOf('Match Scope')]=ruleScope;rules.push(row);
  }
  const tables={
    'Transaction Log':mutableSheet('Transaction Log',txHeaders),
    'Rejected & Archive Log':mutableSheet('Rejected & Archive Log',txHeaders),
    'Source Log':mutableSheet('Source Log',readConst('PFIS_SOURCE_HEADERS')),
    'Change Log':mutableSheet('Change Log',readConst('PFIS_CHANGE_HEADERS')),
    'Rules':mutableSheet('Rules',rulesHeaders,rules),
    'Config':mutableSheet('Config',[...readConst('PFIS_CONFIG_HEADERS'),'Text Pattern'],[
      ['Axis','Credit Card','AIRTELAXIS_CC','','AXIS_AIRTELAXIS_CC','Airtel Axis','Credit Card',false,1,'AIRTELAXIS_CC'],
      ['Axis','Savings Account','','','AXIS_SAVINGS','','',false,1,'']
    ])
  };
  ctx.pfisGetRequiredSheet=name=>{assert.ok(tables[name],name);return tables[name];};
  ctx.pfisGetSpreadsheet=()=>({getSheetByName:name=>tables[name]||null});
  ctx.pfisGetCategoryList=()=>['Transportation','Transfers','Miscellaneous'];
  // Deterministic ID/hash substitutes; all matching and persistence code remains real.
  const hashes=new Map();let next=0,uuid=0,requests=0;
  ctx.pfisComputeHash=value=>{
    if(!hashes.has(value))hashes.set(value,(++next).toString(16).padStart(16,'0')+'0'.repeat(48));
    return hashes.get(value);
  };
  ctx.Utilities.getUuid=()=> (++uuid).toString(16).padStart(12,'0')+'0'.repeat(20);
  vm.runInContext('PFIS_RUNTIME_CONFIG_CACHE = null; PFIS_RUNTIME_RULE_CACHE = null; PFIS_RUNTIME_SPREADSHEET_OVERRIDE_ID = "synthetic"',ctx);
  function ingest(sourceType,txnString,originalText,extra={}) {
    const requestId=extra.requestId||'REQ-'+(++requests);
    return ctx.pfisIngestSource({sourceType,txnString,originalText,requestId,...extra},requestId);
  }
  function active(){return ctx.pfisReadTransactions();}
  function get(id){return ctx.pfisGetTransaction(id,true);}
  function update(id,fields){return ctx.pfisUpdateTransaction({transactionId:id,...fields},'UPDATE-'+(++requests));}
  function cell(id,col,v){
    const n=ctx.pfisFindTransactionRow(id);assert.ok(n>=2);tables['Transaction Log'].getRange(n,col).setValue(v);
    ctx.pfisInvalidateTransactionCache();
  }
  return {ctx,tables,ingest,active,get,update,cell};
}
const cardPipe=(date,basis,ref='')=>[date,-2079,'Axis','Credit Card','AIRTELAXIS_CC','Credit Card','expense','ARJUN TVS','',ref,'',basis].join('|');
const cardSMS='Airtel Axis Bank Credit Card: INR 2079 spent at ARJUN TVS on 12/12/2026 17:57:01.';
const cardEmail='AIRTELAXIS_CC: INR 2079 spent at ARJUN TVS on 12/12/2026';
const exactCard=cardPipe('2026-12-12 17:57:01','TRANSACTION_TIME');
const dateCard=cardPipe('2026-12-12','DATE_ONLY');
const ridePipe=(time,merchant,ref,instrument='UPI')=>['2026-12-12 '+time,-20,'Axis','Savings Account','AXIS_SAVINGS',instrument,'expense',merchant,'',ref,'','TRANSACTION_TIME'].join('|');
const rideBody=(time,merchant,ref='')=>'Axis account INR 20 debited on 12/12/2026 '+time+(merchant?' to '+merchant:'')+(ref?' UPI Ref '+ref:'');
test('SMS first, date-only email with configured symbolic identity reconciles once',()=>{
  const w=workbook(),a=w.ingest('SMS',exactCard,cardSMS),b=w.ingest('EMAIL',dateCard,cardEmail);
  assert.equal(a.status,'ACCEPTED');assert.equal(b.status,'RECONCILED');
  assert.equal(b.transactionId,a.transactionId);assert.equal(w.active().length,1);
  assert.equal(b.verificationStatus,'VERIFIED');assert.equal(b.nextAction,'SHOW_RECEIPT');
  assert.equal(w.get(a.transactionId).account,'AXIS_AIRTELAXIS_CC');
  assert.equal(w.ctx.pfisGetEvidenceAccountIdentity('no card label','', 'AIRTELAXIS_CC','Axis','Credit Card').explicit,false);
});
test('date-only email first, user purpose, then SMS upgrades clock without overwriting context',()=>{
  const w=workbook(),a=w.ingest('EMAIL',dateCard,cardEmail);
  assert.equal(a.transaction.datePrecision,'DATE_ONLY');
  assert.equal(w.update(a.transactionId,{purpose:'Scooter annual service'}).success,true);
  const b=w.ingest('SMS',exactCard,cardSMS);
  assert.equal(b.status,'RECONCILED');assert.equal(w.active().length,1);
  assert.equal(b.verificationStatus,'VERIFIED');assert.equal(b.nextAction,'SHOW_RECEIPT');
  assert.equal(b.transaction.userNotes,'Scooter annual service');
  assert.equal(b.transaction.datePrecision,'DATETIME');
  assert.equal(b.transaction.dateTime.getTime(),w.ctx.pfisCreateIndiaDate(2026,12,12,17,57,1).getTime());
  assert.ok(w.tables['Change Log'].rows.some(r=>r[5]==='dateTime'));
});
test('reformatted SMS replay beats competing date-only fuzzy conflict even with precision review flag',()=>{
  const w=workbook(),a=w.ingest('SMS',exactCard,cardSMS);
  w.cell(a.transactionId,15,true);w.cell(a.transactionId,20,'Pending');
  w.cell(a.transactionId,21,'time_precision_unavailable');w.cell(a.transactionId,27,'NEEDS_REVIEW');
  // A pre-existing competing email row is simulated without changing the matcher.
  const competitor=w.ingest('MANUAL',dateCard,'AIRTELAXIS_CC duplicate imported for review',{confirmDistinct:true});
  w.tables['Source Log'].getRange(3,3).setValue('EMAIL');
  w.ctx.pfisInvalidateSourceCache();
  const replay=w.ingest('SMS',exactCard,'AXISBK-S: '+cardSMS.slice(0,-1));
  assert.equal(replay.status,'DUPLICATE_SUPPRESSED');
  assert.equal(replay.transactionId,a.transactionId);assert.equal(w.active().length,2);
  assert.notEqual(w.get(a.transactionId).validationFlag,'SOURCE_CONFLICT');
  assert.notEqual(competitor.transactionId,a.transactionId);
  assert.equal(replay.nextAction,'SHOW_RECEIPT');
});
test('truncated same-channel alert upgraded from fuller same-time evidence',()=>{
  const w=workbook(),a=w.ingest('EMAIL',ridePipe('10:48:05','Unspecified','',''),rideBody('10:48:05',''));
  const b=w.ingest('EMAIL',ridePipe('10:48:05','RIVER CAB','100000000001'),rideBody('10:48:05','RIVER CAB','100000000001'));
  assert.equal(b.status,'DUPLICATE_SUPPRESSED');assert.equal(w.active().length,1);
  assert.equal(b.transactionId,a.transactionId);assert.equal(b.transaction.merchant,'RIVER CAB');
  assert.equal(b.transaction.refNo,'100000000001');assert.equal(b.transaction.instrument,'UPI');
  assert.equal(w.tables['Transaction Log'].rows[1][34],'river cab');
  assert.equal(b.verificationStatus,'EMAIL_ONLY');assert.equal(b.sourceCount,2);
  assert.ok(w.tables['Change Log'].rows.some(r=>r[5]==='refNo'));
});
test('same-channel independent alerts remain SMS_ONLY, even with two sources',()=>{
  const w=workbook(),a=w.ingest('SMS',exactCard,cardSMS);
  const b=w.ingest('SMS',exactCard,'REFORMATTED '+cardSMS);
  assert.equal(b.status,'DUPLICATE_SUPPRESSED');assert.equal(b.verificationStatus,'SMS_ONLY');
  assert.equal(b.sourceCount,2);assert.equal(w.active().length,1);
  assert.equal(w.get(a.transactionId).verificationSource,'SMS');
});
test('Match Scope header enforces party-only default and explicit RAW_TEXT opt-in',()=>{
  const raw='Dear Sample User Holder, '+rideBody('10:48:05','RIVER CAB','100000000001');
  const parsed=ridePipe('10:48:05','RIVER CAB','100000000001');
  for(const [scope,expected] of [['MERCHANT_OR_COUNTERPARTY','RIVER CAB'],['','RIVER CAB'],['RAW_TEXT','SAMPLE USER']]){
    const w=workbook({ruleScope:scope,greetingRule:true});
    assert.equal(w.ctx.pfisGetRuleRows()[2].matchScope,scope);
    const a=w.ingest('EMAIL',parsed,raw);
    assert.equal(a.transaction.merchant,expected);
  }
});
test('late update redirects archive ID, fills blank purpose, rejects conflicting purpose and stale edit',()=>{
  const w=workbook(),a=w.ingest('SMS',exactCard,cardSMS);
  const dup=w.ingest('MANUAL',exactCard,'Manual duplicate correction',{confirmDistinct:true});
  w.cell(dup.transactionId,27,'DUPLICATE_CANDIDATE');
  const archived=w.ctx.pfisArchiveConfirmedDuplicate(dup.transactionId,a.transactionId,'Human verified same event','user','ARCHIVE-1');
  assert.equal(archived.success,true);
  const first=w.update(dup.transactionId,{purpose:'Scooter annual service'});
  assert.equal(first.success,true);assert.equal(first.redirectedFrom,dup.transactionId);
  assert.equal(first.transactionId,a.transactionId);
  const conflict=w.update(dup.transactionId,{purpose:'Different purchase'});
  assert.equal(conflict.status,'UPDATE_CONFLICT');assert.equal(conflict.error,'CONCURRENT_USER_EDIT');
  assert.equal(w.update(a.transactionId,{purpose:'Another purpose',expectedLastUpdatedAt:'2020-01-01T00:00:00Z'}).error,'CONCURRENT_USER_EDIT');
  assert.equal(w.get(a.transactionId).userNotes,'Scooter annual service');
  assert.equal(w.update(dup.transactionId,{purpose:'Service and parts',allowOverwrite:true}).success,true);
});
test('CONFIRM_DUPLICATE accepts SOURCE_CONFLICT and preserves purpose and first email evidence',()=>{
  const w=workbook(),a=w.ingest('SMS',exactCard,cardSMS);
  const dup=w.ingest('MANUAL',dateCard,'AIRTELAXIS_CC duplicate email',{confirmDistinct:true});
  w.cell(dup.transactionId,27,'SOURCE_CONFLICT');w.cell(dup.transactionId,8,'Scooter servicing and repairs');
  w.tables['Source Log'].getRange(3,3).setValue('EMAIL');
  w.tables['Source Log'].getRange(3,9).setValue('CONFLICT');w.ctx.pfisInvalidateSourceCache();
  const result=w.ctx.pfisResolveTransactionException({transactionId:dup.transactionId,resolution:'CONFIRM_DUPLICATE',
    duplicateOf:a.transactionId,reason:'Bank notification confirmed the same expense'},'ARCHIVE-2');
  assert.equal(result.status,'DUPLICATE_ARCHIVED');assert.equal(w.active().length,1);
  assert.equal(w.get(a.transactionId).userNotes,'Scooter servicing and repairs');
  assert.equal(w.get(a.transactionId).verificationStatus,'VERIFIED');
  assert.equal(w.tables['Source Log'].rows[2][8],'RECONCILED');
  assert.equal(w.get(dup.transactionId).validationFlag,'DUPLICATE_REJECTED');
});
test('two real same-day ₹20 rides with different timestamps and UTRs remain distinct',()=>{
  const w=workbook(),a=w.ingest('SMS',ridePipe('10:48:05','RIVER CAB','100000000001'),rideBody('10:48:05','RIVER CAB','100000000001'));
  const b=w.ingest('SMS',ridePipe('10:50:05','RIVER CAB','100000000002'),rideBody('10:50:05','RIVER CAB','100000000002'));
  assert.equal(a.status,'ACCEPTED');assert.equal(b.status,'ACCEPTED');assert.notEqual(a.transactionId,b.transactionId);
  assert.equal(w.active().length,2);
});
test('controlled MANUAL request creates distinct event, is idempotent and later bank alert corroborates it',()=>{
  const w=workbook();
  const pipe=ridePipe('10:48:05','RIVER CAB','100000000001');
  const a=w.ingest('MANUAL',pipe,'Auto ride to metro',{confirmDistinct:true,requestId:'MANUAL-1'});
  assert.equal(a.status,'ACCEPTED');assert.equal(a.verificationStatus,'MANUAL_ONLY');
  const replay=w.ingest('MANUAL',pipe,'Auto ride to metro',{confirmDistinct:true,requestId:'MANUAL-1'});
  assert.equal(replay.status,'IDEMPOTENT_REPLAY');
  assert.equal(w.ingest('MANUAL',ridePipe('10:49:05','RIVER CAB','different'),'Auto ride to metro',{confirmDistinct:true,requestId:'MANUAL-1'}).error,'REQUEST_ID_REUSED');
  const b=w.ingest('SMS',pipe,rideBody('10:48:05','RIVER CAB','100000000001'));
  assert.equal(b.status,'RECONCILED');assert.equal(b.transactionId,a.transactionId);
  assert.equal(b.verificationStatus,'SMS_ONLY');assert.equal(w.active().length,1);
  const distinct=w.ingest('MANUAL',pipe,'Another deliberate ride',{confirmDistinct:true,requestId:'MANUAL-2'});
  assert.equal(distinct.status,'ACCEPTED');assert.equal(w.active().length,2);
});
test('optional missing-purpose queue includes expenses and excludes rejected rows',()=>{
  const w=workbook(),a=w.ingest('SMS',exactCard,cardSMS);
  const b=w.ingest('MANUAL',ridePipe('10:48:05','RIVER CAB','100000000001'),'Ride rejected',{confirmDistinct:true});
  w.cell(b.transactionId,27,'REJECTED');
  assert.equal(w.ctx.pfisGetNeedsEnrichment(50).length,0);
  const pending=w.ctx.pfisGetNeedsEnrichment(50,true);
  assert.equal(pending.length,1);assert.equal(pending[0].transactionId,a.transactionId);
  assert.equal(pending[0].requiresPurpose,true);
});
test('ACKNOWLEDGE_REVIEW may clear valid time-precision review without modifying financial facts',()=>{
  const w=workbook(),a=w.ingest('EMAIL',dateCard,cardEmail);
  w.cell(a.transactionId,15,true);w.cell(a.transactionId,20,'Pending');
  w.cell(a.transactionId,21,'time_precision_unavailable');w.cell(a.transactionId,27,'NEEDS_REVIEW');
  const result=w.ctx.pfisResolveTransactionException({transactionId:a.transactionId,resolution:'ACKNOWLEDGE_REVIEW',
    reason:'Verified against card statement'},'REVIEW-1');
  assert.equal(result.success,true);assert.equal(w.get(a.transactionId).validationFlag,'VALID');
  assert.equal(w.get(a.transactionId).datePrecision,'DATE_ONLY');
});

test('human confirmation can merge two compatible SOURCE_CONFLICT rows and retain other conflicts',()=>{
  const w=workbook(),a=w.ingest('SMS',exactCard,cardSMS);
  const b=w.ingest('MANUAL',dateCard,'AIRTELAXIS_CC duplicate email',{confirmDistinct:true});
  const c=w.ingest('MANUAL',dateCard,'AIRTELAXIS_CC separate review candidate',{confirmDistinct:true});
  for(const id of [a.transactionId,b.transactionId,c.transactionId]){
    w.cell(id,15,true);w.cell(id,20,'Pending');w.cell(id,21,'source_conflict');w.cell(id,27,'SOURCE_CONFLICT');
  }
  for(const row of [3,4]){
    w.tables['Source Log'].getRange(row,3).setValue('EMAIL');
    w.tables['Source Log'].getRange(row,9).setValue('CONFLICT');
    w.tables['Source Log'].getRange(row,20).setValue(JSON.stringify({candidateTransactionIds:[a.transactionId]}));
  }
  w.ctx.pfisInvalidateSourceCache();
  assert.equal(w.ctx.pfisArchiveConfirmedDuplicate(b.transactionId,a.transactionId,'Confirmed first duplicate','user','MERGE-1').success,true);
  assert.equal(w.get(a.transactionId).validationFlag,'SOURCE_CONFLICT');
  assert.equal(w.ctx.pfisArchiveConfirmedDuplicate(c.transactionId,a.transactionId,'Confirmed second duplicate','user','MERGE-2').success,true);
  assert.equal(w.active().length,1);
  assert.equal(w.get(a.transactionId).validationFlag,'VALID');
  assert.equal(w.get(a.transactionId).verificationStatus,'VERIFIED');
});
test('manual event without a reference can receive a later exact-time bank reference',()=>{
  const w=workbook(),pipe=ridePipe('10:48:05','RIVER CAB','');
  const a=w.ingest('MANUAL',pipe,'Auto ride to metro',{confirmDistinct:true,requestId:'MANUAL-NOREF'});
  const b=w.ingest('SMS',ridePipe('10:48:05','RIVER CAB','100000000001'),rideBody('10:48:05','RIVER CAB','100000000001'));
  assert.equal(b.status,'RECONCILED');assert.equal(b.transactionId,a.transactionId);
  assert.equal(b.transaction.refNo,'100000000001');assert.equal(w.active().length,1);
});
test('AMOUNT+MERCHANT rules use scoped party evidence, not greetings',()=>{
  const w=workbook({ruleScope:'MERCHANT_OR_COUNTERPARTY',greetingRule:true});
  const rules=w.tables['Rules'];
  rules.getRange(4,2).setValue('AMOUNT+MERCHANT');rules.getRange(4,3).setValue(20);
  const raw='Dear Sample User Holder, '+rideBody('10:48:05','RIVER CAB','100000000001');
  const a=w.ingest('EMAIL',ridePipe('10:48:05','RIVER CAB','100000000001'),raw);
  assert.equal(a.transaction.merchant,'RIVER CAB');
});

test('getneedsenrichment accepts GET string truth values and POST booleans',()=>{
  const w=workbook(),a=w.ingest('SMS',exactCard,cardSMS);
  w.ctx.pfisAssertSchema=()=>{};
  for(const [method,value,count] of [['GET','true',1],['POST',true,1],['GET','false',0],['POST',false,0],['GET',undefined,0]]){
    const result=w.ctx.pfisRouteRequest({action:'getneedsenrichment',includeMissingPurpose:value},method);
    assert.equal(result.success,true);assert.equal(result.count,count);
    if(count)assert.equal(result.data[0].transactionId,a.transactionId);
  }
});
test('category upgrade records actual rule provenance and protects user context',()=>{
  for(const blank of [false,true]){
    const w=workbook(),a=w.ingest('EMAIL',ridePipe('10:48:05','Unspecified','',''),rideBody('10:48:05',''));
    assert.equal(a.transaction.category,'Miscellaneous');assert.match(a.transaction.ruleApplied,/DEFAULT_CATEGORY:MISCELLANEOUS/);
    if(blank)w.cell(a.transactionId,7,'');
    assert.equal(w.update(a.transactionId,{purpose:'Ride to metro'}).success,true);
    // update(purpose) does not change category or rule provenance.
    const b=w.ingest('EMAIL',ridePipe('10:48:05','RIVER CAB','100000000001'),rideBody('10:48:05','RIVER CAB','100000000001'));
    assert.equal(b.status,'DUPLICATE_SUPPRESSED');assert.equal(b.transaction.category,'Transportation');
    assert.equal(b.transaction.ruleApplied,'RULE-3');assert.equal(b.transaction.ruleType,'MERCHANT');
    assert.equal(b.transaction.userNotes,'Ride to metro');
    for(const field of ['category','ruleApplied','ruleType'])assert.ok(w.tables['Change Log'].rows.some(r=>r[5]===field));
  }
  const w=workbook(),a=w.ingest('EMAIL',ridePipe('10:48:05','Unspecified','',''),rideBody('10:48:05',''));
  assert.equal(w.update(a.transactionId,{category:'Transfers',purpose:'User classified expense'}).success,true);
  const b=w.ingest('EMAIL',ridePipe('10:48:05','RIVER CAB','100000000001'),rideBody('10:48:05','RIVER CAB','100000000001'));
  assert.equal(b.transaction.category,'Transfers');assert.equal(b.transaction.userNotes,'User classified expense');
  assert.notEqual(b.transaction.ruleApplied,'RULE-3');
});
test('explicit instrument upgrades a proven Config default, with audit, but not earlier explicit evidence',()=>{
  for(const firstInstrument of ['', 'Net Banking']){
    const w=workbook();
    w.tables.Config.getRange(3,7).setValue('Net Banking');
    const a=w.ingest('EMAIL',ridePipe('10:48:05','RIVER CAB','100000000001',firstInstrument),
      rideBody('10:48:05','RIVER CAB','100000000001')+(firstInstrument?' Net Banking':''));
    assert.equal(a.transaction.instrument,'Net Banking');
    const meta=JSON.parse(w.tables['Source Log'].rows[1][19]);
    assert.equal(meta.extractedInstrument,firstInstrument);
    assert.equal(meta.configDefaultInstrument,firstInstrument?'':'Net Banking');
    const b=w.ingest('SMS',ridePipe('10:48:05','RIVER CAB','100000000001','UPI'),
      rideBody('10:48:05','RIVER CAB','100000000001')+' via UPI');
    assert.equal(b.status,'RECONCILED');assert.equal(w.active().length,1);
    assert.equal(b.transaction.instrument,firstInstrument?'Net Banking':'UPI');
    const changes=w.tables['Change Log'].rows.filter(r=>r[5]==='instrument');
    assert.equal(changes.length,firstInstrument?0:1);
    if(!firstInstrument){assert.equal(changes[0][6],'Net Banking');assert.equal(changes[0][7],'UPI');}
    const c=w.ingest('SMS',ridePipe('10:48:05','RIVER CAB','100000000001','IMPS'),
      rideBody('10:48:05','RIVER CAB','100000000001')+' via IMPS');
    assert.equal(c.transaction.instrument,firstInstrument?'Net Banking':'UPI');
  }
});
test('legacy source without instrument provenance and Rule override are not treated as proven Config defaults',()=>{
  for(const legacy of [true,false]){
    const w=workbook();w.tables.Config.getRange(3,7).setValue('Net Banking');
    if(!legacy){
      const headers=w.tables.Rules.rows[0];
      const col=headers.findIndex(h=>h==='Instrument Override')+1;assert.ok(col);
      w.tables.Rules.getRange(3,col).setValue('Net Banking');
    }
    const a=w.ingest('EMAIL',ridePipe('10:48:05','RIVER CAB','100000000001',''),rideBody('10:48:05','RIVER CAB','100000000001'));
    assert.equal(a.transaction.instrument,'Net Banking');
    if(legacy){
      const meta=JSON.parse(w.tables['Source Log'].rows[1][19]);
      delete meta.extractedInstrument;delete meta.configDefaultInstrument;
      w.tables['Source Log'].getRange(2,20).setValue(JSON.stringify(meta));w.ctx.pfisInvalidateSourceCache();
    }else assert.equal(JSON.parse(w.tables['Source Log'].rows[1][19]).configDefaultInstrument,'');
    const b=w.ingest('SMS',ridePipe('10:48:05','RIVER CAB','100000000001'),rideBody('10:48:05','RIVER CAB','100000000001')+' via UPI');
    assert.equal(b.status,'RECONCILED');assert.equal(b.transaction.instrument,'Net Banking');
    assert.ok(!w.tables['Change Log'].rows.some(r=>r[5]==='instrument'));
  }
});
test('Config distinctive raw bill phrases map internal card payments without loosening Rules scope',()=>{
  const w=workbook();
  const config=w.tables.Config;
  const rows=[['Axis','Savings Account','','SBI Credit Card Bill','AXIS_SAVINGS','SBI Cashback','Net Banking',true,1,''],
    ['Axis','Savings Account','','ICICI Bank Credit Card Bill','AXIS_SAVINGS','ICICI Amazon Pay','Net Banking',true,1,''],
    ['Axis','Savings Account','','Bill','SHORT_MATCH','','Net Banking',true,1,'']];
  rows.forEach((r,i)=>config.getRange(4+i,1,1,r.length).setValues([r]));
  const rules=w.tables.Rules;rules.getRange(4,1,1,13).setValues([[true,'MERCHANT','','SBI Credit Card Bill','Transfers','','','',false,'transfer','','',1]]);
  for(const [phrase,card] of [['SBI Credit Card Bill','SBI Cashback'],['ICICI Bank Credit Card Bill','ICICI Amazon Pay']]){
    const p=w.ctx.pfisParseTxnString('2026-12-12 10:48:05|-200|Axis|Savings Account|||card_payment|Unspecified||||TRANSACTION_TIME');
    const raw='Axis account INR 200 debited on 12/12/2026 10:48:05 for '+phrase;
    const mapped=w.ctx.pfisResolveConfig(p,raw);assert.equal(mapped.isInternal,true);assert.equal(mapped.cardName,card);
    assert.equal(w.ctx.pfisEvaluateRules(p,raw).ruleApplied,'');
  }
  const p={bank:'Axis',accountType:'Savings Account',merchant:'Unspecified',counterparty:''};
  assert.equal(w.ctx.pfisResolveConfig(p,'Axis generic Bill payment').isInternal,false);
  assert.equal(w.ctx.pfisResolveConfig({...p,counterparty:'Bill'},'Axis debit').account,'SHORT_MATCH');
});
test('Match Scope header accepts normalized variants',()=>{
  const w=workbook({greetingRule:true,ruleScope:'RAW_TEXT'});
  const rules=w.tables.Rules;rules.getRange(1,rules.getLastColumn()).setValue(' match_scope ');
  assert.equal(w.ctx.pfisGetRuleRows()[2].matchScope,'RAW_TEXT');
  const result=w.ingest('EMAIL',ridePipe('10:48:05','RIVER CAB','100000000001'),
    'Dear Sample User Holder, '+rideBody('10:48:05','RIVER CAB','100000000001'));
  assert.equal(result.transaction.merchant,'SAMPLE USER');
});
test('strong reference lookup falls back from placeholder source ref to canonical ref',()=>{
  const w=workbook(),a=w.ingest('SMS',ridePipe('10:48:05','RIVER CAB','100000000001'),rideBody('10:48:05','RIVER CAB','100000000001'));
  const incoming=w.ctx.pfisParseTxnString(ridePipe('10:48:05','RIVER CAB','100000000001'));
  for(const placeholder of ['NA','N/A','unknown','']){
    w.tables['Source Log'].getRange(2,15).setValue(placeholder);w.ctx.pfisInvalidateSourceCache();
    const match=w.ctx.pfisFindStrongReferenceMatch_(incoming,'EMAIL');
    assert.equal(match.status,'MATCHED');assert.equal(match.transactionId,a.transactionId);
  }
  w.tables['Source Log'].getRange(2,15).setValue('OTHER-REF');w.ctx.pfisInvalidateSourceCache();
  assert.equal(w.ctx.pfisFindStrongReferenceMatch_(incoming,'EMAIL').status,'NO_MATCH');
});

test('known category with blank expense purpose remains eligible for enrichment',()=>{
  const w=workbook(), a=w.ingest('SMS',exactCard,cardSMS);
  assert.equal(a.transaction.category,'Transportation');
  assert.equal(a.requiresCategoryClassification,false);
  assert.equal(a.requiresPurpose,true);
  assert.equal(a.needsEnrichment,true);
  assert.equal(a.nextAction,'ASK_PURPOSE');
  const b=w.update(a.transactionId,{purpose:'Scooter annual service'});
  assert.equal(b.success,true);
  assert.equal(b.requiresPurpose,false);
  assert.equal(b.needsEnrichment,false);
});
test('reconciled expense advertises missing purpose without opening a second prompt',()=>{
  const w=workbook(),a=w.ingest('SMS',exactCard,cardSMS),b=w.ingest('EMAIL',dateCard,cardEmail);
  assert.equal(b.transactionId,a.transactionId);
  assert.equal(b.requiresPurpose,true);
  assert.equal(b.needsEnrichment,true);
  assert.equal(b.nextAction,'SHOW_RECEIPT');
});

test('SBI SMS/email pair reconciles but a later date-only same-channel alert remains a review candidate',()=>{
  const w=workbook();
  const body='Rs.149.00 spent on your SBI Credit Card ending 4321 at DEMO FOOD on 13/12/26.';
  const pipe=bank=>['2026-12-13',-149,bank,'Credit Card','','Credit Card','expense','DEMO FOOD','','','','DATE_ONLY'].join('|');
  const a=w.ingest('SMS',pipe('SBI'),'SBICRD-S\n'+body);
  const b=w.ingest('EMAIL',pipe('SBI Card'),'Dear Cardholder, '+body.replace('ending 4321','ending with XX4321').replace('13/12/26.','13-12-26'));
  assert.equal(b.status,'RECONCILED');
  assert.equal(b.transactionId,a.transactionId);
  assert.equal(w.active().length,1);
  const c=w.ingest('SMS',pipe('SBI'),body);
  assert.equal(c.status,'DUPLICATE_CANDIDATE');
  assert.notEqual(c.transactionId,a.transactionId);
  assert.equal(w.active().length,2);
  assert.equal(c.transaction.validationFlag,'DUPLICATE_CANDIDATE');
});
test('positive refund protects type from merchant expense override and clears bogus refund instrument',()=>{
  const w=workbook();
  const rules=w.tables.Rules;
  rules.getRange(4,1,1,16).setValues([[true,'MERCHANT','','Amazon','Shopping','Amazon','',0,false,'expense','','',1,'R-AMZ','Merchant Rule','Wallet']]);
  w.tables.Config.getRange(4,1,1,9).setValues([['Amazon Pay','Wallet','','','AMAZON_PAY_WALLET','Amazon Pay Wallet','Wallet',false,1]]);
  const pipe=['2026-11-19',204,'Amazon Pay','Wallet','','refund','refund','Amazon Pay eGift Card','','9000000000000001','','DATE_ONLY'].join('|');
  const res=w.ingest('EMAIL',pipe,'Amazon Pay India Refund Rs.204.00 credited to Amazon Pay balance');
  assert.equal(res.status,'ACCEPTED');
  assert.equal(res.transaction.type,'refund');
  assert.equal(res.transaction.instrument,'Wallet');
  assert.equal(res.transaction.account,'AMAZON_PAY_WALLET');
});
test('Income Month optional header is populated consistently for expense rows as well as income rows',()=>{
  const w=workbook();
  const prev=w.tables['Transaction Log'];
  const ext=mutableSheet('Transaction Log',[...prev.rows[0],'Budget Month','Income Month']);
  w.ctx.pfisGetRequiredSheet=name=>{assert.ok(name==='Transaction Log'?ext:w.tables[name],name);return name==='Transaction Log'?ext:w.tables[name];};
  w.ctx.pfisGetSpreadsheet=()=>({getSheetByName:name=>name==='Transaction Log'?ext:(w.tables[name]||null)});
  const res=w.ingest('SMS',exactCard,cardSMS);
  assert.equal(res.status,'ACCEPTED');
  const row=ext.rows[1];
  assert.ok(Object.prototype.toString.call(row[39])==='[object Date]','Budget Month populated');
  assert.ok(Object.prototype.toString.call(row[40])==='[object Date]','Income Month populated');
});
test('pfisSyncReviewState_, merchant cleaned sync, and self-heal keep O/T/AA and AI synchronized',()=>{
  const w=workbook();
  const res=w.ingest('SMS',exactCard,cardSMS);
  assert.equal(res.status,'ACCEPTED');
  const txId=res.transaction.transactionId;
  const txSheet=w.tables['Transaction Log'];

  // 1. Direct helper syncs Needs Review (O=15), Review Status (T=20), Validation Flag (AA=27)
  w.ctx.pfisSyncReviewState_(txSheet,2,'APPROVED');
  assert.equal(txSheet.rows[1][14],false);
  assert.equal(txSheet.rows[1][19],'Approved');
  assert.equal(txSheet.rows[1][26],'VALID');

  w.ctx.pfisSyncReviewState_(txSheet,2,{status:'PENDING',flag:'SOURCE_CONFLICT'});
  assert.equal(txSheet.rows[1][14],true);
  assert.equal(txSheet.rows[1][19],'Pending');
  assert.equal(txSheet.rows[1][26],'SOURCE_CONFLICT');

  w.ctx.pfisSyncReviewState_(txSheet,2,'REJECTED_DUPLICATE');
  assert.equal(txSheet.rows[1][14],false);
  assert.equal(txSheet.rows[1][19],'Rejected - Duplicate');
  assert.equal(txSheet.rows[1][26],'DUPLICATE_REJECTED');

  // 2. Updating Merchant (Col F) syncs Merchant Cleaned (Col AI=35) and review triplet
  w.ctx.pfisSyncReviewState_(txSheet,2,{status:'PENDING',flag:'NEEDS_REVIEW'});
  txSheet.rows[1][20]='enrichment_required';
  const upd=w.ctx.pfisUpdateTransaction({
    transactionId:txId, merchant:'Blue Tokai — Roasters!', purpose:'Morning coffee',
    category:'Transportation', actor:'user'
  },'REQ-SYNC-MERCH');
  assert.equal(upd.success,true);
  assert.equal(txSheet.rows[1][5],'Blue Tokai — Roasters!');
  assert.equal(txSheet.rows[1][34],'blue tokai roasters');
  assert.equal(txSheet.rows[1][14],false);
  assert.equal(txSheet.rows[1][19],'Approved');
  assert.equal(txSheet.rows[1][26],'VALID');

  // 3. External edit drift: Approved + Needs Review=false + NEEDS_REVIEW is not clean until self-healed
  txSheet.rows[1][26]='NEEDS_REVIEW';
  txSheet.rows[1][34]='stale merchant';
  w.ctx.pfisInvalidateTransactionCache();
  assert.equal(w.ctx.pfisGetPendingReview(50).some(x=>x.transactionId===txId),true,'Drifted Approved/NEEDS_REVIEW row should appear in review queue filter');

  const changeCountBefore=w.tables['Change Log'].rows.length;
  const healed=w.ctx.pfisSelfHealApprovedRowsPass_('REQ-HEAL-1','system_reconciliation');
  assert.equal(healed,1);
  assert.equal(txSheet.rows[1][14],false);
  assert.equal(txSheet.rows[1][19],'Approved');
  assert.equal(txSheet.rows[1][26],'VALID');
  assert.equal(txSheet.rows[1][34],'blue tokai roasters');
  assert.equal(w.tables['Change Log'].rows.length,changeCountBefore+1,'Self-heal logs one Change Log entry');
  assert.equal(w.ctx.pfisGetPendingReview(50).some(x=>x.transactionId===txId),false,'Clean Approved/false/VALID row excluded from review queue filter');
});

function demoPayment(type = 'expense', merchant = 'Unspecified', party = 'DEMO RECIPIENT', w = workbook()) {
  const pipe = ['2026-12-12 23:04:26', -1120, 'Axis', 'Savings Account', 'AXIS_SAVINGS',
    'UPI', type, merchant, party, '123456789101', '', 'TRANSACTION_TIME'].join('|');
  const original = 'Axis account INR 1120 debited on 12/12/2026 23:04:26 to ' + party + ' UPI Ref 123456789101';
  const input = ['SMS', pipe, original];
  const a = w.ingest(...input);
  return {w, id: a.transactionId, a, input, ctx: w.ctx};
}

test('unmatched UPI recipient can be confirmed in the purpose update before the model runs', () => {
  const {w, id, a} = demoPayment();
  assert.equal(a.transaction.reviewReason, 'merchant_missing_or_unusable');
  assert.equal(a.requiresPurpose, true);
  const b = w.update(id, {purpose:'Taxi to work', merchant:a.transaction.counterparty,
    expectedLastUpdatedAt:a.transaction.lastUpdatedAt.toISOString()});
  assert.equal(b.transaction.needsReview, false);
  assert.equal(b.nextAction, 'CLASSIFY_CATEGORY');
  assert.equal(b.isDefaultCategoryFallback, true);
  const c = w.update(id, {category:'NO_RELIABLE_CATEGORY'});
  assert.equal(c.error, 'INVALID_CATEGORY');
  assert.equal(w.get(id).userNotes, 'Taxi to work');
  assert.equal(w.get(id).requiresCategoryClassification, true);
  const d = w.update(id, {category:'Transportation', expectedLastUpdatedAt:b.transaction.lastUpdatedAt.toISOString()});
  assert.equal(d.nextAction, 'SHOW_RECEIPT');
  assert.equal(d.transaction.userNotes, 'Taxi to work');
  assert.equal(d.transaction.counterparty, 'DEMO RECIPIENT');
  assert.equal(w.tables['Source Log'].rows.length, 2);
});

test('purpose and category alone cannot silently resolve a missing payee', () => {
  const {w, id} = demoPayment();
  const b = w.update(id, {purpose:'Taxi fare', category:'Transportation'});
  assert.equal(b.transaction.reviewReason, 'merchant_missing_or_unusable');
  assert.equal(b.nextAction, 'REVIEW');
});

test('ambiguous outgoing UPI transfer is separate from an expense and needs context once', () => {
  const {a, w, id, ctx} = demoPayment('transfer');
  assert.equal(a.requiresPaymentClarification, true);
  assert.equal(a.requiresPurpose, false);
  assert.equal(a.transaction.type, 'transfer');
  assert.equal(ctx.pfisNeedsPaymentClarification_({...a.transaction, amount:1120}), false);
  assert.equal(ctx.pfisNeedsPaymentClarification_({...a.transaction, instrument:'NEFT'}), false);
  assert.equal(ctx.pfisNeedsPaymentClarification_({...a.transaction, ruleApplied:'RULE-2'}), false);
  const b = w.update(id, {merchant:a.transaction.counterparty, purpose:'Family support'});
  assert.equal(b.requiresPaymentClarification, false);
  assert.equal(b.transaction.type, 'transfer');
  assert.equal(b.transaction.isInternalTransfer, false);
});

test('a header-mapped internal transfer corrected to expense agrees across reports', () => {
  const w = workbook();
  const cfg = w.tables.Config.rows[2];
  cfg[3] = 'DEMO RECIPIENT';
  cfg[7] = true;
  const {a, id, ctx} = demoPayment('transfer', 'DEMO RECIPIENT', 'DEMO RECIPIENT', w);
  assert.equal(a.transaction.isInternalTransfer, true);
  assert.equal(a.requiresPaymentClarification, false);
  const b = w.update(id, {type:'expense', purpose:'Taxi fare', category:'Transportation'});
  assert.equal(b.transaction.isInternalTransfer, false);
  assert.ok(b.changedFields.includes('isInternalTransfer'));
  assert.equal(ctx.pfisGetFinancialOverview({}).totals.cashFlowNet, -1120);
  assert.equal(ctx.pfisGetCategoryBreakdown({}).data[0].grossExpenses, 1120);
  assert.ok(w.tables['Change Log'].rows.some(row => row[5] === 'isInternalTransfer'));
});

test('stale timestamp blocks new notes, type, merchant and fallback confirmation', () => {
  const {w, id} = demoPayment();
  for (const edit of [{type:'transfer'}, {merchant:'DEMO RECIPIENT'}, {purpose:'Taxi fare'}, {category:'Miscellaneous'}]) {
    const b = w.update(id, {...edit, expectedLastUpdatedAt:'2020-01-01T00:00:00Z'});
    assert.equal(b.error, 'CONCURRENT_USER_EDIT');
  }
  assert.equal(w.get(id).userNotes, '');
  assert.equal(w.get(id).type, 'expense');
  assert.equal(w.get(id).merchant, 'Unspecified');
  assert.equal(w.get(id).requiresCategoryClassification, true);
});

test('legacy miscellaneous can be corrected with a fresh active list from gettransaction', () => {
  const {w, id, ctx} = demoPayment('transfer');
  w.update(id, {category:'Miscellaneous'});
  assert.equal(ctx.pfisGetNeedsEnrichment(10, true)[0].requiresPaymentClarification, true);
  ctx.pfisAssertSchema = () => {};
  const read = includeCategories => ctx.pfisRouteRequest({action:'gettransaction', transactionId:id, includeCategories}, 'POST');
  assert.equal(read(false).data.allowedCategories, undefined);
  assert.ok(read(true).data.allowedCategories.includes('Transportation'));
  assert.equal(read(true).data.requiresCategoryClassification, false);
});

test('unresolved account is preserved on payee correction', () => {
  const {w, id} = demoPayment();
  w.cell(id, 11, '');
  const b = w.update(id, {merchant:'DEMO RECIPIENT', purpose:'Taxi fare', category:'Transportation'});
  assert.equal(b.transaction.reviewReason, 'config_mapping_unresolved');
  assert.equal(b.transaction.needsReview, true);
});

test('replay, deferred review and unknown type remain noninteractive', () => {
  const {w, a, input, ctx} = demoPayment('transfer');
  assert.equal(w.ingest(...input).nextAction, 'SHOW_RECEIPT');
  assert.equal(ctx.pfisApplyClientReviewIntent(a, {isReviewNeeded:true}, 'LOCKED').nextAction, 'REVIEW');
  assert.equal(demoPayment('NA').a.nextAction, 'REVIEW');
});

test('broader merchant fallback can be reconsidered from the active list', () => {
  const w = workbook(), rule = w.tables.Rules.rows[2];
  rule[1] = 'AMOUNTMERCHANT';
  rule[2] = 100;
  const {a} = demoPayment('expense', 'RIVER CAB', 'RIVER CAB', w);
  assert.equal(a.purposePromptReason, 'MERCHANT_RULE_VARIANCE');
  assert.equal(a.nextAction, 'ASK_PURPOSE');
  assert.ok(a.allowedCategories.includes('Transportation'));
});

test('limited queues verify only the first requested items and preserve source-only entries', () => {
  const {w, ctx} = demoPayment();
  const t = w.tables['Transaction Log'].rows;
  for (let i=1; i<294; i++) t.push(['TEST-'+i, ...t[1].slice(1)]);
  ctx.pfisInvalidateTransactionCache();
  const original = ctx.pfisGetVerificationState;
  let calls = 0;
  ctx.pfisGetVerificationState = (...args) => {calls++; return original(...args);};
  for (const read of [ctx.pfisGetPendingReview, ctx.pfisGetNeedsEnrichment]) {
    calls = 0;
    assert.equal(read(10).length, 10);
    assert.equal(calls, 10);
  }
  const other = workbook();
  other.ingest('SMS','broken','Example unparsable source');
  assert.equal(other.ctx.pfisGetPendingReview(1)[0].kind, 'source_parse_failure');
});

test('broad category can be reconsidered using only the purpose-save response', () => {
  const w = workbook(), rule = w.tables.Rules.rows[2];
  rule[1] = 'AMOUNTMERCHANT';
  rule[2] = 100;
  const {id} = demoPayment('expense', 'RIVER CAB', 'RIVER CAB', w);
  const saved = w.update(id, {purpose:'Trip to the station'});
  assert.equal(saved.purposePromptReason, '');
  assert.equal(saved.nextAction, 'SHOW_RECEIPT');
  assert.equal(saved.requiresCategoryClassification, false);
  assert.equal(saved.shouldRecheckCategory, true);
  assert.ok(saved.allowedCategories.includes('Transportation'));
  const confirmed = w.update(id, {category:'Transportation'});
  assert.equal(confirmed.shouldRecheckCategory, false);
  const combined = w.update(id, {purpose:'Trip to work', category:'Transportation'});
  assert.equal(combined.shouldRecheckCategory, false);
});

test('type correction prompts category reconsideration once without changing an active label', () => {
  const {w, id} = demoPayment('transfer');
  w.update(id, {category:'Transfers'});
  const saved = w.update(id, {type:'expense', merchant:'DEMO RECIPIENT', purpose:'Taxi fare'});
  assert.equal(saved.transaction.category, 'Transfers');
  assert.equal(saved.shouldRecheckCategory, true);
  assert.ok(saved.allowedCategories.includes('Transportation'));
  const confirmed = w.update(id, {category:'Transportation'});
  assert.equal(confirmed.shouldRecheckCategory, false);
  assert.equal(confirmed.transaction.userNotes, 'Taxi fare');
});

test('omitted category preserves a firm assignment while blank retains legacy fallback', () => {
  const {w, id} = demoPayment('expense', 'RIVER CAB', 'RIVER CAB');
  const saved = w.update(id, {purpose:'Ride to office'});
  assert.equal(saved.transaction.category, 'Transportation');
  assert.equal(saved.shouldRecheckCategory, false);
  const legacy = w.update(id, {category:''});
  assert.equal(legacy.transaction.category, 'Miscellaneous');
  assert.equal(legacy.isDefaultCategoryFallback, true);
  const retry = w.update(id, {purpose:'Ride to office and back'});
  assert.equal(retry.shouldRecheckCategory, true);
  assert.equal(retry.transaction.ruleApplied, legacy.transaction.ruleApplied);
  assert.equal(retry.transaction.userNotes, 'Ride to office and back');
});

test('pending review limit returns the ordered transaction then source prefix using one source snapshot', () => {
  const {w, ctx, id} = demoPayment();
  const ledger = w.tables['Transaction Log'].rows;
  ledger.push(['TX-2', ...ledger[1].slice(1)]);
  ctx.pfisInvalidateTransactionCache();
  const source = w.tables['Source Log'];
  for (const [sourceId, parseStatus] of [['A','PARSE_FAILED'], ['B','ACCEPTED'], ['C','CONFLICT'], ['D','PARSE_FAILED']]) {
    source.rows.push(ctx.pfisRowFromObject({sourceId, parseStatus, sourceType:'SMS', processingError:'check '+sourceId},
      vm.runInContext('PFIS_SOURCE_FIELDS',ctx)));
  }
  ctx.pfisInvalidateSourceCache();
  let reads = 0;
  const original = ctx.pfisReadFixedRows;
  ctx.pfisReadFixedRows = (sheet, width) => {
    if (sheet === source) reads++;
    return original(sheet, width);
  };
  const expected = ['transaction/'+id, 'transaction/TX-2', 'source_parse_failure/A',
    'source_conflict/C', 'source_parse_failure/D'];
  for (const limit of [1, 2, 3, 4, 5, 10, 3]) {
    const rows = ctx.pfisGetPendingReview(limit);
    assert.deepEqual(Array.from(rows, r => r.kind+'/'+(r.sourceId || r.transactionId)), expected.slice(0, limit));
    for (const r of rows) if (r.sourceId) assert.equal(r.reason, 'check '+r.sourceId);
  }
  assert.equal(reads, 1);
});

test('ignoreBlankOptionalFields keeps valid purpose and skips blank/invalid optional fields', () => {
  const {w, id} = demoPayment();
  const saved = w.update(id, {
    ignoreBlankOptionalFields: true,
    merchant: '',
    type: '',
    purpose: 'Taxi fare to airport',
    category: 'NO_RELIABLE_CATEGORY'
  });
  assert.equal(saved.success, true);
  assert.equal(saved.status, 'UPDATED');
  assert.equal(saved.transaction.userNotes, 'Taxi fare to airport');
  assert.equal(saved.transaction.category, 'Miscellaneous');
  assert.equal(saved.isDefaultCategoryFallback, true);
  assert.deepEqual(Array.from(saved.ignoredFields).sort(), ['category', 'merchant', 'type']);

  const quoted = w.update(id, {
    ignoreBlankOptionalFields: true,
    merchant: 'NA',
    purpose: '',
    type: 'expense',
    category: '\u201CTransportation\u201D'
  });
  assert.equal(quoted.success, true);
  assert.equal(quoted.transaction.userNotes, 'Taxi fare to airport');
  assert.equal(quoted.transaction.type, 'expense');
  assert.equal(quoted.transaction.category, 'Transportation');
  assert.deepEqual(Array.from(quoted.ignoredFields).sort(), ['merchant', 'purpose']);

  const allIgnored = w.update(id, {
    ignoreBlankOptionalFields: true,
    merchant: 'Unspecified',
    type: '',
    purpose: 'NA',
    category: 'BadLabel'
  });
  assert.equal(allIgnored.success, true);
  assert.equal(allIgnored.status, 'NO_CHANGE');
  assert.equal(allIgnored.transaction.userNotes, 'Taxi fare to airport');
  assert.equal(allIgnored.transaction.category, 'Transportation');
  assert.deepEqual(Array.from(allIgnored.ignoredFields).sort(), ['category', 'merchant', 'purpose', 'type']);
});

test('pfisParseTxnString normalizes NA bank, date-only basis mismatch, and outer backticks', () => {
  const {ctx} = setup();
  const naBank = ctx.pfisParseTxnString('2026-12-30 12:45:39|-1120.00|NA|Savings Account|NA|UPI|expense|DEMO PAYEE|DEMO PAYEE|503303721842|NA|TRANSACTION_TIME');
  assert.ok(naBank);
  assert.equal(naBank.bank, 'Other');
  assert.equal(naBank.amount, -1120);
  assert.equal(naBank.datetimeBasis, 'TRANSACTION_TIME');

  const dateOnlyMismatch = ctx.pfisParseTxnString('`2026-10-31|-37800.00|SBI Card|Credit Card|SBICASHBACKCC|Credit Card|expense|DEMO STORE|DEMO STORE|NA|NA|TRANSACTION_TIME`');
  assert.ok(dateOnlyMismatch);
  assert.equal(dateOnlyMismatch.datePrecision, 'DATE_ONLY');
  assert.equal(dateOnlyMismatch.datetimeBasis, 'DATE_ONLY');

  const missingBasis = ctx.pfisParseTxnString('2026-10-31|-100.00|Unknown|Savings Account|NA|UPI|expense|DEMO SHOP|DEMO SHOP|NA|NA|NA');
  assert.ok(missingBasis);
  assert.equal(missingBasis.bank, 'Other');
  assert.equal(missingBasis.datetimeBasis, 'DATE_ONLY');

  assert.equal(ctx.pfisParseTxnString('2026-12-11|-100||Savings Account|UPI|expense|DEMO SHOP|||'), null);
});
