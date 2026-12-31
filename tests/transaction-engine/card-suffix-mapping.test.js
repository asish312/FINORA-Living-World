const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const source = fs.readFileSync(path.join(__dirname, '../../src/transaction-engine/TransactionEngine.gs'), 'utf8');

function setup() {
  const ctx = vm.createContext({ console: {warn(){},error(){},log(){}} });
  vm.runInContext(source, ctx);
  const row = (account, suffix, extra = {}) => ({
    bank:'SBI Card', accountType:'Credit Card', accountCardSuffix:suffix,
    merchantContains:'', textPattern:'', account, cardName:account,
    instrument:'Credit Card', isInternal:false, priority:10, ...extra
  });
  const rows = [row('DEMO_CASHBACK_CC','4321'),row('DEMO_CASHBACK_CC','6789'),
    row('DEMO_OTHER_CC','9876'),row('DEMO_OTHER_CC','DEMO_OTHER_CC')];
  const setRows = values => vm.runInContext('FINORA_RUNTIME_CONFIG_CACHE = ' + JSON.stringify(values), ctx);
  setRows(rows);
  const parsed = {bank:'SBI Card',accountType:'Credit Card',type:'expense',instrument:'Credit Card',merchant:'DEMO SHOP'};
  const raw = 'Rs.2,070.69 spent on your SBI Credit Card ending 4321 at DEMO SHOP on 11/12/26.';
  return {ctx,row,rows,setRows,parsed,raw};
}
test('unique numeric suffix resolves a card without alias', () => {
  const {ctx,parsed,raw} = setup();
  const result = ctx.finoraResolveConfig(parsed,raw);
  assert.equal(result.account,'DEMO_CASHBACK_CC');
  assert.equal(result.identityEvidence,true);
});
test('alternate suffix resolves the same configured account', () => {
  const {ctx,parsed,raw} = setup();
  assert.equal(ctx.finoraResolveConfig(parsed,raw.replace('4321','6789')).account,'DEMO_CASHBACK_CC');
});
test('source-visible suffix overrides stale parser alias and Rule account', () => {
  const {ctx,parsed,raw} = setup();
  parsed.accountAlias='DEMO_OTHER_CC';
  const result=ctx.finoraResolveConfig(parsed,raw);
  assert.equal(result.account,'DEMO_CASHBACK_CC');
  assert.equal(ctx.finoraResolveCanonicalAccount({accountOverride:'DEMO_OTHER_CC'},result),'DEMO_CASHBACK_CC');
});
test('conflicting unconditional suffix rows fail closed regardless of priority', () => {
  const {ctx,row,rows,setRows,parsed,raw} = setup();
  setRows([...rows,row('DEMO_OTHER_CC','4321',{priority:1})]);
  const result=ctx.finoraResolveConfig(parsed,raw);
  assert.equal(result.ambiguous,true);
  assert.equal(ctx.finoraResolveCanonicalAccount({accountOverride:'DEMO_OTHER_CC'},result),'');
});
test('conflicting original account label stays ambiguous', () => {
  const {ctx,parsed,raw} = setup();
  const result=ctx.finoraResolveConfig(parsed,raw+' DEMO_OTHER_CC');
  assert.equal(result.identityConflict,true);
  assert.equal(ctx.finoraResolveCanonicalAccount({accountOverride:'DEMO_OTHER_CC'},result),'');
});
test('same suffix at another issuer does not conflict', () => {
  const {ctx,row,rows,setRows,parsed,raw} = setup();
  setRows([...rows,row('DEMO_AXIS_CC','4321',{bank:'Axis Bank'})]);
  assert.equal(ctx.finoraResolveConfig(parsed,raw).account,'DEMO_CASHBACK_CC');
});
test('symbolic parser alias requires corroborating raw evidence', () => {
  const {ctx,parsed} = setup();
  parsed.accountAlias='DEMO_OTHER_CC';
  const missing=ctx.finoraResolveConfig(parsed,'Rs.100 spent at DEMO SHOP.');
  assert.equal(missing.account,'');
  assert.equal(!!missing.identityEvidence,false);
  const backed=ctx.finoraResolveConfig(parsed,'DEMO_OTHER_CC: Rs.100 spent at DEMO SHOP.');
  assert.equal(backed.account,'DEMO_OTHER_CC');
  assert.equal(backed.identityEvidence,true);
});
test('conditional config rows are not used as unconditional suffix mappings', () => {
  const {ctx,row,setRows,parsed,raw} = setup();
  setRows([row('DEMO_OTHER_CC','4321',{merchantContains:'DIFFERENT SHOP'})]);
  assert.equal(ctx.finoraResolveConfig(parsed,raw).account,'');
});
test('source-visible account identity wins over stale aliases including card-payment classification', () => {
  const {ctx,parsed,raw} = setup();
  parsed.accountAlias='DEMO_OTHER_CC';
  parsed.type='card_payment';
  assert.equal(ctx.finoraResolveConfig(parsed,raw).account,'DEMO_CASHBACK_CC');
  parsed.type='transfer';parsed.accountType='Savings Account';
  assert.equal(ctx.finoraResolveConfig(parsed,raw).account,'');
});
test('four-digit text suffix with leading zero is not converted to numeric', () => {
  const {ctx,row,setRows,parsed,raw} = setup();
  setRows([row('DEMO_ZERO_CC','0321')]);
  assert.equal(ctx.finoraResolveConfig(parsed,raw.replace('4321','0321')).account,'DEMO_ZERO_CC');
});
test('unrecognized card suffix is not assigned by new path', () => {
  const {ctx,row,setRows,parsed,raw} = setup();
  setRows([row('DEMO_CASHBACK_CC','4321')]);
  assert.equal(ctx.finoraResolveConfig(parsed,raw.replace('4321','2222')).account,'');
});

test('matching merchant-specific Config row within verified account retains existing behavior', () => {
  const {ctx,row,rows,setRows,parsed,raw} = setup();
  setRows([...rows,row('DEMO_CASHBACK_CC','4321',{merchantContains:'DEMO SHOP',instrument:'UPI',isInternal:true})]);
  const result=ctx.finoraResolveConfig(parsed,raw);
  assert.equal(result.account,'DEMO_CASHBACK_CC');
  assert.equal(result.instrument,'UPI');
  assert.equal(result.isInternal,true);
});

test('SBI credit card alias resolves same configured suffix without mapping savings to a card',()=>{
  const {ctx,parsed,raw}=setup();
  parsed.bank='SBI';
  assert.equal(ctx.finoraResolveConfig(parsed,raw).account,'DEMO_CASHBACK_CC');
  assert.equal(ctx.finoraGetEvidenceAccountIdentity(raw,'','','SBI','Credit Card').value,'DEMO_CASHBACK_CC');
  parsed.accountType='Savings Account';
  assert.equal(ctx.finoraResolveConfig(parsed,raw).account,'');
  assert.equal(ctx.finoraGetEvidenceAccountIdentity(raw,'','','SBI','Savings Account').explicit,false);
});
