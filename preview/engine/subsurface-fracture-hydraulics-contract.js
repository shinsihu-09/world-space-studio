/** Explicit lumped fracture conductance; zero-thickness drawings add no storage. */
import { parseTileId } from './world-core.js';
import { validateSubsurface } from './subsurface-contract.js';
import { validateSubsurfaceStructure } from './subsurface-structure-contract.js';
import { sameSubsurfaceHydraulics, cloneSubsurfaceHydraulics, cloneSubsurfaceHydraulicSourceSnapshot, readSubsurfaceHydraulicSourceComponent, validateSubsurfaceHydraulicSourceLabel } from './subsurface-hydraulics-contract.js';

export const SUBSURFACE_FRACTURE_HYDRAULICS_MODEL_VERSION = 'authored-fracture-parallel-conductance-test-v1';
export const SUBSURFACE_FRACTURE_HYDRAULICS_PARAMETER_SOURCE = 'explicit-model-input-not-observed-v1';
export const MAX_SUBSURFACE_FRACTURE_CONDUCTANCE_M2_PER_SECOND = 1e6;
const plans = new WeakMap(), GEOMETRY_KEYS = ['axis','coordinate','start','end','topDepthM','bottomDepthM'];
const invalid = reason => { throw new RangeError(`Invalid subsurface fracture hydraulics: ${reason}.`); };
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype,null].includes(Object.getPrototypeOf(value));
function keys(value, expected, name) {
  if (!plain(value) || Reflect.ownKeys(value).length !== expected.length
    || Reflect.ownKeys(value).some(key => typeof key !== 'string' || !expected.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(d => !d.enumerable || !Object.hasOwn(d,'value'))) invalid(name);
}
function dense(value, max, name) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > max || Reflect.ownKeys(value).length !== value.length + 1) invalid(name);
  for (let i=0;i<value.length;i++) { const d=Object.getOwnPropertyDescriptor(value,String(i)); if (!d?.enumerable || !Object.hasOwn(d,'value')) invalid(name); }
}
const nonnegative = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && !Object.is(value,-0);
const counter = value => Number.isSafeInteger(value) && value >= 0 && !Object.is(value,-0);
function column(value) { if (typeof value !== 'string' || parseTileId(value).level > 7) invalid('column address'); }
function identity(value) { if (typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(value)) invalid('fracture identity'); }
export const readSubsurfaceFractureHydraulicSourceComponent = readSubsurfaceHydraulicSourceComponent;
export const sameSubsurfaceFractureHydraulics = sameSubsurfaceHydraulics;
export function validateSubsurfaceFractureConductance(value) {
  if (!nonnegative(value) || value > MAX_SUBSURFACE_FRACTURE_CONDUCTANCE_M2_PER_SECOND) invalid('conductance m2/s range'); return value;
}
function shape(value) {
  keys(value,['schemaVersion','modelVersion','parameterSource','profiles','lastEdit'],'metadata keys');
  if (value.schemaVersion!==1 || value.modelVersion!==SUBSURFACE_FRACTURE_HYDRAULICS_MODEL_VERSION || value.parameterSource!==SUBSURFACE_FRACTURE_HYDRAULICS_PARAMETER_SOURCE) invalid('model or parameter-source version');
  dense(value.profiles,64,'profiles'); let previous='';
  for (const p of value.profiles) {
    keys(p,['columnId','fractures'],'profile keys'); column(p.columnId); if (p.columnId<=previous) invalid('column order or duplicate'); previous=p.columnId;
    dense(p.fractures,4,'fractures'); if (!p.fractures.length) invalid('empty column profile'); let previousFracture='';
    for (const f of p.fractures) {
      keys(f,['fractureId',...GEOMETRY_KEYS,'surfaceConductanceM2PerSecond','interlayerConductanceM2PerSecond','sourceLabel'],'fracture keys');
      identity(f.fractureId); if(f.fractureId<=previousFracture) invalid('fracture order or duplicate'); previousFracture=f.fractureId;
      if(!['u','v'].includes(f.axis) || !nonnegative(f.coordinate) || !(f.coordinate>0&&f.coordinate<1)
        || !nonnegative(f.start) || !nonnegative(f.end) || !(f.start<f.end&&f.end<=1)
        || !nonnegative(f.topDepthM) || !nonnegative(f.bottomDepthM) || !(f.topDepthM<f.bottomDepthM&&f.bottomDepthM<=50)) invalid('bound fracture geometry');
      validateSubsurfaceHydraulicSourceLabel(f.sourceLabel); validateSubsurfaceFractureConductance(f.surfaceConductanceM2PerSecond); validateSubsurfaceFractureConductance(f.interlayerConductanceM2PerSecond);
      if(f.surfaceConductanceM2PerSecond>0 && !(f.topDepthM===0&&f.bottomDepthM>=5)
        || f.interlayerConductanceM2PerSecond>0 && !(f.topDepthM<=5&&f.bottomDepthM>=30)) invalid('positive branch requires complete endpoint-depth coverage');
    }
    sumConductances(p.fractures.map(f=>f.surfaceConductanceM2PerSecond)); sumConductances(p.fractures.map(f=>f.interlayerConductanceM2PerSecond));
  }
  const e=value.lastEdit; keys(e,['kind','columnId','fractureId','sourceRevision','revision','ticks'],'last edit keys'); column(e.columnId); identity(e.fractureId);
  if(!['set-fracture','remove-fracture'].includes(e.kind) || !counter(e.sourceRevision) || !counter(e.revision) || e.revision!==e.sourceRevision+1 || typeof e.ticks!=='string' || !/^(0|[1-9]\d{0,99})$/.test(e.ticks)) invalid('edit identity');
  const exists=value.profiles.some(p=>p.columnId===e.columnId&&p.fractures.some(f=>f.fractureId===e.fractureId));
  if(e.kind==='set-fracture'&&!exists || e.kind==='remove-fracture'&&exists) invalid('edit fracture presence'); return value;
}
/** Closed shape is checked before cloning, including every nested descriptor. */
export function cloneSubsurfaceFractureHydraulics(value) { if(value===undefined) return undefined; shape(value); return structuredClone(value); }
function deepFreeze(value) { if(value&&typeof value==='object') { for(const v of Object.values(value)) deepFreeze(v); Object.freeze(value); } return value; }
export const freezeSubsurfaceFractureHydraulics = value => value===undefined ? undefined : deepFreeze(value);
export function validateSubsurfaceFractureHydraulics(value,state) {
  shape(value); readSubsurfaceFractureHydraulicSourceComponent(state,'subsurfaceFractureHydraulics');
  const structure=readSubsurfaceFractureHydraulicSourceComponent(state,'subsurfaceStructure');
  if(!state?.subsurface) invalid('missing fixed column bank'); validateSubsurface(state.subsurface,state.world);
  if(!state.subsurface.columnIds.includes(value.lastEdit.columnId) || !counter(state.revision) || value.lastEdit.revision>state.revision
    || typeof state.clock?.ticks!=='bigint' || BigInt(value.lastEdit.ticks)>state.clock.ticks) invalid('edit source state');
  if(value.profiles.length) {
    const flow=state.subsurfaceFlow;
    if(!(flow?.schemaVersion===2&&flow.modelVersion==='fixed-column-head-exchange-test-v1' || flow?.schemaVersion===3&&flow.modelVersion==='fixed-column-network-head-test-v1')) invalid('requires configured head or network flow');
    if(!structure) invalid('requires authored fracture geometry'); validateSubsurfaceStructure(structure,state);
  }
  for(const p of value.profiles) for(const f of p.fractures) {
    const actual=structure.profiles.find(s=>s.columnId===p.columnId)?.fractures.find(s=>s.id===f.fractureId);
    if(!actual || GEOMETRY_KEYS.some(k=>!Object.is(actual[k],f[k]))) invalid('authored fracture binding; detach hydraulics before changing fracture geometry');
  }
  return value;
}
function compensated(values) { let sum=0,correction=0; for(const v of values) { const next=sum+v; correction+=Math.abs(sum)>=Math.abs(v)?(sum-next)+v:(v-next)+sum; sum=next; } return sum+correction; }
function sumConductances(values) {
  const total=compensated(values); if(!Number.isFinite(total)) invalid('fracture conductance sum overflow');
  // A configured positive branch must remain numerically present in the sum.
  for(let i=0;i<values.length;i++) if(values[i]>0 && total===compensated(values.filter((_,j)=>j!==i))) invalid('positive fracture conductance is lost in addition');
  return total;
}
/** Add a whole-column parallel branch, uniformly apportioned over overlap area. */
export function addSubsurfaceFractureConductance(matrix,fracture,weight=1) {
  if(!Number.isFinite(matrix)||matrix<0 || !Number.isFinite(fracture)||fracture<0 || !Number.isFinite(weight)||!(weight>0&&weight<=1)) invalid('conductance or overlap weight');
  if(fracture===0) return matrix; // Preserve the old matrix arithmetic exactly.
  const distributed=fracture*weight,total=matrix+distributed;
  if(!(distributed>0)||!Number.isFinite(distributed)) invalid('positive fracture conductance distribution is not representable');
  if(!Number.isFinite(total)) invalid('parallel conductance overflow');
  if(total===matrix || matrix>0&&total===distributed) invalid('positive parallel conductance is lost in addition'); return total;
}
export function prepareSubsurfaceFractureConductances(state) {
  const metadata=readSubsurfaceFractureHydraulicSourceComponent(state,'subsurfaceFractureHydraulics');
  if(metadata===undefined) return {byColumn:new Map(),preparationWorkUnits:0}; validateSubsurfaceFractureHydraulics(metadata,state);
  const byColumn=new Map(); let preparationWorkUnits=1;
  for(const p of metadata.profiles) {
    const work=20*p.fractures.length+2; preparationWorkUnits+=work;
    byColumn.set(p.columnId,{surfaceConductanceM2PerSecond:sumConductances(p.fractures.map(f=>f.surfaceConductanceM2PerSecond)),
      interlayerConductanceM2PerSecond:sumConductances(p.fractures.map(f=>f.interlayerConductanceM2PerSecond)),authored:true,preparationWorkUnits:work});
  }
  return {byColumn,preparationWorkUnits};
}
export function getSubsurfaceFractureConductances(state,columnId) {
  if(!state?.subsurface?.columnIds.includes(columnId)) invalid('unknown column');
  return prepareSubsurfaceFractureConductances(state).byColumn.get(columnId)??{surfaceConductanceM2PerSecond:0,interlayerConductanceM2PerSecond:0,authored:false,preparationWorkUnits:0};
}
export function prepareSubsurfaceFractureHydraulicsPlan(base,replacement) {
  const fractures=readSubsurfaceFractureHydraulicSourceComponent(base,'subsurfaceFractureHydraulics'),structure=readSubsurfaceFractureHydraulicSourceComponent(base,'subsurfaceStructure'),hydraulics=readSubsurfaceFractureHydraulicSourceComponent(base,'subsurfaceHydraulics'),cavity=readSubsurfaceFractureHydraulicSourceComponent(base,'subsurfaceCavityStorage');
  if(!counter(base.revision)||base.revision===Number.MAX_SAFE_INTEGER) invalid('physical revision budget');
  validateSubsurfaceFractureHydraulics(replacement,{...base,revision:base.revision+1}); const owned=freezeSubsurfaceFractureHydraulics(cloneSubsurfaceFractureHydraulics(replacement)),e=owned.lastEdit;
  if(e.sourceRevision!==base.revision||e.revision!==base.revision+1||e.ticks!==base.clock.ticks.toString()) invalid('prepared edit identity');
  const flatten=metadata=>(metadata?.profiles??[]).flatMap(p=>p.fractures.map(f=>({columnId:p.columnId,...f})));
  const related=f=>f.columnId===e.columnId&&f.fractureId===e.fractureId,old=flatten(fractures),next=flatten(owned);
  if(!sameSubsurfaceFractureHydraulics(old.filter(f=>!related(f)),next.filter(f=>!related(f))) || e.kind==='remove-fracture'&&!old.some(related)) invalid('prepared edit changed unrelated fractures');
  const token=Object.freeze({kind:'prepared-subsurface-fracture-hydraulics-edit-v1'});
  plans.set(token,{base,revision:base.revision,grid:base.grid,fields:base.fields,clock:base.clock,ledger:base.ledger,bank:base.subsurface,
    structure,fractures,hydraulics,cavity,cavitySnapshot:cloneSubsurfaceHydraulicSourceSnapshot(cavity),hydraulicsSnapshot:cloneSubsurfaceHydraulics(hydraulics),fracturesSnapshot:cloneSubsurfaceFractureHydraulics(fractures),structureSnapshot:structure===undefined?undefined:structuredClone(structure),owned}); return token;
}
export function resolveSubsurfaceFractureHydraulicsPlan(plan,base) {
  const r=plans.get(plan),fractures=readSubsurfaceFractureHydraulicSourceComponent(base,'subsurfaceFractureHydraulics'),structure=readSubsurfaceFractureHydraulicSourceComponent(base,'subsurfaceStructure'),hydraulics=readSubsurfaceFractureHydraulicSourceComponent(base,'subsurfaceHydraulics'),cavity=readSubsurfaceFractureHydraulicSourceComponent(base,'subsurfaceCavityStorage');
  if(!r||r.base!==base||r.revision!==base.revision||r.grid!==base.grid||r.fields!==base.fields||r.clock!==base.clock||r.ledger!==base.ledger||r.bank!==base.subsurface
    ||r.cavity!==cavity||!sameSubsurfaceHydraulics(r.cavitySnapshot,cavity)||r.structure!==structure||r.fractures!==fractures||r.hydraulics!==hydraulics||!sameSubsurfaceFractureHydraulics(r.hydraulicsSnapshot,hydraulics)||!sameSubsurfaceFractureHydraulics(r.fracturesSnapshot,fractures)||!sameSubsurfaceFractureHydraulics(r.structureSnapshot,structure)) invalid('forged or stale fracture hydraulics edit plan');
  validateSubsurfaceFractureHydraulics(r.owned,{...base,revision:base.revision+1}); return r.owned;
}
