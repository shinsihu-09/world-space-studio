import assert from 'node:assert/strict';
import {create} from '../mvp15-cloud-dispatch/session.mjs';
import {sourceBundle} from '../mvp15-a2-native-input/profiles.mjs';
import * as O from '../mvp15-a3-hocf/engine.mjs';
import * as L from './layers-runtime.mjs';
import {pack,unpackState} from "./layers-store.mjs";
for(const [scenario,seed] of [['normal',37],['shortage',29]]){
 const native=await create({n:100,scenario,seed}),a=await native.save();for(let i=0;i<24;i++)native.advance(i);
 const b=await sourceBundle(a,await native.save()),s=O.opening(1000,scenario,seed,b);
 const r=L.advance(s,1440,{audit:true});
 assert.deepEqual(r.state,O.advance(s,1440,'scan').state);
 assert(O.save(unpackState(pack(r.state)))===O.save(r.state));
 assert.equal(L.advance(s,1440,{forceOriginal:true}).stats.fallback,1);
 console.log(scenario,'SMOKE PASS',r.stats.oracle);
}
