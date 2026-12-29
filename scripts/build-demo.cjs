'use strict';
// Compile the real UI against a strictly local fictional-data adapter.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {makeSnapshot,demoUtilities}=require('./demo-fixture.cjs');
const ROOT=path.resolve(__dirname,'..');
function buildDemo(output=path.join(ROOT,'dist','finora-demo')){
  const source=fs.readFileSync(path.join(ROOT,'src/mobile-app/MobileDataService.gs'),'utf8');
  const data=makeSnapshot(source);
  const generatedAt=demoUtilities().formatDate(new Date(),'Asia/Kolkata',"yyyy-MM-dd'T'HH:mm:ssXXX");
  assert.ok(data.transactions.length>0);
  assert.ok(data.transactions.every(t=>t.transactionId.startsWith('DEMO-')));
  assert.equal(data.workbookUrl,'');
  assert.equal(data.privacy.aiEnabled,false);
  const meta={generatedAt,snapshotAt:generatedAt,requestId:'public-demo',warnings:[]};
  let html=fs.readFileSync(path.join(ROOT,'src/mobile-app/Index.html'),'utf8');
  const replacements=new Map([
    ["<?= typeof welcomeDisplayName !== 'undefined' ? welcomeDisplayName : '' ?>",'Explorer'],
    ["<?= typeof companionBootConfig !== 'undefined' ? companionBootConfig : '{}' ?>",'{&quot;enabled&quot;:false,&quot;loadingSequence&quot;:false}'],
    ['<?= worldLinks ?>',''],
    ['<?= sessionTicket ?>','demo-only-no-auth']
  ]);
  for(const [key,value] of replacements){
    assert.equal(html.split(key).length,2,'Template contract changed: '+key);
    html=html.replace(key,value);
  }
  assert.ok(!/<\?[\s\S]*?\?>/.test(html),'Unresolved Apps Script scriptlet');
  // Prevent GitHub Pages projects on the same host from sharing settings.
  html=html.replace(/\blocalStorage\b/g,'FINORA_DEMO_STORAGE');
  // Ensure standalone demo hosts (e.g. finora.hello-ishavipanda.workers.dev) route to public demos, not private workers.
  html=html.replace(
    'const previewRoutes = publicDemo',
    "const demoDefaults = { yutori: 'https://asish312.github.io/YUTORI/?view=today', family: 'https://asish312.github.io/GrowingTogether/', finora: 'https://finora.hello-ishavipanda.workers.dev/' };\nconst previewRoutes = publicDemo"
  ).replace(
    ": { yutori: '/yutori/?view=today', family: '/family/', finora: '/finora/' };",
    ": preview ? { yutori: '/yutori/?view=today', family: '/family/', finora: '/finora/' } : demoDefaults;"
  ).replace(
    '(preview || publicDemo) && options[key] === defaults[key]',
    '(preview || demo) && options[key] === defaults[key]'
  ).replace(
    'const dest = new URL(item.href);',
    'const dest = new URL(item.href, location.href);'
  );
  const head='<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\' \'unsafe-inline\' https://cdn.jsdelivr.net https://unpkg.com; style-src \'self\' \'unsafe-inline\' https://fonts.googleapis.com; font-src \'self\' https://fonts.gstatic.com; img-src \'self\' data: blob:; connect-src \'self\'; object-src \'none\'; base-uri \'self\'; form-action \'none\'"><script src="./demo-adapter.js"></script>';
  html=html.replace('<head>','<head>\n'+head);
  const header='<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:7px 12px;color:var(--text);background:var(--surface-solid);border-bottom:1px solid var(--border);font-size:11px"><span><strong>PUBLIC DEMO</strong> · Fictional ledger · Read-only · Snapshot '+generatedAt.slice(0,10)+'</span><span><a style="color:inherit" href="https://github.com/asish312/FINORA-Living-World">Repository</a> · <button type="button" class="pill" onclick="location.href=location.pathname">Reset demo</button></span></div>';
  assert.equal(html.split('<header class="topbar">').length,2);
  html=html.replace('<header class="topbar">','<header class="topbar">\n'+header);
  html=html.replace('<title>FINORA — See Beyond Your Money</title>','<title>FINORA — Interactive public demo</title>');
  // Demo-only deep links use an allowlist; the production history logic stays intact.
  const entry='<script>window.addEventListener("DOMContentLoaded",function(){const map={home:"home",insights:"analytics",transactions:"ledger",accounts:"accounts",plan:"planning",health:"integrity",guide:"guide"};const target=map[location.hash.slice(1)];if(!target||target==="home")return;const started=Date.now();const timer=setInterval(function(){if(typeof state!=="undefined"&&state.bootstrap&&typeof switchTab==="function"){clearInterval(timer);switchTab(target,true);}else if(Date.now()-started>15000){clearInterval(timer);}},80);});</script>';
  html=html.replace('</body>',entry+'\n</body>');
  fs.mkdirSync(output,{recursive:true});
  fs.writeFileSync(path.join(output,'index.html'),html);
  fs.writeFileSync(path.join(output,'data.json'),JSON.stringify({data,meta}));
  fs.copyFileSync(path.join(__dirname,'demo-adapter.js'),path.join(output,'demo-adapter.js'));
  fs.writeFileSync(path.join(output,'.nojekyll'),'');
  console.log('FINORA demo built: '+data.transactions.length+' fictional transactions; '+data.availablePeriods.length+' periods');
  return {data,meta,html};
}
if(require.main===module) buildDemo(process.argv[2]);
module.exports={buildDemo};
