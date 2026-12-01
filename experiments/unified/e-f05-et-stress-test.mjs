import assert from 'node:assert/strict';
import {allocateStressET} from './e-f05-et-stress.js';
import {mkdir,writeFile} from 'node:fs/promises';
const t=(surface,layers,caps,demand,cover)=>allocateStressET({surface,layers,caps,demand,cover});
let a=t(0,[0,0,0],[10,10,10],10,1);assert.equal(a.tr,0);assert.equal(a.unmet,10);
a=t(0,[10,10,10],[10,10,10],4,1);assert.deepEqual(a.transpirationByLayer,[4*.6,4*.3,4*.1]);assert.ok(Math.abs(a.tr-4)<=1e-8+1e-12*4);assert.ok(a.unmet<=1e-8+1e-12*4);
a=t(0,[1,1,1],[10,10,10],4,1);assert.ok(a.tr<4&&a.unmet>0);
a=t(2,[0,0,0],[0,0,0],4,0);assert.equal(a.evap,2);assert.equal(a.unmet,2);
for(const args of [[-1,[1,1,1],[2,2,2],1,0],[0,[1,1,1],[2,2,2],NaN,1],[0,[3,1,1],[2,2,2],1,1]])assert.throws(()=>t(...args),/E_ET_INPUT/);
let seed=20261201,maxResidual=0,maxDemandResidual=0;function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
for(let i=0;i<10000;i++){
 const caps=[rand()*100,rand()*100,rand()*100],layers=caps.map(x=>x*rand()),surface=rand()*20,demand=rand()*100,cover=rand();
 const z=t(surface,layers,caps,demand,cover),before=surface+layers.reduce((a,b)=>a+b,0),after=z.surface+z.layers.reduce((a,b)=>a+b,0);
 const r=Math.abs(before-after-z.evap-z.tr),d=Math.abs(demand-z.evap-z.tr-z.unmet);
 assert.ok(r<=1e-8+1e-12*before&&d<=1e-8+1e-12*demand);assert.ok(z.layers.every((x,i)=>x>=0&&x<=layers[i])&&z.surface<=surface);
 maxResidual=Math.max(maxResidual,r);maxDemandResidual=Math.max(maxDemandResidual,d);
}
const report={syntheticCases:10000,seed:20261201,maxResidualM3:maxResidual,maxDemandResidualM3:maxDemandResidual,scope:'pure allocator synthetic; not observed ET'};
await mkdir('e-f05-et-unit-evidence',{recursive:true});await writeFile('e-f05-et-unit-evidence/report.json',JSON.stringify(report,null,2));
console.log('E_F05_ET_UNIT_PASS',JSON.stringify(report));
