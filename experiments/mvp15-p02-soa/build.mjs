import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const manifest=JSON.parse(fs.readFileSync('layout.json'));
const prof=process.argv.includes('--profile'), ref=process.argv.includes('--ref');
const dir=ref?'out-reference':prof?'out-profile':'out';
fs.mkdirSync(dir,{recursive:true});
function once(s,a,b){
 assert.equal(s.split(a).length,2,'nonunique anchor '+a);
 return s.replace(a,()=>b);
}
function wrap(s,fn,key){
 const match=s.match(new RegExp('function '+fn+'\\(([^)]*)\\)\\{'));
 assert(match,fn);
 return once(s,match[0],match[0]+"const end=globalThis.meter('"+key+"');try{return measured_"+fn+"(...arguments)}finally{end()}}function measured_"+fn+"("+match[1]+"){");
}
for(const [name,hash] of Object.entries(manifest.files)){
 const raw=fs.readFileSync((name==='cognition.mjs'?'../human-h07/':'../w09-recovery/generated/')+name,'utf8');
 assert.equal(createHash('sha256').update(raw).digest('hex'),hash);
 let s=raw.replaceAll('../../human-h07/cognition.mjs','./cognition.mjs').replace(/'\.\.\/(market|city|regions)\.mjs'/g,"'../../w09-recovery/$1.mjs'");
 if(!ref)s=(await import('./transform.mjs')).transform(name,s,once,prof);
 if(prof){
  if(name.startsWith('world'))s=wrap(s,'validate','worldValidation');
  if(name.startsWith('life')){
   s=wrap(s,'validate','lifeValidation');
   s=once(s,'const observation=',"const obsEnd=globalThis.meter('observation'); const observation=");
   s=once(s,'const intents=',"obsEnd(); const intents=");
   s=once(s,'const receipts=',"const txEnd=globalThis.meter('transaction'); const receipts=");
   s=once(s,'const old=',"txEnd();const old=");
  }
  if(name.startsWith('policy')){
   s=wrap(wrap(wrap(s,'validate','policyValidation'),'propose','propose'),'apply','apply');
  }
  if(name==='cognition.mjs')s=wrap(s,'validateH07','h07Validation');
 }
 fs.writeFileSync(dir+'/'+name,s);
}
if(!ref)fs.writeFileSync(dir+'/kernel.mjs',fs.readFileSync('kernel.mjs','utf8'));
