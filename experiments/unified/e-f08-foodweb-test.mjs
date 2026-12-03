import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createWorld,stepWorld,forcingFor,totals,contract} from './e-f08-foodweb.js';
const OUT='e-f08-foodweb-evidence';await mkdir(OUT,{recursive:true});
const snapshot=s=>({day:s.day,...totals(s),patches:s.patches.map(p=>({id:p.id,habitat:p.habitat,producerC:p.producer,detritusC:p.detritus,microbeC:p.microbe,herb:p.herb.n,pred:p.pred.n,oxygenMgL:p.oxygen===null?null:p.oxygen/p.volumeM3*1000,N:p.inorganic.N,P:p.inorganic.P}))});
const abs=(a,b)=>Math.abs(a-b);
function run(scenario){let s=createWorld(scenario==='low-density'?'normal':scenario);if(scenario==='low-density'){for(const p of s.patches){p.herb.n*=.1;p.herb.reserve*=.1;p.pred.n*=.1;p.pred.reserve*=.1;}s.initial=totals(s);}let series=[snapshot(s)],max={C:0,N:0,P:0,energyMJ:0,O2:0,herb:0,pred:0};const initial=totals(s);
 for(let i=0;i<90;i++){const f=forcingFor(s),old=structuredClone(s);s=stepWorld(s,f);assert.deepEqual(old.day,i);assert.equal(s.day,i+1);const t=totals(s),l=s.ledger;
 const expected={...initial,energyMJ:initial.energyMJ+l.lightInMJ-l.heatOutMJ,O2:initial.O2+l.gasO2+contract.oxygenKgPerKgC*(l.aquaticProduction-l.aquaticRespiration),herb:initial.herb+l.birth.herb-l.death.herb-l.predated,pred:initial.pred+l.birth.pred-l.death.pred};
 for(const k of Object.keys(max))max[k]=Math.max(max[k],abs(t[k],expected[k]));
 series.push(snapshot(s));}
 return {scenario,days:90,steps:90,patchUpdates:540,initial,final:totals(s),ledger:s.ledger,maxResidual:max,series};
}
const runs=['normal','shade','hypoxia','starvation'].map(run);assert.deepEqual(runs[0],run('normal'));
const normal=runs[0],starve=runs[3];assert.ok(normal.ledger.birth.herb>0&&normal.ledger.birth.pred>0&&normal.ledger.graze>0&&normal.ledger.predation>0&&normal.ledger.decomposition>0&&normal.ledger.moved.herb>0);assert.ok(starve.final.herb===0&&starve.final.pred===0);const normalSurvival=normal.final.herb>0&&normal.final.pred>0;const lowDensity=run('low-density');runs.push(lowDensity);
assert.ok(runs[2].series.some(r=>r.patches.some(p=>p.oxygenMgL!==null&&p.oxygenMgL<1)));
const s=createWorld(),before=structuredClone(s),f=forcingFor(s);stepWorld(s,f);assert.deepEqual(s,before);
assert.throws(()=>createWorld('bad'),/SCENARIO/);assert.throws(()=>stepWorld(s,[]),/FORCING/);assert.throws(()=>stepWorld(s,f.map(x=>({...x,gasRate:2}))),/FORCING/);
let seed=20261203;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
for(let i=0;i<1000;i++){const q=createWorld(['normal','shade','hypoxia','starvation'][i%4]),ff=q.patches.map(()=>({lightMJ:rand()*40,gasRate:rand(),tempFactor:rand()*2}));assert.deepEqual(stepWorld(q,ff),stepWorld(q,ff));}
const report={contract,randomCases:1000,replayEqual:true,normalSurvival,lowDensitySurvival:lowDensity.final.herb>0&&lowDensity.final.pred>0,scenarios:runs,scope:contract.scope+'; low-density scenario changes initial animal counts and reserves by factor 0.1 only; no model tuning; original normal gate unchanged'};
await writeFile(OUT+'/report.json',JSON.stringify(report,null,2));
const csv=['scenario,day,patch,habitat,producerC,herb,pred,detritusC,microbeC,oxygenMgL,N,P'];
for(const r of runs)for(const d of r.series)for(const p of d.patches)csv.push([r.scenario,d.day,p.id,p.habitat,p.producerC,p.herb,p.pred,p.detritusC,p.microbeC,p.oxygenMgL??'',p.N,p.P].join(','));
await writeFile(OUT+'/daily.csv',csv.join('\n')+'\n');
await writeFile(OUT+'/report.html','<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>F08 먹이망 연구</title><style>body{font:16px system-ui;margin:16px;max-width:960px}table{border-collapse:collapse;width:100%;font-size:14px}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left}section{overflow-x:auto}</style><h1>90일 먹이망 실험</h1><p>합성 조건, 예상 개체수(소수 포함), 실제 운영 UI 아님</p><section><table><tr><th>조건</th><th>초식 개체수</th><th>포식 개체수</th><th>총 유기 에너지 MJ</th></tr>'+runs.map(r=>'<tr><td>'+r.scenario+'</td><td>'+r.final.herb.toFixed(3)+'</td><td>'+r.final.pred.toFixed(3)+'</td><td>'+r.final.energyMJ.toFixed(3)+'</td></tr>').join('')+'</table></section></html>');
console.log('E_F08_FOODWEB_DIAGNOSTIC',JSON.stringify({randomCases:1000,replayEqual:true,normalSurvival,lowDensitySurvival:report.lowDensitySurvival,runs:runs.map(({series,...r})=>({...r,finalPatches:series.at(-1).patches}))}));
assert.ok(normalSurvival,'original 90-day normal survival gate unchanged');
