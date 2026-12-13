// Separate unseen problem generator and exhaustive scalar oracle. Abstract navigation/resource domain,
// not a claim that P03 has arbitrary multi-region geography. Uses the same production search kernel.
import assert from 'node:assert/strict';import {mkdirSync,writeFileSync} from 'node:fs';import {search} from './search.mjs';
const out='p09-evidence';mkdirSync(out,{recursive:true});
function rng(seed){let s=seed;return n=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s%n}}
function fixture(seed,blocked=false,impossible=false){
 const r=rng(seed),names=Array.from({length:6},(_,i)=>'node-'+((seed*13+i*17)%997)),links=[];
 for(let i=0;i<5;i++)links.push({a:names[i],b:names[i+1],cost:1+r(3),allowed:!(blocked&&i===1)});
 links.push({a:names[0],b:names[2],cost:3+r(2),allowed:true},{a:names[2],b:names[5],cost:2+r(3),allowed:!impossible},{a:names[1],b:names[4],cost:1+r(3),allowed:!blocked});
 if(impossible)for(const e of links)if(e.b===names[5]||e.a===names[5])e.allowed=false;
 const source=names[3],target=names[5],wallet=2+r(3),price=1+r(3),stock=1+r(3);
 return {seed,names,links,source,target,wallet,price,stock}
}
function domain(f){const start={at:f.names[0],cash:f.wallet,food:0,stock:f.stock},goal=s=>s.at===f.target&&s.food>=1;
 const edges=s=>{const a=[];for(const e of f.links){if(!e.allowed)continue;const to=e.a===s.at?e.b:e.b===s.at?e.a:null;if(to)a.push({action:'go:'+to,state:{...s,at:to},cost:e.cost})}
  if(s.at===f.source&&s.stock>0&&s.cash>=f.price)a.push({action:'buy',state:{...s,cash:s.cash-f.price,food:s.food+1,stock:s.stock-1},cost:1});
  if(s.at===f.source&&s.cash<f.price)a.push({action:'work',state:{...s,cash:s.cash+1},cost:1});
  return a};return {start,goal,edges}}
function exhaustive(d,depth){let best=null,visited=0;function go(s,path,cost){visited++;if(d.goal(s)){if(!best||cost<best.cost)best={path,cost};return}if(path.length===depth||best&&cost>=best.cost)return;for(const e of d.edges(s))go(e.state,[...path,e.action],cost+e.cost)}go(d.start,[],0);return {best,visited}}
function execute(d,path){let s=d.start,cost=0;for(const a of path){const e=d.edges(s).find(x=>x.action===a);assert(e,'UNAUTHORIZED_PATH');s=e.state;cost+=e.cost}return {success:d.goal(s),cost}}
function greedy(d){let s=d.start,path=[];for(let i=0;i<8&&!d.goal(s);i++){const e=d.edges(s).filter(e=>!path.includes(e.action)).sort((a,b)=>a.cost-b.cost||a.action.localeCompare(b.action))[0];if(!e)break;path.push(e.action);s=e.state}return execute(d,path)}
const rows=[];for(const seed of [101,103,107,109,113,127,131,137,139,149,151,157]){
 for(const type of ['new-layout','detour','impossible']){const f=fixture(seed,type==='detour',type==='impossible'),d=domain(f),oracle=exhaustive(d,8),p=search({...d,budget:256,depth:8});if(oracle.best){assert.equal(p.status,'planned');const x=execute(d,p.path);assert(x.success);assert.equal(x.cost,oracle.best.cost)}else{assert.notEqual(p.status,'planned');assert.deepEqual(p.path,[])}
 const baseline=greedy(d),fallback=search({...d,budget:0,depth:8});assert.equal(fallback.status,'budget');assert.deepEqual(fallback.path,[]);assert.throws(()=>execute(d,['go:foreign']));rows.push({seed,type,oracle:oracle.best?.cost??null,plan:p.status,cost:p.cost,expanded:p.expanded,greedySuccess:baseline.success,greedyCost:baseline.cost,path:p.path})}
}
const result={status:'P09_HELDOUT_PASS',rows,solved:rows.filter(r=>r.plan==='planned').length,impossible:rows.filter(r=>r.type==='impossible').length,greedySolved:rows.filter(r=>r.greedySuccess).length,scope:'abstract heldout graph/resource search, not P03 geography'};writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result))
