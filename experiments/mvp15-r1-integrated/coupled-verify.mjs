import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';
import {create} from '../mvp15-cloud-dispatch/session.mjs';import {sourceBundle} from '../mvp15-a2-native-input/profiles.mjs';
import * as C from './coupled-world.mjs';import * as D from '../mvp15-a3-hocf/engine.mjs';import {RegionPool} from './region-pool.mjs';import {Pages} from './generation-pages.mjs';
const scenario=process.argv[2],seed=Number(process.argv[3]),out='r1-coupled-evidence';fs.mkdirSync(out,{recursive:true});assert(os.availableParallelism()<=4);
const native=await create({n:100,scenario,seed}),a=await native.save();for(let i=0;i<24;i++)native.advance(i);const bundle=await sourceBundle(a,await native.save());
const small=C.opening(100,scenario,seed,bundle),smallRaw=await C.save(small);await assert.rejects(()=>C.advance(small,60,{fail:true}),/R1_ECO_INJECTED/);assert.equal(await C.save(small),smallRaw);
const n=1000000,start=C.opening(n,scenario,seed,bundle),t=performance.now(),serial=await C.advance(start,1440),raw=await C.save(serial),serialMs=performance.now()-t;
const pool=new RegionPool(3);let parallel,parallelMs,worker;
try{const t=performance.now();parallel=await C.advance(start,1440,{pool});assert.equal(await C.save(parallel),raw,'COUPLED_SERIAL_PARALLEL_EXACT');parallelMs=performance.now()-t;worker=pool.report()}finally{await pool.close()}
const v=C.summary(serial);assert.equal(v.active,n);assert(v.stats.harvestFood>0&&v.stats.returnFood>0&&v.stats.returnWater>0&&v.stats.natureSteps===8*1440);
const store=new Pages(),p=store.stage({coupled:raw});p.commit();const restored=await C.restore(Pages.import(store.export()).restore().coupled);assert.equal(await C.save(restored),raw);
const [x,y]=await Promise.all([C.advance(serial,1500),C.advance(restored,1500)]);assert.equal(await C.save(x),await C.save(y),'COUPLED_NEXT_EXACT');
const control=D.advance(D.opening(n,scenario,seed,bundle,false),1440,'scan').state;assert.notEqual(v.counts.accepted,control.counts.accepted,'NO_CAUSAL_CHANGE');
const result={status:'R1_COUPLED_ECO_PASS',scenario,seed,n,serialMs,parallelMs,worker,summary:v,control:{accepted:control.counts.accepted,denied:control.counts.denied,moves:control.counts.moves,foodConsumed:control.counts.foodConsumed,waterConsumed:control.counts.waterConsumed},exact:true,nextExact:true,faults:1,storage:{...p.stats,encodedBytes:Buffer.byteLength(store.export())},cpu:os.availableParallelism(),peakRSS:process.resourceUsage().maxRSS*1024,scope:v.scope};
fs.writeFileSync(out+'/report.json',JSON.stringify(result));console.log(JSON.stringify(result));
