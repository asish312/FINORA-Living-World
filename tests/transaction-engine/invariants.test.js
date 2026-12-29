const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {test}=require('node:test');
const source=fs.readFileSync(path.join(__dirname,'../../src/transaction-engine/TransactionEngine.gs'),'utf8');
function setup(){
 const ctx=vm.createContext({Date,console:{warn(){},log(){},error(){}},Utilities:{formatDate:(d,z,f)=>{
 const iso=new Date(d.getTime()+330*60000).toISOString();return f==='HH:mm:ss'?iso.slice(11,19):iso.slice(0,10);
 }}});
 vm.runInContext(source,ctx);vm.runInContext('PFIS_RUNTIME_CONFIG_CACHE=[]',ctx);
 const day=ctx.pfisCreateIndiaDate(2026,12,11,0,0,0);
 const raw='Rs.100 spent on your SBI Credit Card ending 4321 at DEMO SHOP on 11/12/26.';
 const tx={transactionId:'DEMO-1',amount:-100,bank:'SBI Card',accountType:'Credit Card',merchant:'DEMO SHOP',dateTime:day,validationFlag:'VALID',reviewStatus:'Approved',needsReview:false,type:'expense'};
 const prior={sourceId:'S1',sourceType:'SMS',extractedDate:day,datePrecision:'DATE_ONLY',accountIdentifier:'4321',extractedMerchant:'DEMO SHOP',rawBody:raw,parseStatus:'ACCEPTED',linkedTxnId:tx.transactionId};
 const incoming={amount:-100,bank:tx.bank,accountType:tx.accountType,merchant:tx.merchant,datetime:day,datePrecision:'DATE_ONLY',accountIdentifier:'4321',rawEvidence:raw,type:'expense'};
 ctx.pfisReadTransactions=()=>[tx];ctx.pfisBuildSourceIndex=()=>({'DEMO-1':[prior]});
 return {ctx,day,raw,tx,prior,incoming};
}
test('unreferenced same-day same-channel matches remain candidates; shared reference is strong',()=>{
 const {ctx,prior,incoming}=setup();
 let m=ctx.pfisFindSameChannelDuplicate(incoming,'SMS',incoming.merchant);
 assert.equal(m.dateOnlyMatch,true);assert.equal(m.referenceMatch,false);assert.equal(m.exactDateTime,false);
 prior.extractedReferenceNo='RRN123';incoming.refNo='RRN123';
 m=ctx.pfisFindSameChannelDuplicate(incoming,'SMS',incoming.merchant);assert.equal(m.referenceMatch,true);
});
test('date-only reference outranks missing account alias and mixed precision',()=>{
 const {ctx,prior,incoming,tx}=setup();prior.accountIdentifier='';incoming.accountIdentifier='';prior.rawBody='bank debit';incoming.rawEvidence='bank debit';
 prior.extractedReferenceNo='RRN123';incoming.refNo='RRN123';incoming.datePrecision='RECEIVED_TIME_FALLBACK';
 assert.equal(ctx.pfisAssessCrossCandidate(tx,prior,incoming,incoming.merchant).reason,'exact_reference_amount_bank_day');
 incoming.refNo='';assert.equal(ctx.pfisAssessCrossCandidate(tx,prior,incoming,incoming.merchant).kind,'TIME_PRECISION');
});
test('wrapped whole-rupee SBI alert and non-SBI numeric evidence reconcile',()=>{
 const {ctx,prior,incoming,tx,raw}=setup();
 prior.rawBody='Dear Cardholder,\n'+raw;incoming.rawEvidence='SOURCE_TYPE:EMAIL\nMESSAGE:\nSBI Card TRANSACTION ALERT! '+raw;
 assert.equal(ctx.pfisFindCrossChannelMatch(incoming,'EMAIL',incoming.merchant).reason,'sbi_date_only_spend_evidence_match');
 tx.bank=incoming.bank='Axis Bank';prior.rawBody=incoming.rawEvidence='Axis Credit Card ending 4321 spent INR 100 at DEMO SHOP';
 assert.equal(ctx.pfisFindCrossChannelMatch(incoming,'EMAIL',incoming.merchant).reason,'date_only_numeric_account_match');
});
test('numeric Config suffix explicit only within bank and account type',()=>{
 const {ctx,raw}=setup();
 vm.runInContext("PFIS_RUNTIME_CONFIG_CACHE=[{bank:'SBI Card',accountType:'Credit Card',accountCardSuffix:'4321',account:'DEMO_CC'},{bank:'Axis Bank',accountType:'Credit Card',accountCardSuffix:'4321',account:'OTHER_CC'}]",ctx);
 assert.equal(ctx.pfisGetEvidenceAccountIdentity(raw,'','','SBI Card','Credit Card').value,'DEMO_CC');
 assert.equal(ctx.pfisGetEvidenceAccountIdentity(raw,'','','SBI Card','Savings Account').explicit,false);
});
test('competing review candidate blocks unique weak cross-channel match',()=>{
 const {ctx,prior,incoming,tx}=setup();ctx.pfisReadTransactions=()=>[tx,{...tx,transactionId:'DEMO-2',validationFlag:'DUPLICATE_CANDIDATE'}];
 ctx.pfisBuildSourceIndex=()=>({'DEMO-1':[prior],'DEMO-2':[{...prior,sourceId:'S2'}]});
 assert.equal(ctx.pfisFindCrossChannelMatch(incoming,'EMAIL',incoming.merchant).status,'CONFLICT');
});
test('envelope metadata is excluded from clock and receipt time is IST',()=>{
 const {ctx,raw}=setup();const wrap='SOURCE_TYPE:SMS\nRECEIVED_AT: Nov 1, 2026 at 10:06\u202fPM\nCAPTURED_AT: Nov 1, 2026 at 10:07 PM\nMESSAGE:\n'+raw;
 assert.equal(ctx.pfisAlertBody_(wrap),raw);assert.equal(ctx.pfisHasClockTimeInEvidence_(wrap),false);
 assert.equal(ctx.pfisGetSourceReceivedAt({originalText:wrap}).toISOString(),'2026-11-01T16:36:00.000Z');
 assert.equal(ctx.pfisGetCapturedAt({originalText:wrap}).toISOString(),'2026-11-01T16:37:00.000Z');
 ctx.pfisComputeHash=x=>x;
 assert.equal(ctx.pfisComputeSourceHash('SMS',wrap),ctx.pfisComputeSourceHash('SMS',wrap.replace('10:07','10:09')));
 const prior={sourceId:'S1',sourceType:'SMS',rawBody:wrap,sourceHash:'legacy',parseStatus:'ACCEPTED'};
 ctx.pfisGetSourceCache=()=>({allRows:[prior]});
 assert.equal(ctx.pfisFindSourceByHash('new','SMS','',false,false,wrap.replace('10:07','10:09'),{}).sourceId,'S1');
 assert.equal(ctx.pfisFindSourceByHash('new','SMS','',false,false,wrap.replace('10:06','10:08'),{}),null);
});
test('DATE_ONLY accepts explicit midnight, rejects real non-midnight',()=>{
 const {ctx}=setup();const tail='|-100|SBI Card|Credit Card||Credit Card|expense|DEMO SHOP||||DATE_ONLY';
 assert.equal(ctx.pfisParseTxnString('2026-12-11 00:00:00'+tail).datePrecision,'DATE_ONLY');
 assert.equal(ctx.pfisParseTxnString('2026-12-11 01:00:00'+tail),null);
});
test('reverse card payment must conflict, debit-first can reconcile',()=>{
 const {ctx,tx,prior,incoming}=setup();tx.type=incoming.type='card_payment';tx.merchant=incoming.merchant='SBI Credit Card payment';tx.amount=100;incoming.amount=-100;
 assert.equal(ctx.pfisFindCardPaymentEventMatch(incoming,'SBI payment','EMAIL').status,'CONFLICT');
 tx.amount=-100;incoming.amount=100;assert.equal(ctx.pfisFindCardPaymentEventMatch(incoming,'SBI payment','EMAIL').status,'MATCHED');
});
test('rejected rows excluded in period and search unless opted in',()=>{
 const {ctx,tx}=setup();ctx.pfisReadTransactions=()=>[tx,{...tx,transactionId:'R1',validationFlag:'REJECTED'},{...tx,transactionId:'R2',reviewStatus:'Rejected - Duplicate'}];
 assert.equal(ctx.pfisPeriodTransactions({}).transactions.length,1);
 assert.equal(ctx.pfisSearchTransactions({},'r').totalMatches,1);
 assert.equal(ctx.pfisSearchTransactions({includeRejected:true},'r').totalMatches,3);
});
test('fallback precision ordering',()=>{
 const {ctx}=setup();let sources=[{datePrecision:'DATE_ONLY'},{datePrecision:'CAPTURED_TIME_FALLBACK'}];ctx.pfisBuildSourceIndex=()=>({T:sources});
 assert.equal(ctx.pfisGetTransactionDatePrecision('T'),'CAPTURED_TIME_FALLBACK');
 sources.push({datePrecision:'RECEIVED_TIME_FALLBACK'});assert.equal(ctx.pfisGetTransactionDatePrecision('T'),'RECEIVED_TIME_FALLBACK');
 sources.push({datePrecision:'DATETIME'});assert.equal(ctx.pfisGetTransactionDatePrecision('T'),'DATETIME');
});
test('locked phone secondary alert or replay cannot reopen approved row',()=>{
 const {ctx,tx}=setup();ctx.pfisMarkTransactionForClientReview=()=>{throw Error('must not reopen');};
 for(const status of ['RECONCILED','IDEMPOTENT_REPLAY']){
 const result=ctx.pfisApplyClientReviewIntent({status,transactionId:tx.transactionId,transaction:tx,nextAction:'SHOW_RECEIPT'},{isReviewNeeded:true},'r');
 assert.equal(result.reviewRequestStatus,'ALREADY_APPROVED');assert.equal(result.nextAction,'SHOW_RECEIPT');}
});
test('account extraction keeps last four and accepts ending with/in',()=>{
 const {ctx}=setup();for(const s of ['Card ending with 4321','Card ending in 4321','Account number 1234567894321'])assert.equal(ctx.pfisExtractAccountIdentifier(s),'4321');
});
test('refund uses numeric mapping and review reason survives appended explanation',()=>{
 const {ctx,incoming,raw}=setup();incoming.type='refund';incoming.accountAlias='OTHER_CC';
 vm.runInContext("PFIS_RUNTIME_CONFIG_CACHE=[{bank:'SBI Card',accountType:'Credit Card',accountCardSuffix:'4321',account:'DEMO_CC'},{bank:'SBI Card',accountType:'Credit Card',accountCardSuffix:'OTHER_CC',account:'OTHER_CC'}]",ctx);
 assert.equal(ctx.pfisResolveConfig(incoming,raw).account,'DEMO_CC');
 assert.equal(ctx.pfisIsPersistentReviewReason('config_mapping_ambiguous: old mapping'),true);
});
test('reconciliation backfills zero balance and missing ref but preserves nonempty fields',()=>{
 const {ctx,tx,incoming}=setup();
 const fields=vm.runInContext('PFIS_TX_FIELDS',ctx);
 const initial={...tx,account:'DEMO_CC',counterparty:'Existing counterparty'};
 const values=Object.fromEntries(fields.map((key,index)=>[index+1,initial[key]??'']));
 ctx.pfisFindTransactionRow=()=>2;
 ctx.pfisGetRequiredSheet=()=>({getRange:(r,col,n=1,w=1)=>({getValue:()=>values[col]??'',
 getValues:()=>[Array.from({length:w},(_,i)=>values[col+i]??'')],
 setValue:v=>{values[col]=v;}})});
 ctx.pfisGetCategoryList=()=>[];ctx.pfisGetTrustedPurposeFromRule=()=>'';
 ctx.pfisAppendChangeOnceBatch=()=>{};ctx.pfisRefreshReviewStateAfterEnrichment=()=>{};
 ctx.pfisWriteLegacyTransactionAux=()=>{};
 incoming.refNo='RRN123';incoming.counterparty='Other';incoming.balanceAfter=0;
 ctx.pfisEnrichBlankTransactionFields('DEMO-1',incoming,{}, {account:'DEMO_CC',identityEvidence:true},'r');
 assert.equal(values[16],'Existing counterparty');assert.equal(values[17],'RRN123');assert.equal(values[18],0);
});
test('processing conflict recovery preserves source raw text and batch',()=>{
 const {ctx,raw}=setup();let buildParams,rulesRaw;
 ctx.pfisFindTransactionRow=()=>-1;ctx.pfisEvaluateRules=(parsed,evidence)=>{rulesRaw=evidence;return {};};
 ctx.pfisResolveConfig=()=>({});ctx.pfisBuildTransaction=(parsed,params)=>{buildParams=params;return {};};
 ctx.pfisAppendTransaction=()=>{};ctx.pfisAppendChangeOnce=()=>{};ctx.pfisFlagTransactionsForReview=()=>{};
 ctx.pfisFinalizeSource=()=>{};ctx.pfisGetTransaction=()=>null;
 const src={sourceId:'S1',sourceType:'SMS',rawBody:raw,batchId:'B1',parseStatus:'PROCESSING_CONFLICT',notes:JSON.stringify({newTransactionId:'T1',candidateTransactionIds:[]})};
 ctx.pfisRecoverProcessingSource(src,'2026-12-11|-100|SBI Card|Credit Card|Credit Card|expense|DEMO SHOP|||',{},'r');
 assert.equal(rulesRaw,raw);assert.equal(buildParams.originalText,raw);assert.equal(buildParams.batchId,'B1');
});
test('suppression audit accurately distinguishes exact clock and reference',()=>{
 const {ctx,incoming,raw}=setup();let note;
 ctx.pfisMakeId=()=>'S2';ctx.pfisFindTransactionRow=()=>2;ctx.pfisAppendSourceRow=()=>2;
 ctx.pfisCompleteSuppressedSameChannelDuplicate=(a,b,c)=>{note=c;return {};};
 let enrichments=0;
 ctx.pfisEvaluateRules=()=>({});ctx.pfisResolveConfig=()=>({});
 ctx.pfisEnrichBlankTransactionFields=()=>{enrichments++;};
 ctx.pfisRecordSuppressedSameChannelDuplicate({transactionId:'DEMO-1',exactDateTime:true},incoming,raw,{},'r','SMS','hash');
 assert.equal(note.startsWith('Exact transaction time'),true);
 ctx.pfisRecordSuppressedSameChannelDuplicate({transactionId:'DEMO-1',referenceMatch:true},incoming,raw,{},'r','SMS','hash');
 assert.equal(note.startsWith('Shared non-empty reference'),true);
 assert.equal(enrichments,2);
});
test('config-only evidence reclassification preserves valid category and rule provenance',()=>{
 const {ctx,tx,raw}=setup();const row={...tx,category:'Healthcare',account:'',reviewStatus:'Pending',reviewReason:'config_mapping_unresolved: old suffix',needsReview:true,validationFlag:'NEEDS_REVIEW',ruleApplied:'OLD_RULE'};
 const fields=vm.runInContext('PFIS_TX_FIELDS',ctx);const values=fields.map(k=>row[k]??'');
 ctx.pfisFindTransactionRow=()=>2;ctx.pfisGetRequiredSheet=()=>({getRange:(r,col,n,w)=>({getValues:()=>[values],setValue:v=>{values[col-1]=v;}})});
 ctx.pfisSourceRowsForTransaction=()=>[{parseStatus:'ACCEPTED',rawBody:raw}];ctx.pfisEvaluateRules=()=>({});
 ctx.pfisGetCategoryList=()=>['Healthcare'];ctx.pfisResolveConfig=()=>({account:'DEMO_CC',identityEvidence:true});
 ctx.pfisAppendChangeOnceBatch=()=>{};ctx.pfisWriteLegacyTransactionAux=()=>{};
 ctx.pfisGetTransaction=()=>Object.fromEntries(fields.map((k,i)=>[k,values[i]]));
 ctx.pfisBuildUpdateResponse=(tx,id,status)=>({tx,status});
 const result=ctx.pfisReclassifyTransactionFromEvidence({transactionId:'DEMO-1',reason:'Verify corrected config'},'r');
 assert.equal(result.status,'RECLASSIFIED_REVIEW_CLEARED');assert.equal(result.tx.account,'DEMO_CC');
 assert.equal(result.tx.category,'Healthcare');assert.equal(result.tx.ruleApplied,'OLD_RULE');
});

