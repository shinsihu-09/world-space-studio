// Protocol committed before running. Separate synthetic contextual-free practice task.
// Shared production update and probe-selection primitives; no hidden success probabilities in policy.
import assert from 'node:assert/strict';import {mkdirSync,writeFileSync} from 'node:fs';import {createHash} from 'node:crypto';import {initial,update,scoreBias,pickProbe} from './core.mjs';
const out='p10-evidence';mkdirSync(out,{recursive:true});
const u=(...x)=>parseInt(createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0,8),16)/2**32;
const arms=['a','b','c','d'],seeds=[101,103,107,109,113,127],schedule=[['train',240],['holdout',120],['adapt',240],['postshift',120]];
function trial(seed,mode){
 const base=arms.map((a,i)=>({a,p:[.15,.35,.65,.85][i],key:u(seed,'shuffle',a)})).sort((a,b)=>a.key-b.key),p0=Object.fromEntries(arms.map((a,i)=>[a,base[i].p])),p1=Object.fromEntries(arms.map(a=>[a,1-p0[a]])),est=Object.fromEntries(arms.map(a=>[a,initial()])),cum=Object.fromEntries(arms.map(a=>[a,{n:0,s:0}]));let t=0;const result={};
 for(const [phase,n] of schedule){const probs=['adapt','postshift'].includes(phase)?p1:p0,train=phase==='train'||phase==='adapt',m={n,success:0,expected:0,regret:0,probe:0,loss:0};
  for(let i=0;i<n;i++,t++){
   const opts=arms.map(kind=>({kind,score:mode==='adaptive'?scoreBias(est[kind].p,est[kind].q):mode==='cumulative'?(1+cum[kind].s)/(2+cum[kind].n):kind==='a'?1:0}));
   let a=[...opts].sort((a,b)=>b.score-a.score||a.kind.localeCompare(b.kind))[0].kind;
   if(mode!=='fixed'&&train&&u(seed,'probe',t)<.20){a=arms[Math.floor(u(seed,'probe-arm',t)*arms.length)];m.probe++}
   const y=u(seed,'outcome',t,a)<probs[a],p=mode==='adaptive'?est[a].p:mode==='cumulative'?(1+cum[a].s)/(2+cum[a].n):.5;
   m.success+=Number(y);m.expected+=probs[a];m.regret+=Math.max(...Object.values(probs))-probs[a];m.loss+=(p-Number(y))**2;
   if(train){est[a]=update(est[a],y,y?1:-1,t);cum[a].n++;cum[a].s+=Number(y)}
  }result[phase]=m;
 }return {seed,mode,p0,p1,result}
}
const rows=seeds.flatMap(seed=>['adaptive','cumulative','fixed'].map(mode=>trial(seed,mode)));
const sum=(mode,phase,key)=>rows.filter(x=>x.mode===mode).reduce((a,b)=>a+b.result[phase][key],0);
const compare=Object.fromEntries(['holdout','adapt','postshift'].map(p=>[p,Object.fromEntries(['adaptive','cumulative','fixed'].map(m=>[m,{success:sum(m,p,'success'),n:sum(m,p,'n'),expected:sum(m,p,'expected'),regret:sum(m,p,'regret'),loss:sum(m,p,'loss')}]))]));
assert(compare.postshift.adaptive.expected>compare.postshift.cumulative.expected||compare.holdout.adaptive.expected>compare.holdout.fixed.expected,'P10_HELDOUT_EFFECT');
const result={status:'P10_HELDOUT_PASS',seeds,schedule,rows,compare,scope:'synthetic reward tasks; common deterministic outcome streams; heldout phases frozen; cumulative proxy not full P09'};writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result))
