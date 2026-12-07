import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';import {makeV4} from '../layout-v4/make-v4.mjs';
const blob=b=>createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
export function makeV5(out){const dir=makeV4(out),manifest=[];
const once=(s,a,b)=>{assert.equal(s.split(a).length,2,`unique patch: ${a.slice(0,100)}`);return s.replace(a,b);};
const patch=(name,base,fn)=>{const p=path.join(dir,name),raw=fs.readFileSync(p);assert.equal(blob(raw),base,`baseline ${name}`);const s=fn(raw.toString());assert.notEqual(s,raw.toString());fs.writeFileSync(p,s);manifest.push({name,base,candidate:blob(Buffer.from(s))});};
// A plain tree copy proves no shared object inside the newly detached life state.
// Any alias, cycle, exotic object or native fallback disables ownership transfer.
patch('layout/clone.mjs','43c75e510cf5417919350b6a0a0a0cc2567fe164',s=>{
 s=once(s,'export function cloneState(root){','export function cloneState(root,proof=null){\n if(proof)proof.tree=false;let tree=true;');
 s=once(s,'if(cached!==undefined)return cached;','if(cached!==undefined){tree=false;return cached;}');
 return once(s,'try{return copy(root);}catch(e){if(e!==unsupported)throw e;return structuredClone(root);}','try{const result=copy(root);if(proof)proof.tree=tree;return result;}catch(e){if(e!==unsupported)throw e;return structuredClone(root);}');
});
patch('human-f10/policy.mjs','0eaaacee327d2cccc1510a1821c116fd595f264e',s=>{
 s=once(s,'export function applyReceipts(s,observation,receipts){','export function applyReceipts(s,observation,receipts){return apply(s,observation,receipts,false);}\n// Internal detached-state path; caller must establish exclusive tree ownership.\nexport function applyReceiptsOwned(s,observation,receipts){return apply(s,observation,receipts,!s.h11Cohort);}\nfunction apply(s,observation,receipts,owned){');
 s=once(s,'const result=cloneState(s);result.tick=String(BigInt(s.tick)+STEP);','const priorTick=s.tick;const result=owned?s:cloneState(s);result.tick=String(BigInt(priorTick)+STEP);');
 s=once(s,'q,r,s.h07.mode,s.tick);p.memory=[...p.memory,{tick:s.tick,kind:q.kind,accepted:r.accepted}]','q,r,s.h07.mode,priorTick);p.memory=[...p.memory,{tick:priorTick,kind:q.kind,accepted:r.accepted}]');
 return once(s,'p.memory=[...p.memory,{tick:s.tick,kind:q.kind,accepted:r.accepted}].slice(-16);\n }','p.memory=[...p.memory,{tick:priorTick,kind:q.kind,accepted:r.accepted}].slice(-16);\n }');
});
patch('human-h01/life.mjs','fc9bfd4c41f9322a499e99304fb8c0fb3006823b',s=>{
 s=once(s,'migrateVillageObservation,propose,applyReceipts}','migrateVillageObservation,propose,applyReceipts,applyReceiptsOwned}');
 s=once(s,'validate(previous);const t=cloneState(previous),s=t.cognition,','validate(previous);const proof={tree:false};const t=cloneState(previous,proof),s=t.cognition,');
 return once(s,'t.cognition=applyReceipts(s,observation,receipts);t.revision++;\n const old=new Map(s.people.map(p=>[p.id,p])),live=new Map(t.cognition.people.map(p=>[p.id,p]));\n for(const p of t.cognition.people)if(old.get(p.id).alive&&!p.alive)', 'const old=new Map(s.people.map(p=>[p.id,p.alive]));\n t.cognition=(proof.tree?applyReceiptsOwned:applyReceipts)(s,observation,receipts);t.revision++;\n const live=new Map(t.cognition.people.map(p=>[p.id,p]));\n for(const p of t.cognition.people)if(old.get(p.id)&&!p.alive)');
});
fs.writeFileSync(path.join(dir,'manifest-v5.json'),JSON.stringify(manifest,null,2));return dir;}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(makeV5(process.argv[2]));
