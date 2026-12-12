// W11 natural-only counterfactual: same initial E cells and regional natural forcing, zero human/market/urban state.
import * as E from '../../preview/w02-natural/world-manager.js';
import {naturalExchange,disruption} from '../w09-recovery/regions.mjs';
const ids=['A','B'],keys=['water','C','N','P'],sum=a=>a.reduce((s,x)=>s+x,0),check=(v,c)=>{if(!v)throw Error('W11_CONTROL_'+c)};
function stocks(w,id){const o=E.observeWorld(w.cells[id]);return {water:sum(Object.values(o.water)),...Object.fromEntries(keys.slice(1).map(k=>[k,sum(Object.values(o.elements[k]))]))};}
function validate(w){check(w.schema==='ws-w11-natural-control-v1'&&Number.isSafeInteger(w.revision)&&w.revision>=0&&ids.every(id=>w.cells[id].ticks===BigInt(w.revision)*60000000n)&&['normal','shock'].includes(w.regions.scenario)&&Number.isFinite(w.regions.flows.A.riverM3)&&w.regions.flows.A.riverM3>=0,'STATE');for(const id of ids){const p=stocks(w,id);for(const k of keys){const delta=p[k]-w.initial[id][k]+(k==='water'?(id==='A'?1:-1)*w.regions.flows.A.riverM3:0);check(Number.isFinite(delta)&&Math.abs(delta)<1e-6,'BALANCE_'+id+'_'+k);}}return w;}
export function opening(humanWorld){
 check(humanWorld.revision===0,'OPENING');
 const w={schema:'ws-w11-natural-control-v1',revision:0,cells:structuredClone(humanWorld.cells),regions:{scenario:humanWorld.regions.scenario,seed:humanWorld.regions.seed,flows:{A:{riverM3:0},B:{riverM3:0}},last:[]},initial:{}};
 w.initial=Object.fromEntries(ids.map(id=>[id,stocks(w,id)]));return validate(w);
}
export function advance(w){const n={...w,cells:Object.fromEntries(ids.map(id=>[id,structuredClone(E.advanceWorldManager(w.cells[id],{event:disruption(w,id)}))])),regions:structuredClone(w.regions)};naturalExchange(n);n.revision++;return validate(n);}
export function metrics(w){validate(w);return {population:0,revision:w.revision,riverTransferM3:w.regions.flows.A.riverM3,cells:Object.fromEntries(ids.map(id=>{const o=E.observeWorld(w.cells[id]),p=stocks(w,id);return [id,{plantKgC:o.elements.C.plant,riverM3:o.water.river,soilM3:o.water.soil,temperatureK:o.temperatureK.land,physical:p,residual:Object.fromEntries(keys.map(k=>[k,p[k]-w.initial[id][k]+(k==='water'?(id==='A'?1:-1)*w.regions.flows.A.riverM3:0)]))}];}))};}
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,'0')).join('');
export async function save(w){validate(w);const {cells,...rest}=w,payload=JSON.stringify({...rest,cells:Object.fromEntries(await Promise.all(ids.map(async id=>[id,await E.encodeWorldManager(cells[id])]))) });return JSON.stringify({schema:w.schema,sha256:await digest(payload),payload});}
export async function restore(raw){const x=JSON.parse(raw);check(x.schema==='ws-w11-natural-control-v1'&&await digest(x.payload)===x.sha256,'HASH');const w=JSON.parse(x.payload);w.cells=Object.fromEntries(await Promise.all(ids.map(async id=>[id,await E.restoreWorldManager(w.cells[id])])));return validate(w);}
