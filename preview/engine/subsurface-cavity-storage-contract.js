/** Explicit additional trial reservoirs; geometric volume is an input ceiling. */
import { parseTileId } from './world-core.js';
import { getSimulationTileArea } from './simulation-grid.js';
import { validateSubsurface,cloneSubsurface,sameSubsurface,SUBSURFACE_LAYERS,subsurfaceTransferTolerance } from './subsurface-contract.js';
import { validateSubsurfaceStructure,getSubsurfaceStructureCavityVolumeM3 } from './subsurface-structure-contract.js';
import { cloneSubsurfaceHydraulics,sameSubsurfaceHydraulics,readSubsurfaceHydraulicSourceComponent,validateSubsurfaceHydraulicSourceLabel } from './subsurface-hydraulics-contract.js';
import { cloneSubsurfaceFractureHydraulics,validateSubsurfaceFractureConductance } from './subsurface-fracture-hydraulics-contract.js';
export const SUBSURFACE_CAVITY_STORAGE_MODEL_VERSION='authored-cavity-linear-storage-test-v1';
export const SUBSURFACE_CAVITY_STORAGE_PARAMETER_SOURCE='explicit-model-input-not-observed-v1';
export const SUBSURFACE_CAVITY_GEOMETRY_KEYS=Object.freeze(['uMin','uMax','vMin','vMax','topDepthM','bottomDepthM']);
export const SUBSURFACE_CAVITY_FLOW_KEYS=Object.freeze(['upperToCavityM3','cavityToUpperM3','lowerToCavityM3','cavityToLowerM3']);
export const readSubsurfaceCavitySourceComponent=readSubsurfaceHydraulicSourceComponent;
export const sameSubsurfaceCavityStorage=sameSubsurfaceHydraulics;
const plans=new WeakMap(),invalid=reason=>{throw new RangeError(`Invalid subsurface cavity storage: ${reason}.`);};
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const nonnegative=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&!Object.is(v,-0);
const counter=v=>Number.isSafeInteger(v)&&v>=0&&!Object.is(v,-0);
function keys(v,expected,name) { if(!plain(v)||Reflect.ownKeys(v).length!==expected.length||Reflect.ownKeys(v).some(k=>typeof k!=='string'||!expected.includes(k))||Object.values(Object.getOwnPropertyDescriptors(v)).some(d=>!d.enumerable||!Object.hasOwn(d,'value'))) invalid(name); }
function dense(v,max,name) {if(!Array.isArray(v)||Object.getPrototypeOf(v)!==Array.prototype||v.length>max||Reflect.ownKeys(v).length!==v.length+1) invalid(name);for(let i=0;i<v.length;i++){const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d?.enumerable||!Object.hasOwn(d,'value'))invalid(name);}}
function id(v) {if(typeof v!=='string'||!/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(v))invalid('cavity identity');}
function column(v) {if(typeof v!=='string'||parseTileId(v).level>7)invalid('column address');}
function ticks(v) {if(typeof v!=='string'||!/^(0|[1-9]\d{0,99})$/.test(v))invalid('clock ticks');return BigInt(v);}
function close(a,b,gross=0) {if(!Number.isFinite(a)||!Number.isFinite(b)||Math.abs(a-b)>subsurfaceTransferTolerance(Math.max(Math.abs(a),Math.abs(b),gross),0))invalid('local water transfer closure');}
export function cavityFlowSum(values) {let s=0,c=0;for(const v of values){const n=s+v;c+=Math.abs(s)>=Math.abs(v)?(s-n)+v:(v-n)+s;s=n;}return s+c;}
export function getSubsurfaceCavityEntries(value) {return (value?.profiles??[]).flatMap(p=>p.cavities.map(cavity=>({columnId:p.columnId,cavityId:cavity.cavityId,id:`${p.columnId}#${cavity.cavityId}`,cavity})));}
export function subsurfaceCavityWater(value) {const result=cavityFlowSum(getSubsurfaceCavityEntries(value).map(e=>e.cavity.waterM3));if(!Number.isFinite(result))invalid('total water overflow');return result;}
export function cavityLayerOverlaps(cavity,layer) {return layer==='upper'?cavity.topDepthM<10&&cavity.bottomDepthM>0:layer==='lower'?cavity.topDepthM<50&&cavity.bottomDepthM>10:false;}
function editShape(e) {keys(e,['kind','columnId','cavityId','sourceRevision','revision','ticks'],'last edit keys');column(e.columnId);id(e.cavityId);if(!['set-cavity','remove-cavity'].includes(e.kind)||!counter(e.sourceRevision)||!counter(e.revision)||e.revision!==e.sourceRevision+1)invalid('edit identity');ticks(e.ticks);}
function shape(value) {
  keys(value,['schemaVersion','modelVersion','parameterSource','profiles','lastEdit','lastTransfer','lastRun'],'metadata keys');
  if(value.schemaVersion!==1||value.modelVersion!==SUBSURFACE_CAVITY_STORAGE_MODEL_VERSION||value.parameterSource!==SUBSURFACE_CAVITY_STORAGE_PARAMETER_SOURCE)invalid('model or parameter-source version');
  dense(value.profiles,64,'profiles');let previous='';
  for(const p of value.profiles) {
    keys(p,['columnId','cavities'],'profile keys');column(p.columnId);if(p.columnId<=previous)invalid('column order or duplicate');previous=p.columnId;dense(p.cavities,4,'cavities');if(!p.cavities.length)invalid('empty profile');let previousCavity='';
    for(const c of p.cavities) {
      keys(c,['cavityId',...SUBSURFACE_CAVITY_GEOMETRY_KEYS,'capacityM3','complianceM2','upperConductanceM2PerSecond','lowerConductanceM2PerSecond','waterM3','sourceLabel'],'cavity keys');id(c.cavityId);if(c.cavityId<=previousCavity)invalid('cavity order or duplicate');previousCavity=c.cavityId;
      if(SUBSURFACE_CAVITY_GEOMETRY_KEYS.some(k=>!nonnegative(c[k]))||!(0<c.uMin&&c.uMin<c.uMax&&c.uMax<1&&0<c.vMin&&c.vMin<c.vMax&&c.vMax<1&&0<c.topDepthM&&c.topDepthM<c.bottomDepthM&&c.bottomDepthM<50))invalid('bound cavity geometry');
      if(!nonnegative(c.capacityM3)||!(c.capacityM3>0&&c.capacityM3<=1e12)||!nonnegative(c.complianceM2)||!(c.complianceM2>=1e-6&&c.complianceM2<=1e12)||!Number.isFinite(c.capacityM3/c.complianceM2)||!(c.capacityM3/c.complianceM2>0)||!nonnegative(c.waterM3)||c.waterM3>c.capacityM3||c.waterM3>0&&!(c.waterM3/c.complianceM2>0))invalid('capacity, compliance or water range');
      validateSubsurfaceHydraulicSourceLabel(c.sourceLabel);validateSubsurfaceFractureConductance(c.upperConductanceM2PerSecond);validateSubsurfaceFractureConductance(c.lowerConductanceM2PerSecond);
      if(c.upperConductanceM2PerSecond>0&&!cavityLayerOverlaps(c,'upper')||c.lowerConductanceM2PerSecond>0&&!cavityLayerOverlaps(c,'lower'))invalid('positive conductance requires layer depth overlap');
    }
  }
  editShape(value.lastEdit);const e=value.lastEdit,entries=getSubsurfaceCavityEntries(value),exists=entries.some(v=>v.columnId===e.columnId&&v.cavityId===e.cavityId);
  if(e.kind==='set-cavity'&&!exists||e.kind==='remove-cavity'&&exists)invalid('edit cavity presence');
  const t=value.lastTransfer;if(t!==null) {keys(t,['columnId','cavityId','layer','requestedM3','movedM3','sourceRevision','revision','ticks'],'last transfer keys');column(t.columnId);id(t.cavityId);if(!['upper','lower'].includes(t.layer)||!nonnegative(t.requestedM3)||!(t.requestedM3>0)||!nonnegative(t.movedM3)||!(t.movedM3>0)||!counter(t.sourceRevision)||t.revision!==t.sourceRevision+1)invalid('manual transfer identity');close(t.requestedM3,t.movedM3);ticks(t.ticks);}
  const r=value.lastRun;if(r!==null) {
    keys(r,['seconds','substeps','startTicks','endTicks','sourceRevision','revision','cavityIds','initialWaterM3',...SUBSURFACE_CAVITY_FLOW_KEYS],'last run keys');
    if(typeof r.seconds!=='number'||!Number.isFinite(r.seconds)||!(r.seconds>0&&r.seconds<=86400)||!counter(r.substeps)||!counter(r.sourceRevision)||r.revision!==r.sourceRevision+1||ticks(r.endTicks)-ticks(r.startTicks)!==BigInt(Math.round(r.seconds*1e6))||BigInt(r.substeps)>ticks(r.endTicks)-ticks(r.startTicks))invalid('run identity');
    for(const k of ['cavityIds','initialWaterM3',...SUBSURFACE_CAVITY_FLOW_KEYS]) {dense(r[k],entries.length,`run ${k}`);if(r[k].length!==entries.length)invalid('run array length');}
    for(let i=0;i<entries.length;i++) {if(r.cavityIds[i]!==entries[i].id||!nonnegative(r.initialWaterM3[i]))invalid('run cavity identity');for(const k of SUBSURFACE_CAVITY_FLOW_KEYS)if(!nonnegative(r[k][i]))invalid('run transfer range');}
  }
  return value;
}
export function cloneSubsurfaceCavityStorage(value) {if(value===undefined)return undefined;shape(value);return structuredClone(value);}
function deepFreeze(v) {if(v&&typeof v==='object'){for(const child of Object.values(v))deepFreeze(child);Object.freeze(v);}return v;}
export const freezeSubsurfaceCavityStorage=value=>value===undefined?undefined:deepFreeze(value);
export const clearSubsurfaceCavityRun=value=>value===undefined?undefined:{...value,lastRun:null};
export function sameSubsurfaceCavityParameters(a,b) {
  if(a===undefined||b===undefined)return a===b;
  shape(a);shape(b);
  const parameters=v=>({...v,profiles:v.profiles.map(p=>({...p,cavities:p.cavities.map(c=>{const result={...c};delete result.waterM3;return result;})})),lastRun:null});
  return sameSubsurfaceCavityStorage(parameters(a),parameters(b));
}
export function validateSubsurfaceCavityStorage(value,state) {
  shape(value);readSubsurfaceCavitySourceComponent(state,'subsurfaceCavityStorage');const structure=readSubsurfaceCavitySourceComponent(state,'subsurfaceStructure');
  if(!state?.subsurface)invalid('missing fixed column bank');validateSubsurface(state.subsurface,state.world);
  for(const history of [value.lastEdit,value.lastTransfer].filter(Boolean))if(!state.subsurface.columnIds.includes(history.columnId)||history.revision>state.revision||ticks(history.ticks)>state.clock.ticks)invalid('history source state');
  if(value.profiles.length) {const f=state.subsurfaceFlow;if(!(f?.schemaVersion===2&&f.modelVersion==='fixed-column-head-exchange-test-v1'||f?.schemaVersion===3&&f.modelVersion==='fixed-column-network-head-test-v1'))invalid('requires configured head or network flow');if(!structure)invalid('requires authored cavity geometry');validateSubsurfaceStructure(structure,state);}
  for(const entry of getSubsurfaceCavityEntries(value)) {
    const p=structure.profiles.find(p=>p.columnId===entry.columnId),actual=p?.cavities.find(c=>c.id===entry.cavityId),c=entry.cavity;
    if(!actual||SUBSURFACE_CAVITY_GEOMETRY_KEYS.some(k=>!Object.is(actual[k],c[k])))invalid('authored cavity binding; drain and detach before changing geometry');
    if(c.capacityM3>getSubsurfaceStructureCavityVolumeM3(p,actual,state.world.radius))invalid('explicit capacity exceeds geometric cavity volume');
    const columnIndex=state.subsurface.columnIds.indexOf(entry.columnId),reference=state.subsurface.topElevationM[columnIndex]-c.bottomDepthM;
    if(!Number.isFinite(reference)||!Number.isFinite(reference+c.capacityM3/c.complianceM2))invalid('equivalent head overflow');
  }
  if(value.lastRun!==null)validateCavityRun(value,state);return value;
}
function validateCavityRun(value,state) {
  const r=value.lastRun,bankRun=state.subsurfaceFlow?.lastRun;
  if(!bankRun||['seconds','substeps','startTicks','endTicks','sourceRevision','revision'].some(k=>!Object.is(r[k],bankRun[k]))||ticks(r.endTicks)!==state.clock.ticks||r.revision>state.revision)invalid('cavity and bank run identity');
  const entries=getSubsurfaceCavityEntries(value),config=state.subsurfaceFlow.config;
  for(let i=0;i<entries.length;i++) {
    const e=entries[i],c=e.cavity,initial=r.initialWaterM3[i],incoming=cavityFlowSum([r.upperToCavityM3[i],r.lowerToCavityM3[i]]),outgoing=cavityFlowSum([r.cavityToUpperM3[i],r.cavityToLowerM3[i]]);
    if(initial>c.capacityM3||!Number.isFinite(c.capacityM3*r.substeps)||incoming>c.capacityM3*r.substeps+subsurfaceTransferTolerance(incoming,c.capacityM3*r.substeps)||outgoing>c.capacityM3*r.substeps+subsurfaceTransferTolerance(outgoing,c.capacityM3*r.substeps))invalid('cavity gross capacity budget');
    if(r.substeps===0&&(incoming!==0||outgoing!==0)||r.substeps===1&&(outgoing>initial+subsurfaceTransferTolerance(outgoing,initial)||incoming>c.capacityM3-initial+subsurfaceTransferTolerance(incoming,c.capacityM3-initial)))invalid('cavity old-storage budget');
    close(incoming-outgoing,c.waterM3-initial,Math.max(incoming,outgoing));
    const area=getSimulationTileArea(e.columnId,state.world.radius);
    for(const layer of [0,1]) {
      const g=layer?c.lowerConductanceM2PerSecond:c.upperConductanceM2PerSecond,forward=r[layer?'lowerToCavityM3':'upperToCavityM3'][i],reverse=r[layer?'cavityToLowerM3':'cavityToUpperM3'][i];
      if(g===0&&(forward!==0||reverse!==0))invalid('zero-conductance cavity transfer');
      const depth=layer?30:5,storativity=layer?config.lowerStorativity:config.upperStorativity,bankPsi=SUBSURFACE_LAYERS[layer].thicknessM*SUBSURFACE_LAYERS[layer].porosity/storativity;
      const offset=c.bottomDepthM-depth,maxDifference=Math.max(Math.abs(offset+bankPsi),Math.abs(offset-c.capacityM3/c.complianceM2)),bound=g*maxDifference*r.seconds;
      if(!Number.isFinite(area)||!Number.isFinite(bound)||forward+reverse>bound+8*Number.EPSILON*Math.max(bound,initial,state.subsurface.waterM3[2*state.subsurface.columnIds.indexOf(e.columnId)+layer]))invalid('cavity integrated rate bound');
    }
  }
}
function source(base) {
  const get=key=>readSubsurfaceCavitySourceComponent(base,key),cavity=get('subsurfaceCavityStorage'),structure=get('subsurfaceStructure'),hydraulics=get('subsurfaceHydraulics'),fractures=get('subsurfaceFractureHydraulics');
  if(structure!==undefined)validateSubsurfaceStructure(structure,base);
  return {base,revision:base.revision,grid:base.grid,fields:base.fields,clock:base.clock,ledger:base.ledger,bank:base.subsurface,cavity,structure,hydraulics,fractures,
    snapshots:[cloneSubsurfaceCavityStorage(cavity),structure===undefined?undefined:structuredClone(structure),cloneSubsurfaceHydraulics(hydraulics),cloneSubsurfaceFractureHydraulics(fractures)]};
}
function save(base,cavityStorage,bank,kind) {const token=Object.freeze({kind:'prepared-subsurface-cavity-storage-v1'});plans.set(token,{...source(base),...(kind==='drain'?{bankSnapshot:cloneSubsurface(base.subsurface)}:{}),cavityStorage:freezeSubsurfaceCavityStorage(cloneSubsurfaceCavityStorage(cavityStorage)),replacementBank:bank,kind});return token;}
export function prepareSubsurfaceCavityStoragePlan(base,replacement) {
  const current=readSubsurfaceCavitySourceComponent(base,'subsurfaceCavityStorage');if(!counter(base.revision)||base.revision===Number.MAX_SAFE_INTEGER)invalid('physical revision budget');
  validateSubsurfaceCavityStorage(replacement,{...base,revision:base.revision+1});const e=replacement.lastEdit;
  if(e.sourceRevision!==base.revision||e.revision!==base.revision+1||e.ticks!==String(base.clock.ticks)||replacement.lastRun!==null||!sameSubsurfaceCavityStorage(current?.lastTransfer??null,replacement.lastTransfer))invalid('prepared edit identity');
  const old=getSubsurfaceCavityEntries(current),next=getSubsurfaceCavityEntries(replacement),related=v=>v.columnId===e.columnId&&v.cavityId===e.cavityId;
  if(!sameSubsurfaceCavityStorage(old.filter(v=>!related(v)),next.filter(v=>!related(v))))invalid('prepared edit changed unrelated cavities');
  const before=old.find(related)?.cavity,after=next.find(related)?.cavity;
  if(e.kind==='remove-cavity'&&(!before||before.waterM3!==0)||e.kind==='set-cavity'&&after.waterM3!==(before?.waterM3??0))invalid('edits cannot add or discard stored water');
  return save(base,replacement,base.subsurface,'edit');
}
export function prepareSubsurfaceCavityDrainPlan(base,{columnId,cavityId,layer}) {
  const current=readSubsurfaceCavitySourceComponent(base,'subsurfaceCavityStorage'),owned=cloneSubsurfaceCavityStorage(current),entry=getSubsurfaceCavityEntries(owned).find(e=>e.columnId===columnId&&e.cavityId===cavityId);
  if(!entry||!['upper','lower'].includes(layer)||!cavityLayerOverlaps(entry.cavity,layer))invalid('manual drain requires an overlapping layer');
  const water=entry.cavity.waterM3;if(!(water>0)||base.revision===Number.MAX_SAFE_INTEGER)invalid('manual drain requires positive water and revision budget');
  const bank=cloneSubsurface(base.subsurface),index=2*bank.columnIds.indexOf(columnId)+(layer==='lower'?1:0),area=getSimulationTileArea(columnId,base.world.radius),setting=SUBSURFACE_LAYERS[layer==='lower'?1:0],capacity=area*setting.thicknessM*setting.porosity;
  if(water>capacity-bank.waterM3[index])invalid('manual drain receiver lacks room');const next=bank.waterM3[index]+water,actual=next-bank.waterM3[index];
  if(!(actual>0)||next>capacity)invalid('manual drain transfer is not representable');close(water,actual);bank.waterM3[index]=next;entry.cavity.waterM3=0;
  owned.lastRun=null;owned.lastTransfer={columnId,cavityId,layer,requestedM3:water,movedM3:water,sourceRevision:base.revision,revision:base.revision+1,ticks:String(base.clock.ticks)};
  validateSubsurfaceCavityStorage(owned,{...base,subsurface:bank,revision:base.revision+1,subsurfaceFlow:{...base.subsurfaceFlow,lastRun:null}});return save(base,owned,bank,'drain');
}
export function resolveSubsurfaceCavityStoragePlan(plan,base) {
  const r=plans.get(plan);if(!r)invalid('unprepared cavity transaction');const now=source(base);
  if(['base','revision','grid','fields','clock','ledger','bank','cavity','structure','hydraulics','fractures'].some(k=>r[k]!==now[k])||r.snapshots.some((v,i)=>!sameSubsurfaceCavityStorage(v,now.snapshots[i]))||r.bankSnapshot!==undefined&&!sameSubsurface(r.bankSnapshot,base.subsurface))invalid('forged or stale cavity storage plan');
  return {cavityStorage:r.cavityStorage,bank:r.kind==='drain'?cloneSubsurface(r.replacementBank):r.replacementBank,kind:r.kind};
}
