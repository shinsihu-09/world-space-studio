// Reuse pinned original D12 transition, preserve original group-atomic reservation semantics.
import fs from 'node:fs';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';
const p='experiments/mvp15-a3-hocf/engine.mjs',root='experiments/mvp15-r1-integrated/';
assert.equal(execFileSync('git',['hash-object',p],{encoding:'utf8'}).trim(),'d05f9f68d733d5b958f4ffe2d5981f37d33fe253');
let s=fs.readFileSync(p,'utf8');function once(a,b){assert.equal(s.split(a).length,2,'ABLATION_ANCHOR '+a);s=s.replace(a,()=>b)}
once("import {Organization,Calendar} from './organization.mjs';","import {Organization,Calendar} from '../mvp15-a3-hocf/organization.mjs';");
once("function transition(s,g,t){","function transition(s,g,t,denyReservation=false){");
once("accepted=g.wallet>=price&&r[f]>=amount;","accepted=!denyReservation&&g.wallet>=price&&r[f]>=amount;");
once("accepted=r.cash>=k;","accepted=!denyReservation&&r.cash>=k;");
once("export function advance(previous,target,method='heap',{fail=false}={}){","export function advance(previous,target,method='heap',{fail=false,expanded=false}={}){");
once(" const stats={groupTransitions:0"," const columns=expanded?new IndividualColumns(s):null;\n const stats={groupTransitions:0");
once(" function invalidate(g,t){if(g.last<t){schedule(g,t);stats.invalidatedGroups++}}"," function invalidate(g,t){if(g.last<t){if(columns)columns.override(g,t);schedule(g,t);stats.invalidatedGroups++}}");
once(" function execute(g,t){const old=g.region;transition(s,g,t);"," function execute(g,t){const old=g.region;if(columns)columns.execute(s,g,t);else transition(s,g,t);");
once("s.time=target;s.groups=[...groups.values()].sort((a,b)=>a.lo-b.lo);if(fail)","s.time=target;s.groups=[...groups.values()].sort((a,b)=>a.lo-b.lo);if(columns)columns.audit(s);if(fail)");
once("return {state:s,stats:{...stats,organization:org.report(),calendar:calendar?.report()??null}}","return {state:s,stats:{...stats,transitionCalls:columns?columns.calls:stats.groupTransitions+stats.individualTransitions,atomicPreflights:columns?.preflights??0,individualStateBytes:columns?.bytes??0,individualAudit:columns?true:null,organization:org.report(),calendar:calendar?.report()??null}}");
s+=fs.readFileSync(root+'ablation-columns.txt','utf8');fs.writeFileSync(root+'ablation.generated.mjs',s,{flag:'wx'});console.log('D12_ABLATION_BUILD_PASS');
