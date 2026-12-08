import {model} from './model.mjs';
import fs from 'node:fs';
function runAudit(m){
 const check=(x,msg)=>{if(!x)throw Error(msg)}, copy=x=>JSON.parse(JSON.stringify(x)), same=(a,b)=>JSON.stringify(a)===JSON.stringify(b), tests=[], records=[];
 let primary=0,replay=0;
 function test(name,fn){fn();tests.push(name)}
 function reject(fn){let failed=false;try{fn()}catch(e){failed=true}check(failed,"expected rejection")}
 test("six patch four functional guild contract",()=>{check(m.nodes.length===6&&m.P.slice(0,2).length+m.G.length===4,"guild");check(m.nodes.every(n=>(n.areaM2===null)!==(n.volumeM3===null)),"units")});
 test("closed no transfers",()=>{const s=m.init("baseline","closed"),n=m.step(s);check(same(s.patches,n.patches)&&same(s.flux,n.flux)&&same(s.moves,n.moves),"closed")});
 test("within no boundary transfer",()=>{const s=m.step(m.init("land-pulse","within"));check(s.flux.slice(6).flat(2).every(x=>x===0),"boundary")});
 test("connected permits two directional material links",()=>{const n=m.step(m.init("land-pulse","connected"));check(n.flux[6][2][0]>0&&n.flux[7][3][0]>0,"link");check(n.moves.slice(6).flat().every(x=>x===0),"animal")});
 test("pre-tick donor no onward credit",()=>{const s=m.init("land-pulse","connected"),n=m.step(s);check(n.flux[7][3][0]===m.quota(s.patches[3].s[3][0],5000),"cascade");check(n.flux[6][3][0]===m.quota(s.patches[1].s[3][0],4000),"donor")});
 test("empty donor zero",()=>{const s=m.step(m.init("empty-land","connected"));check(s.flux[6].flat().every(x=>x===0),"zero")});
 test("sessile guild stocks unchanged",()=>{const s=m.init(),n=m.step(s);check(s.patches.every((p,i)=>same(p.s.slice(0,2),n.patches[i].s.slice(0,2))),"sessile")});
 test("invalid regime and case",()=>{reject(()=>m.init("x","closed"));reject(()=>m.init("baseline","x"))});
 test("negative or fractional stock",()=>{let s=m.init();s.patches[0].s[0][0]=-1;reject(()=>m.validate(s));s=m.init();s.patches[0].c[0]=0.5;reject(()=>m.validate(s))});
 test("tampered positive stock",()=>{const s=m.init();s.patches[0].s[0][0]++;reject(()=>m.validate(s))});
 test("forbidden cross habitat animal ledger",()=>{const s=m.init();s.moves[6][0]=1;reject(()=>m.validate(s))});
 test("forbidden boundary producer flux",()=>{const s=m.init();s.flux[6][0][0]=1;reject(()=>m.validate(s))});
 test("balanced internal sessile transfer rejected",()=>{const s=m.step(m.init());s.flux[0][0][0]++;s.patches[0].s[0][0]--;s.patches[1].s[0][0]++;reject(()=>m.validate(s))});
 test("balanced nonzero tick-zero ledger rejected",()=>{const s=m.init();s.flux[0][3][0]++;s.patches[0].s[3][0]--;s.patches[1].s[3][0]++;reject(()=>m.validate(s))});
 test("unsafe integer rejected",()=>{const s=m.init();s.flux[0][3][0]=Number.MAX_SAFE_INTEGER+1;reject(()=>m.validate(s))});
 test("wrong version and time rejected",()=>{const s=m.init();s.version="old";reject(()=>m.validate(s));s.version=m.V;s.tick=721;reject(()=>m.validate(s))});
 test("step immutable",()=>{const s=m.init(),before=copy(s);m.step(s);check(same(s,before),"mutation")});
 test("independent first tick edge formula",()=>{const s=m.init("baseline","connected"),n=m.step(s);for(const e of m.edges){for(const p of [2,3])for(let k=0;k<3;k++){const r=p===2?Math.floor(e.rate/2):e.rate;const expected=Number(BigInt(s.patches[e.a].s[p][k])*BigInt(r)/1000000n);check(n.flux[e.id][p][k]===expected,"bigint")}}});
 for(const name of m.cases)for(const regime of m.regimes){
  let s=m.init(name,regime),start=copy(s),series=[m.metrics(s)],mid;
  for(let t=1;t<=720;t++){s=m.step(s);primary++;if(t===360)mid=JSON.stringify(s);if(t%8===0)series.push(m.metrics(s))}
  let restored=JSON.parse(mid);m.validate(restored);
  for(let t=361;t<=720;t++){restored=m.step(restored);replay++}
  check(same(s,restored),"replay");reject(()=>m.step(s));
  // Independent BigInt audit over end state and every daily global CNP/animal count.
  for(let k=0;k<3;k++){
   const total=(x)=>x.patches.reduce((a,p)=>a+p.s.reduce((b,v)=>b+BigInt(v[k]),0n)+p.c.reduce((b,n,g)=>b+BigInt(n)*BigInt(m.Q[g][k]),0n),0n);
   check(total(start)===total(s),"bigint global");
  }
  const initial=series[0];for(const d of series){check(same(d.globalCNPkg,initial.globalCNPkg),"daily global");for(const g of ["herbivore","predator"])check(d.patches.reduce((a,p)=>a+p[g],0)===initial.patches.reduce((a,p)=>a+p[g],0),"daily count")}
  records.push({name,regime,series,final:m.metrics(s),replayExact:true});
 }
 return {scope:"synthetic transport-only habitat boundary; not biological acceptance",version:m.V,tests,primary,replay,caseCount:records.length,dailySnapshots:records.reduce((a,r)=>a+r.series.length,0),records};
}
const result=runAudit(model);fs.writeFileSync(new URL('./report.json',import.meta.url),JSON.stringify(result));console.log(JSON.stringify({tests:result.tests,primary:result.primary,replay:result.replay,cases:result.caseCount,snapshots:result.dailySnapshots}));
