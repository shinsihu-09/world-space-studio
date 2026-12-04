import assert from 'node:assert/strict';
import {createUrban,advanceUrban,metrics,save,load} from './urban.mjs';
const mode=process.argv[2];assert.ok(['scale','multi'].includes(mode));
const n=mode==='scale'?1000:100,minutes=mode==='scale'?60:2880;
const flat=o=>typeof o==='number'?[o]:Object.values(o).flatMap(flat);
let e=createUrban(n,'outage','crossReserve','open','regional','majority','open','community'),start=performance.now();
const opening=save(e);
for(let i=0;i<minutes;i++){
  const previous=e;e=advanceUrban(previous);
  assert.equal(e.life.revision,i+1);
  if((i+1)%60===0||i+1===minutes){
    const m=metrics(e);assert.ok(flat(m.market.residual).every(x=>Math.abs(x)<=1e-9));
    console.log('H10_SCALE',JSON.stringify({mode,n,minute:m.minute,population:m.population,deaths:e.life.counts.deaths,births:e.life.counts.births,estate:m.utility.estate??null,repair:m.utility.repair,exchange:m.exchange.zones,institutions:m.institutions.zones,residual:m.market.residual,elapsedMs:performance.now()-start}));
  }
}
assert.equal(load(opening).life.revision,0);const raw=save(e);
assert.deepEqual(advanceUrban(load(raw)),advanceUrban(e));
await import('node:fs').then(fs=>fs.writeFileSync('h10-'+mode+'-checkpoint.json',raw));
console.log('H10_SCALE_PASS',JSON.stringify({mode,n,minutes,elapsedMs:performance.now()-start,bytes:Buffer.byteLength(raw)}));
