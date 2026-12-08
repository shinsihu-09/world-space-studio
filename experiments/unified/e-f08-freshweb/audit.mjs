import {model as m} from './model.mjs';
import {model as old} from '../e-f08-patchweb/model.mjs';
import {model as boundary} from '../e-f08-boundary/model.mjs';
import fs from 'node:fs';
function audit(m,old,boundary,quick=false){
 const A=(x,s)=>{if(!x)throw Error(s)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),tests=[],records=[],test=(n,f)=>{f();tests.push(n)},reject=f=>{let e=false;try{f()}catch{e=true}A(e,"expected reject")},run=(h,c,r,n)=>{let s=m.init(h,c,r);for(let t=0;t<n;t++)s=m.step(s);return s},normalize=s=>{const t=JSON.parse(JSON.stringify(s));t.version="F08-patchweb-035";for(const p of t.patches){p.version="F08-patchweb-035-local";delete p.migration.oxygen}for(const f of t.flux){delete f.oxygen;delete f.waterL}return t};
 test("initial land/coast exact 035 regression",()=>{for(const h of old.H)for(const c of old.C)for(const r of old.R)A(eq(normalize(m.init(h,c,r)),old.init(h,c,r)),"initial old")});
 test("fresh initial CNP and counts identical aquatic control",()=>{for(const c of m.C)for(const r of m.R){const f=m.init("fresh",c,r),o=old.init("coast",c,r);A(eq(m.total(f),old.total(o))&&eq(m.metrics(f).births,[0,0])&&m.metrics(f).herb===old.metrics(o).herb&&m.metrics(f).pred===old.metrics(o).pred,"fresh initial")}}); 
 test("fresh geometry and topology",()=>{const s=m.init("fresh"),d=m.metrics(s);A(eq(d.patches.map(p=>p.id),["F0","F1"])&&eq(d.patches.map(p=>p.geometry),[40,60])&&eq(m.edges("fresh").map(e=>e.rate),[9000,7000]),"geometry")});
 test("fresh initial oxygen controls",()=>{for(const [c,do0] of [["baseline",8],["stress",.5],["contrast",.01]])A(m.metrics(m.init("fresh",c)).patches.every(p=>p.oxygenMgL===do0),"DO0")});
 test("fixed-volume reciprocal donor quotas",()=>{const s=m.init("fresh","baseline","exchange"),p=m.reactions(s),t=m.step(s);for(const e of m.edges("fresh")){const f=t.flux[e.a],v=m.metrics(s).patches[e.a].geometry*1000;A(f.waterL===360&&f.oxygen===Number(BigInt(p[e.a].oxygen)*360n/BigInt(v)),"oxygen quota");for(const k of [2,3])for(let j=0;j<3;j++)A(f.stock[k][j]===Number(BigInt(p[e.a].s[k][j])*360n/BigInt(v*(k===2?2:1))),"CNP quota");A(t.patches[e.a].oxygen===p[e.a].oxygen-f.oxygen+t.flux[e.b].oxygen,"O2 net")}});
 test("closed freshwater no exchange",()=>{const s=run("fresh","baseline","closed",8);A(s.flux.every(f=>!f.oxygen&&!f.waterL&&f.stock.flat().every(x=>!x)),"closed")});
 test("sealed oxygen boundary no gas flux",()=>{const s=run("fresh","contrast","refuge",16);A(s.patches.every(p=>!p.oxygenLedger.airIn&&!p.oxygenLedger.airOut&&p.oxygen>=0),"sealed")});
 test("fresh oxygen target and gas posting",()=>{const s=m.init("fresh","no-food","closed"),p=m.step(s),d=m.metrics(p);A(d.doTargetMgL===9.1&&p.patches.every(z=>z.oxygenLedger.airIn>0),"gas")});
 test("no-food no new biomass",()=>{const s=run("fresh","no-food","refuge",16);A(s.patches.every(p=>!p.s[0][0]&&!p.s[8][0]&&!p.flows.fixation[0]),"nofood")});
 test("no predator creation",()=>{const s=run("fresh","no-predator","refuge",16);A(s.patches.every(p=>!p.animals[1].length&&!p.events.predated),"absent")});
 test("dark zero fixation",()=>A(run("fresh","dark","mobile",16).patches.every(p=>!p.flows.fixation[0]),"dark"));
 test("oxygen flux corruption rejected",()=>{const s=run("fresh","baseline","exchange",1);s.flux[0].oxygen++;reject(()=>m.validate(s))});
 test("water flux corruption rejected",()=>{const s=run("fresh","baseline","exchange",1);s.flux[0].waterL++;reject(()=>m.validate(s))});
 test("oxygen offset corruption rejected",()=>{const s=run("fresh","baseline","mobile",1);s.patches[0].migration.oxygen++;reject(()=>m.validate(s))});
 test("oxygen stock corruption rejected",()=>{const s=run("fresh","baseline","mobile",1);s.patches[0].oxygen++;reject(()=>m.validate(s))});
 test("nonfresh oxygen exchange forbidden",()=>{const s=run("coast","baseline","exchange",1);s.flux[0].oxygen++;reject(()=>m.validate(s))});
 test("CNP transfer corruption rejected",()=>{const s=run("fresh","baseline","exchange",1);s.flux[0].stock[3][0]++;reject(()=>m.validate(s))});
 test("immutable transition",()=>{const s=m.init("fresh","pair","refuge"),b=JSON.stringify(s);m.step(s);A(JSON.stringify(s)===b,"immutable")});
 let primary=0,replay=0,regression=0;
 for(const h of old.H)for(const r of old.R){let s=m.init(h,quick?"pair":"baseline",r),o=old.init(h,quick?"pair":"baseline",r);for(let t=1;t<=720;t++){s=m.step(s);o=old.step(o);regression++;A(eq(normalize(s),o),"regression "+h+" "+r+" "+t)}}
 for(const r of m.R)for(const c of quick?["pair"]:m.C){
  let s=m.init("fresh",c,r),mid,series=[m.metrics(s)],initial=series[0],ext=[null,null],peak=[initial.herb,initial.pred],maxDO=Math.max(...initial.patches.map(p=>p.oxygenMgL)),minDO=Math.min(...initial.patches.map(p=>p.oxygenMgL));
  for(let t=1;t<=720;t++){s=m.step(s);primary++;if(t===360)mid=JSON.stringify(s);const counts=[0,1].map(g=>s.patches.reduce((a,p)=>a+p.animals[g].length,0));for(let g=0;g<2;g++){if([initial.herb,initial.pred][g]&&!counts[g]&&ext[g]===null)ext[g]=t/8;peak[g]=Math.max(peak[g],counts[g])}const DO=s.patches.map((p,i)=>p.oxygen/(3000000*m.mods(r)[i].geometry("fresh")));maxDO=Math.max(maxDO,...DO);minDO=Math.min(minDO,...DO);if(t%8===0){const d=m.metrics(s);series.push(d);A(eq(d.totalCNP,initial.totalCNP)&&Math.abs(d.energyJ+d.heatJ-initial.energyJ-d.photoJ)<1e-4,"daily")}}
  let z=JSON.parse(mid);for(let t=361;t<=720;t++){z=m.step(z);replay++}A(eq(z,s),"restart");reject(()=>m.step(s));records.push({regime:r,c,initial:[initial.herb,initial.pred],ext,peak,maxDO,minDO,final:m.metrics(s),series})
 }
 const summary={cases:records.length,primary,replay,regression,snapshots:records.reduce((a,r)=>a+r.series.length,0),modes:m.R.map(regime=>{const r=records.filter(x=>x.regime===regime);return {regime,herbSurvive:r.filter(x=>x.final.herb>0).length,predSurvive:r.filter(x=>x.initial[1]&&x.final.pred>0).length,bothSurvive:r.filter(x=>x.final.herb>0&&x.final.pred>0).length,moves:[0,1].map(g=>r.reduce((a,x)=>a+x.final.moves[g],0)),births:[0,1].map(g=>r.reduce((a,x)=>a+x.final.births[g],0)),waterM3:r.reduce((a,x)=>a+x.final.waterExchangeM3,0),oxygenMg:r.reduce((a,x)=>a+x.final.oxygenExchangeMg,0),maxDO:Math.max(...r.map(x=>x.maxDO)),minDO:Math.min(...r.map(x=>x.minDO))}})};
 return {version:m.V,scope:"freshwater two-patch synthetic reaction/mixing, fixed geometry; land/coast regression",tests,summary,records}
}
const r=audit(m,old,boundary);fs.writeFileSync(new URL('./report.json',import.meta.url),JSON.stringify(r));console.log(JSON.stringify({version:r.version,tests:r.tests,summary:r.summary,selected:r.records.filter(x=>['baseline','contrast','stress'].includes(x.c)).map(({regime,c,ext,peak,maxDO,minDO,final})=>({regime,c,ext,peak,maxDO,minDO,herb:final.herb,pred:final.pred,births:final.births,waterM3:final.waterExchangeM3,oxygenMg:final.oxygenExchangeMg}))}));
