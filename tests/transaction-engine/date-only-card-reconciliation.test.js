const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const source = fs.readFileSync(path.join(__dirname, '../../src/transaction-engine/TransactionEngine.gs'), 'utf8');
const sms = 'Rs.2,070.69 spent on your SBI Credit Card ending 4321 at DEMO SHOP on 11/12/26. Trxn. not done by you? Report at https://example.invalid/Dispute';
const email = 'This is to inform you that, ' + sms + '. If you have not authorized this transaction please contact the Helpline.';
function setup() {
  const ctx = vm.createContext({
    Date, console: {warn(){},error(){},log(){}},
    Utilities: { formatDate: (d, zone, format) => {
      if (format !== 'yyyy-MM-dd') throw new Error('Unexpected date format: ' + format);
      return new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
    }}
  });
  vm.runInContext(source, ctx);
  vm.runInContext('FINORA_RUNTIME_CONFIG_CACHE = []', ctx);
  const day = ctx.finoraCreateIndiaDate(2026, 12, 11, 0, 0, 0);
  const existing = { transactionId: 'DEMO-001', bank: 'SBI Card', accountType: 'Credit Card',
    amount: -2070.69, dateTime: day, merchant: 'DEMO SHOP', account: '',
    type: 'expense', validationFlag: 'NEEDS_REVIEW', reviewReason: 'config_mapping_ambiguous' };
  const prior = { sourceId: 'DEMO-SRC-1', sourceType: 'SMS', datePrecision: 'DATE_ONLY',
    extractedDate: day, extractedMerchant: 'DEMO SHOP', accountIdentifier: '4321', rawBody: sms };
  const incoming = { bank: 'SBI Card', accountType: 'Credit Card', amount: -2070.69, datetime: day,
    merchant: 'DEMO SHOP', account: '', accountIdentifier: '4321', datePrecision: 'DATE_ONLY',
    type: 'expense', rawEvidence: email };
  ctx.finoraReadTransactions = () => [existing];
  ctx.finoraBuildSourceIndex = () => ({ 'DEMO-001': [prior] });
  return { ctx, existing, prior, incoming };
}
test('date-only SMS/email same raw spend and suffix reconcile without configured alias', () => {
  const { ctx, incoming } = setup();
  const match = ctx.finoraFindCrossChannelMatch(incoming, 'EMAIL', incoming.merchant);
  assert.equal(match.status, 'MATCHED');
  assert.equal(match.transactionId, 'DEMO-001');
  assert.equal(match.reason, 'sbi_date_only_spend_evidence_match');
});
test('email first then SMS also reconciles', () => {
  const { ctx, prior, incoming } = setup();
  prior.sourceType = 'EMAIL'; prior.rawBody = email; incoming.rawEvidence = sms;
  assert.equal(ctx.finoraFindCrossChannelMatch(incoming, 'SMS', incoming.merchant).status, 'MATCHED');
});
for (const [name, change] of [
  ['different card', i => { i.accountIdentifier = '4322'; i.rawEvidence = email.replace('4321','4322'); }],
  ['different amount', i => { i.amount = -2071.69; i.rawEvidence = email.replace('2,070.69','2,071.69'); }],
  ['different date', i => { i.datetime = new Date(i.datetime.getTime()+86400000); i.rawEvidence = email.replace('11/12/26','12/12/26'); }],
  ['different merchant', i => { i.merchant = 'OTHER SHOP'; i.rawEvidence = email.replace('DEMO SHOP','OTHER SHOP'); }],
  ['parser contradicts raw amount', i => { i.rawEvidence = email.replace('2,070.69','2,071.69'); }],
  ['parser contradicts raw merchant', i => { i.rawEvidence = email.replace('DEMO SHOP','OTHER SHOP'); }],
  ['parser contradicts raw date', i => { i.rawEvidence = email.replace('11/12/26','12/12/26'); }],
  ['missing suffix', i => { i.accountIdentifier = ''; i.rawEvidence = email.replace('ending 4321',''); }],
  ['different template and suffix', i => { i.rawEvidence = 'SBI credit card ending 4322 debited Rs.2070.69 at DEMO SHOP on 11/12/26'; }],
  ['different bank', i => { i.bank = 'OTHER BANK'; }],
  ['precise incoming time', i => { i.datePrecision = 'DATETIME'; }]
]) {
  test(name + ' does not auto-link using fallback', () => {
    const { ctx, incoming } = setup(); change(incoming);
    assert.notEqual(ctx.finoraFindCrossChannelMatch(incoming, 'EMAIL', incoming.merchant).status, 'MATCHED');
  });
}
test('conflicting references block reconciliation', () => {
  const { ctx, prior, incoming } = setup();
  prior.extractedReferenceNo = 'DEMO-REF-A'; incoming.refNo = 'DEMO-REF-B';
  assert.equal(ctx.finoraFindCrossChannelMatch(incoming, 'EMAIL', incoming.merchant).status, 'CONFLICT');
});
test('multiple eligible transactions are not automatically selected', () => {
  const { ctx, existing, prior, incoming } = setup();
  ctx.finoraReadTransactions = () => [existing, { ...existing, transactionId: 'DEMO-002' }];
  ctx.finoraBuildSourceIndex = () => ({ 'DEMO-001': [prior], 'DEMO-002': [{ ...prior, sourceId: 'DEMO-SRC-2' }] });
  const result = ctx.finoraFindCrossChannelMatch(incoming, 'EMAIL', incoming.merchant);
  assert.equal(result.status, 'CONFLICT');
  assert.equal(result.candidateTransactionIds.length, 2);
});
test('already paired event cannot consume another opposite-channel alert', () => {
  const { ctx, prior, incoming } = setup();
  ctx.finoraBuildSourceIndex = () => ({ 'DEMO-001': [prior, { ...prior, sourceType: 'EMAIL' }] });
  assert.equal(ctx.finoraFindCrossChannelMatch(incoming, 'EMAIL', incoming.merchant).status, 'NO_MATCH');
});
test('same-channel alerts do not use new fallback', () => {
  const { ctx, incoming } = setup();
  assert.equal(ctx.finoraFindCrossChannelMatch(incoming, 'SMS', incoming.merchant).status, 'NO_MATCH');
  const candidate = ctx.finoraFindSameChannelDuplicate(incoming, 'SMS', incoming.merchant);
  assert.equal(candidate.dateOnlyMatch, true);
  assert.equal(candidate.referenceMatch, false);
});
test('existing reference match and explicit alias match remain supported', () => {
  const { ctx, prior, incoming, existing } = setup();
  prior.extractedReferenceNo = 'DEMO-REF'; incoming.refNo = 'DEMO-REF';
  prior.datePrecision = 'DATETIME'; incoming.datePrecision = 'DATETIME';
  assert.equal(ctx.finoraFindCrossChannelMatch(incoming, 'EMAIL', incoming.merchant).status, 'MATCHED');
  prior.datePrecision = 'DATE_ONLY'; incoming.datePrecision = 'DATE_ONLY';
  prior.extractedReferenceNo = ''; incoming.refNo = '';
  vm.runInContext("FINORA_RUNTIME_CONFIG_CACHE = [{bank:'SBI Card',accountType:'Credit Card',account:'DEMO_CC',accountCardSuffix:'DEMO_CC',textPattern:'DEMO_CC'}]", ctx);
  existing.account = 'DEMO_CC'; incoming.account = 'DEMO_CC'; incoming.accountAlias = 'DEMO_CC';
  prior.notes = '{"accountAlias":"DEMO_CC"}';
  // Alias-only output is not explicit. The existing SBI raw-spend fallback still works.
  assert.equal(ctx.finoraGetEvidenceAccountIdentity(incoming.rawEvidence,'DEMO_CC','DEMO_CC','SBI Card','Credit Card').explicit,false);
  assert.equal(ctx.finoraFindCrossChannelMatch(incoming, 'EMAIL', incoming.merchant).reason, 'sbi_date_only_spend_evidence_match');
  prior.rawBody += ' DEMO_CC'; incoming.rawEvidence += ' DEMO_CC';
  assert.equal(ctx.finoraFindCrossChannelMatch(incoming, 'EMAIL', incoming.merchant).reason, 'date_amount_account_counterparty_match');
});

