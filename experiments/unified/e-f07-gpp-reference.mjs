import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {init,step,TYPES} from '../../public-build/engine/e-f07-bgc.js';
const OUT='e-f07-gpp-evidence';await mkdir(OUT,{recursive:true});
const sum=a=>a.reduce((s,x)=>s+x,0),H=3600000,D=24*H,start=Date.UTC(2024,0,1)+216*D,end=start+32*D;
const raw=await readFile('e-f05-retention-data/crn-hourly-2024.txt');assert.equal(createHash('sha256').update(raw).digest('hex'),'bf57e52aaa205506e73bda378b062ff5c1eb5332e0acee7ed8acd6c5c80e8032');
const selected=new Map(),valid=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi;
for(const l of raw.toString().trim().split(/\r?\n/)){const a=l.trim().split(/\s+/);assert.equal(a.length,38);const d=a[1],t=a[2],ms=Date.UTC(+d.slice(0,4),+d.slice(4,6)-1,+d.slice(6,8),+t.slice(0,2),+t.slice(2,4));if(ms<=start||ms>end)continue;
 assert.ok(!selected.has(ms));assert.equal(+a[6],-79.09);assert.equal(+a[7],35.97);
 const v={temp:+a[9],hi:+a[10],lo:+a[11],rain:+a[12],solar:+a[13],rh:+a[26]};
 assert.ok(valid(v.temp,-40,60)&&valid(v.lo,-50,60)&&valid(v.hi,-50,65)&&v.hi>=v.lo&&valid(v.rain,0,1000)&&valid(v.solar,0,1500)&&a[14]==='0'&&valid(v.rh,0,100)&&a[27]==='0','forcing QC '+new Date(ms).toISOString());selected.set(ms,v);}
assert.equal(selected.size,768);
const capacity=sum([125*.3972327044025157,225*.3791754018169113,300*.40125786163522015]),phi=35.97*Math.PI/180;
const sat=JSON.parse(await readFile(OUT+'/satellite.json','utf8'));
function run(){
 const s=init(capacity,'wet',1),daily=[],intervals=[];let prevG=0,prevR=0,prevET=0;
 for(let d=0;d<32;d++){
  const h=Array.from({length:24},(_,i)=>selected.get(start+d*D+(i+1)*H));assert.ok(h.every(Boolean));
  const j=217+d,dr=1+.033*Math.cos(2*Math.PI*j/365),delta=.409*Math.sin(2*Math.PI*j/365-1.39),ws=Math.acos(-Math.tan(phi)*Math.tan(delta)),ra=24*60/Math.PI*.082*dr*(ws*Math.sin(phi)*Math.sin(delta)+Math.cos(phi)*Math.cos(delta)*Math.sin(ws));
  const lo=Math.min(...h.map(x=>x.lo)),hi=Math.max(...h.map(x=>x.hi)),pet=Math.max(0,.0023*((lo+hi)/2+17.8)*Math.sqrt(hi-lo)*.408*ra),solar=sum(h.map(x=>x.solar));assert.ok(solar>0||pet===0);
  for(const x of h){const demand=solar>0?pet*x.solar/solar:0;for(let k=0;k<60;k++)step(s,{rain:x.rain/60,light:x.solar,temp:x.temp,demand:demand/60});}
  const G=s.ledger.gppKgCM2,R=s.ledger.autotrophicRespKgCM2,ET=s.ledger.evapKgM2+s.ledger.transpirationKgM2;
  daily.push({date:new Date(start+d*D).toISOString().slice(0,10),rainMm:sum(h.map(x=>x.rain)),referenceDemandMm:pet,gppKgCM2:G-prevG,nppKgCM2:G-prevG-(R-prevR),etMm:ET-prevET,waterMm:s.water,liveC:sum(TYPES.flatMap(p=>['leaf','root','stem'].map(t=>s.stocks.C[p.id+'_'+t])))});prevG=G;prevR=R;prevET=ET;
  if((d+1)%8===0){const rows=daily.slice(-8),date='A2024'+String(j-7).padStart(3,'0'),r=sat.rows.find(r=>r.date===date&&r.accepted);intervals.push({date,days:8,modelGppKgCM2:sum(rows.map(x=>x.gppKgCM2)),satelliteGppKgCM2:r?.gppKgCM2??null,modelNppKgCM2:sum(rows.map(x=>x.nppKgCM2))});}
 }
 const paired=intervals.filter(r=>r.satelliteGppKgCM2!==null),errors=paired.map(r=>r.modelGppKgCM2-r.satelliteGppKgCM2);
 return {days:32,steps:s.seconds/60,capacityMm:capacity,initial:s.initial,finalWaterMm:s.water,stocks:s.stocks,ledger:s.ledger,maxResiduals:s.maxResiduals,daily,intervals,pairedCount:paired.length,maeKgCM2:paired.length?sum(errors.map(Math.abs))/paired.length:null,biasKgCM2:paired.length?sum(errors)/paired.length:null};
}
const a=run();assert.deepEqual(run(),a);assert.equal(a.steps,46080);
const report={...a,deterministic:true,sourceStatus:sat.status,scope:'observed NOAA hourly weather, reference ET demand estimated, synthetic plant stocks and capacity approximation from site core porosity, satellite model not direct observation, 500m pixel vs 1m2 plot, UTC alignment approximate, no fitting or scientific acceptance'};
await writeFile(OUT+'/report.json',JSON.stringify(report,null,2));
await writeFile(OUT+'/daily.csv',Object.keys(a.daily[0]).join(',')+'\n'+a.daily.map(r=>Object.values(r).join(',')).join('\n')+'\n');
await writeFile(OUT+'/report.html','<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>F07 식생 참조</title><style>body{font:16px system-ui;margin:16px;max-width:900px}table{border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #ddd}</style><h1>F07 식생 생산량 연구</h1><p>기존 엔진의 관측 기상 입력 시험. 실제 운영 UI 아님.</p><p>위성 자료: '+sat.status+'</p><table><tr><th>8일 구간</th><th>모형 GPP kg C/m²</th><th>위성 기반 GPP kg C/m²</th></tr>'+a.intervals.map(r=>'<tr><td>'+r.date+'</td><td>'+r.modelGppKgCM2.toPrecision(5)+'</td><td>'+(r.satelliteGppKgCM2??'자료 없음')+'</td></tr>').join('')+'</table></html>');
console.log('E_F07_GPP_REFERENCE',JSON.stringify({...report,daily:undefined,stocks:undefined}));
