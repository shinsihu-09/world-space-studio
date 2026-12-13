import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';

process.chdir(import.meta.dirname);
fs.mkdirSync('out-resident', {recursive: true});
for (const line of fs.readFileSync('pins', 'utf8').trim().split('\n')) {
  const [hash, name] = line.split(/ +/);
  let source = fs.readFileSync('../mvp15-p02-soa/out-p03/'+name, 'utf8');
  assert.equal(createHash('sha256').update(source).digest('hex'), hash, name);
  function replace(from, to) {
    assert.equal(source.split(from).length, 2, from);
    source = source.replace(from, () => to);
  }
  if (name === 'policy-c02.mjs') {
    replace('cohortStats=null){', 'cohortStats=null, ranked=null){');
    replace('else options=rankH07(p,o,s.h07.mode);',
      "else if(ranked){options=ranked.get(p.id);check(options?.length,'RESIDENT_MISSING');}else options=rankH07(p,o,s.h07.mode);");
    replace("  const p=people.get(q.agentId);", `  // Recompute independently using the original validated input and compare every alternative.
  if (observation.resident) check(Array.isArray(r.alternatives)&&r.alternatives.length===q.alternatives.length&&
    q.alternatives.every((a,i)=>Object.keys(a).length===Object.keys(r.alternatives[i]).length&&
      Object.entries(a).every(([key,v])=>Object.is(v,r.alternatives[i][key]))), 'RESIDENT_ALTERNATIVES');
  const p=people.get(q.agentId);`);
  }
  if (name === 'life-c02.mjs') {
    replace('return advance(previous,market,false);','throw Error("PRIVATE_RESIDENT_STEP");');
    replace('advanceOwnedLife(draft,market=null){return advance(draft,market,true);}',
      'advanceOwnedLife(draft,market,dispatch){return advance(draft,market,true,dispatch);}');
    replace('function advance(previous,market,owned){','async function advance(previous,market,owned,dispatch){');
    replace(' const intents=propose(s,observation),event=[];',
      ' const ranked=dispatch?await dispatch(s,observation):null;\n observation.resident=ranked!==null;\n const intents=propose(s,observation,null,ranked),event=[];');
  }
  if (name === 'world-p02.mjs') {
    replace('return step(w,false);','throw Error("PRIVATE_RESIDENT_STEP");');
    replace('function step(w,owned){','async function step(w,owned,dispatch){');
    replace('L.advanceOwnedLife(life,market)','await L.advanceOwnedLife(life,market,dispatch)');
    replace('draft=step(draft,true);','draft=advance();');
  }
  if (name === 'kernel.mjs') {
    replace('function run(count=1,failAfter=0){','async function run(count=1,failAfter=0,dispatch,guard=()=>{}){');
    replace('    step(d,true);','    guard();await step(d,true,dispatch);guard();');
    replace('   w=d;dirty=changes;','   guard();w=d;dirty=changes;');
  }
  fs.writeFileSync('out-resident/'+name, source);
}