test('SBI and SBI Card aliases reconcile in both source orders, without changing savings identity',()=>{
  for(const bankFirst of ['SBI','SBI Card']){
    const {ctx,existing,incoming}=setup();
    existing.bank=bankFirst; incoming.bank=bankFirst==='SBI'?'SBI Card':'SBI';
    assert.equal(ctx.finoraFindCrossChannelMatch(incoming,'EMAIL',incoming.merchant).status,'MATCHED');
    assert.equal(ctx.finoraNormalizeBankForAccount_('SBI','Savings Account'),'sbi');
    assert.equal(ctx.finoraNormalizeBankForAccount_('SBI','Credit Card'),'sbicard');
    assert.equal(ctx.finoraNormalizeBankForAccount_('Axis','Credit Card'),'axis');
    incoming.accountType='Savings Account';incoming.bank='SBI';
    assert.notEqual(ctx.finoraFindCrossChannelMatch(incoming,'EMAIL',incoming.merchant).status,'MATCHED');
  }
});
test('SBI alias supports strong reference and remains a same-channel date-only candidate',()=>{
  const {ctx,existing,prior,incoming}=setup();
  existing.bank='SBI';incoming.bank='SBI Card';
  const candidate=ctx.finoraFindSameChannelDuplicate(incoming,'SMS',incoming.merchant);
  assert.equal(candidate.dateOnlyMatch,true);
  assert.equal(candidate.exactDateTime,false);
  assert.equal(candidate.referenceMatch,false);
  prior.extractedReferenceNo='DEMO-REF';incoming.refNo='DEMO-REF';
  assert.equal(ctx.finoraFindStrongReferenceMatch_(incoming,'EMAIL').status,'MATCHED');
});

