import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {groundStep,boundaryFlux,pressureHead} from './e-f05-ground-return.js';
import {capillaryStep} from './e-f05-capillary.js';
const OUT='e-f05-ground-return-evidence';await mkdir(OUT,{recursive:true});
const read=async name=>JSON.parse(await readFile(name,'utf8')),sum=a=>a.reduce((s,x)=>s+x,0),mean=a=>sum(a)/a.length,close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b)),stock=s=>s.surface+s.ground+sum(s.layers);
const prior=await read('e-f05-capillary-diagnostic/report.json'),p=prior.mappedProfile.profile;
const source=await read('e-f05-retention-data/sources.json'),raw=await readFile('e-f05-retention-data/ssurgo.json');assert.equal(createHash('sha256').update(raw).digest('hex'),source['ssurgo.json'].sha256);
const table=JSON.parse(raw).Table;assert.ok(table.length&&table.every(r=>r.length===13));
const components=[...new Set(table.map(r=>r[2]))].map(id=>{
 const h=table.filter(r=>r[2]===id).sort((a,b)=>Number(a[7])-Number(b[7])),errors=[],layers=[];
 for(const [i,lo,hi] of [[0,0,12.5],[1,12.5,35],[2,35,65]]){let cursor=lo,weighted=[0,0,0],resistance=0,covered=0;
 for(const r of h){const a=Math.max(lo,Number(r[7])),b=Math.min(hi,Number(r[8]));if(b<=a)continue;
 if(r.slice(7,13).some(v=>v==null||v==='')||!Number.isFinite(a)||!Number.isFinite(b)){errors.push('missing horizon attributes '+r[5]);continue;}
 const [wp,fc,sat,k]=r.slice(9,13).map(Number);if(!(wp>=0&&wp<fc&&fc<sat&&sat<=100&&k>0)){errors.push('invalid hydraulics '+r[5]);continue;}
 if(Math.abs(a-cursor)>1e-9)errors.push('gap/overlap '+r[5]);cursor=b;const d=b-a;covered+=d;[wp,fc,sat].forEach((v,j)=>weighted[j]+=d*v/100);resistance+=d/(k*3.6);
 }
 if(Math.abs(covered-(hi-lo))>1e-9||Math.abs(cursor-hi)>1e-9)errors.push('incomplete layer '+i);
 if(covered>0)layers.push({boundsCm:[lo,hi],wp:weighted[0]/covered,fc:weighted[1]/covered,sat:weighted[2]/covered,ksatMmH:covered/resistance});
 }
 return {id,name:h[0][3],percent:h[0][4],errors,layers,valid:errors.length===0};
});
const chosen=components.find(c=>c.id===prior.mappedProfile.component);assert.ok(chosen?.valid);for(let i=0;i<3;i++)for(const key of ['wp','fc','sat','ksatMmH'])assert.ok(close(chosen.layers[i][key],p[i][key]),'frozen mapped profile mismatch');
await writeFile(OUT+'/soil-audit.json',JSON.stringify({mapunit:prior.mappedProfile.mapunit,source:source['ssurgo.json'],components,scope:'mapped representative components not point measurements; no alternative component selected'},null,2));
const b={thicknessMm:200,wp:.12,fc:.28,sat:.46,ksatMmH:9,root:1},cap=b.sat*b.thicknessMm;
assert.ok(boundaryFlux(40,30,b,500,1,true)<0);assert.equal(boundaryFlux(40,0,b,500,1,true),0);assert.equal(boundaryFlux(40,30,b,500,1,false),0);assert.ok(boundaryFlux(cap,0,b,500,1,true)>0);assert.throws(()=>boundaryFlux(40,30,b,-1,1,true),/INPUT/);
let seed=20261202,maxUnitResidual=0,up=0,down=0;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
for(let i=0;i<10000;i++){
 const old={surface:rand()*10,ground:rand()*100,layers:p.map(x=>rand()*x.sat*x.thicknessMm)},f={rainMm:rand()*5,demandMm:rand()*2,cover:rand(),dtHours:[1/60,1/12,1][i%3]},depthMm=[100,500,1500][i%3];
 assert.deepEqual(groundStep(old,p,f),capillaryStep(old,p,f));
 const z=groundStep(old,p,f,{depthMm,allowReturn:true});assert.deepEqual(z,groundStep(old,p,f,{depthMm,allowReturn:true}));assert.ok(close(stock(z),stock(old)+f.rainMm-z.evap-z.transp-z.runoff-z.baseflow));
 maxUnitResidual=Math.max(maxUnitResidual,Math.abs(z.residual));if(z.vertical.at(-1)<0)up++;if(z.vertical.at(-1)>0)down++;
 const w=rand()*cap,g=rand()*100,q=boundaryFlux(w,g,b,depthMm,f.dtHours,true),grad=x=>1+pressureHead(x,b)/(b.thicknessMm/2+depthMm);
 assert.ok(w-q>=0&&w-q<=cap+1e-10&&g+q>=0&&grad(w)*grad(w-q)>=-1e-7);
}
assert.ok(up>0&&down>0);
const lines=(await readFile('e-f05-capillary-diagnostic/hourly.csv','utf8')).trim().split(/\r?\n/),head=lines.shift().split(','),rows=lines.map(l=>Object.fromEntries(l.split(',').map((v,i)=>[head[i],i?Number(v):v])));assert.equal(rows.length,1392);
const configurations=[null,...[100,500,1500].flatMap(depthMm=>[false,true].map(allowReturn=>({depthMm,allowReturn})))],runs=[];
for(const boundary of configurations){
 let pred=[],acc={rain:0,evap:0,transp:0,runoff:0,baseflow:0,groundDown:0,groundUp:0},maxResidual=0,maxCumulative=0,offset=0;
 for(const seg of prior.applicability.filter(s=>s.compatible)){
 let s={surface:0,ground:0,layers:seg.initial.map((v,i)=>v*p[i].thicknessMm)},initial=stock(s),a=Object.fromEntries(Object.keys(acc).map(k=>[k,0]));
 for(let h=0;h<seg.hours;h++){const row=rows[offset++],av=[0,0,0];assert.equal(Date.parse(row.endUtc),Date.parse(seg.start)+(h+1)*3600000);
 for(let k=0;k<60;k++){s=groundStep(s,p,{rainMm:row.rainMm/60,demandMm:row.petMm/60,cover:.65,dtHours:1/60},boundary);
 a.rain+=row.rainMm/60;for(const key of ['evap','transp','runoff','baseflow'])a[key]+=s[key];a.groundDown+=Math.max(0,s.vertical.at(-1));a.groundUp+=Math.max(0,-s.vertical.at(-1));maxResidual=Math.max(maxResidual,Math.abs(s.residual));for(let i=0;i<3;i++)av[i]+=s.layers[i]/p[i].thicknessMm/60;}
 pred.push(av);}
 const expected=initial+a.rain-a.evap-a.transp-a.runoff-a.baseflow;assert.ok(close(stock(s),expected));assert.ok(close(s.ground,a.groundDown-a.groundUp-a.baseflow));maxCumulative=Math.max(maxCumulative,Math.abs(stock(s)-expected));for(const key of Object.keys(acc))acc[key]+=a[key];
 }
 assert.equal(offset,rows.length);const rmse=[5,20,50].map((d,i)=>Math.sqrt(mean(pred.map((x,j)=>(x[i]-rows[j]['obs'+d])**2)))),bias=[5,20,50].map((d,i)=>mean(pred.map((x,j)=>x[i]-rows[j]['obs'+d])));
 if(boundary===null)for(let i=0;i<3;i++)assert.ok(pred.every((x,j)=>Math.abs(x[i]-rows[j]['retention'+[5,20,50][i]])<1e-12),'prior replay');
 runs.push({boundary,rmse,bias,hours:offset,steps:offset*60,acc,maxResidual,maxCumulative});
}
const report={scope:'exposed 2022; hypothetical prescribed head with finite stock; no observed groundwater table, no fit, no 2023 access',unitCases:10000,maxUnitResidual,up,down,components:components.map(({layers,...x})=>x),runs};
await writeFile(OUT+'/report.json',JSON.stringify(report,null,2));console.log('E_F05_GROUND_RETURN',JSON.stringify(report));
