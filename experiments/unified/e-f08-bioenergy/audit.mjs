import {model} from './model.mjs';
import fs from 'node:fs';
function auditContract(m){
 const A=(x,s)=>{if(!x)throw Error(s)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),tests=[],rows=[],records=[],p={habitat:"land",guild:"pred",massMg:100,tempC:20,densityMg:30},test=(n,f)=>{f();tests.push(n)},reject=f=>{let e=false;try{f()}catch{e=true}A(e,"expected reject")},near=(x,y)=>Math.abs(x-y)<1e-9*Math.max(1,Math.abs(y));
 const run=(h,g,t,x,n)=>{let s=m.init(h,g,t,x);for(let i=0;i<n;i++)s=m.step(s);return s};
 test("reference normalization",()=>A(near(m.rate(p).maintenanceUgDay,10000),"ref"));
 test("body mass allometry",()=>A(near(m.rate({...p,massMg:400}).maintenanceUgDay/m.rate(p).maintenanceUgDay,4**.75),"mass"));
 test("temperature normalized Arrhenius",()=>{const x=m.rate(p);A(near(x.tempFactor,1)&&m.rate({...p,tempC:10}).maintenanceUgDay<x.maintenanceUgDay&&m.rate({...p,tempC:30}).maintenanceUgDay>x.maintenanceUgDay,"temp")});
 test("zero density and monotonic feeding",()=>{const r=[0,3,30,120,3000].map(d=>m.rate({...p,densityMg:d}));A(r[0].grossUgDay===0&&r.every((x,i)=>i===0||x.grossUgDay>r[i-1].grossUgDay),"food")});
 test("half saturation and finite break-even",()=>{const r=m.rate(p);A(r.response===.5&&r.breakEvenDensity>0&&near(m.rate({...p,densityMg:r.breakEvenDensity}).ratio,1),"break")});
 test("zero oxygen zero intake, land oxygen not used",()=>{A(m.rate({...p,habitat:"coast",doMgL:0}).grossUgDay===0&&m.rate({...p,doMgL:0}).grossUgDay===m.rate(p).grossUgDay,"oxygen")});
 test("invalid rate inputs",()=>{for(const z of [{massMg:0},{tempC:40},{densityMg:-1},{xref:NaN},{doMgL:-1},{guild:"x"}])reject(()=>m.rate({...p,...z}))});
 test("invalid state options",()=>reject(()=>m.init("fresh","herb",20,"fed")));
 test("fed receives energy, waste accounted",()=>{const s=run("land","pred",20,"fed",1);A(s.flows.assim[0]>0&&s.flows.waste[0]>0&&s.heat>0,"fed")});
 test("fast receives no energy and dies",()=>{const s=run("land","pred",30,"fast",720);A(s.flows.assim[0]===0&&s.alive===0,"fast")});
 test("refeed after death no resurrection",()=>{const s=run("land","herb",30,"refeed",720);A(s.alive===0&&s.flows.assim[0]===0,"refeed")});
 test("refeed survivor consumes after access",()=>{const s=run("land","pred",10,"refeed",57);A(s.alive===1&&s.flows.assim[0]>0,"refeed alive")});
 test("sealed coastal oxygen caps paid maintenance",()=>{const s=run("coast","pred",20,"oxygen-limited",720);A(s.airIn===0&&s.airOut===0&&s.flows.resp[0]*8<=300000&&s.alive===0,"sealed")});
 test("coastal oxygen boundary explicitly posted",()=>{const s=run("coast","pred",20,"fed",2);A(s.airIn>0,"air")});
 test("land sealed label is identical fed control",()=>{const a=run("land","pred",20,"fed",10),b=run("land","pred",20,"oxygen-limited",10);A(eq(a.stocks,b.stocks)&&a.heat===b.heat,"land")});
 test("reject fabricated energy",()=>{const s=run("land","pred",20,"fed",1);s.energy[2]++;reject(()=>m.validate(s))});
 test("reject mass balanced fictitious transfer",()=>{const s=run("land","pred",20,"fed",1);s.stocks[0][0]--;s.stocks[2][0]++;s.energy[0]-=46;s.energy[2]+=46;reject(()=>m.validate(s))});
 test("reject oxygen tamper",()=>{const s=run("coast","pred",20,"fed",1);s.oxygen++;reject(()=>m.validate(s))});
 test("input immutable",()=>{const s=m.init(),b=JSON.stringify(s);m.step(s);A(JSON.stringify(s)===b,"immutable")});
 for(const habitat of m.H)for(const guild of m.G)for(const massMg of [25,100,500])for(const tempC of m.T)for(const xref of [.03,.1,.3])for(const b of [.75,.85])for(const E of [.6,.65,.7])for(const y of [4,8])for(const densityRatio of [0,.1,1,4,100]){
  const densityMg=m.densityK(habitat,guild)*densityRatio,r=m.rate({habitat,guild,massMg,tempC,xref,b,E,y,densityMg});
  const expected=y*r.eff*r.activity*densityRatio/(1+densityRatio);A(near(r.ratio,expected),"independent ratio");A(r.grossUgDay>=0&&r.assimilatedUgDay<=r.grossUgDay&&Number.isFinite(r.ratio),"bounds");
  rows.push({habitat,guild,massMg,tempC,xref,b,E,y,densityRatio,...r});
 }
 let primary=0,replay=0;
 for(const h of m.H)for(const g of m.G)for(const t of m.T)for(const x of m.X){
  let s=m.init(h,g,t,x),mid,series=[m.metrics(s)];
  for(let i=1;i<=720;i++){s=m.step(s);primary++;if(i===360)mid=JSON.stringify(s);if(i%8===0)series.push(m.metrics(s))}
  let r=JSON.parse(mid);for(let i=361;i<=720;i++){r=m.step(r);replay++}A(eq(s,r),"replay");reject(()=>m.step(s));
  const final=m.metrics(s);for(const d of series)A(near(d.storedJ+d.heatJ,d.initialJ)&&near(d.demandJ,d.paidJ+d.unpaidJ),"energy daily");
  records.push({h,g,t,x,final,series});
 }
 const summary={gridRows:rows.length,feasibleRows:rows.filter(r=>r.ratio>=1).length,primary,replay,cases:records.length,snapshots:records.reduce((a,r)=>a+r.series.length,0),survivors:records.filter(r=>r.final.alive).length,byExposure:m.X.map(x=>({x,survive:records.filter(r=>r.x===x&&r.final.alive).length,total:12})),reference:rows.filter(r=>r.massMg===100&&r.tempC===20&&r.xref===.1&&r.b===.75&&r.E===.65&&r.y===8&&r.densityRatio===1).map(r=>({h:r.habitat,g:r.guild,ratio:r.ratio,breakEvenDensity:r.breakEvenDensity,maintenanceUgDay:r.maintenanceUgDay}))};
 return {version:m.V,scope:"isolated synthetic physiology; not an ecosystem simulation or independent thermal validation",tests,summary,rows,records};
}
const r=auditContract(model);fs.writeFileSync(new URL('./report.json',import.meta.url),JSON.stringify(r));console.log(JSON.stringify({version:r.version,tests:r.tests,summary:r.summary}));
