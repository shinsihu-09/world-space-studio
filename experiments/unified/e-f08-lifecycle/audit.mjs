import {model} from './model.mjs';
import {model as base} from '../e-f08-bioenergy/model.mjs';
import fs from 'node:fs';
function runAudit(m,base){
 const A=(x,s)=>{if(!x)throw Error(s)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),tests=[],records=[],test=(n,f)=>{f();tests.push(n)},reject=f=>{let e=false;try{f()}catch{e=true}A(e,"expected reject")},run=(mode,h,g,t,x,n)=>{let s=m.init(mode,h,g,t,x);for(let i=0;i<n;i++)s=m.step(s);return s};
 test("initial CNP exactly original",()=>{for(const mode of m.M)for(const h of m.H)for(const g of m.G)for(const t of m.T)for(const x of m.X)A(eq(m.aggregate(m.init(mode,h,g,t,x)),base.init(h,g,t,x).stocks),"initial")});
 test("invalid mode and input",()=>{reject(()=>m.init("x"));reject(()=>m.init("cap","fresh"))});
 test("cap-only bounds storage and no growth/birth",()=>{const s=run("cap","coast","pred",30,"fed",720);A(s.animals.length===1&&s.births===0&&s.flows.growth[0]===0&&m.metrics(s).maxReserveRatio<=.5,"cap")});
 test("satiety retains unconsumed donor food",()=>{const s=run("cap","coast","pred",30,"fed",8);let b=base.init("coast","pred",30,"fed");for(let t=0;t<8;t++)b=base.step(b);A(s.food[0]>b.stocks[0][0]&&s.flows.assim[0]<b.flows.assim[0],"satiety")});
 test("finite reserve fasting death",()=>{const s=run("life","land","herb",20,"fast",720);A(s.animals.length===0&&s.births===0&&s.flows.assim[0]===0,"fast")});
 test("no resurrection after refeed",()=>{const s=run("life","land","herb",30,"refeed",720);A(s.animals.length===0&&s.births===0&&s.flows.assim[0]===0,"refeed")});
 test("growth transfers CNP and construction cost",()=>{const s=run("life","coast","pred",20,"fed",80);A(s.flows.growth[0]>0&&s.flows.growthHeat[0]*10===s.flows.growth[0],"growth")});
 test("no immature birth before 14d",()=>{const s=run("life","coast","pred",30,"fed",111);A(s.births===0,"age")});
 test("mature birth and newborn ledger",()=>{const s=run("life","coast","pred",30,"fed",720);A(s.births>0&&s.flows.birthBody[0]===100000*s.births&&s.flows.birthReserve[0]===10000*s.births&&s.flows.birthHeat[0]===10000*s.births,"birth")});
 test("sealed oxygen bounds total costs",()=>{const s=run("life","coast","pred",20,"oxygen-limited",720);A(s.airIn===0&&s.airOut===0&&s.heat/46*8<=300000&&s.animals.length===0,"O2")});
 test("reject duplicated identity",()=>{const s=run("life","coast","pred",30,"fed",720);A(s.animals.length>1,"test fixture");s.animals[1].id=s.animals[0].id;reject(()=>m.validate(s))});
 test("reject reserve cap tamper",()=>{const s=m.init();s.animals[0].reserve[0]++;s.food[0]--;reject(()=>m.validate(s))});
 test("reject fictitious heat",()=>{const s=run("life","coast","pred",20,"fed",8);s.heat++;reject(()=>m.validate(s))});
 test("reject birth posting tamper",()=>{const s=run("life","coast","pred",30,"fed",720);s.flows.birthReserve[0]++;reject(()=>m.validate(s))});
 test("immutable transition",()=>{const s=m.init(),a=JSON.stringify(s);m.step(s);A(JSON.stringify(s)===a,"immutable")});
 let primary=0,replay=0,baselineSteps=0;
 const old=new Map();for(const h of m.H)for(const g of m.G)for(const t of m.T)for(const x of m.X){let s=base.init(h,g,t,x),peak=0;for(let i=0;i<720;i++){s=base.step(s);baselineSteps++;peak=Math.max(peak,s.stocks[2][0]/base.spec(h,g,t,x).stocks[1][0])}old.set([h,g,t,x].join("|"),{alive:s.alive,peakReserveRatio:peak})}
 for(const mode of m.M)for(const h of m.H)for(const g of m.G)for(const t of m.T)for(const x of m.X){
  let s=m.init(mode,h,g,t,x),mid,series=[m.metrics(s)],peakReserve=.5,peakCount=1;
  for(let i=1;i<=720;i++){s=m.step(s);primary++;if(i===360)mid=JSON.stringify(s);const d=m.metrics(s);peakReserve=Math.max(peakReserve,d.maxReserveRatio);peakCount=Math.max(peakCount,d.count);A(d.maxReserveRatio<=.5,"cap tick");if(i%8===0)series.push(d)}
  let r=JSON.parse(mid);for(let i=361;i<=720;i++){r=m.step(r);replay++}A(eq(r,s),"replay");reject(()=>m.step(s));const final=m.metrics(s);for(const d of series)A(Math.abs(d.storedJ+d.heatJ-d.initialJ)<1e-6&&d.count===1+d.births-d.deaths,"daily");records.push({mode,h,g,t,x,old:old.get([h,g,t,x].join("|")),peakReserve,peakCount,final,series})
 }
 const summary={primary,replay,baselineSteps,cases:records.length,snapshots:records.reduce((a,r)=>a+r.series.length,0),oldMaxReserve:Math.max(...[...old.values()].map(r=>r.peakReserveRatio)),oldSurvived:[...old.values()].filter(r=>r.alive).length,modes:m.M.map(mode=>{const r=records.filter(x=>x.mode===mode);return {mode,survived:r.filter(x=>x.final.count>0).length,birthCases:r.filter(x=>x.final.births>0).length,births:r.reduce((a,x)=>a+x.final.births,0),deaths:r.reduce((a,x)=>a+x.final.deaths,0),peakCount:Math.max(...r.map(x=>x.peakCount)),peakReserve:Math.max(...r.map(x=>x.peakReserve)),byExposure:m.X.map(x=>({x,survived:r.filter(y=>y.x===x&&y.final.count>0).length,births:r.filter(y=>y.x===x).reduce((a,y)=>a+y.final.births,0)}))}})};
 return {version:m.V,scope:"synthetic individual life history; finite preloaded food, no food web",tests,summary,records};
}
const r=runAudit(model,base);fs.writeFileSync(new URL('./report.json',import.meta.url),JSON.stringify(r));console.log(JSON.stringify({version:r.version,tests:r.tests,summary:r.summary}));
