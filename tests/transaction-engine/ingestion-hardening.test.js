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
    Utilities:{formatDate:(d,z,f)=>{const day=new Date(d.getTime()+330*60000).toISOString().slice(0,10);return f==='yyyyMM'?day.slice(0,7).replace('-',''):day;}}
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
