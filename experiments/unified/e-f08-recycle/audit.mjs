import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {loadModels,checkPredictions,step,ledger} from '../e-f08-coupled-growth/couple.mjs';
import {advance,recycle,assumptions} from './recycle.mjs';
const root='frozen/f08-growth-evidence',models=loadModels(root+'/models.json'),parity=checkPredictions(models,root+'/predictions.csv');
const b=fs.readFileSync('previous/f08-couple-evidence/report.json');const check=(v,m)=>{if(!v)throw Error(m)};
check(createHash('sha256').update(b).digest('hex')==='8d23844628621be3da2f997eb4dcc0231a7f429448f66f711cff892dce9fd88b','BASELINE_HASH');
const previous=JSON.parse(b),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
check(previous.cases.length===72&&previous.completed===15&&previous.stopped===57,'BASELINE');
const stock=n=>({C:.01,N:n*14.0067/1e6,P:.001});
const f0={temp:20,light:135.168,dt:1,respirationRate:.02,respirationSource:'synthetic-assumption',recycleRate:0};
const max={C:0,N:0,P:0},cases=[],tests=[],modes={'RFU-proxy-in-domain':0,'synthetic-low-N':0,'synthetic-high-N':0};let steps=0,replaySteps=0,switches=0;
const pass=(n,f)=>{f();tests.push(n)},reject=(fn,code)=>{let e;try{fn()}catch(x){e=x}check(e?.message===code,'expected '+code+' got '+e?.message)};
function run(s,f,days){
 const series=[];for(let i=0;i<days;i++){const old=JSON.stringify(s),r=advance(models,s,f);check(JSON.stringify(s)===old,'MUTATION');s=r.state;check(r.flux.oxygen===null&&r.flux.grossPhotosynthesis===null,'UNIDENTIFIED');series.push({day:s.days,biomassC:s.biomass.C,detritusC:s.detritus.C,dissolvedN:s.dissolved.N,mode:r.mode,recycled:r.recycled,...r.diagnostic,...r.flux});}
 return {s,series};
}
for(const p of previous.cases)for(const rate of [0,.05]){
 const initial=ledger.init(p.species,p.biomass,stock(p.n)),f={...f0,light:p.light,recycleRate:rate};
 const a=run(initial,f,90),first=run(initial,f,45),second=run(JSON.parse(JSON.stringify(first.s)),f,45);check(eq(a.s,second.s)&&eq(a.series,[...first.series,...second.series]),'REPLAY');
 check(a.series.length===90,'DURATION');steps+=90;replaySteps+=45;
 let transitions=0,counts={'RFU-proxy-in-domain':0,'synthetic-low-N':0,'synthetic-high-N':0},totalRecycled={C:0,N:0,P:0};
 for(const [i,x] of a.series.entries()){modes[x.mode]++;counts[x.mode]++;if(i&&x.mode!==a.series[i-1].mode){switches++;transitions++}for(const k of Object.keys(max)){max[k]=Math.max(max[k],Math.abs(x.residual[k]));totalRecycled[k]+=x.recycled[k];}}
 if(rate===0){check(Object.values(totalRecycled).every(x=>x===0),'OFF');for(let i=0;i<p.days;i++){const x=a.series[i],y=p.series[i];check(x.mode==='RFU-proxy-in-domain'&&Math.abs(x.biomassC-y.biomassC)<1e-12&&Math.abs(x.netRate-y.netRate)<1e-12,'STRICT_PREFIX')}}
 cases.push({species:p.species,n:p.n,light:p.light,biomass:p.biomass,recycleRate:rate,previousDays:p.days,previousReason:p.reason,counts,transitions,totalRecycled,series:a.series});
}
const s0=ledger.init('Coelastrum',1e-5,stock(28));
pass('frozen parity',()=>check(parity.n===460,'parity'));
pass('strict baseline and prefix',()=>check(previous.completed===15&&cases.length===144,'baseline'));
pass('zero recycle identity',()=>check(eq(recycle(s0,1,0).state,s0),'identity'));
pass('in-domain unchanged',()=>{const a=advance(models,s0,f0),b=step(models,s0,f0);check(a.mode==='RFU-proxy-in-domain'&&eq(a.state,b.state)&&eq(a.flux,b.flux),'old route')});
pass('low and high N separate fallback',()=>{for(const [n,mode] of [[0,'synthetic-low-N'],[60,'synthetic-high-N']]){const r=advance(models,ledger.init('Coelastrum',1e-5,stock(n)),f0);check(r.mode===mode&&r.diagnostic.netRate===null,'no extrapolation')}});
pass('zero N no incorporation',()=>check(advance(models,ledger.init('Coelastrum',1e-5,stock(0)),f0).flux.incorporationC===0,'zero N'));
pass('zero P no incorporation in fallback',()=>check(advance(models,ledger.init('Coelastrum',1e-5,{...stock(0),P:0}),f0).flux.incorporationC===0,'zero P'));
pass('zero biomass',()=>check(advance(models,ledger.init('Coelastrum',0,stock(0)),f0).state.biomass.C===0,'no spontaneous growth'));
pass('mineralization donor fraction',()=>{const s=ledger.init('Coelastrum',1e-5,stock(0));const a=advance(models,s,f0).state;check(a.detritus.C>0,'organic donor');const z=recycle(a,1,.05);for(const k of Object.keys(max))check(Math.abs(z.recycled[k]-a.detritus[k]*(-Math.expm1(-.05)))<1e-15&&Math.abs(z.state.detritus[k]+z.recycled[k]-a.detritus[k])<1e-15,'fraction')});
pass('bad forcing rejected atomically',()=>{const before=JSON.stringify(s0);for(const [f,c] of [[{dt:0},'INPUT'],[{recycleRate:-1},'RECYCLE_INPUT'],[{temp:31},'DOMAIN_temp'],[{light:0},'DOMAIN_light'],[{nitrogen:28},'OVERRIDE'],[{netRate:0},'OVERRIDE'],[{respirationSource:'observed'},'INPUT']])reject(()=>advance(models,s0,{...f0,...f}),c);check(JSON.stringify(s0)===before,'atomic')});
pass('corrupt checkpoint',()=>{const s=JSON.parse(JSON.stringify(s0));s.detritus.N=-1;reject(()=>advance(models,s,f0),'STOCK')});
pass('fallback and recycling actually exercised',()=>check(modes['synthetic-low-N']+modes['synthetic-high-N']>0&&cases.some(c=>c.totalRecycled.C>0),'exercise'));
pass('all conservation',()=>check(Object.values(max).every(x=>x<1e-12),'residual'));
const r={scope:'hybrid research sensitivity; synthetic fallback and mineralization, not empirical continuity',assumptions,parity,strictBaseline:{completed:previous.completed,stopped:previous.stopped},completed:cases.length,steps,replaySteps,max,modes,switches,tests,cases};
fs.mkdirSync('f08-recycle-evidence',{recursive:true});fs.writeFileSync('f08-recycle-evidence/report.json',JSON.stringify(r));console.log(JSON.stringify({...r,cases:cases.length}));
