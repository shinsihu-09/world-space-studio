import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const root='experiments/mvp15-r1-integrated/';
const path='experiments/mvp15-a3-hocf/engine.mjs';
assert.equal(execFileSync('git',['hash-object',path],{encoding:'utf8'}).trim(),'d05f9f68d733d5b958f4ffe2d5981f37d33fe253');
let s=fs.readFileSync(path,'utf8');
function once(a,b){assert.equal(s.split(a).length,2,'R1_REGION_ANCHOR '+a);s=s.replace(a,()=>b)}
once("import {Organization,Calendar} from './organization.mjs';","import {Organization,Calendar} from '../mvp15-a3-hocf/organization.mjs';");
once("export function advance(previous,target,method='heap',{fail=false}={}){","export async function advance(previous,target,method='heap',{fail=false,pool=null}={}){");
once(" const s=structuredClone(previous),groups=", " ok(!pool||method==='scan','REGION_ROUTE');\n const s=structuredClone(previous),groups=");
once(" function processControls(t){",` async function regionCommit(due,t){
  const packets=new Map();
  for(const g of due){if(!packets.has(g.region))packets.set(g.region,[]);packets.get(g.region).push(g)}
  const tasks=[...packets].sort((a,b)=>a[0]-b[0]).map(([region,rows])=>({region,rows,regions:s.regions,time:t,keys:Object.keys(s.counts)}));
  const results=await pool.batch(tasks,t);
  // Workers own disjoint source-region stock. They may read only frozen neighbor risk.
  // Coordinator alone updates global counters, membership and the next-event clock.
  for(let i=0;i<results.length;i++){
   const x=results[i],task=tasks[i];ok(x.region===task.region&&x.rows.length===task.rows.length,'REGION_COVERAGE');
   s.regions[x.region]=x.stock;
   for(const key of Object.keys(s.counts))s.counts[key]=safe(s.counts[key],x.delta[key]);
   for(let j=0;j<x.rows.length;j++){
    const g=x.rows[j],old=task.rows[j];
    ok(g.lo===old.lo&&g.hi===old.hi&&g.last===t&&g.next>t,'REGION_ROW');
    groups.set(g.lo,g);
    if(old.region!==g.region){regionIndex[old.region].delete(g.lo);regionIndex[g.region].add(g.lo)}
    stats[low(g)?'groupTransitions':'individualTransitions']++;stats.personActions+=size(g);schedule(g,g.next)
   }
  }
 }
 function processControls(t){`);
once("   if(controls||due.length)stats.eventInstants++;org.run('commit',()=>{for(const g of due)execute(g,t)})",`   if(controls||due.length)stats.eventInstants++;
   if(pool){await org.run('commit',()=>regionCommit(due,t))}else org.run('commit',()=>{for(const g of due)execute(g,t)})`);
once("export function summary(s){",`// Only the original transition function executes inside a worker.
export function executeRegion(task){
 const {region,rows,regions,time,keys}=task;
 ok(nat(region)&&region<REGIONS&&rows.every(g=>g.region===region&&g.next===time),'REGION_TASK');
 const counts=Object.fromEntries(keys.map(k=>[k,0])),s={regions,counts};
 const prior=regions.map(r=>json(r));
 for(let i=0;i<rows.length;i++){if(i)ok(rows[i-1].lo<rows[i].lo,'REGION_ORDER');transition(s,rows[i],time)}
 for(let i=0;i<regions.length;i++)if(i!==region)ok(json(regions[i])===prior[i],'CROSS_REGION_WRITE');
 return {region,rows,stock:regions[region],delta:counts}
}
export function summary(s){`);
once("validateSource(s);assert.deepEqual(ledger(s),s.initial);","validateSource(s);const expected={...s.initial};if(s.boundary!==undefined){ok(s.boundary&&nat(s.boundary.foodIn)&&nat(s.boundary.waterIn),'BOUNDARY');expected.food=safe(expected.food,s.boundary.foodIn);expected.water=safe(expected.water,s.boundary.waterIn)}assert.deepEqual(ledger(s),expected);");
once("const stats={groupTransitions:0","const stats={flux:Array.from({length:REGIONS},()=>emptyFlux()),groupTransitions:0");
once(" function execute(g,t){const old=g.region;transition(s,g,t);"," function execute(g,t){const old=g.region;transitionFlux(s,g,t,stats.flux[old]);");
once("s.regions[x.region]=x.stock;","s.regions[x.region]=x.stock;for(const k of Object.keys(x.flux))stats.flux[x.region][k]=safe(stats.flux[x.region][k],x.flux[k]);");
once("// Only the original transition function executes inside a worker.","function emptyFlux(){return {foodConsumed:0,waterConsumed:0,acceptedWork:0}}\nfunction transitionFlux(s,g,t,flux){const f=s.counts.foodConsumed,w=s.counts.waterConsumed,denied=g.denied;transition(s,g,t);\n flux.foodConsumed=safe(flux.foodConsumed,s.counts.foodConsumed-f);flux.waterConsumed=safe(flux.waterConsumed,s.counts.waterConsumed-w);\n if(g.lastKind==='work'&&g.denied===denied)flux.acceptedWork=safe(flux.acceptedWork,size(g))}\n // Only the original transition function executes inside a worker.");
once("const prior=regions.map(r=>json(r));","const prior=regions.map(r=>json(r)),flux=emptyFlux();");
once("transition(s,rows[i],time)","transitionFlux(s,rows[i],time,flux)");
once("return {region,rows,stock:regions[region],delta:counts}","return {region,rows,stock:regions[region],delta:counts,flux}");
fs.writeFileSync(root+'region-engine.generated.mjs',s,{flag:'wx'});
console.log('R1_REGION_BUILD_PASS');
