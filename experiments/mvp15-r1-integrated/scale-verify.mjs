import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';
import {create,check} from '../mvp15-cloud-dispatch/session.mjs';
import {initial,open,unpack} from '../mvp15-a2-native-authority/coordinator.mjs';
import {sourceBundle} from '../mvp15-a2-native-input/profiles.mjs';
import * as E from '../mvp15-a3-hocf/engine.mjs';
import * as P from './region-engine.generated.mjs';
import {RegionPool} from './region-pool.mjs';
import {Pages} from './generation-pages.mjs';
const scenario=process.argv[2],seed=Number(process.argv[3]),out='r1-scale-evidence';fs.mkdirSync(out,{recursive:true});assert(os.availableParallelism()<=4);
const original=await create({n:100,scenario,seed}),a=await original.save();
const authority=await initial(a),session=await open(authority),pages=new Pages(),first=pages.stage({combined:authority,...a});assert.deepEqual(first.restore(),{combined:authority,...a});first.commit();
await session.advance({expected:session.token()});const generation=session.checkpoint(),native=unpack(generation).native;
const second=pages.stage({combined:generation,...native});const stale=pages.stage({combined:authority,...a});second.commit();assert.throws(()=>stale.commit(),/PAGES_STALE/);assert.deepEqual(pages.restore(first),{combined:authority,...a});
const reopened=await open(Pages.import(pages.export()).restore().combined);assert.equal(reopened.checkpoint(),generation);await reopened.advance({expected:reopened.token()});await session.advance({expected:session.token()});assert.equal(reopened.checkpoint(),session.checkpoint());await check(unpack(session.checkpoint()).native,2,100);
for(let i=0;i<24;i++)original.advance(i);const bundle=await sourceBundle(a,await original.save());
const small=E.opening(100,scenario,seed,bundle),smallSave=E.save(small);
const faulty=new RegionPool(2);try{faulty.failNext=true;await assert.rejects(()=>P.advance(small,60,'scan',{pool:faulty}),/R1_REGION_INJECTED/);assert.equal(E.save(small),smallSave);const q=await P.advance(small,60,'scan',{pool:faulty});assert.equal(E.save(q.state),E.save(E.advance(small,60,'scan').state))}finally{await faulty.close()}
const n=1000000,opening=E.opening(n,scenario,seed,bundle);const t=performance.now(),ref=E.advance(opening,1440,'scan'),expected=E.save(ref.state),baselineMs=performance.now()-t;
const rows=[];
for(const workers of [1,3]){
 const pool=new RegionPool(workers);
 try{const start=performance.now(),result=await P.advance(opening,1440,'scan',{pool}),raw=E.save(result.state),elapsed=performance.now()-start;assert.equal(raw,expected,'FULL_SCALE_GENERATION');const s=E.summary(result.state),stats=pool.report();assert.equal(s.active,n);assert.equal(stats.personActions,result.stats.personActions);assert.equal(Object.keys(stats.threads).length,workers);
 const storage=new Pages(),f=storage.stage({world:raw});f.commit();const encoded=storage.export();assert.equal(Pages.import(encoded).restore().world,raw);const restored=E.restore(storage.restore().world);
 const next=await P.advance(restored,1500,'scan',{pool});assert.equal(E.save(next.state),E.save(E.advance(ref.state,1500,'scan').state),'NEXT_SCALE_GENERATION');
 rows.push({workers,elapsed,stats,exact:true,nextExact:true,storage:f.stats,encodedBytes:Buffer.byteLength(encoded),active:s.active,ledger:s.ledger,classes:s.classes,actions:s.counts})
 }finally{await pool.close()}
}
const report={status:'R1_SCALE_REGION_PASS',scenario,seed,n,baselineMs,rows,nativeCodec:{first:first.stats,second:second.stats,exact:true,nextExact:true},faults:2,cpu:os.availableParallelism(),peakRSS:process.resourceUsage().maxRSS*1024,scope:'Existing D12 million-person model actual regional workers; common lossless generation codec tested on original P03/P07–12 and scale model, still distinct transition/asset authorities, not native full AI million or formal acceptance'};
fs.writeFileSync(out+'/report.json',JSON.stringify(report));console.log(JSON.stringify(report));
