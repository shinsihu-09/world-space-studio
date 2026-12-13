// Exact P03 SoA candidate generated from five byte-pinned files. Existing validators retained.
import fs from 'node:fs';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
const root='experiments/mvp15-p02-soa',out=root+'/out-p06';
assert(!fs.existsSync(out));fs.mkdirSync(out);
const pins={
 'cognition.mjs':'8895e146b8474c935f1b1ffddda8af7bb3307e70e1bc7a0616fcd202c1c1a8bf',
 'kernel.mjs':'8fd38c7edf96d2585446085050809655aa44a6b76c3e23fda00a123c6491342a',
 'life-c02.mjs':'0a005b4491d4d6b600608797999e24c81c02d03d2a51473eca00749c321e0f45',
 'policy-c02.mjs':'1d71fdc713eb9070fac24ef22f55c4b2870673115ed8680bf64b7df2290dd40b',
 'world-p02.mjs':'3adca422b97c54e44f107dda34b8ed0e0faaad009380feecf7779e77cd6fb538'};
for(const [name,hash] of Object.entries(pins)){
 let s=fs.readFileSync(root+'/out-p03/'+name,'utf8');
 assert.equal(createHash('sha256').update(s).digest('hex'),hash,'P06_PIN '+name);
 const once=(a,b)=>{assert.equal(s.split(a).length,2,'P06_ANCHOR '+a);s=s.replace(a,()=>b)};
 if(name==='cognition.mjs'){
  // Extract exactly the original quote check. Run it for every individual, including hits.
  once('function affordableLots(o){check(', 'function validateQuotes(o){check(');
  once("'QUOTE');\n return Math.max(0,...o.marketQuotes.map", "'QUOTE');}\nfunction affordableLots(o){validateQuotes(o);return computeLots(o);}\nfunction computeLots(o){return Math.max(0,...o.marketQuotes.map");
  once('rankH07(p,o,mode){','rankH07(p,o,mode,marketMemo=null){');
  once('adaptive&&o.marketQuotes!==undefined?affordableLots(o):Math.min(localLots,cashLots)','adaptive&&o.marketQuotes!==undefined?(marketMemo?(validateQuotes(o),marketMemo(p,o,computeLots)):affordableLots(o)):(marketMemo?marketMemo(p,o,()=>Math.min(localLots,cashLots)):Math.min(localLots,cashLots))');
 }
 if(name==='policy-c02.mjs'){
  s="import {createMarketCohorts} from '../../mvp15-p06-adaptive/market-cohorts.mjs';\n"+s;
  once('const intents=[],cache=s.h11Cohort?new Map():null;','const intents=[],cache=s.h11Cohort?new Map():null,marketMemo=s.h07&&!cache?createMarketCohorts():null;');
  // Existing H07 path allocated legacy alternatives and discarded them. Move the
  // same H01 observation check before the branch and skip only discarded work.
  const h01="check(Number.isSafeInteger(o.ageDays)&&o.ageDays>=0&&typeof o.school==='boolean'&&(o.neighbor===null||(id(o.neighbor?.cellId)&&finite(o.neighbor.risk)&&o.neighbor.risk<=1)),'H01_OBS');";
  once('  const recentFailure=k=>p.memory.slice(-4).filter(m=>m.kind===k&&!m.accepted).length*.15;\n  let options=[];', "  if(observation.mode==='h01'){"+h01+"}\n  let options=[];\n  if(!s.h07){\n  const recentFailure=k=>p.memory.slice(-4).filter(m=>m.kind===k&&!m.accepted).length*.15;");
  once("  if(observation.mode==='h01'){\n   "+h01,"  if(observation.mode==='h01'){");
  once("  offer('observe',o.risk===null||o.localWaterM3===null||o.localFoodKgC===null?.35:.03);","  offer('observe',o.risk===null||o.localWaterM3===null||o.localFoodKgC===null?.35:.03);\n  }");
  once('else options=rankH07(p,o,s.h07.mode);','else options=rankH07(p,o,s.h07.mode,marketMemo);');
 }
 fs.writeFileSync(out+'/'+name,s);
}
console.log('P06_EXACT_BUILD_PASS');
