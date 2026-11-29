// MVP-08: two separate world profiles under one 60-second manager.
// Checkpoint hashes detect accidental corruption, not adversarial authenticity.
// The native CP36 profile is unchanged; sidecars have their own envelope.
import {createVillage,validateVillage,advanceVillage,observeVillage} from './economy.js';
import {createHumans,validateHumans,observeHumans,proposeActions,applyAtTick} from './humans.js';
import {createDisturbanceWorld,advanceDisturbanceWorld} from './disturbance.js';
import {validateFoodWeb} from './food-web.js';
import {validateBiogeochemistry} from './biogeochemistry.js';
import {validatePlanetHeat} from './planet-heat.js';
import {validatePlanetWater,advanceForcedEarthWater} from './planet-water.js';
import {createWorldCycle} from './world-cycle.js';
import {encodeEarth,validateEarthText} from '../earth-persistence.js';
import {compensatedSum as sum} from '../engine/simulation-state.js';
const check=(v,c)=>{if(!v)throw Error('MVP_MANAGER_'+c);};
const DT=60000000n,MAX=48*1024*1024,MAX_TICKS=9999999999999n,keys=['atmosphere','plant','litter','soil'];
const nn=v=>Number.isFinite(v)&&v>=0;
const clock=t=>typeof t==='bigint'&&t>=0n&&t<=MAX_TICKS&&t%DT===0n;
const close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
export const MVP_SLOT='world-space-studio:mvp-v1';
export const PROFILE=Object.freeze({schema:'mvp-manager-v1',stepSeconds:60,tickUnit:'microsecond',waterUnit:'m3',carbonUnit:'kg_C',nutrientUnits:Object.freeze(['kg_N','kg_P']),energyUnit:'J',syntheticSource:'illustrative-lumped-model-v1',nativeSource:'pinned-NOAA-external-forcing+synthetic-carbon-v1'});
function validate(m){
 check(m?.schema===PROFILE.schema&&clock(m.ticks)&&m.productionApproved===false,'STATE');
 if(m.mode==='synthetic-closed-loop'){
   const s=m.state,b=s.food.bgc,h=b.heat,p=h.planet;
   check(s.schema==='mvp-disturbance-v1'&&[s,s.food,b,h,p].every(v=>v.ticks===m.ticks),'CLOCK');
   check(Number.isSafeInteger(s.seed)&&s.seed>=0&&s.seed<=0xffffffff,'SEED');
   validatePlanetWater(p);validatePlanetHeat(h);validateBiogeochemistry(b);validateFoodWeb(s.food);
   if(m.economy!==undefined)validateVillage(m.economy,m.humans,s);
   else if(m.humans!==undefined)validateHumans(m.humans,m.ticks);
 }else if(m.mode==='native-external-forcing'){
   const s=m.state;
   check(m.humans===undefined&&m.economy===undefined,'NATIVE_HUMANS');
   check(s.schema==='world-mvp-cycle-v1'&&s.ticks===m.ticks&&s.earth.clock.ticks===m.ticks&&s.earth.grid.cellCount===49152,'NATIVE_CLOCK');
   check(Object.keys(s.carbon).sort().join('|')===keys.slice().sort().join('|')&&nn(s.initialCarbonKg),'CARBON');
   for(const k of keys)check(s.carbon[k] instanceof Float64Array&&s.carbon[k].length===49152&&s.carbon[k].every(nn),'CARBON_STOCK');
   check(close(sum(keys.map(k=>sum(s.carbon[k]))),s.initialCarbonKg),'CARBON_BALANCE');
 }else check(false,'MODE');
 return m;
}
export function createWorldManager({mode='synthetic-closed-loop',earth,synthetic=createDisturbanceWorld(),humanCount=0,village=false}={}){
 const state=mode==='native-external-forcing'?createWorldCycle(earth):synthetic;
 check(typeof village==='boolean'&&Number.isInteger(humanCount)&&humanCount>=0&&humanCount<=(village?30:10)&&(mode==='synthetic-closed-loop'||(humanCount===0&&!village))&&(!village||(humanCount>=10&&humanCount%2===0)),'HUMAN_COUNT');
 const humans=humanCount?createHumans(humanCount,state.ticks,village?30:10):null;
 return validate({schema:PROFILE.schema,mode,ticks:state.ticks,state,last:null,productionApproved:false,...(humans?{humans}:{}),...(village?{economy:createVillage(state,humans)}:{})});
}
export function advanceWorldManager(manager,{event='none'}={}){
 validate(manager);
 check(manager.ticks+DT<=MAX_TICKS,'CHECKPOINT_TIME_LIMIT');
 let state,last,humans=manager.humans,economy=manager.economy;
 if(manager.mode==='synthetic-closed-loop'){
   state=advanceDisturbanceWorld(manager.state,{event});last=state.last;
   if(economy){const result=advanceVillage(manager.state,state,humans,economy);state=result.state;humans=result.humans;economy=result.economy;last={...last,economyLedger:economy.last};}
   else if(humans){const result=applyAtTick(manager.state,state,humans,proposeActions(observeHumans(manager.state,humans)));state=result.state;humans=result.humans;last={...last,humanLedger:result.ledger};}
 }else{
   check(event==='none','NATIVE_EVENT_UNSUPPORTED');
   const result=advanceForcedEarthWater(manager.state);state=result.world;last=result.last;
 }
 check(state.ticks===manager.ticks+DT,'ADVANCE_CLOCK');
 return validate({...manager,state,ticks:state.ticks,last,productionApproved:false,...(humans?{humans}:{}),...(economy?{economy}:{})});
}
export function observeWorld(manager){
 validate(manager);
 const base={mode:manager.mode,ticks:String(manager.ticks),stepSeconds:60,productionApproved:false,units:PROFILE};
 if(manager.mode==='synthetic-closed-loop'){
   const s=manager.state,b=s.food.bgc,h=b.heat;
   return {...base,source:PROFILE.syntheticSource,seed:s.seed,water:{...h.planet.water,ice:h.iceM3},temperatureK:Object.fromEntries(Object.keys(h.heatJ).map(k=>[k,h.heatJ[k]/h.capacityJPerK[k]])),elements:validateFoodWeb(s.food),last:structuredClone(manager.last),...(manager.humans?{humans:observeHumans(s,manager.humans,manager.economy?30:10)}:{}),...(manager.economy?{economy:observeVillage(manager.economy,manager.humans,s)}:{})};
 }
 const s=manager.state;
 return {...base,source:PROFILE.nativeSource,cells:s.earth.grid.cellCount,water:{surface:sum(s.earth.fields.surfaceWater),soil:sum(s.earth.fields.soilWater),atmosphere:null,river:null,ocean:null},carbonKg:Object.fromEntries(keys.map(k=>[k,sum(s.carbon[k])])),last:structuredClone(manager.last)};
}
const encode=v=>JSON.stringify(v,(_,x)=>typeof x==='bigint'?x.toString():x);
const bytes=s=>new TextEncoder().encode(s);
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(s))),x=>x.toString(16).padStart(2,'0')).join('');
function bounded(s){check(typeof s==='string'&&s.length<=MAX&&bytes(s).length<=MAX,'SIZE');}
function reviveTicks(k,v){
 if(k==='ticks'){check(typeof v==='string'&&/^(0|[1-9][0-9]{0,12})$/.test(v),'TICK_ENCODING');return BigInt(v);}
 return v;
}
export async function encodeWorldManager(manager){
 validate(manager);
 let state=manager.state,cp36=null;
 if(manager.mode==='native-external-forcing'){
   const {earth,carbon,...rest}=state;
   cp36=await encodeEarth(earth);
   state={...rest,carbon:Object.fromEntries(keys.map(k=>[k,Array.from(carbon[k])]))};
 }
 const payload=encode({schema:PROFILE.schema,mode:manager.mode,ticks:manager.ticks,state,last:manager.last,productionApproved:false,cp36,...(manager.humans?{humans:manager.humans}:{}),...(manager.economy?{economy:manager.economy}:{})});
 bounded(payload);
 const text=JSON.stringify({format:'world-mvp-checkpoint-v1',sha256:await digest(payload),payload});bounded(text);return text;
}
export async function restoreWorldManager(text){
 bounded(text);const envelope=JSON.parse(text);
 check(envelope?.format==='world-mvp-checkpoint-v1'&&typeof envelope.payload==='string'&&/^[a-f0-9]{64}$/.test(envelope.sha256),'ENVELOPE');
 bounded(envelope.payload);check(await digest(envelope.payload)===envelope.sha256,'HASH');
 const {cp36,...m}=JSON.parse(envelope.payload,reviveTicks);
 if(m.mode==='native-external-forcing'){
   check(typeof cp36==='string','CP36');
   const earth=await validateEarthText(cp36),carbon=m.state.carbon;
   for(const k of keys)check(Array.isArray(carbon[k])&&carbon[k].length===49152&&carbon[k].every(nn),'CARBON_ENCODING');
   m.state={...m.state,earth,carbon:Object.fromEntries(keys.map(k=>[k,Float64Array.from(carbon[k])]))};
 }else check(cp36===null,'UNEXPECTED_CP36');
 return validate(m);
}
// Atomic separate in-memory slot for tests and explicit file-based sessions.
// Commit validation happens before pointer replacement; stale tokens fail.
// This does not claim durable browser persistence.
export function createMemoryMvpSlot(){
 let record=null;
 return Object.freeze({
   read:()=>record===null?null:{...record},
   commit:async(expected,text,{simulateFailure=false}={})=>{
     await restoreWorldManager(text);
     check((record?.token??null)===expected,'SAVE_CONFLICT');
     check(!simulateFailure,'SAVE_FAILED');
     const token=crypto.randomUUID();record={token,current:text,previous:record?.current??null};return token;
   }
 });
}
// Optional separate IndexedDB slot. No access to native Earth DB or key.
export async function commitMvpBrowserSlot(expected,text){
 await restoreWorldManager(text);
 check(globalThis.indexedDB,'STORAGE_UNAVAILABLE');
 const db=await new Promise((resolve,reject)=>{
   const r=indexedDB.open(MVP_SLOT,1);let blocked=false;
   r.onupgradeneeded=()=>r.result.createObjectStore('worlds');
   r.onblocked=()=>{blocked=true;reject(Error('MVP_MANAGER_STORAGE_BLOCKED'));};
   r.onerror=()=>reject(r.error);r.onsuccess=()=>{if(blocked)r.result.close();else resolve(r.result);};
 });
 try{return await new Promise((resolve,reject)=>{
   const tx=db.transaction('worlds','readwrite'),store=tx.objectStore('worlds'),r=store.get('accepted');let token,error;
   r.onsuccess=()=>{try{const old=r.result??null;check((old?.token??null)===expected,'SAVE_CONFLICT');token=crypto.randomUUID();store.put({token,current:text,previous:old?.current??null},'accepted');}catch(e){error=e;tx.abort();}};
   tx.oncomplete=()=>resolve(token);tx.onabort=()=>reject(error??tx.error??Error('MVP_MANAGER_SAVE_FAILED'));
 });}finally{db.close();}
}

 // Explicit local storage read. The native CP36 database is never accessed.
 export async function readMvpBrowserSlot(){
   check(globalThis.indexedDB,'STORAGE_UNAVAILABLE');
   const db=await new Promise((resolve,reject)=>{
     const r=indexedDB.open(MVP_SLOT,1);let blocked=false;
     r.onupgradeneeded=()=>r.result.createObjectStore('worlds');
     r.onblocked=()=>{blocked=true;reject(Error('MVP_MANAGER_STORAGE_BLOCKED'));};
     r.onerror=()=>reject(r.error);
     r.onsuccess=()=>{if(blocked)r.result.close();else resolve(r.result);};
   });
   try{return await new Promise((resolve,reject)=>{
     const tx=db.transaction('worlds','readonly'),r=tx.objectStore('worlds').get('accepted');let record;
     r.onsuccess=()=>{record=r.result??null;};
     tx.oncomplete=()=>{
       if(record!==null&&!(typeof record.token==='string'&&record.token.length>0&&typeof record.current==='string'&&(record.previous===null||typeof record.previous==='string'))){reject(Error('MVP_MANAGER_STORAGE_RECORD'));return;}
       resolve(record);
     };
     tx.onabort=()=>reject(tx.error??Error('MVP_MANAGER_READ_FAILED'));
   });}finally{db.close();}
 }
