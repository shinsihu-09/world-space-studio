// E-F06 prescribed liquid-mass advection, first-order donor-cell flux form.
// Standalone research candidate; not a momentum solver or observed-current forcing.
import {phase} from './e-f06-ocean.js';
const CP=3990;
export const ADVECTION_CONTRACT=Object.freeze({schema:'e-f06-directed-liquid-v1',water:'kg excluding salt, including ice',salt:'kg',enthalpy:'J relative to liquid water at 0C',edge:'directed total liquid seawater kg per interval',limit:'sum outgoing <= 50% of pre-step liquid seawater mass',ice:'stationary in transport, re-equilibrates thermodynamically after fluxes',scheme:'first-order donor-cell simultaneous fluxes, no momentum solver'});
const check=(x,s)=>{if(!x)throw Error('E_F06_ADV_'+s);};
export const totals=cells=>cells.reduce((s,c)=>({water:s.water+c.water,salt:s.salt+c.salt,H:s.H+c.H}),{water:0,salt:0,H:0});
export function advectLiquid(cells,edges){
 check(Array.isArray(cells)&&cells.length>0&&Array.isArray(edges),'INPUT');
 const ids=new Map(),states=cells.map((c,i)=>{
  check(c&&typeof c.id==='string'&&c.id.length>0&&!ids.has(c.id),'CELL');ids.set(c.id,i);
  const p=phase(c.water,c.salt,c.H),liquid=c.water-p.ice+c.salt;
  check(liquid>0&&Number.isFinite(liquid),'LIQUID');
  return {p,liquid,waterFraction:(c.water-p.ice)/liquid,saltFraction:c.salt/liquid};
 });
 const requests=edges.map(e=>{
  check(e&&ids.has(e.from)&&ids.has(e.to)&&e.from!==e.to&&Number.isFinite(e.massKg)&&e.massKg>=0,'EDGE');
  return {from:e.from,to:e.to,massKg:e.massKg,i:ids.get(e.from),j:ids.get(e.to)};
 }).sort((a,b)=>a.i-b.i||a.j-b.j);
 const out=cells.map(()=>0),seen=new Set();
 for(const e of requests){const k=e.i+':'+e.j;check(!seen.has(k),'DUPLICATE');seen.add(k);out[e.i]+=e.massKg;}
 out.forEach((v,i)=>check(v<=.5*states[i].liquid,'CFL'));
 const delta=cells.map(()=>({water:0,salt:0,H:0})),receipts=[];
 for(const e of requests){const s=states[e.i],salt=e.massKg*s.saltFraction,water=e.massKg-salt,H=CP*e.massKg*s.p.T;
  for(const k of ['water','salt','H']){const value={water,salt,H}[k];delta[e.i][k]-=value;delta[e.j][k]+=value;}
  receipts.push({from:e.from,to:e.to,massKg:e.massKg,waterKg:water,saltKg:salt,enthalpyJ:H});
 }
 const next=cells.map((c,i)=>({...c,water:c.water+delta[i].water,salt:c.salt+delta[i].salt,H:c.H+delta[i].H}));
 next.forEach(c=>phase(c.water,c.salt,c.H));
 const a=totals(cells),b=totals(next),residual={waterKg:b.water-a.water,saltKg:b.salt-a.salt,enthalpyJ:b.H-a.H};
 for(const [key,k] of [['waterKg','water'],['saltKg','salt'],['enthalpyJ','H']])check(Math.abs(residual[key])<=1e-8+1e-9*Math.max(1,cells.reduce((v,c)=>v+Math.abs(c[k]),0)),'BALANCE');
 return {cells:next,receipts,residual};
}