test('actual ingestion branch inserts date-only repeat instead of invoking suppression',()=>{
 const {ctx,tx,prior,raw}=setup();let inserted,finalized,sourceRecord;
 ctx.pfisComputeSourceHash=()=> 'newhash';ctx.pfisFindSourceByHash=()=>null;
 ctx.pfisEvaluateRules=()=>({});ctx.pfisResolveConfig=()=>({account:'',instrument:'Credit Card',unresolved:true});
 ctx.pfisGenerateTransactionId=()=> 'DEMO-2';ctx.pfisMakeId=()=> 'S2';ctx.pfisAppendSourceRow=s=>{sourceRecord=s;return 2;};
 ctx.pfisFindTransactionRow=()=>-1;ctx.pfisAppendChangeOnce=()=>{};
 ctx.pfisGetCategoryList=()=>['Miscellaneous'];ctx.pfisGetTrustedPurposeFromRule=()=>'';
 ctx.pfisAppendTransaction=t=>{inserted=t;};ctx.pfisFinalizeSource=(r,s)=>{finalized=s;};
 ctx.pfisGetTransaction=()=>inserted;ctx.pfisBuildIngestResponse=(t,r,s,status)=>({transaction:t,status});
 ctx.pfisRecordSuppressedSameChannelDuplicate=()=>{throw Error('repeat was silently dropped');};
 const result=ctx.pfisIngestSource({sourceType:'SMS',txnString:'2026-12-11|-100|SBI Card|Credit Card|Credit Card|expense|DEMO SHOP|||',originalText:raw+' Second notification'},'r');
 assert.equal(result.status,'DUPLICATE_CANDIDATE');assert.equal(inserted.transactionId,'DEMO-2');
 assert.equal(inserted.amount,-100);assert.equal(inserted.needsReview,true);assert.equal(sourceRecord.linkedTxnId,'DEMO-2');
 assert.equal(finalized,'DUPLICATE_CANDIDATE');
});
test('multiple identical reference candidates cannot suppress a new source',()=>{
 const {ctx,tx,prior,incoming}=setup();prior.extractedReferenceNo=incoming.refNo='RRN123';
 ctx.pfisReadTransactions=()=>[tx,{...tx,transactionId:'DEMO-2'}];
 ctx.pfisBuildSourceIndex=()=>({'DEMO-1':[prior],'DEMO-2':[{...prior,sourceId:'S2'}]});
 const result=ctx.pfisFindSameChannelDuplicate(incoming,'SMS',incoming.merchant);
 assert.equal(result.referenceMatch,false);assert.equal(result.exactDateTime,false);
});
test('source fallback clock is marked fallback, not transaction DATETIME',()=>{
 const {ctx,raw}=setup();const body='SOURCE_TYPE:SMS\nRECEIVED_AT: Dec 11, 2026 at 10:06\u202fPM\nMESSAGE:\n'+raw;
 const p=ctx.pfisParseTxnString('2026-12-11 00:00:00|-100|SBI Card|Credit Card||Credit Card|expense|DEMO SHOP||||DATE_ONLY');
 ctx.pfisNormalizeSourceDatePrecision(p,body,{originalText:body});
 assert.equal(p.datePrecision,'RECEIVED_TIME_FALLBACK');assert.equal(p.datetime.toISOString(),'2026-12-11T16:36:00.000Z');
});