for (const [label, transform] of [
  ['ending with', body=>body.replace('ending 4321','ending with 4321')],
  ['ending in', body=>body.replace('ending 4321','ending in 4321')],
  ['masked suffix', body=>body.replace('ending 4321','ending XX4321')],
  ['masked spaced suffix', body=>body.replace('ending 4321','ending with **** 4321')],
  ['single mask', body=>body.replace('ending 4321','ending X4321')],
  ['hyphenated date', body=>body.replace('11/12/26','11-12-26')],
  ['missing final period', body=>body.replace('11/12/26.','11/12/26')],
  ['all variations', body=>body.replace('ending 4321','ending in XX4321').replace('11/12/26.','11-12-2026')]
]) {
  test('SBI date-only cross-channel accepts '+label,()=>{
    const {ctx,incoming,prior}=setup();
    incoming.bank='SBI';
    incoming.rawEvidence=transform(email);
    incoming.accountIdentifier=ctx.finoraExtractAccountIdentifier(incoming.rawEvidence);
    assert.equal(incoming.accountIdentifier,'4321');
    assert.equal(ctx.finoraFindCrossChannelMatch(incoming,'EMAIL',incoming.merchant).status,'MATCHED');
    // Same-channel similarity is still only a candidate, never a strong duplicate.
    const candidate=ctx.finoraFindSameChannelDuplicate(incoming,'SMS',incoming.merchant);
    assert.equal(candidate.dateOnlyMatch,true);
    assert.equal(candidate.exactDateTime,false);
    assert.equal(candidate.referenceMatch,false);
    incoming.rawEvidence=incoming.rawEvidence.replace('4321','4322');
    incoming.accountIdentifier=ctx.finoraExtractAccountIdentifier(incoming.rawEvidence);
    assert.notEqual(ctx.finoraFindCrossChannelMatch(incoming,'EMAIL',incoming.merchant).status,'MATCHED');
  });
}
