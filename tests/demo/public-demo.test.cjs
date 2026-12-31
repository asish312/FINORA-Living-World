'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {buildDemo}=require('../../scripts/build-demo.cjs');
const {createDemoRunner}=require('../../scripts/demo-adapter.js');

test('shared UI and accounting produce an isolated demo artifact',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'finora-demo-'));
  try{
    const {data,meta,html}=buildDemo(dir);
    assert.deepEqual(fs.readdirSync(dir).sort(),['.nojekyll','data.json','demo-adapter.js','index.html']);
    assert.equal(data.workbookUrl,'');
    assert.equal(data.privacy.aiEnabled,false);
    assert.equal(data.transactions.every(t=>/^DEMO-/.test(t.transactionId)),true);
    assert.ok(data.availablePeriods.length>=6);
    for(const mode of ['budget_month','datetime','income_month']){
      for(const period of data.availablePeriods){
        const a=data.periodAnalytics[mode][period];
        assert.ok(a,'Missing '+mode+'/'+period);
        assert.ok(a.sankey&&a.heatmap);
        const k=a.kpis;
        assert.equal(k.operatingSurplus,k.eligibleIncome-k.netConsumption-k.eligibleInvestments-k.debtService);
      }
    }
    assert.ok(html.includes('PUBLIC DEMO'));
    assert.ok(html.includes('connect-src \'self\''));
    assert.ok(html.includes('demo-adapter.js'));
    assert.ok(!/<\?[\s\S]*?\?>/.test(html));
    assert.ok(!/\blocalStorage\b/.test(html));
    const runner=createDemoRunner(()=>Promise.resolve({data,meta}));
    const call=(name,request)=>new Promise((resolve,reject)=>runner.withSuccessHandler(resolve).withFailureHandler(reject)[name](request));
    const scope=await call('FINORA_MOBILE_GET_BOOTSTRAP',{period:data.availablePeriods[1],viewMode:'datetime'});
    assert.equal(scope.data.period,data.availablePeriods[1]);
    assert.equal(scope.data.viewMode,'datetime');
    assert.equal(scope.data.workbookUrl,'');
    const detail=await call('FINORA_MOBILE_GET_TRANSACTION_DETAIL',{transactionId:data.transactions[0].transactionId});
    assert.equal(detail.success,true);
    assert.deepEqual(detail.data.evidenceSummary,[]);
    assert.equal((await call('FINORA_MOBILE_GET_TRANSACTION_DETAIL',{transactionId:'private-id'})).status,404);
    await assert.rejects(call('FINORA_MOBILE_CREATE_TXN',{}),/read-only/);
    await assert.rejects(call('FINORA_MOBILE_ASK_AI',{}),/read-only/);
    await assert.rejects(call('FINORA_MOBILE_SAVE_AI_CONTEXT',{}),/read-only/);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
