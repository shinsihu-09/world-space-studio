import assert from 'node:assert/strict';import {mkdirSync,writeFileSync} from 'node:fs';import * as B from '../w09-recovery/generated/world-p03.mjs';import {create,check,guard} from '../mvp15-cloud-dispatch/session.mjs';import {cases,hash,prepare} from './partition.mjs';
const start=performance.now(),commit=process.env.GITHUB_SHA;
for(const c of cases){const s=await create(c);for(let i=0;i<c.ticks;i++){s.advance(i);guard(start)}const save=await s.save();await check(save,c.ticks,c.n);const raw=JSON.stringify(save),w=await B.restore(save.world),x=prepare(w,hash(save.world),hash(raw),commit);
 s.advance(c.ticks);const nextHash=hash(JSON.stringify(await s.save()));
 const root='intra-input/'+c.id;mkdirSync(root,{recursive:true});writeFileSync(root+'/checkpoint.json',raw);writeFileSync(root+'/manifest.json',JSON.stringify(x.manifest));writeFileSync(root+'/next.json',JSON.stringify({nextHash}));for(const p of x.packets)writeFileSync(root+'/slot-'+p.slot+'.json',JSON.stringify(p));
 console.log(JSON.stringify({case:c.id,revision:c.ticks,population:x.manifest.population,loads:x.manifest.loads,tasks:x.manifest.tasks.length,worldSha:x.manifest.header.worldSha,checkpointBytes:Buffer.byteLength(raw),packetBytes:x.packets.map(p=>Buffer.byteLength(JSON.stringify(p)))}));guard(start)
}
