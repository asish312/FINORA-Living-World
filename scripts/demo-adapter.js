/* FINORA public demo only. No Apps Script, private workbook or AI network calls. */
(function(root) {
  'use strict';
  const clone=value=>JSON.parse(JSON.stringify(value));
  const supportedModes=['datetime','budget_month','income_month'];
  function createDemoRunner(getSnapshot) {
    function runner(success=()=>{},failure=()=>{}) {
      return new Proxy({}, {get(_target,key) {
        if(key==='withSuccessHandler') return fn=>runner(fn,failure);
        if(key==='withFailureHandler') return fn=>runner(success,fn);
        if(typeof key!=='string'||!key.startsWith('FINORA_')) return undefined;
        return request=>{
          Promise.resolve().then(getSnapshot).then(snapshot=>{
            if(key==='FINORA_MOBILE_GET_BOOTSTRAP'||key==='FINORA_MOBILE_GET_OVERVIEW_FAST') {
              const data=clone(snapshot.data);
              const mode=supportedModes.includes(request?.viewMode)?request.viewMode:data.viewMode;
              const period=data.availablePeriods.includes(request?.period)?request.period:data.period;
              data.period=period; data.viewMode=mode;
              data.isPartialMonth=period===snapshot.data.period;
              data.isPartialHistory=false;
              data.workbookUrl='';
              return {success:true,status:200,data,meta:clone(snapshot.meta)};
            }
            if(key==='FINORA_MOBILE_GET_TRANSACTION_DETAIL') {
              const txn=snapshot.data.transactions.find(t=>t.transactionId===request?.transactionId);
              if(!txn) return {success:false,status:404,error:'Fictional transaction not found.'};
              const category=snapshot.data.metadata.categoryDetails[txn.category.toLowerCase()]||{};
              return {success:true,status:200,data:{...clone(txn),...clone(category),evidenceSummary:[],changeHistory:[]},meta:clone(snapshot.meta)};
            }
            throw new Error('Public demo is read-only. This action requires your own authenticated FINORA installation.');
          }).then(success,failure);
        };
      }});
    }
    return runner();
  }
  function install(window) {
    let pending;
    const getSnapshot=()=>{
      if(!pending) pending=window.fetch('./data.json',{credentials:'omit',cache:'no-store'}).then(res=>{
        if(!res.ok) throw new Error('Fictional demo data unavailable.');
        return res.json();
      }).catch(err=>{pending=null;throw err;});
      return pending;
    };
    const values=new Map();
    window.FINORA_DEMO_STORAGE={getItem:key=>values.has(key)?values.get(key):null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
    window.google={script:{run:createDemoRunner(getSnapshot)}};
  }
  if(typeof module==='object'&&module.exports) module.exports={createDemoRunner,install};
  else install(root);
})(typeof window==='undefined'?null:window);
