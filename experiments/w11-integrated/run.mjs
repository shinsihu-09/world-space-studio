import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import * as H from '../w09-recovery/generated/world.mjs';
import * as Ref from '../w09-recovery/generated/reference.mjs';
import * as N from './control.mjs';
const n=Number(process.env.N??100),seed=Number(process.env.SEED),scenario=process.env.SCENARIO,D=1440;
const mode=scenario==='shortage'?'shortage':'normal',regional=scenario==='shock'?'shock':'normal';
const make=engine=>engine.createVillage(n,mode,'normal','normal','infrastructure','adaptive',regional,seed);
let h=make(H),c=N.opening(h),ref=make(Ref);
mkdirSync('w11-evidence',{recursive:true});
const keys=['water','C','N','P'],max=Object.fromEntries(keys.map(k=>[k,0])),regionalMax={...max},controlMax={...max};
const opening=await H.save(h),openingControl=await N.save(c);
assert.equal(await Ref.save(ref),opening);assert.equal(await H.save(await H.restore(opening)),opening);assert.equal(await N.save(await N.restore(openingControl)),openingControl);
assert(!Object.hasOwn(c,'life')&&!Object.hasOwn(c,'economy')&&!Object.hasOwn(c,'city'));
await assert.rejects(H.restore(openingControl));await assert.rejects(N.restore(opening));
const bad=JSON.parse(openingControl);bad.sha256='0'.repeat(64);await assert.rejects(N.restore(JSON.stringify(bad)));
const initialHuman=H.metrics(h),initialControl=N.metrics(c);
for(const id of ['A','B']){assert.equal(initialHuman.cells[id].plantKgC,initialControl.cells[id].plantKgC);assert.equal(initialHuman.cells[id].riverM3,initialControl.cells[id].riverM3);assert.deepEqual(initialHuman.regions.regions[id].physical,initialControl.cells[id].physical);}
const rows=[],checkpoints=[],start=performance.now();let maxRss=0,maxHeap=0,durations=[],controlDurations=[];
const sum=(arr,k)=>arr.reduce((s,x)=>s+x[k],0);
for(let i=0;i<90*D;i++){
 let t=performance.now();h=H.advance(h);durations.push(performance.now()-t);t=performance.now();c=N.advance(c);controlDurations.push(performance.now()-t);
 if(i<120){ref=Ref.advance(ref);assert.equal(await H.save(h),await Ref.save(ref));}
 if(i===119)ref=null;
 assert.equal(h.revision,i+1);assert.equal(c.revision,h.revision);
 if((i+1)%60===0){const mem=process.memoryUsage();maxRss=Math.max(maxRss,mem.rss);maxHeap=Math.max(maxHeap,mem.heapUsed);}
 if((i+1)%D!==0)continue;
 const m=H.metrics(h),b=N.metrics(c),e=m.economy,tech=Object.values(m.technology.zones),cities=Object.values(m.city.zones),day=(i+1)/D;
 assert.equal(m.population,n+m.births-m.deaths);assert.equal(m.regions.regions.A.population+m.regions.regions.B.population,m.population);
 assert.equal(e.currencyResidual,0);assert.equal(e.creditResidual,0);assert.equal(m.city.materialResidual,0);assert.equal(m.city.energyResidualJ,0);
 for(const k of keys){max[k]=Math.max(max[k],Math.abs(m.balance[k]));assert(Math.abs(m.balance[k])<1e-6);for(const id of ['A','B']){regionalMax[k]=Math.max(regionalMax[k],Math.abs(m.regions.residual[id][k]));controlMax[k]=Math.max(controlMax[k],Math.abs(b.cells[id].residual[k]));assert(Math.abs(m.regions.residual[id][k])<1e-6);assert(Math.abs(b.cells[id].residual[k])<1e-6);}}
 durations.sort((a,b)=>a-b);controlDurations.sort((a,b)=>a-b);
 const entry={day,n,seed,scenario,population:m.population,births:m.births,deaths:m.deaths,deathCauses:h.life.cognition.people.filter(p=>!p.alive).reduce((a,p)=>{const k=p.h07.deathCause??'unknown';a[k]=(a[k]??0)+1;return a;},{}),moves:m.moves,harvest:m.production.harvestKgC,waterProduction:m.production.waterProducedM3,foodConsumed:m.consumed.foodKgC,waterConsumed:m.consumed.waterM3,returnedFood:m.production.foodReturnedKgC,returnedWater:m.production.waterReturnedM3,householdCash:e.householdCash,firmCash:e.firmCash,government:e.government,trades:e.counts.trades,wages:e.counts.wages,dividends:e.counts.dividends,rebates:e.counts.taxRebates,bankruptcies:e.counts.bankruptcies,shipments:m.regions.counts.completed,routeDenied:m.regions.counts.routeDenied,closedTicks:m.regions.counts.closedTicks,droughtTicks:m.regions.counts.droughtTicks,trust:m.society.trust,organization:m.society.organization,policy:m.society.policy,elections:m.society.counts.elections,projects:m.society.counts.projects,welfarePaid:m.society.welfarePaid,research:sum(tech,'attempts'),innovations:sum(tech,'innovations'),researchFailures:sum(tech,'failures'),knowledgeTransfer:m.technology.infoSent,solarAcceptedJ:sum(cities.map(z=>z.solar),'acceptedJ'),storedJ:sum(cities,'energyJ'),cells:Object.fromEntries(['A','B'].map(id=>[id,{human:m.cells[id],control:b.cells[id],plantDeltaKgC:m.cells[id].plantKgC-b.cells[id].plantKgC,riverDeltaM3:m.cells[id].riverM3-b.cells[id].riverM3}])),balance:m.balance,p50:durations[719],p95:durations[1367],controlP50:controlDurations[719],controlP95:controlDurations[1367],maxRss,maxHeap};
 durations=[];controlDurations=[];rows.push(entry);console.log(JSON.stringify(entry));writeFileSync('w11-evidence/daily.json',JSON.stringify(rows,null,2));
 if([1,7,45,90].includes(day)){
   let t=performance.now();const hs=await H.save(h),cs=await N.save(c),saveMs=performance.now()-t;
   t=performance.now();const hr=await H.restore(hs),cr=await N.restore(cs),restoreMs=performance.now()-t;
   assert.equal(await H.save(hr),hs);assert.equal(await N.save(cr),cs);
   if(day<90){assert.equal(await H.save(H.advance(hr)),await H.save(H.advance(h)));assert.equal(await N.save(N.advance(cr)),await N.save(N.advance(c)));h=hr;c=cr;}
   writeFileSync('w11-evidence/human-'+day+'.json',hs);writeFileSync('w11-evidence/control-'+day+'.json',cs);
   checkpoints.push({day,humanBytes:Buffer.byteLength(hs),controlBytes:Buffer.byteLength(cs),saveMs,restoreMs});console.log(JSON.stringify({checkpoint:checkpoints.at(-1)}));
 }
}
const end=rows.at(-1),humanHash=JSON.parse(await H.save(h)).sha256,controlHash=JSON.parse(await N.save(c)).sha256;
const checks={clock:h.revision===90*D&&c.revision===h.revision,matchedControl:rows.length===90&&rows.some(r=>Object.values(r.cells).some(z=>Math.abs(z.plantDeltaKgC)>1e-8)),economicFeedback:end.trades>0&&end.wages>0&&end.dividends>0,materialFeedback:end.harvest>0&&end.foodConsumed>0&&end.returnedFood>0,socialFeedback:end.elections>0,technologyFeedback:end.research>0&&end.knowledgeTransfer>0,energyFeedback:end.solarAcceptedJ>0,regionalLedger:Object.values(regionalMax).every(x=>x<1e-6),controlLedger:Object.values(controlMax).every(x=>x<1e-6),checkpoints:checkpoints.length===4};
if(scenario==='shock')Object.assign(checks,{shockTiming:end.closedTicks===2*D&&end.droughtTicks===3*D,actualDenial:rows[3].routeDenied>rows[1].routeDenied});
if(n===100&&seed===1&&scenario==='normal')checks.priorExact=humanHash==='917a9b2f4038a3ee3424dd7b0c488c39b7745e82c6ba3829fef464f8fe75d603';
const summary={n,seed,scenario,checks,population:end.population,firstDeaths:rows.find(r=>r.deaths>0)?.day??null,extinction:rows.find(r=>r.population===0)?.day??null,deathCauses:end.deathCauses,moves:end.moves,harvest:end.harvest,trades:end.trades,shipments:end.shipments,innovations:end.innovations,researchFailures:end.researchFailures,knowledgeTransfer:end.knowledgeTransfer,solarAcceptedJ:end.solarAcceptedJ,finalCells:end.cells,max,regionalMax,controlMax,maxRss,maxHeap,checkpoints,humanHash,controlHash,wallMs:performance.now()-start};
writeFileSync('w11-evidence/summary.json',JSON.stringify(summary,null,2));console.log(JSON.stringify(summary));assert(Object.values(checks).every(Boolean),'W11_REQUIRED_GATE');console.log('W11_INTEGRATED_PASS');
