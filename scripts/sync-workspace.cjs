// Assemble the workspace source into the existing Apps Script HTML deployment.
const fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..');
const htmlPath=path.join(root,'src/mobile-app/Index.html');
const source=fs.readFileSync(path.join(root,'src/mobile-app/workspace/Workspace.js'),'utf8');
const html=fs.readFileSync(htmlPath,'utf8');
const start=html.indexOf('    // Intelligent Workspace / Phase 1A: isolated account shortcuts.');
const end=html.indexOf('    function getAccountLabelForCode(code) {',start);
if(start<0||end<=start)throw Error('Workspace source markers missing');
const output=html.slice(0,start)+source+html.slice(end);
if(process.argv.includes('--check')){
  if(output!==html)throw Error('Workspace source differs; run node scripts/sync-workspace.cjs');
}else if(output!==html)fs.writeFileSync(htmlPath,output);
console.log('Workspace source synchronized.');
