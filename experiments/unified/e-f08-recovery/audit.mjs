import {models,makeRecovery} from './model.mjs';
import {models as previous} from '../e-f08-factor/model.mjs';
import fs from 'node:fs';
const baseline=previous[7],assert=(x,m)=>{if(!x)throw Error(m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),tests=[],records=[];
const norm=s=>{const {version,recovery,...r}=JSON.parse(JSON.stringify(s));r.s.pop();r.ledger.pop();for(const k of ['dormancy','germination','dormantDecay'])delete r.flows[k];return r};
const orig=s=>{const {version,...r}=s;return r};
const run=(m,h,c,n)=>{let s=m.init(h,c);for(let t=0;t<n;t++)s=m.step(s);return s};
function test(n,f){f();tests.push(n)}function reject(f){let e=false;try{f()}catch{e=true}assert(e,'expected rejection')}
test('invalid recovery option',()=>{for(const x of [-1,4,.5,'0'])reject(()=>makeRecovery(x))});
test('cross-mask restart rejected',()=>reject(()=>models[1].step(models[0].init())));
test('initial mass conserved across masks',()=>{for(const h of baseline.H)for(const c of models[0].C)for(const m of models)assert(eq(m.totals(m.init(h,c)),models[0].totals(models[0].init(h,c))),'initial mass')});
test('no food no seed no creation',()=>{for(const h of baseline.H)for(const m of models){const s=run(m,h,'no-food',16);assert(s.s[0].every(x=>x===0)&&s.s[8].every(x=>x===0)&&s.flows.germination[0]===0,'no food')}});
test('dormant-only recovery from zero',()=>{for(const h of baseline.H){const s=run(models[1],h,'dormant',3);assert(s.flows.germination[0]>0&&s.s[0][0]>0,'germination');assert(run(models[0],h,'dormant',3).s[0][0]===0,'disabled')}});
test('dark prohibits germination and fixation',()=>{for(const h of baseline.H){const s=run(models[1],h,'dark',16);assert(s.flows.germination[0]===0&&s.flows.fixation[0]===0&&s.flows.dormantDecay[0]>0,'dark')}});
test('dormancy and decay postings active',()=>{const s=run(models[1],'land','baseline',8);assert(s.flows.dormancy[0]>0&&s.flows.dormantDecay[0]>0,'posting')});
test('food response reduces first intake',()=>{for(const h of baseline.H)assert(run(models[2],h,'baseline',1).flows.herbIntake[0]<run(models[0],h,'baseline',1).flows.herbIntake[0],'food')});
test('dormant ledger tamper rejected',()=>{const s=run(models[1],'land','baseline',1);s.s[8][0]++;reject(()=>models[1].validate(s))});
test('balanced fabricated dormant posting rejected',()=>{const s=run(models[1],'land','baseline',1);s.s[8][0]++;s.s[0][0]--;s.ledger[8][0]++;s.ledger[0][0]--;reject(()=>models[1].validate(s))});
test('disabled dormancy zero',()=>{for(const m of [models[0],models[2]])assert(run(m,'land','baseline',16).s[8].every(x=>x===0),'disabled')});
test('no predator cannot create predator',()=>{for(const m of models)for(const h of baseline.H)assert(run(m,h,'no-predator',16).count[1]===0,'absent')});
let primary=0,replay=0,baselineSteps=0;
for(const [mask,m] of models.entries())for(const h of m.H)for(const c of m.C){
 let s=m.init(h,c),old=mask===0&&baseline.C.includes(c)?baseline.init(h,c):null,mid,initial=s.count.slice(),series=[m.metrics(s)],ext=[null,null],peak=initial.slice(),maxDO=series[0].oxygenMgL,zero=s.s[0][0]===0?0:null,recoveries=0,zeroTicks=0,maintenance=[0,0],paid=[0,0],recoveredAt=null;
 for(let t=1;t<=720;t++){
  const before=s;s=m.step(s);primary++;if(old){old=baseline.step(old);baselineSteps++;assert(eq(norm(s),orig(old)),'baseline tick '+t);}
  if(t===360)mid=JSON.stringify(s);
  for(let g=0;g<2;g++){if(initial[g]&&ext[g]===null&&s.count[g]===0)ext[g]=t/8;peak[g]=Math.max(peak[g],s.count[g]);const pre=before.count[g]-(g===0?s.events.predated-before.events.predated:0),k=g?'predResp':'herbResp';maintenance[g]+=pre*(g?18:5);paid[g]+=s.flows[k][0]-before.flows[k][0];}
  if(s.s[0][0]===0){zeroTicks++;if(zero===null)zero=t/8;}
  if(before.s[0][0]===0&&s.s[0][0]>0){recoveries++;if(recoveredAt===null)recoveredAt=t/8;}
  if(s.oxygen!==null)maxDO=Math.max(maxDO,s.oxygen/300000);
  if(t%8===0)series.push(m.metrics(s));
 }
 let r=JSON.parse(mid);for(let t=361;t<=720;t++){r=m.step(r);replay++}assert(eq(r,s),'replay');reject(()=>m.step(s));
 for(const d of series)assert(eq(d.totalCNP,series[0].totalCNP)&&d.herb===initial[0]+d.events.birth[0]-d.events.death[0]-d.events.predated&&d.pred===initial[1]+d.events.birth[1]-d.events.death[1],'daily ledgers');
 assert(paid.every((v,g)=>v<=maintenance[g]),'maintenance');const final=series.at(-1);records.push({mask,h,c,initial,ext,peak,zero,recoveries,recoveredAt,zeroTicks,maxDO,maintenance,paid,final,series});
}
const summaries=models.map((_,mask)=>{const r=records.filter(x=>x.mask===mask&&x.c!=='dormant'),d=records.filter(x=>x.mask===mask&&x.c==='dormant');return {mask,herbSurvive:r.filter(x=>x.final.herb>0).length,predSurvive:r.filter(x=>x.initial[1]&&x.final.pred>0).length,bothSurvive:r.filter(x=>x.initial[1]&&x.final.herb>0&&x.final.pred>0).length,producerExhausted:r.filter(x=>x.zero!==null&&x.zero>0).length,producerRecovered:r.filter(x=>x.recoveries>0).length,producerFinalPositive:r.filter(x=>x.final.producerC>0).length,dormantRecovery:d.filter(x=>x.recoveries>0).length,peakDO:Math.max(...r.filter(x=>x.h==='coast').map(x=>x.maxDO)),unpaidMaintenance:r.reduce((a,x)=>a+x.maintenance[0]+x.maintenance[1]-x.paid[0]-x.paid[1],0)}});
const report={version:'F08-recovery-030',scope:'synthetic candidate only',tests,primary,replay,baselineSteps,caseCount:records.length,snapshots:records.reduce((a,r)=>a+r.series.length,0),summaries,records};
fs.writeFileSync(new URL('./report.json',import.meta.url),JSON.stringify(report));console.log(JSON.stringify({...report,records:undefined}));
