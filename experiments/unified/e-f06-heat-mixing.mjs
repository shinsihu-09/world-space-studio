// Closed two-box vertical diffusion plus external surface heat; no full KPP or momentum.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const read=n=>readFileSync(new URL(n,import.meta.url),'utf8');
const ocean=read('./e-f06-ocean.js'),adv=read('./e-f06-open-boundary.js');
const phase=new Function(ocean.slice(ocean.indexOf('const DT='),ocean.indexOf('function view(c)')).replace('export function','function')+'\nreturn phase')();
const {advectOpen,totals}=new Function('phase',adv.replace(/^import .*;$/gm,'').replace(/\bexport /g,'')+'\nreturn {advectOpen,totals}')(phase);
const root='e-f06-mixing-evidence/',base=JSON.parse(read('./e-f06-godas-aligned-input.json')),inp=JSON.parse(readFileSync(root+'input.json','utf8')),r=base.records,d=inp.records;
assert.equal(inp.schema,'godas-heat-deep-v1');assert.equal(inp.year,2023);
for(const v of Object.values(d)){assert.equal(v.lat,r.pottmp.lat);assert.deepEqual(v.lon,r.pottmp.lon);}
const dt=60,steps=43200,R=6371000,rad=Math.PI/180,lat=r.ucur.lat,dx=R*rad*Math.cos(lat*rad),dy=R*rad/3,area=dx*dy,rho=1025,CP=3990,h1=20,h2=40,M=area*h1*rho,D=area*h2*rho,dist=(h1+h2)/2;
const close=(v,s)=>Math.abs(v)<=1e-8+1e-9*Math.max(1,s);
const cell=(id,m,T,S)=>({id,water:m*(1-S/1000),salt:m*S/1000,H:CP*m*T});
const view=x=>({id:x.id,...phase(x.water,x.salt,x.H)});
const val=(k,m)=>r[k].months[String(m)],T=m=>val('pottmp',m).map(x=>x-273.15),S=m=>val('salt',m).map(x=>x*1000);
const deep=(k,m)=>d[k].months[String(m)][0].map((_,i)=>d[k].months[String(m)].reduce((a,row)=>a+row[i],0)/4);
const deepT=m=>deep('pottmp',m).map(x=>x-273.15),deepS=m=>deep('salt',m).map(x=>x*1000);
function mix(a,b,K,dt,area,dist){
 assert([K,dt,area,dist].every(Number.isFinite)&&K>=0&&dt>=0&&area>0&&dist>0);
 const pa=phase(a.water,a.salt,a.H),pb=phase(b.water,b.salt,b.H);assert(pa.ice===0&&pb.ice===0,'liquid mixing only');
 const ma=a.water+a.salt,mb=b.water+b.salt,g=rho*K*area/dist;
 // Exact two-box diffusive exchange: equal mass counterflow, exponential relaxation.
 const q=(ma*mb/(ma+mb))*(-Math.expm1(-g*(1/ma+1/mb)*dt));
 const salt=q*(b.salt/mb-a.salt/ma),heat=q*CP*(pb.T-pa.T);
 return {a:{...a,salt:a.salt+salt,water:a.water-salt,H:a.H+heat},b:{...b,salt:b.salt-salt,water:b.water+salt,H:b.H-heat},heatJ:heat,saltKg:salt,exchangeKg:q};
}
function tests(){
 const a=cell('a',M,25,35),b=cell('b',D,10,30),z=mix(a,b,0,dt,area,dist);assert.deepEqual(z.a,a);assert.deepEqual(z.b,b);
 const q=mix(a,b,1e-4,dt,area,dist),p=view(q.a),v=view(q.b),t=totals([a,b]),u=totals([q.a,q.b]);
 for(const k of Object.keys(t))assert(close(t[k]-u[k],Math.abs(t[k])));
 assert(p.T<25&&v.T>10&&p.salinityGKg<35&&v.salinityGKg>30);
 const e=mix(a,b,1e4,86400,area,dist);assert(Math.abs(view(e.a).T-view(e.b).T)<1e-9);
 assert.throws(()=>mix(a,b,-1,dt,area,dist));
 const g=rho*1e-4*area/dist;assert(Math.abs((p.T-v.T)-15*Math.exp(-g*(1/M+1/D)*dt))<1e-10);
}
tests();
function run(month,heat,K,restore=false){
 const t=T(month),s=S(month),td=deepT(month),sd=deepS(month),flux=d.thflx.months[String(month)],targetT=T(month+1),targetS=S(month+1),targetDT=deepT(month+1),targetDS=deepS(month+1);
 let upper=[1,2,3].map(i=>cell(String(i),M,t[i],s[i])),lower=[1,2,3].map(i=>cell('d'+i,D,td[i],sd[i]));
 let net={water:0,salt:0,H:0},gross={water:0,salt:0,H:0},max={water:0,salt:0,H:0},surfaceHeat=0,verticalHeat=0,verticalSalt=0,series=[];
 const initial=totals([...upper,...lower]),u=val('ucur',month)[2],q=Math.abs(u)*rho*h1*dy*dt,forward=u>=0;
 const edges=q===0?[]:forward?[{from:'1',to:'2',massKg:q},{from:'2',to:'3',massKg:q}]:[{from:'3',to:'2',massKg:q},{from:'2',to:'1',massKg:q}];
 const b=q===0?[]:[{cell:forward?'1':'3',face:'in',massKg:q,temperatureC:t[forward?0:4],salinityGKg:s[forward?0:4]},{cell:forward?'3':'1',face:'out',massKg:-q}];
 const record=day=>series.push({day,upper:upper.map(view),lower:lower.map(view)});
 record(0);
 for(let i=0;i<steps;i++){
   if(restore&&i===steps/2)({upper,lower,net,gross,max,surfaceHeat,verticalHeat,verticalSalt,series}=JSON.parse(JSON.stringify({upper,lower,net,gross,max,surfaceHeat,verticalHeat,verticalSalt,series})));
   const x=advectOpen(upper,edges,b);upper=x.cells;
   for(const k of Object.keys(net)){net[k]+=x.net[k];gross[k]+=x.gross[k];}
   for(let j=0;j<3;j++){
     const Q=heat?flux[j+1]*area*dt:0;upper[j].H+=Q;surfaceHeat+=Q;net.H+=Q;gross.H+=Math.abs(Q);
     phase(upper[j].water,upper[j].salt,upper[j].H);
     if(K>0){const m=mix(upper[j],lower[j],K,dt,area,dist);upper[j]=m.a;lower[j]=m.b;verticalHeat+=m.heatJ;verticalSalt+=m.saltKg;}
   }
   const now=totals([...upper,...lower]);
   for(const k of Object.keys(net)){const err=now[k]-initial[k]-net[k];max[k]=Math.max(max[k],Math.abs(err));assert(close(err,Math.abs(initial[k])+gross[k]),'balance '+k);}
   if((i+1)%1440===0)record((i+1)/1440);
 }
 const mae=(cells,key,target)=>cells.map(view).reduce((a,c,i)=>a+Math.abs(c[key]-target[i+1]),0)/3;
 return {month,heat,K,u,steps,flux:flux.slice(1,4),surfaceHeat,verticalHeat,verticalSalt,max,initial,final:totals([...upper,...lower]),series,maeT:mae(upper,'T',targetT),maeS:mae(upper,'salinityGKg',targetS),maeDeepT:mae(lower,'T',targetDT),maeDeepS:mae(lower,'salinityGKg',targetDS)};
}
const rows=[1,7].flatMap(m=>[[false,0],[true,0],[false,1e-4],[true,1e-4],[true,1e-5],[true,1e-3]].map(([h,k])=>run(m,h,k)));
for(const m of [1,7]){
 const a=rows.find(x=>x.month===m&&x.heat&&x.K===1e-4);
 assert.deepEqual(a,run(m,true,1e-4,true));
 const orig=JSON.parse(read('./e-f06-godas-aligned-results.json')).rows.find(x=>x.month===m&&x.transport);
 const b=rows.find(x=>x.month===m&&!x.heat&&x.K===0);
 assert.deepEqual(b.series.map(x=>x.upper),orig.series.map(x=>x.cells));
}
const report={schema:'e-f06-heat-vertical-v1',scope:'GODAS monthly analysis forcing incl relaxation; same previously exposed months; fixed 20/40m two-box, 5m surface proxy, 25/35/45/55m mean deep proxy, fixed K sensitivity not fitted; no freshwater flux, penetrative radiation, lower horizontal current, meridional current, momentum, atmospheric feedback or independent prediction',geometry:{area,dx,dy,h1,h2,dist,rho,dt},restoreExact:true,baselineExact:true,unitTests:true,rows};
writeFileSync(root+'report.json',JSON.stringify(report,null,2));
const html='<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>F06 열·수직혼합</title><style>body{font:16px system-ui;margin:16px}section{overflow-x:auto}table{border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #ccc}</style><h1>F06 열·수직혼합 진단</h1><p>재분석 월평균 기반 연구, 운영 UI 아님. 확산계수 m²/s, MAE °C / g/kg.</p><section><table><tr><th>월</th><th>열</th><th>K</th><th>표층 T MAE</th><th>표층 S MAE</th><th>심층 T MAE</th></tr>'+rows.map(x=>'<tr><td>'+x.month+'</td><td>'+x.heat+'</td><td>'+x.K+'</td><td>'+x.maeT.toFixed(4)+'</td><td>'+x.maeS.toFixed(4)+'</td><td>'+x.maeDeepT.toFixed(4)+'</td></tr>').join('')+'</table></section>';
writeFileSync(root+'report.html',html);
console.log('F06_MIXING_PASS',JSON.stringify({...report,rows:rows.map(({series,...x})=>({...x,start:series[0],end:series.at(-1)}))}));
