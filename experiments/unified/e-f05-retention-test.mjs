import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {retentionStep} from './e-f05-retention.js';
const p=[{thicknessMm:125,wp:.12,fc:.28,sat:.46,ksatMmH:9,root:.6},{thicknessMm:225,wp:.16,fc:.32,sat:.48,ksatMmH:4,root:.3},{thicknessMm:300,wp:.18,fc:.34,sat:.49,ksatMmH:2,root:.1}];
const force={rainMm:0,demandMm:0,cover:1,dtHours:1/60};
const fc=p.map(x=>x.fc*x.thicknessMm),wp=p.map(x=>x.wp*x.thicknessMm),sat=p.map(x=>x.sat*x.thicknessMm);
const state=layers=>({surface:0,ground:0,layers});
let z=retentionStep(state(fc),p,force);assert.deepEqual(z.layers,fc);assert.deepEqual(z.vertical,[0,0,0]);
z=retentionStep(state(wp),p,{...force,demandMm:10});assert.equal(z.transp,0);assert.equal(z.unmet,10);
z=retentionStep(state(sat),p,{...force,rainMm:100});assert.ok(z.runoff>0&&z.vertical[2]>0);
z=retentionStep(state([0,0,0]),p,{...force,demandMm:10});assert.equal(z.transp,0);assert.equal(z.evap,0);
assert.throws(()=>retentionStep(state(fc),p,{...force,rainMm:-1}),/INPUT/);
assert.throws(()=>retentionStep(state([1000,0,0]),p,force),/CAPACITY/);
assert.throws(()=>retentionStep(state(fc),p.map(x=>({...x,wp:.4})),force),/PROFILE/);
let seed=20261201,maxResidual=0,maxDemand=0;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
for(let i=0;i<10000;i++){
 const x={surface:rand()*10,ground:rand()*100,layers:sat.map(v=>rand()*v)};
 const f={rainMm:rand()*20,demandMm:rand()*4,cover:rand(),dtHours:1/60};
 const a=retentionStep(x,p,f);assert.deepEqual(a,retentionStep(x,p,f));assert.ok(a.vertical.every((v,j)=>v<=p[j].ksatMmH*f.dtHours+1e-10));
 maxResidual=Math.max(maxResidual,Math.abs(a.residual));maxDemand=Math.max(maxDemand,Math.abs(f.demandMm-a.evap-a.transp-a.unmet));
}
const report={cases:10000,seed:20261201,maxResidualMm:maxResidual,maxDemandResidualMm:maxDemand,analyticalCases:'FC no drainage, WP zero transpiration, saturation overflow, dry, invalid',scope:'synthetic profile not measured soil'};
await mkdir('e-f05-retention-unit',{recursive:true});await writeFile('e-f05-retention-unit/report.json',JSON.stringify(report,null,2));console.log('E_F05_RETENTION_UNIT',JSON.stringify(report));
