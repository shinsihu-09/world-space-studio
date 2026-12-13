import fs from 'node:fs';import assert from 'node:assert/strict';
const dir='r1-ablation-evidence',rows=fs.readdirSync(dir).filter(x=>/^(group|individual)-[123]\.json$/.test(x)).map(x=>JSON.parse(fs.readFileSync(dir+'/'+x,'utf8')));
assert.equal(rows.length,6);assert.equal(new Set(rows.map(r=>r.sha)).size,1,'FULL_STATE_MISMATCH');assert(rows.every(r=>r.active===1000000));assert.equal(rows.filter(r=>r.individualAudit===true).length,3);
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
const modes=Object.fromEntries(['group','individual'].map(m=>{const rr=rows.filter(r=>r.mode===m);return [m,{trials:rr.map(x=>({trial:x.trial,advanceMs:x.advanceMs,totalMs:x.totalMs,peakRSS:x.peakRSS})),advanceMedian:median(rr.map(r=>r.advanceMs)),totalMedian:median(rr.map(r=>r.totalMs)),rssMedian:median(rr.map(r=>r.peakRSS)),calls:rr[0].transitionCalls,preflights:rr[0].atomicPreflights,individualStateBytes:rr[0].individualStateBytes}]}));
const r={status:'D12_ABLATION_EXACT_6_PASS',scenario:rows[0].scenario,population:rows[0].population,actions:rows[0].logicalActions,sha:rows[0].sha,counts:rows[0].counts,ledger:rows[0].ledger,modes,speedupAdvance:modes.individual.advanceMedian/modes.group.advanceMedian,speedupTotal:modes.individual.totalMedian/modes.group.totalMedian,scope:rows[0].scope};
fs.writeFileSync(dir+'/report.json',JSON.stringify(r));console.log(JSON.stringify(r));
