import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const here=n=>readFileSync(new URL(n,import.meta.url),'utf8');
const ocean=here('./e-f06-ocean.js'),source=here('./e-f06-open-boundary.js');
const phase=new Function(ocean.slice(ocean.indexOf('const DT='),ocean.indexOf('function view(c)')).replace('export function','function')+'\nreturn phase')();
const {advectOpen,totals}=new Function('phase',source.replace(/^import .*;$/gm,'').replace(/\bexport /g,'')+'\nreturn {advectOpen,totals}')(phase);
const root='e-f06-godas-evidence/',input=JSON.parse(readFileSync(root+'input.json','utf8')),r=input.records;
const dt=60,days=30,steps=days*1440,R=6371000,rad=Math.PI/180,lat=r.ucur.lat,dx=R*rad*Math.cos(lat*rad),dy=R*rad/3,area=dx*dy,depth=20,rho=1025,M=area*depth*rho,CP=3990;
const close=(v,s)=>Math.abs(v)<=1e-8+1e-9*Math.max(1,s);
const value=(k,m)=>r[k].months[String(m)],T=m=>value('pottmp',m).map(x=>x-273.15),S=m=>value('salt',m).map(x=>x*1000);
const cell=(id,t,s)=>({id,water:M*(1-s/1000),salt:M*s/1000,H:CP*M*t});
const view=c=>c.map(x=>({id:x.id,...phase(x.water,x.salt,x.H)}));
function run(month,transport,restore=false){
 const temperature=T(month),salinity=S(month),targetT=T(month+1),targetS=S(month+1);
 const u=value('ucur',month)[2],v=value('vcur',month)[2],q=transport?Math.abs(u)*rho*depth*dy*dt:0;
 let c=[1,2,3].map(i=>cell(String(i),temperature[i],salinity[i])),net={water:0,salt:0,H:0},gross={water:0,salt:0,H:0},max={water:0,salt:0,H:0},series=[{day:0,cells:view(c)}];
 const initial=totals(c),forward=u>=0;
 const edges=q===0?[]:forward?[{from:'1',to:'2',massKg:q},{from:'2',to:'3',massKg:q}]:[{from:'3',to:'2',massKg:q},{from:'2',to:'1',massKg:q}];
 const b=q===0?[]:[{cell:forward?'1':'3',face:'in',massKg:q,temperatureC:temperature[forward?0:4],salinityGKg:salinity[forward?0:4]},{cell:forward?'3':'1',face:'out',massKg:-q}];
 assert(q/M<=.5);
 for(let i=0;i<steps;i++){
  if(restore&&i===steps/2)({c,net,gross,max,series}=JSON.parse(JSON.stringify({c,net,gross,max,series})));
  const x=advectOpen(c,edges,b);c=x.cells;const now=totals(c);
  for(const k of Object.keys(net)){net[k]+=x.net[k];gross[k]+=x.gross[k];const err=now[k]-initial[k]-net[k];max[k]=Math.max(max[k],Math.abs(err));assert(close(err,Math.abs(initial[k])+gross[k]));}
  if((i+1)%1440===0)series.push({day:(i+1)/1440,cells:view(c)});
 }
 const end=view(c),mae=(x,k)=>x.reduce((a,c,i)=>a+Math.abs(c[k]-(k==='T'?targetT:targetS)[i+1]),0)/3;
 return {month,transport,uMps:u,vMpsRecordedNotUsed:v,steps,cfl:q/M,initial,final:totals(c),net,gross,max,series,nextMonthAnalysis:{T:targetT.slice(1,4),S:targetS.slice(1,4)},maeT:mae(end,'T'),maeS:mae(end,'salinityGKg')};
}
const rows=[1,7].flatMap(m=>[run(m,false),run(m,true)]);
assert.deepEqual(rows[1],run(1,true,true));assert.deepEqual(rows[3],run(7,true,true));
for(const x of rows.filter(x=>!x.transport))assert.deepEqual(x.series[0].cells,x.series.at(-1).cells);
const report={schema:'e-f06-godas-forced-channel-v1',scope:'30-day diagnostic with constant monthly mean central zonal current and 5m potential temperature/salinity used as 20m mixed layer proxy; meridional transport, air-sea heat, vertical mixing omitted; next month mean comparison is not independent field forecast',geometry:{lat,lon:r.ucur.lon,area,dx,dy,depth,rho,dt},rows,restoreExact:true,humans:0};
writeFileSync(root+'report.json',JSON.stringify(report,null,2));
const html='<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GODAS 해류 진단</title><style>body{font:16px system-ui;margin:16px}table{border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #ccc}</style><h1>F06 GODAS 해류 진단</h1><p>2023 월평균 재분석 입력, 실제 운영 UI 또는 독립 예측 아님.</p><table><tr><th>월</th><th>수송</th><th>유속 m/s</th><th>수온 MAE °C</th><th>염분 MAE g/kg</th></tr>'+rows.map(x=>'<tr><td>'+x.month+'</td><td>'+x.transport+'</td><td>'+x.uMps.toFixed(4)+'</td><td>'+x.maeT.toFixed(4)+'</td><td>'+x.maeS.toFixed(4)+'</td></tr>').join('')+'</table>';
writeFileSync(root+'report.html',html);
console.log('GODAS_TRANSPORT_PASS',JSON.stringify({...report,rows:rows.map(({series,...x})=>({...x,start:series[0],end:series.at(-1)}))}));
