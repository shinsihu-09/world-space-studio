import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {capillaryStep,pairFlux,pressureHead,CAPILLARY_CONTRACT} from './e-f05-capillary.js';
import {retentionStep} from './e-f05-retention.js';
const a={thicknessMm:200,wp:.12,fc:.28,sat:.46,ksatMmH:9,root:.5},b={...a,root:.5},p=[a,b],dt=1/60;
const sum=a=>a.reduce((s,x)=>s+x,0),close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const g=(u,l)=>(pressureHead(u,a)-pressureHead(l,b))/200+1;
assert.ok(pairFlux(30,75,a,b,dt)<0);assert.ok(pairFlux(75,30,a,b,dt)>0);
assert.equal(pairFlux(0,75,a,b,dt),0);
let lo=0,hi=a.sat*a.thicknessMm;const lower=56;
for(let j=0;j<60;j++){const mid=(lo+hi)/2;if(g(mid,lower)>0)hi=mid;else lo=mid;}
assert.ok(Math.abs(pairFlux((lo+hi)/2,lower,a,b,1))<1e-9);
const force={rainMm:0,demandMm:0,cover:1,dtHours:dt};
const old={surface:0,ground:0,layers:[30,75]},before=structuredClone(old);
const q=capillaryStep(old,p,force);assert.ok(q.vertical[0]<0);assert.ok(close(sum(q.layers)+q.ground+q.baseflow,sum(old.layers)));assert.deepEqual(old,before);
assert.ok(retentionStep(old,p,force).vertical[0]>=0);
assert.throws(()=>capillaryStep(old,p,{...force,rainMm:-1}),/INPUT/);
let seed=20261201,up=0,down=0,maxResidual=0,maxPairResidual=0,maxDemandResidual=0;
const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
for(let i=0;i<10000;i++){
 const pp=[{...a,thicknessMm:50+rand()*700,ksatMmH:rand()*50},{...b,thicknessMm:50+rand()*700,ksatMmH:rand()*50}];
 const x={surface:rand()*10,ground:rand()*100,layers:pp.map(p=>rand()*p.sat*p.thicknessMm)};
 const f={rainMm:rand()*20,demandMm:rand()*4,cover:rand(),dtHours:[1/60,1/12,1][i%3]};
 const z=capillaryStep(x,pp,f);assert.deepEqual(z,capillaryStep(x,pp,f));assert.ok(z.layers.every((v,j)=>v>=0&&v<=pp[j].sat*pp[j].thicknessMm+1e-10));
 assert.ok(close(f.demandMm,z.evap+z.transp+z.unmet));maxResidual=Math.max(maxResidual,Math.abs(z.residual));maxDemandResidual=Math.max(maxDemandResidual,Math.abs(f.demandMm-z.evap-z.transp-z.unmet));
 const [u,l]=x.layers,[c,d]=pp,dist=(c.thicknessMm+d.thicknessMm)/2,grad=(u,l)=>(pressureHead(u,c)-pressureHead(l,d))/dist+1,flux=pairFlux(u,l,c,d,f.dtHours);
 assert.ok(flux===0||Math.sign(flux)===Math.sign(grad(u,l)));assert.ok(grad(u,l)*grad(u-flux,l+flux)>=-1e-7);
 assert.ok(u-flux>=0&&l+flux>=0&&u-flux<=c.sat*c.thicknessMm+1e-10&&l+flux<=d.sat*d.thicknessMm+1e-10);
 maxPairResidual=Math.max(maxPairResidual,Math.abs((u-flux)+(l+flux)-u-l));if(flux<0)up++;if(flux>0)down++;
}
assert.ok(up>0&&down>0);
const report={cases:10000,up,down,maxResidual,maxPairResidual,maxDemandResidual,contract:CAPILLARY_CONTRACT,analytical:'upward, downward, dry no conductivity, hydrostatic equilibrium, closed pair, input rejection, deterministic, no old state mutation'};
await mkdir('e-f05-capillary-unit',{recursive:true});await writeFile('e-f05-capillary-unit/report.json',JSON.stringify(report,null,2));console.log('E_F05_CAPILLARY_UNIT',JSON.stringify(report));
