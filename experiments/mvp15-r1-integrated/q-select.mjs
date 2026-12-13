// Consume same-host evidence only. A candidate that fails either scenario
// stays isolated. This selector has no effect on population classes.
import {advance as prior} from './v3-runtime.generated.mjs'
import {advance as candidate} from './q-runtime.generated.mjs'
import {hostname} from 'node:os'
import {createHash} from 'node:crypto'
export function policy(report){
 if(report?.format!=='W-D12-04'||report.node!==process.version||
    report.host!==createHash('sha256').update(hostname()).digest('hex'))return null
 const permit=new Set()
 for(const p of ['approved','legacy']){
  const pair=report.cases.filter(x=>x.profile===p)
  if(pair.length===2&&['normal','shortage'].every(s=>pair.some(x=>x.scenario===s&&
   ['compute','total','full'].every(k=>x.results.fourth[k].median<x.results.third[k].median))))permit.add(p)
 }
 return permit
}
export function advance(state,end,permit){
 const start=performance.now()
 const profile=state.distribution==='W-D12-02/v1'?'approved':'legacy'
 const enabled=state.population===1000000&&state.time===0&&end===1440&&permit?.has(profile)
 const selectMs=performance.now()-start
 const result=(enabled?candidate:prior)(state,end)
 result.stats.selection={mode:enabled?'fourth':'third',selectMs}
 return result
}
