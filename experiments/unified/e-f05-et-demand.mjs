import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pm,saturation,wind2} from './e-f05-pm.js';
import {capillaryStep} from './e-f05-capillary.js';
const OUT='e-f05-et-demand-evidence';await mkdir(OUT,{recursive:true});
const sha=b=>createHash('sha256').update(b).digest('hex'),sum=a=>a.reduce((s,x)=>s+x,0),mean=a=>sum(a)/a.length,close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
const example=pm({lo:25.6,hi:34.8,ea:2.85,rs:22.65,u2:2,ra:38.06,z:2}); // FAO56 example17, daily G=0 rather than monthly G=.14
assert.ok(Math.abs(example.rn-14.33)<.12);assert.ok(example.et0>4&&example.et0<7);
assert.throws(()=>pm({lo:30,hi:20,ea:2,rs:10,u2:1,ra:30,z:0}),/INPUT/);
assert.ok(wind2(1)>1&&wind2(1)<1.2);
const prior=JSON.parse(await readFile('e-f05-capillary-diagnostic/report.json','utf8')),p=prior.mappedProfile.profile;
const lines=(await readFile('e-f05-capillary-diagnostic/hourly.csv','utf8')).trim().split(/\r?\n/),head=lines.shift().split(',');
const rows=lines.map(l=>Object.fromEntries(l.split(',').map((v,i)=>[head[i],i?Number(v):v])));assert.equal(rows.length,1392);
const raw=await readFile('e-f05-retention-data/crn-hourly-2022.txt');assert.equal(sha(raw),'3cca3e7d88464a32298f11d19e9cac8c3f2aa0a1a1aa85822e5f83ba9223799f');
const meta=JSON.parse(await readFile('e-f05-et-demand-input/sources.json','utf8'));
const load=async name=>{const b=await readFile('e-f05-et-demand-input/'+name);assert.equal(sha(b),meta[name].sha256);assert.equal(b.length,meta[name].bytes);return b.toString('utf8')};
const doc=await load('subhourly-readme.txt');assert.ok(doc.includes('WIND_1_5')&&doc.includes('WIND_FLAG'));
const wind=await load('wind-2022.txt');
const H=3600000,D=24*H,start=Date.UTC(2022,7,1),end=Date.UTC(2022,9,1);
const stamp=a=>Date.UTC(+a[1].slice(0,4),+a[1].slice(4,6)-1,+a[1].slice(6,8),+a[2].slice(0,2),+a[2].slice(2,4));
const hourly=new Map(),winds=new Map();
for(const l of raw.toString().trim().split(/\r?\n/)){const a=l.trim().split(/\s+/),t=stamp(a);assert.equal(a.length,38);if(t<start||t>end)continue;assert.equal(+a[6],-79.09);assert.equal(+a[7],35.97);assert.ok(!hourly.has(t));hourly.set(t,{temp:+a[9],lo:+a[11],hi:+a[10],rh:+a[26],solar:+a[13],obs:[+a[28],+a[30],+a[31]]});}
for(const l of wind.trim().split(/\r?\n/)){const a=l.trim().split(/\s+/),t=stamp(a);assert.equal(a.length,23);if(t<=start||t>end)continue;assert.equal(+a[6],-79.09);assert.equal(+a[7],35.97);assert.ok(!winds.has(t));winds.set(t,a[22]==='0'&&+a[21]>=0&&+a[21]<=60?+a[21]:null);}
const daily=[],excluded=[],segments=[],byTime=new Map(rows.map(r=>[Date.parse(r.endUtc),r]));let segment=null;
for(let t=start;t<end;t+=D){const h=Array.from({length:24},(_,i)=>byTime.get(t+(i+1)*H)),m=Array.from({length:24},(_,i)=>hourly.get(t+(i+1)*H)),w=Array.from({length:288},(_,i)=>winds.get(t+(i+1)*300000));
 const date=new Date(t).toISOString().slice(0,10),reason=[];
 if(h.some(x=>!x))reason.push('prior soil/forcing QC');if(w.some(x=>x==null))reason.push('wind incomplete or flagged');
 const init=hourly.get(t)?.obs;if(!init||init.some((v,i)=>!Number.isFinite(v)||v<0||v>p[i].sat))reason.push('initial incompatible');
 // Only require compatible initialization at segment start, not every day.
 if(segment) {const i=reason.indexOf('initial incompatible');if(i>=0)reason.splice(i,1);}
 if(reason.length){excluded.push({date,reason});segment=null;continue;}
 assert.ok(m.every(x=>x&&x.rh>=0&&x.rh<=100&&x.solar>=0&&x.hi>=x.lo));
 const j=1+(t-Date.UTC(2022,0,1))/D,phi=35.97*Math.PI/180,dr=1+.033*Math.cos(2*Math.PI*j/365),delta=.409*Math.sin(2*Math.PI*j/365-1.39),ws=Math.acos(-Math.tan(phi)*Math.tan(delta)),ra=24*60/Math.PI*.082*dr*(ws*Math.sin(phi)*Math.sin(delta)+Math.cos(phi)*Math.cos(delta)*Math.sin(ws));
 const rs=sum(m.map(x=>x.solar))*.0036,solar=sum(m.map(x=>x.solar)),lo=Math.min(...m.map(x=>x.lo)),hi=Math.max(...m.map(x=>x.hi)),ea=mean(m.map(x=>saturation(x.temp)*x.rh/100)),u2=wind2(mean(w));
 const calc=pm({lo,hi,ea,rs,u2,ra,z:562*.3048}),harg=sum(h.map(x=>x.petMm));assert.ok(solar>0);
 const day={date,lo,hi,rs,ra,wind1_5:mean(w),harg,pm:calc.et0,...calc};daily.push(day);
 if(!segment){segment={start:t,initial:init,rows:[]};segments.push(segment);}
 for(let i=0;i<24;i++)segment.rows.push({...h[i],pmMm:calc.et0*m[i].solar/solar});
}
assert.ok(daily.length>0);
const sample=segments.flatMap(s=>s.rows),stock=s=>s.surface+s.ground+sum(s.layers),runs=[];
for(const demand of ['petMm','pmMm'])for(const cover of [.35,.65,.85]){
 let pred=[],acc={rain:0,demand:0,evap:0,transp:0,runoff:0,baseflow:0},maxResidual=0,maxCumulative=0;
 for(const seg of segments){let s={surface:0,ground:0,layers:seg.initial.map((v,i)=>v*p[i].thicknessMm)},initial=stock(s),a={rain:0,demand:0,evap:0,transp:0,runoff:0,baseflow:0};
 for(const row of seg.rows){const av=[0,0,0];for(let k=0;k<60;k++){s=capillaryStep(s,p,{rainMm:row.rainMm/60,demandMm:row[demand]/60,cover,dtHours:1/60});a.rain+=row.rainMm/60;a.demand+=row[demand]/60;for(const key of ['evap','transp','runoff','baseflow'])a[key]+=s[key];maxResidual=Math.max(maxResidual,Math.abs(s.residual));for(let i=0;i<3;i++)av[i]+=s.layers[i]/p[i].thicknessMm/60;}pred.push(av);}
 const expected=initial+a.rain-a.evap-a.transp-a.runoff-a.baseflow;assert.ok(close(stock(s),expected));maxCumulative=Math.max(maxCumulative,Math.abs(stock(s)-expected));for(const key of Object.keys(acc))acc[key]+=a[key];}
 const rmse=[5,20,50].map((d,i)=>Math.sqrt(mean(pred.map((x,j)=>(x[i]-sample[j]['obs'+d])**2)))),bias=[5,20,50].map((d,i)=>mean(pred.map((x,j)=>x[i]-sample[j]['obs'+d])));
 runs.push({demand,cover,hours:pred.length,steps:pred.length*60,rmse,bias,acc,maxResidual,maxCumulative});
}
const report={scope:'exposed 2022 diagnostic; reference ET0 estimated not measured; UTC daily approximation and solar hourly allocation; cover sensitivity assumptions no fit',sources:meta,example,days:daily.length,hours:sample.length,excluded,segments:segments.map(s=>({start:new Date(s.start).toISOString(),hours:s.rows.length,initial:s.initial})),dailyDemand:{harg:sum(daily.map(x=>x.harg)),pm:sum(daily.map(x=>x.pm)),windMean:mean(daily.map(x=>x.wind1_5))},runs,daily};
await writeFile(OUT+'/report.json',JSON.stringify(report,null,2));console.log('E_F05_ET_DEMAND',JSON.stringify({...report,daily:undefined,sources:undefined}));
