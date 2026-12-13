// Deterministic bounded uniform cost search. Never mutates a real world.
// The caller provides a closed hypothetical state/action domain and an admissible goal predicate.
export function search({start,goal,edges,key=JSON.stringify,budget=48,depth=4}){
 if(!Number.isSafeInteger(budget)||budget<0||budget>256||!Number.isSafeInteger(depth)||depth<0||depth>12)throw Error('P09_BUDGET');
 const queue=[{state:start,path:[],cost:0,seq:0}],seen=new Map();let expanded=0,generated=0,seq=1,cut=false;
 while(queue.length){
  queue.sort((a,b)=>a.cost-b.cost||a.path.length-b.path.length||a.seq-b.seq);
  const n=queue.shift(),k=key(n.state)+'|'+n.path.length;
  if((seen.get(k)??Infinity)<=n.cost)continue;
  if(goal(n.state))return {status:'planned',path:n.path,cost:n.cost,expanded,generated};
  if(n.path.length>=depth){cut=true;continue}
  if(expanded>=budget)return {status:'budget',path:[],cost:null,expanded,generated};
  seen.set(k,n.cost);expanded++;
  const next=edges(n.state,n.path.length);if(!Array.isArray(next)||next.length>16)throw Error('P09_BRANCH');
  for(const e of next){if(typeof e.action!=='string'||!Number.isFinite(e.cost)||e.cost<=0)throw Error('P09_EDGE');
   queue.push({state:e.state,path:[...n.path,e.action],cost:n.cost+e.cost,seq:seq++});generated++;
  }
 }
 return {status:cut?'horizon':'unreachable',path:[],cost:null,expanded,generated};
}
