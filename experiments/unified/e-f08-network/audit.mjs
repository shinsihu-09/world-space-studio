import {model as m} from './model.mjs';
import {model as fresh} from '../e-f08-freshweb/model.mjs';
import fs from 'node:fs';
function auditNetwork(m,fresh,quick=false){
 const A=(x,s)=>{if(!x)throw Error(s)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),tests=[],records=[],test=(n,f)=>{f();tests.push(n)},reject=f=>{let e=false;try{f()}catch{e=true}A(e,"expected reject")},run=(c,r,b,n)=>{let s=m.init(c,r,b);for(let t=0;t<n;t++)s=m.step(s);return s};
 test("six patch initialization exact prior pairs",()=>{for(const c of m.C)for(const r of m.R)for(const b of [false,true]){const s=m.init(c,r,b);for(let i=0;i<3;i++)A(eq(m.pairState(s,m.H[i]),fresh.init(m.H[i],m.scenarios(c)[i],r)),"initial")}});
 test("actual topology and rates",()=>A(eq(m.edges.filter(e=>e.boundary).map(e=>[e.a,e.b,e.rate]),[[1,2,4000],[3,4,5000]]),"topology"));
 test("invalid regime and boundary flag",()=>{reject(()=>m.init("baseline","closed",true));reject(()=>m.init("baseline","mobile",1))});
 test("frozen simultaneous cross donor quotas",()=>{const s=m.init(),p=m.reactions(s),n=m.step(s);for(const e of m.edges.filter(e=>e.boundary))for(const k of [2,3])for(let j=0;j<3;j++)A(n.flux[e.id].stock[k][j]===Number(BigInt(p[e.a].s[k][j])*BigInt(k===2?Math.floor(e.rate/2):e.rate)/1000000n),"cross quota");A(n.flux[6].stock[3][0]>0&&n.flux[7].stock[3][0]>0,"positive")});
 test("all donor budgets and no same-step forwarding",()=>{const s=m.init("baseline","refuge",true),p=m.reactions(s),n=m.step(s);for(let i=0;i<6;i++)for(const k of [2,3])for(let j=0;j<3;j++){const out=m.edges.filter(e=>e.a===i).reduce((a,e)=>a+n.flux[e.id].stock[k][j],0),inc=m.edges.filter(e=>e.b===i).reduce((a,e)=>a+n.flux[e.id].stock[k][j],0);A(out<=p[i].s[k][j]&&n.patches[i].s[k][j]===p[i].s[k][j]-out+inc,"donor/net")}});
 test("boundary disabled exact zero",()=>{const s=run("baseline","mobile",false,8);A(m.edges.filter(e=>e.boundary).every(e=>s.flux[e.id].stock.flat().every(x=>!x)),"closed")});
 test("crossing restricted to detritus/inorganic",()=>{const s=run("baseline","refuge",true,8);for(const e of m.edges.filter(e=>e.boundary)){const f=s.flux[e.id];A(f.stock.every((v,k)=>k===2||k===3||v.every(x=>!x))&&f.count.every(x=>!x)&&!f.oxygen&&!f.waterL&&!f.credit,"cross forbidden")}});
 test("fresh reciprocal water and oxygen unchanged contract",()=>{const s=m.init(),p=m.reactions(s),n=m.step(s);for(const e of m.edges.filter(e=>!e.boundary&&e.a>=2&&e.a<4)){const f=n.flux[e.id],v=fresh.mods(s.regime)[e.a%2].geometry("fresh")*1000;A(f.waterL===360&&f.oxygen===Number(BigInt(p[e.a].oxygen)*360n/BigInt(v)),"fresh quota")}});
 test("no-food has no production",()=>A(run("no-food","refuge",true,16).patches.every(p=>!p.s[0][0]&&!p.s[8][0]&&!p.flows.fixation[0]),"nofood"));
 test("no predator no resurrection",()=>A(run("no-predator","refuge",true,16).patches.every(p=>!p.animals[1].length&&!p.events.predated),"no pred"));
 test("dark no fixation",()=>A(run("dark","mobile",true,16).patches.every(p=>!p.flows.fixation[0]),"dark"));
 test("sealed aquatic gas boundary",()=>A(run("contrast","mobile",true,16).patches.slice(2).every(p=>!p.oxygenLedger.airIn&&!p.oxygenLedger.airOut),"sealed"));
 test("reject edge stock and offset corruption",()=>{let s=run("baseline","mobile",true,1);s.flux[6].stock[3][0]++;reject(()=>m.validate(s));s=run("baseline","mobile",true,1);s.patches[2].migration.stock[3][0]++;reject(()=>m.validate(s))});
 test("reject forbidden cross water and live transfer",()=>{let s=run("baseline","mobile",true,1);s.flux[6].waterL++;reject(()=>m.validate(s));s=run("baseline","mobile",true,1);s.flux[7].stock[6][0]++;reject(()=>m.validate(s))});
 test("reject duplicate identity within habitat",()=>{const s=m.init();s.patches[1].animals[0][0].id=s.patches[0].animals[0][0].id;reject(()=>m.validate(s))});
 test("reject clock corruption",()=>{const s=run("baseline","mobile",true,1);s.patches[4].tick=0;reject(()=>m.validate(s))});
 test("reject oxygen and energy tampering",()=>{let s=run("baseline","mobile",true,1);s.patches[3].oxygen++;reject(()=>m.validate(s));s=run("baseline","mobile",true,1);s.patches[0].heat++;reject(()=>m.validate(s))});
 test("immutable input",()=>{const s=m.init("baseline","refuge",true),b=JSON.stringify(s);m.step(s);A(eq(s,JSON.parse(b)),"immutable")});
 let primary=0,replay=0,regression=0;
 for(const r of m.R)for(const c of quick?["no-food"]:m.C)for(const connected of [false,true]){
  let s=m.init(c,r,connected),mid,series=[m.metrics(s)],initial=series[0],prior=connected?null:m.H.map((h,i)=>fresh.init(h,m.scenarios(c)[i],r)),peak=[initial.herb,initial.pred],maxDO=0;
  for(let t=1;t<=720;t++){
   s=m.step(s);primary++;if(prior)for(let i=0;i<3;i++){prior[i]=fresh.step(prior[i]);regression++;A(eq(m.pairState(s,m.H[i]),prior[i]),"036 regression "+c+" "+r+" "+m.H[i]+" "+t)}if(t===360)mid=JSON.stringify(s);
   const counts=[0,1].map(g=>s.patches.reduce((a,p)=>a+p.animals[g].length,0));for(let g=0;g<2;g++)peak[g]=Math.max(peak[g],counts[g]);maxDO=Math.max(maxDO,...s.patches.slice(2).map((p,i)=>p.oxygen/(3000000*fresh.mods(r)[i%2].geometry(m.H[1+Math.floor(i/2)]))));
   if(t%8===0){const d=m.metrics(s);series.push(d);A(eq(d.totalCNP,initial.totalCNP)&&Math.abs(d.energyJ+d.heatJ-initial.energyJ-d.photoJ)<1e-4,"daily")}
  }
  let z=JSON.parse(mid);for(let t=361;t<=720;t++){z=m.step(z);replay++}A(eq(z,s),"restart");reject(()=>m.step(s));
  records.push({r,c,connected,peak,maxDO,final:m.metrics(s),series})
 }
 const summary={cases:records.length,primary,replay,regression,snapshots:records.reduce((a,r)=>a+r.series.length,0),modes:m.R.flatMap(r=>[false,true].map(connected=>{const q=records.filter(x=>x.r===r&&x.connected===connected);return {r,connected,herbSurvive:q.filter(x=>x.final.herb>0).length,predSurvive:q.filter(x=>x.final.pred>0).length,bothSurvive:q.filter(x=>x.final.herb>0&&x.final.pred>0).length,births:[0,1].map(g=>q.reduce((a,x)=>a+x.final.births[g],0)),moves:[0,1].map(g=>q.reduce((a,x)=>a+x.final.moves[g],0)),crossCNP:[0,1,2].map(k=>q.reduce((a,x)=>a+x.final.boundaryCNP[k],0)),maxDO:Math.max(...q.map(x=>x.maxDO))}}))};
 return {version:m.V,scope:"six-patch connected synthetic ecology; material export proxy, no cross-habitat hydrology",tests,summary,records}
}
const r=auditNetwork(m,fresh);fs.writeFileSync(new URL('./report.json',import.meta.url),JSON.stringify(r));console.log(JSON.stringify({version:r.version,tests:r.tests,summary:r.summary,selected:r.records.filter(x=>x.c==="baseline"||x.c==="nutrient-gradient").map(({r,c,connected,final,maxDO})=>({r,c,connected,maxDO,herb:final.herb,pred:final.pred,boundaryCNP:final.boundaryCNP,patches:final.patches.map(p=>({id:p.id,herb:p.herb,pred:p.pred,producerC:p.producerC,totalCNP:p.totalCNP,DO:p.oxygenMgL}))}))}));
