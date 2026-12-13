import assert from 'node:assert/strict';
import fs from 'node:fs';
import {isDeepStrictEqual} from 'node:util';

const folder=process.argv[2];
const rows=fs.readdirSync(folder).filter(name=>name.endsWith('.json')&&fs.statSync(folder+'/'+name).size>0).map(name=>{
  const [,c,w,p,n]=/^(.+)-w(\d)-p(\d)-n(\d)\.json$/.exec(name);
  return {c,w:Number(w),p:Number(p),n:Number(n),...JSON.parse(fs.readFileSync(folder+'/'+name,'utf8'))};
});
const median=values=>values.toSorted((a,b)=>a-b)[Math.floor(values.length/2)];
const output=[];
for(const c of new Set(rows.map(row=>row.c))){
  for(const n of [1,2,4]){
    const group=rows.filter(row=>row.c===c&&row.w===n);
    if(!group.length)continue;
    if(group.length!==6){output.push({case:c,n,status:'incomplete',rows:group.length});continue;}
    const pairs=[1,2,3].map(p=>[group.find(r=>r.p===p&&r.n===0),group.find(r=>r.p===p&&r.n===n)]);
    const exact=pairs.every(([a,b])=>a.initial===b.initial&&a.final===b.final&&a.next===b.next&&isDeepStrictEqual(a.verify,b.verify));
    assert(pairs.every(([a,b])=>a.node===b.node&&a.cpu===b.cpu&&a.host===b.host&&a.quota===b.quota));
    const [serial,candidate]=[0,1].map(side=>Object.fromEntries(
      ['wall','p95','peak','maxRSS','cold','warm','saveMs','restoreMs'].map(field=>[field,median(pairs.map(pair=>pair[side][field]))])));
    const wins=pairs.filter(([a,b])=>b.wall<a.wall).length;
    const wallGain=1-candidate.wall/serial.wall,p95Growth=candidate.p95/serial.p95-1;
    const sampledGrowth=candidate.peak/serial.peak-1,rssGrowth=candidate.maxRSS/serial.maxRSS-1;
    const [first]=pairs[0];
    const costs=Object.fromEntries(['stageMs','decodeMs','stagingBytes','returnBytes','coordinatorMs'].map(
      field=>[field,median(pairs.map(([,b])=>b.stats[field]))]));
    const workers=Object.fromEntries(['active','queue','ipc','copy','verify','wall'].map(
      field=>[field,median(pairs.map(([,b])=>b.stats.pool[field]))]));
    output.push({case:c,n,costs,workers,host:first.host,node:first.node,cpu:first.cpu,quota:first.quota,
      exact,wins,wallGain,p95Growth,sampledGrowth,rssGrowth,serialMedian:serial.wall,candidateMedian:candidate.wall,
      startup:median(pairs.map(([,b])=>b.stats.pool.startup)),extraBytes:Math.max(0,candidate.maxRSS-serial.maxRSS),
      serial,candidate,accepted:exact&&wins>=2&&wallGain>=.05&&p95Growth<=.1&&sampledGrowth<=.1&&rssGrowth<=.1,
      pairedWall:pairs.map(([a,b])=>[a.wall,b.wall])});
  }
}
console.log(JSON.stringify(output,null,2));
