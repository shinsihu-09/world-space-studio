// P06 exact subcomputation cohorts; no agent state is averaged or discarded.
// One cache per propose() invocation (including a fresh cache for receipt validation).
let report=null;
const blank=()=>({passes:0,queries:0,hits:0,misses:0,guarded:0,groups:0,maxEntries:0,toShared:0,toDetailed:0,previous:new Map(),current:new Map()});
export function beginReport(){if(report)throw Error('P06_REPORT_BUSY');report=blank()}
export function endReport(){if(!report)throw Error('P06_REPORT_MISSING');const {previous,current,...out}=report;report=null;return out}
export function abortReport(){report=null}
export function createMarketCohorts(){
 const memo=new Map(),seen=new Map(),r=report;
 if(r)r.passes++;
 // All original quote validation runs before this function in the caller.
 return (p,o,compute)=>{
  if(r)r.queries++;
  // Uncertain/risky observations or very poor health always use detailed calculation.
  if(o.risk===null||o.risk===undefined||o.risk>=.4||p.health<.5||memo.size>=2048){
   if(r)r.guarded++;return compute(o);
  }
  // All inputs read by affordableLots (kind validity checked separately).
  const k=JSON.stringify([o.marketQuotes===undefined?'single':'multi',o.cash,o.fee,o.localFoodKgC??0,...(o.marketQuotes===undefined?[o.foodLotPrice]:o.marketQuotes.flatMap(q=>[q.stockKgC,q.price]))]);
  if(memo.has(k)){if(r){r.hits++;if(seen.get(k)===1)r.groups++}seen.set(k,(seen.get(k)??1)+1);return memo.get(k)}
  const result=compute(o);memo.set(k,result);seen.set(k,1);
  if(r){r.misses++;r.maxEntries=Math.max(r.maxEntries,memo.size)}
  return result;
 };
}
