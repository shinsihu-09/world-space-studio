// HOCF execution organization: actual phase DAG and bounded single-writer scheduling.
// Employees are logical callable capabilities, not OS threads.
import assert from 'node:assert/strict';
const specs=Object.freeze({
 control:{deps:[],staff:['clock','region'],team:'causal'},
 select:{deps:['control'],staff:['clock','dispatch'],team:'route'},
 commit:{deps:['select'],staff:['dispatch','region','settlement'],team:'authority'},
});
export class Organization{
 constructor(route){this.route=route;this.last=-1;this.done=new Set();this.teams=new Map();this.jobs={control:0,select:0,commit:0};this.staff={};this.moves=0;this.edges=0;this.errors=0;this.maxReady=0}
 begin(t){assert(Number.isSafeInteger(t)&&t>this.last);assert(this.last===-1||this.done.size===3);this.last=t;this.done.clear()}
 run(name,fn){const s=specs[name];assert(s&&!this.done.has(name)&&s.deps.every(k=>this.done.has(k)),'HOCF_DEPENDENCY');this.edges+=s.deps.length;
  const team=name==='select'?'route:'+this.route:s.team;for(const id of s.staff){if(this.teams.has(id)&&this.teams.get(id)!==team)this.moves++;this.teams.set(id,team);this.staff[id]=(this.staff[id]??0)+1}
  this.maxReady=Math.max(this.maxReady,1);
  try{const v=fn();this.done.add(name);this.jobs[name]++;return v}catch(e){this.errors++;throw e}
 }
 report(){assert(this.last===-1||this.done.size===3);return {route:this.route,jobs:{...this.jobs},staff:{...this.staff},reassignments:this.moves,dependencyEdges:this.edges,errors:this.errors,maxReady:this.maxReady,logicalEmployees:4,actualExecutionThreads:1,overlap:['clock','dispatch','region']}}
}
// Only one scheduled record per group ID; bucket keys are absolute integer times.
// No individual-state approximation, no stale heap records.
export class Calendar{
 constructor(){this.buckets=new Map();this.ids=new Map();this.pushes=0;this.removals=0;this.pops=0;this.maxPending=0}
 cancel(id){const old=this.ids.get(id);if(old===undefined)return;const b=this.buckets.get(old);assert(b.delete(id));if(!b.size)this.buckets.delete(old);this.ids.delete(id);this.removals++}
 schedule(id,t){this.cancel(id);let b=this.buckets.get(t);if(!b){b=new Set();this.buckets.set(t,b)}b.add(id);this.ids.set(id,t);this.pushes++;this.maxPending=Math.max(this.maxPending,this.ids.size)}
 take(t){const b=this.buckets.get(t);if(!b)return [];const ids=[...b].sort((a,b)=>a-b);this.buckets.delete(t);for(const id of ids){assert.equal(this.ids.get(id),t);this.ids.delete(id)}this.pops+=ids.length;return ids}
 report(){return {pushes:this.pushes,removals:this.removals,pops:this.pops,pending:this.ids.size,maxPending:this.maxPending}}
}
export function chooseRoute(samples){
 const routes=['scan','heap','calendar'];const med=a=>{const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length/2)]};
 for(const r of routes)assert(Array.isArray(samples[r])&&samples[r].length>=3&&samples[r].every(x=>Number.isFinite(x)&&x>0));
 const costs=Object.fromEntries(routes.map(r=>[r,med(samples[r])]));const selected=routes.sort((a,b)=>costs[a]-costs[b]||a.localeCompare(b))[0];return {selected,costs,rule:'same-host measured median initialization+advance+save'};
}
