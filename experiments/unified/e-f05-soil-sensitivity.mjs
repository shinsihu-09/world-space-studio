import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {capillaryStep} from './e-f05-capillary.js';
import {groundStep} from './e-f05-ground-return.js';
const OUT='e-f05-soil-sensitivity-evidence';await mkdir(OUT,{recursive:true});
const read=async name=>JSON.parse(await readFile(name,'utf8')),sum=a=>a.reduce((s,x)=>s+x,0),mean=a=>sum(a)/a.length,close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b)),stock=s=>s.surface+s.ground+sum(s.layers);
const prior=await read('e-f05-capillary-diagnostic/report.json'),audit=await read('soil-input/soil-audit.json'),old=prior.mappedProfile.profile;
assert.equal(audit.mapunit,'114098');assert.equal(audit.components.length,4);assert.ok(audit.components.every(c=>c.valid));assert.equal(sum(audit.components.map(c=>+c.percent)),98);
const profiles=audit.components.map(c=>({id:c.id,name:c.name,percent:c.percent,p:c.layers.map((v,i)=>({thicknessMm:old[i].thicknessMm,root:old[i].root,wp:v.wp,fc:v.fc,sat:v.sat,ksatMmH:v.ksatMmH}))}));
for(let i=0;i<3;i++)for(const k of Object.keys(old[i]).filter(k=>['thicknessMm','root','wp','fc','sat','ksatMmH'].includes(k)))assert.ok(close(profiles[0].p[i][k],old[i][k]));
const lines=(await readFile('e-f05-capillary-diagnostic/hourly.csv','utf8')).trim().split(/\r?\n/),head=lines.shift().split(',');
const rows=lines.map(l=>Object.fromEntries(l.split(',').map((v,i)=>[head[i],i?Number(v):v])));assert.equal(rows.length,1392);
let offset=0;const screen=prior.applicability.filter(s=>s.compatible).map(seg=>{const r=rows.slice(offset,offset+seg.hours);offset+=seg.hours;assert.equal(Date.parse(r[0].endUtc),Date.parse(seg.start)+3600000);assert.equal(Date.parse(r.at(-1).endUtc),Date.parse(seg.end));return {...seg,rows:r,compatibility:profiles.map(c=>({name:c.name,ok:seg.initial.every((v,i)=>v>=0&&v<=c.p[i].sat)}))};});
assert.equal(offset,rows.length);
const segments=screen.filter(s=>s.compatibility.every(c=>c.ok)),sample=segments.flatMap(s=>s.rows);assert.ok(sample.length>0);
const totals=()=>({rain:0,evap:0,transp:0,runoff:0,baseflow:0,groundDown:0,groundUp:0,demand:0});
function add(a,s,r,d){a.rain+=r;a.demand+=d;for(const key of ['evap','transp','runoff','baseflow'])a[key]+=s[key];a.groundDown+=Math.max(0,s.vertical.at(-1));a.groundUp+=Math.max(0,-s.vertical.at(-1));}
function balance(s,initial,a,initialGround){const expected=initial+a.rain-a.evap-a.transp-a.runoff-a.baseflow;assert.ok(close(stock(s),expected));assert.ok(close(s.ground,initialGround+a.groundDown-a.groundUp-a.baseflow));return stock(s)-expected;}
const metric=(a,b)=>{const am=mean(a),ss=sum(a.map((x,j)=>(x-b[j])**2)),den=sum(a.map(x=>(x-am)**2));return {rmse:Math.sqrt(ss/a.length),bias:mean(b)-am,nse:den>0?1-ss/den:null};};
const observation=[];
for(const {name,p} of profiles){let pred=[],acc=totals(),maxResidual=0,maxCumulative=0;
 for(const seg of segments){let s={surface:0,ground:0,layers:seg.initial.map((v,i)=>v*p[i].thicknessMm)},initial=stock(s),a=totals();
 for(const row of seg.rows){const av=[0,0,0];for(let k=0;k<60;k++){const r=row.rainMm/60,d=row.petMm/60;s=capillaryStep(s,p,{rainMm:r,demandMm:d,cover:.65,dtHours:1/60});add(a,s,r,d);maxResidual=Math.max(maxResidual,Math.abs(s.residual));for(let i=0;i<3;i++)av[i]+=s.layers[i]/p[i].thicknessMm/60;}pred.push(av);}
 maxCumulative=Math.max(maxCumulative,Math.abs(balance(s,initial,a,0)));for(const key of Object.keys(acc))acc[key]+=a[key];
 }
 assert.equal(pred.length,sample.length);
 if(name==='Enon')assert.ok(pred.every((x,j)=>x.every((v,i)=>Math.abs(v-sample[j]['retention'+[5,20,50][i]])<1e-12)),'Enon replay');
 const stats=[5,20,50].map((depth,i)=>{const a=sample.map(r=>r['obs'+depth]),pers=segments.flatMap(s=>s.rows.map(()=>s.initial[i])),m=metric(a,pred.map(x=>x[i])),baseline=metric(a,pers),above=a.filter(v=>v>p[i].sat+1e-12).length;return {depth,model:m,persistence:baseline,aboveMappedSat:above,scientificScreen:m.rmse<baseline.rmse&&m.nse!==null&&m.nse>0};});
 observation.push({name,hours:pred.length,steps:pred.length*60,stats,acc,maxResidual,maxCumulative});
}
const synthetic=[],trace=['soil,initialGroundMm,allowReturn,hour,surfaceMm,groundMm,layer5Vwc,layer20Vwc,layer50Vwc,cumulativeUpMm,cumulativeDownMm,cumulativeBaseflowMm,cumulativeResidualMm'];
for(const {name,p} of profiles)for(const initialGround of [0,50])for(const allowReturn of [false,true]){
 let s={surface:0,ground:initialGround,layers:p.map(v=>(v.wp+v.fc)/2*v.thicknessMm)},initial=stock(s),a=totals(),maxResidual=0,maxCumulative=0,firstUp=null,upBeforeRain=0;
 const record=h=>{const res=balance(s,initial,a,initialGround);maxCumulative=Math.max(maxCumulative,Math.abs(res));trace.push([name,initialGround,allowReturn,h,s.surface,s.ground,...s.layers.map((v,i)=>v/p[i].thicknessMm),a.groundUp,a.groundDown,a.baseflow,res].join(','));};
 record(0);
 for(let h=0;h<72;h++){for(let k=0;k<60;k++){const r=h===48?20/60:0,d=.1/60;s=groundStep(s,p,{rainMm:r,demandMm:d,cover:.65,dtHours:1/60},{depthMm:500,allowReturn});add(a,s,r,d);maxResidual=Math.max(maxResidual,Math.abs(s.residual));if(firstUp===null&&s.vertical.at(-1)<0)firstUp=h+k/60;}if(h===47)upBeforeRain=a.groundUp;record(h+1);}
 assert.ok(close(a.rain,20)&&close(a.demand,7.2));if(!allowReturn)assert.equal(a.groundUp,0);if(initialGround===0)assert.equal(upBeforeRain,0);if(initialGround===50&&allowReturn)assert.ok(upBeforeRain>0&&firstUp!==null);
 synthetic.push({name,initialGround,allowReturn,initialStock:initial,finalStock:stock(s),finalGround:s.ground,finalVwc:s.layers.map((v,i)=>v/p[i].thicknessMm),steps:4320,firstUp,upBeforeRain,acc:a,maxResidual,maxCumulative});
}
const report={scope:'mapped component sensitivity on exposed 2022 only; separate synthetic groundwater test not observed; no fitting, no soil selection, no 2023 access',source:audit.source,coveragePercent:98,unrepresentedPercent:2,profiles,screen:screen.map(({rows,...s})=>s),commonHours:sample.length,observation,synthetic};
await writeFile(OUT+'/report.json',JSON.stringify(report,null,2));await writeFile(OUT+'/synthetic-hourly.csv',trace.join('\n')+'\n');
console.log('E_F05_SOIL_SENSITIVITY',JSON.stringify({...report,profiles:undefined,screen:undefined}));
