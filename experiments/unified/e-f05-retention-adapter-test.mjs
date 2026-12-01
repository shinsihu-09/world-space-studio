import assert from 'node:assert/strict';
import {nativeRetention,geometryProfile} from './e-f05-retention-adapter.js';
import {mkdir,writeFile} from 'node:fs/promises';
const c={area:1000000,soil:1e9,density:2500,porosity:.4,cover:.65,surface:2000,ground:400,layers:[10000,10000,10000]};
const p=geometryProfile(c);assert.equal(p.length,3);assert.ok(p.every(x=>x.wp<x.fc&&x.fc<x.sat));
const a=nativeRetention(c,2,.1,1/60);assert.deepEqual(a,nativeRetention(c,2,.1,1/60));
assert.ok(Math.abs(a.residualM3)<=1e-8+1e-12*50000);
assert.throws(()=>nativeRetention({...c,soil:0},0,0,1/60),/GEOMETRY/);
assert.throws(()=>nativeRetention({...c,layers:[1e12,0,0]},0,0,1/60),/CAPACITY/);
let seed=20261201,mx=0;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
for(let i=0;i<10000;i++){const area=10**(2+rand()*9),porosity=.15+rand()*.6,depth=.05+rand()*2,density=2000+rand()*1000;
 const c={area,porosity,density,soil:area*depth*density*(1-porosity),surface:area/1000*rand()*10,ground:area/1000*rand()*50,cover:rand(),layers:[]};
 c.layers=geometryProfile(c).map(p=>p.thicknessMm*p.sat*area/1000*rand());
 const r=nativeRetention(c,rand()*10,rand(),1/60);mx=Math.max(mx,Math.abs(r.residualM3));
}
const report={cases:10000,seed:20261201,maxResidualM3:mx,scope:'synthetic geometry and m3/mm conversion; not observed'};
await mkdir('e-f05-retention-adapter-evidence',{recursive:true});await writeFile('e-f05-retention-adapter-evidence/report.json',JSON.stringify(report,null,2));console.log('E_F05_RETENTION_ADAPTER_PASS',JSON.stringify(report));
