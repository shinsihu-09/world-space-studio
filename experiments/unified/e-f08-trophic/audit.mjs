import {model} from './model.mjs';
import fs from 'node:fs';
function runAudit(m){
 const check=(x,s)=>{if(!x)throw Error(s)},same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),copy=x=>JSON.parse(JSON.stringify(x)),tests=[],records=[];
 function test(n,f){f();tests.push(n)}function reject(f){let e=false;try{f()}catch{e=true}check(e,"expected rejection")}
 const run=(h,c,n)=>{let s=m.init(h,c);for(let t=0;t<n;t++)s=m.step(s);return s};
 test("dark no fixation",()=>{for(const h of m.H)check(run(h,"dark",8).flows.fixation[0]===0,"dark")});
 test("zero producer no food assimilation",()=>{for(const h of m.H){const s=run(h,"no-food",32);check(s.flows.fixation[0]===0&&s.flows.herbIntake[0]===0&&s.count[0]===0,"no food")}});
 test("predator absence persistent",()=>{for(const h of m.H){const s=run(h,"no-predator",16);check(s.count[1]===0&&s.events.predated===0,"predator absent")}});
 test("initial nutrient depletion limits first illuminated tick",()=>{for(const h of m.H)for(const c of ["low-N","low-P"]){const s=m.init(h,c);check(s.s[3][c==="low-N"?1:2]===0,"initial nutrient");check(run(h,c,3).flows.fixation[0]<run(h,"baseline",3).flows.fixation[0],"first lit limitation")}});
 test("habitat stress limits fixation",()=>{for(const h of m.H)check(run(h,"stress",8).flows.fixation[0]<run(h,"baseline",8).flows.fixation[0],"stress")});
 test("coastal hypoxia bounds metabolism and no air exchange",()=>{let s=run("coast","contrast",1);check(s.oxygenLedger.resp<=3000&&s.oxygenLedger.airIn===0&&s.oxygen>=0&&s.events.death[0]+s.events.death[1]>0,"hypoxia")});
 test("terrestrial oxygen unavailable not zero",()=>{const s=run("land","baseline",8);check(s.oxygen===null&&m.metrics(s).oxygenMgL===null,"land O2")});
 test("predation whole bodies",()=>{const s=run("land","baseline",8);check(s.events.predated>0&&s.flows.predatedBody[0]+s.flows.predWaste[0]>0,"predation");check(Number.isInteger(s.events.predated),"integer")});
 test("birth from body quota",()=>{const s=run("land","no-predator",24);check(s.events.birth[0]>0&&s.flows.herbBirth[0]===s.events.birth[0]*m.Q[0][0],"birth")});
 test("decomposition and nutrient return active",()=>{const s=run("land","baseline",8);check(s.flows.decompIntake[0]>0&&s.flows.decompResp[0]>0&&s.flows.mineralization[1]>0,"decomp")});
 test("immutable step",()=>{const s=m.init(),b=copy(s);m.step(s);check(same(s,b),"mutation")});
 test("invalid options",()=>{reject(()=>m.init("fresh","baseline"));reject(()=>m.init("land","x"))});
 test("negative fractional unsafe stocks",()=>{for(const x of [-1,.1,Number.MAX_SAFE_INTEGER+1]){const s=m.init();s.s[0][0]=x;reject(()=>m.validate(s))}});
 test("positive stock tamper",()=>{const s=m.init();s.s[0][0]++;reject(()=>m.validate(s))});
 test("count/body tamper",()=>{const s=m.init();s.count[0]++;reject(()=>m.validate(s))});
 test("oxygen tamper",()=>{const s=m.init("coast");s.oxygen++;reject(()=>m.validate(s))});
 test("wrong schema and tick",()=>{const s=m.init();s.version="old";reject(()=>m.validate(s));s.version=m.V;s.tick=721;reject(()=>m.validate(s))});
 test("balanced stock and net ledger with fabricated reaction rejected",()=>{const s=run("land","baseline",1);s.s[0][0]--;s.s[2][0]++;s.ledger[0][0]--;s.ledger[2][0]++;reject(()=>m.validate(s))});
 test("predation alias tamper rejected",()=>{const s=run("land","baseline",1);s.flows.predIntake[0]++;reject(()=>m.validate(s))});
 test("zero tick balanced tamper",()=>{const s=m.init();s.s[0][0]--;s.s[2][0]++;s.ledger[0][0]--;s.ledger[2][0]++;reject(()=>m.validate(s))});
 let primary=0,replay=0;
 for(const h of m.H)for(const c of m.C){
  let s=m.init(h,c),initial=copy(s),series=[m.metrics(s)],mid;
  for(let t=1;t<=720;t++){s=m.step(s);primary++;if(t===360)mid=JSON.stringify(s);if(t%8===0)series.push(m.metrics(s))}
  let r=JSON.parse(mid);for(let t=361;t<=720;t++){r=m.step(r);replay++}
  check(same(s,r),"exact replay");reject(()=>m.step(s));
  for(let k=0;k<3;k++){const a=initial.s.reduce((a,v)=>a+BigInt(v[k]),0n),b=s.s.reduce((a,v)=>a+BigInt(v[k]),0n);check(a===b,"independent CNP")}
  for(const d of series){check(same(d.totalCNP,series[0].totalCNP),"daily mass");check(d.herb===initial.count[0]+d.events.birth[0]-d.events.death[0]-d.events.predated&&d.pred===initial.count[1]+d.events.birth[1]-d.events.death[1],"daily count")}
  records.push({habitat:h,scenario:c,series,final:m.metrics(s),replayExact:true})
 }
 return {version:m.V,scope:"synthetic local reaction only; not a validated ecosystem",tests,primary,replay,caseCount:records.length,dailySnapshots:records.reduce((a,r)=>a+r.series.length,0),records};
}
const r=runAudit(model);fs.writeFileSync(new URL('./report.json',import.meta.url),JSON.stringify(r));console.log(JSON.stringify({tests:r.tests,primary:r.primary,replay:r.replay,cases:r.caseCount,snapshots:r.dailySnapshots}));
