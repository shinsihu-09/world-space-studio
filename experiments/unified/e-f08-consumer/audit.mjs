import {models,makeConsumer} from './model.mjs';
import {models as previous} from '../e-f08-recovery/model.mjs';
import fs from 'node:fs';
const baseline=previous[3],assert=(x,m)=>{if(!x)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),tests=[],records=[];
const norm=s=>{const {version,consumer,encounter,deathReserve,...r}=s;return r},orig=s=>{const {version,...r}=s;return r};
const run=(m,h,c,n)=>{let s=m.init(h,c);for(let t=0;t<n;t++)s=m.step(s);return s};
function test(n,f){f();tests.push(n)}function reject(f){let e=false;try{f()}catch{e=true}assert(e,'expected rejection')}
test('invalid mask',()=>{for(const x of [-1,4,.5,'0'])reject(()=>makeConsumer(x))});
test('cross mask restart rejected',()=>reject(()=>models[1].step(models[0].init())));
test('controlled initial CNP matches baseline',()=>{for(const h of baseline.H)for(const c of ['sparse','pair'])for(const m of models)assert(eq(m.totals(m.init(h,c)),baseline.totals(baseline.init(h,'baseline'))),'mass')});
test('subunit encounter carried exactly',()=>{for(const h of baseline.H){const s=run(models[1],h,'sparse',1);assert(s.events.predated===0&&s.encounter.credit>0&&s.encounter.credit===s.encounter.accrued,'carry')}});
test('first tick whole events match floor',()=>{for(const h of baseline.H){const a=run(models[0],h,'baseline',1),b=run(models[1],h,'baseline',1);assert(a.events.predated===b.events.predated,'first')}});
test('absent predator no accrued events',()=>{for(const h of baseline.H){const s=run(models[3],h,'no-predator',16);assert(s.count[1]===0&&s.encounter.accrued===0,'absent')}});
test('credit tamper rejected',()=>{const s=run(models[1],'land','sparse',1);s.encounter.credit++;reject(()=>models[1].validate(s))});
test('disabled credit rejects balanced synthetic posting',()=>{const s=run(models[0],'land','baseline',1);s.encounter.accrued=1;s.encounter.credit=1;reject(()=>models[0].validate(s))});
test('maintenance death reserve posting',()=>{const s=run(models[2],'coast','contrast',1);assert(s.deathReserve.flat().some(x=>x>0),'death transfer')});
test('death reserve tamper rejected',()=>{const s=run(models[2],'land','baseline',1);s.deathReserve[0][0]=999999999;reject(()=>models[2].validate(s))});
test('no external food or germination',()=>{for(const h of baseline.H)for(const m of models){const s=run(m,h,'no-food',16);assert(s.s[0][0]===0&&s.s[8][0]===0,'no food')}});
test('dark fixation zero',()=>{for(const h of baseline.H)for(const m of models)assert(run(m,h,'dark',16).flows.fixation[0]===0,'dark')});
let primary=0,replay=0,baselineSteps=0;
for(const [mask,m] of models.entries())for(const h of m.H)for(const c of m.C){
 let s=m.init(h,c),old=mask===0&&baseline.C.includes(c)?baseline.init(h,c):null,mid,initial=s.count.slice(),series=[m.metrics(s)],ext=[null,null],peak=initial.slice(),maxDO=series[0].oxygenMgL,maintenance=[0,0],paid=[0,0],subunitTicks=0,carriedKills=0;
 for(let t=1;t<=720;t++){
  const before=s;s=m.step(s);primary++;if(old){old=baseline.step(old);baselineSteps++;assert(eq(norm(s),orig(old)),'baseline tick '+t);}
  if(t===360)mid=JSON.stringify(s);
  if(mask&1){const delta=s.encounter.accrued-before.encounter.accrued,kills=s.events.predated-before.events.predated;if(delta>0&&delta<1000000)subunitTicks++;if(kills>Math.floor(delta/1000000))carriedKills+=kills-Math.floor(delta/1000000)}
  for(let g=0;g<2;g++){if(initial[g]&&ext[g]===null&&s.count[g]===0)ext[g]=t/8;peak[g]=Math.max(peak[g],s.count[g]);const pre=before.count[g]-(g===0?s.events.predated-before.events.predated:0),k=g?'predResp':'herbResp';maintenance[g]+=pre*(g?18:5);paid[g]+=s.flows[k][0]-before.flows[k][0];}
  if(s.oxygen!==null)maxDO=Math.max(maxDO,s.oxygen/300000);
  if(t%8===0)series.push(m.metrics(s));
 }
 let r=JSON.parse(mid);for(let t=361;t<=720;t++){r=m.step(r);replay++}assert(eq(r,s),'replay');reject(()=>m.step(s));
 for(const d of series)assert(eq(d.totalCNP,series[0].totalCNP)&&d.herb===initial[0]+d.events.birth[0]-d.events.death[0]-d.events.predated&&d.pred===initial[1]+d.events.birth[1]-d.events.death[1],'daily ledgers');
 assert(paid.every((v,g)=>v<=maintenance[g]),'maintenance');const final=series.at(-1);records.push({mask,h,c,initial,ext,peak,maxDO,maintenance,paid,subunitTicks,carriedKills,final,series});
}
const summaries=models.map((_,mask)=>{const r=records.filter(x=>x.mask===mask&&baseline.C.includes(x.c)),d=records.filter(x=>x.mask===mask&&!baseline.C.includes(x.c));return {mask,herbSurvive:r.filter(x=>x.final.herb>0).length,predSurvive:r.filter(x=>x.initial[1]&&x.final.pred>0).length,bothSurvive:r.filter(x=>x.initial[1]&&x.final.herb>0&&x.final.pred>0).length,carriedKills:r.reduce((a,x)=>a+x.carriedKills,0),subunitTicks:r.reduce((a,x)=>a+x.subunitTicks,0),controlCarriedKills:d.reduce((a,x)=>a+x.carriedKills,0),deathReserveC:r.reduce((a,x)=>a+x.final.deathReserve[0][0]+x.final.deathReserve[1][0],0),unpaidMaintenance:r.reduce((a,x)=>a+x.maintenance[0]+x.maintenance[1]-x.paid[0]-x.paid[1],0),peakDO:Math.max(...r.filter(x=>x.h==='coast').map(x=>x.maxDO))}});
const report={version:'F08-consumer-031',scope:'synthetic candidate only',tests,primary,replay,baselineSteps,caseCount:records.length,snapshots:records.reduce((a,r)=>a+r.series.length,0),summaries,records};
fs.writeFileSync(new URL('./report.json',import.meta.url),JSON.stringify(report));console.log(JSON.stringify({...report,records:undefined}));
