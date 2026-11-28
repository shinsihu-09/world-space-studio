/** Optional authored structural blueprint; no excavation or hydraulic coupling. */
import { validateSubsurface } from './subsurface-contract.js';
import { getTileBounds } from './world-core.js';
export const SUBSURFACE_STRUCTURE_MODEL_VERSION='fixed-column-authored-structure-v1';
export const SUBSURFACE_STRUCTURE_COORDINATE_SYSTEM='fixed-column-face-uv-depth-m-v1';
export const SUBSURFACE_STRUCTURE_COUPLING='geometry-only-no-water-capacity-or-rock-mass-coupling-v1';
export const SUBSURFACE_STRUCTURE_MATERIALS=Object.freeze(['unclassified','sediment','rock']);
export const MAX_SUBSURFACE_STRUCTURE_PROFILES=64,MAX_SUBSURFACE_STRUCTURE_STRATA=8,MAX_SUBSURFACE_STRUCTURE_FRACTURES=4,MAX_SUBSURFACE_STRUCTURE_CAVITIES=4;
const plans=new WeakMap();
const invalid=message=>{throw new RangeError(`Invalid subsurface structure: ${message}.`);};
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
function keys(value,names,name){if(!plain(value)||Reflect.ownKeys(value).some(key=>typeof key!=='string')||Object.values(Object.getOwnPropertyDescriptors(value)).some(d=>!d.enumerable||!Object.hasOwn(d,'value'))||Object.keys(value).sort().join('|')!==[...names].sort().join('|'))invalid(name);}
function dense(value,max,name){if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length>max||Reflect.ownKeys(value).length!==value.length+1)invalid(name);for(let i=0;i<value.length;i++){const d=Object.getOwnPropertyDescriptor(value,String(i));if(!d||!d.enumerable||!Object.hasOwn(d,'value'))invalid(name);}}
function number(value,name){if(typeof value!=='number'||!Number.isFinite(value)||Object.is(value,-0))invalid(name);return value;}
function interval(a,b,min,max,name,strict=false){number(a,name);number(b,name);if(!(a<b)||(strict?a<=min||b>=max:a<min||b>max))invalid(name);}
function identity(value,name){if(typeof value!=='string'||!/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(value))invalid(name);}
function label(value){if(typeof value!=='string'||value.length<1||value.length>48||/[\u0000-\u001f\u007f]/.test(value))invalid('feature label');}
function feature(value){identity(value.id,'feature id');label(value.label);}
function counter(value,name,min=0){if(!Number.isSafeInteger(value)||value<min)invalid(name);}
const rawDot=(a,b)=>1+a[0]*b[0]+a[1]*b[1];
const rawNorm=a=>Math.hypot(1,a[0],a[1]);
function rawTriangleArea(a,b,c,determinant){const na=rawNorm(a),nb=rawNorm(b),nc=rawNorm(c);return 2*Math.atan2(determinant,na*nb*nc+rawDot(a,b)*nc+rawDot(b,c)*na+rawDot(c,a)*nb);}
/** Exact spherical-quad solid angle and radial-shell integral of the authored
 * cavity boundary, not removed rock mass or added liquid storage. */
export function getSubsurfaceStructureCavityVolumeM3(profile,cavity,radius){
  const bounds=getTileBounds(profile.columnId),spanU=bounds.uMax-bounds.uMin,spanV=bounds.vMax-bounds.vMin;
  // Canonical interval widths retain tiny authored patches even when adding
  // them to a large face-coordinate offset would round both corners together.
  const du=spanU*(cavity.uMax-cavity.uMin),dv=spanV*(cavity.vMax-cavity.vMin),u0=bounds.uMin+spanU*cavity.uMin,u1=bounds.uMin+spanU*cavity.uMax,v0=bounds.vMin+spanV*cavity.vMin,v1=bounds.vMin+spanV*cavity.vMax;
  const q=[[u0,v0],[u1,v0],[u1,v1],[u0,v1]],determinant=du*dv;
  // Every cube face differs only by an orthogonal permutation/sign mapping,
  // so unnormalized [1,u,v] rays share this positive solid-angle expression.
  const solidAngle=rawTriangleArea(q[0],q[1],q[2],determinant)+rawTriangleArea(q[0],q[2],q[3],determinant);
  const outer=radius+profile.topElevationM-cavity.topDepthM,inner=radius+profile.topElevationM-cavity.bottomDepthM,thickness=cavity.bottomDepthM-cavity.topDepthM;
  const value=solidAngle*thickness*((outer*outer+outer*inner+inner*inner)/3);
  if(!Number.isFinite(value)||!(value>0)||!Number.isFinite(solidAngle)||!(solidAngle>0))invalid('cavity geometry volume is not representable');return value;
}
export function validateSubsurfaceStructureProfile(profile,state,{canonical=true}={}){
  keys(profile,['columnId','topElevationM','strata','fractures','cavities'],'profile keys');
  const bank=state.subsurface,index=bank?.columnIds.indexOf(profile.columnId);if(!Number.isInteger(index)||index<0||!Object.is(profile.topElevationM,bank.topElevationM[index]))invalid('fixed column anchor');
  dense(profile.strata,MAX_SUBSURFACE_STRUCTURE_STRATA,'strata');if(!profile.strata.length)invalid('empty strata partition');
  const ids=new Set();let depth=0;
  for(const stratum of profile.strata){keys(stratum,['id','label','material','topDepthM','bottomDepthM'],'stratum keys');feature(stratum);if(ids.has(stratum.id))invalid('duplicate stratum id');ids.add(stratum.id);if(!SUBSURFACE_STRUCTURE_MATERIALS.includes(stratum.material))invalid('stratum material');interval(stratum.topDepthM,stratum.bottomDepthM,0,50,'stratum depth');if(stratum.topDepthM!==depth)invalid('strata partition gap or overlap');depth=stratum.bottomDepthM;}
  if(depth!==50)invalid('strata must partition the complete fixed 0..50m support');
  dense(profile.fractures,MAX_SUBSURFACE_STRUCTURE_FRACTURES,'fractures');let previous='';const fractureIds=new Set();
  for(const fracture of profile.fractures){keys(fracture,['id','label','axis','coordinate','start','end','topDepthM','bottomDepthM'],'fracture keys');feature(fracture);if(fractureIds.has(fracture.id)||canonical&&fracture.id<=previous)invalid('fracture id order');fractureIds.add(fracture.id);previous=fracture.id;if(!['u','v'].includes(fracture.axis))invalid('fracture axis');number(fracture.coordinate,'fracture coordinate');if(fracture.coordinate<=0||fracture.coordinate>=1)invalid('fracture interior plane');interval(fracture.start,fracture.end,0,1,'fracture trace');interval(fracture.topDepthM,fracture.bottomDepthM,0,50,'fracture depth');}
  dense(profile.cavities,MAX_SUBSURFACE_STRUCTURE_CAVITIES,'cavities');previous='';let totalVolume=0;const cavityIds=new Set();
  for(let i=0;i<profile.cavities.length;i++){
    const cavity=profile.cavities[i];keys(cavity,['id','label','uMin','uMax','vMin','vMax','topDepthM','bottomDepthM'],'cavity keys');feature(cavity);if(cavityIds.has(cavity.id)||canonical&&cavity.id<=previous)invalid('cavity id order');cavityIds.add(cavity.id);previous=cavity.id;interval(cavity.uMin,cavity.uMax,0,1,'cavity u',true);interval(cavity.vMin,cavity.vMax,0,1,'cavity v',true);interval(cavity.topDepthM,cavity.bottomDepthM,0,50,'cavity depth',true);
    for(let j=0;j<i;j++){const other=profile.cavities[j],separate=cavity.uMax<other.uMin||other.uMax<cavity.uMin||cavity.vMax<other.vMin||other.vMax<cavity.vMin||cavity.bottomDepthM<other.topDepthM||other.bottomDepthM<cavity.topDepthM;if(!separate)invalid('cavities overlap or touch');}
    totalVolume+=getSubsurfaceStructureCavityVolumeM3(profile,cavity,state.world.radius);if(!Number.isFinite(totalVolume))invalid('cavity geometry volume total overflow');
  }
  return profile;
}
export function validateSubsurfaceStructure(value,state){
  if(value===undefined)return value;
  keys(value,['schemaVersion','modelVersion','coordinateSystem','coupling','profiles','lastEdit'],'metadata keys');
  if(value.schemaVersion!==1||value.modelVersion!==SUBSURFACE_STRUCTURE_MODEL_VERSION||value.coordinateSystem!==SUBSURFACE_STRUCTURE_COORDINATE_SYSTEM||value.coupling!==SUBSURFACE_STRUCTURE_COUPLING||!state?.subsurface)invalid('model or missing fixed bank');
  validateSubsurface(state.subsurface,state.world);dense(value.profiles,MAX_SUBSURFACE_STRUCTURE_PROFILES,'profiles');let previous='';
  for(const profile of value.profiles){validateSubsurfaceStructureProfile(profile,state);if(profile.columnId<=previous)invalid('profile column order');previous=profile.columnId;}
  const edit=value.lastEdit;keys(edit,['kind','columnId','sourceRevision','revision','ticks'],'last edit keys');if(!['replace-profile','remove-profile'].includes(edit.kind)||!state.subsurface.columnIds.includes(edit.columnId))invalid('last edit target');counter(edit.sourceRevision,'edit physical source revision');counter(edit.revision,'structural edit revision',1);if(edit.sourceRevision>state.revision||typeof edit.ticks!=='string'||!/^(0|[1-9]\d*)$/.test(edit.ticks)||edit.ticks.length>100||BigInt(edit.ticks)>state.clock.ticks)invalid('edit source time or physical revision');if(edit.kind==='replace-profile'&&!value.profiles.some(profile=>profile.columnId===edit.columnId)||edit.kind==='remove-profile'&&value.profiles.some(profile=>profile.columnId===edit.columnId))invalid('last edit profile presence');return value;
}
function deepFreeze(value){if(value&&typeof value==='object'){for(const child of Object.values(value))deepFreeze(child);Object.freeze(value);}return value;}
export function freezeSubsurfaceStructure(value){return value===undefined?undefined:deepFreeze(value);}
export function cloneSubsurfaceStructure(value){return value===undefined?undefined:structuredClone(value);}
export function sameSubsurfaceStructure(a,b){return a===b||JSON.stringify(a)===JSON.stringify(b);}
export function prepareSubsurfaceStructurePlan(base,replacement){
  if(!replacement)invalid('missing structure edit replacement');
  validateSubsurfaceStructure(replacement,base);const owned=freezeSubsurfaceStructure(cloneSubsurfaceStructure(replacement));
  const target=owned.lastEdit.columnId,oldProfiles=base.subsurfaceStructure?.profiles??[],oldOther=oldProfiles.filter(profile=>profile.columnId!==target),newOther=owned.profiles.filter(profile=>profile.columnId!==target);
  if(JSON.stringify(oldOther)!==JSON.stringify(newOther)||owned.lastEdit.kind==='remove-profile'&&!oldProfiles.some(profile=>profile.columnId===target))invalid('prepared edit changed unrelated profiles');
  const previous=base.subsurfaceStructure?.lastEdit?.revision??0;if(previous===Number.MAX_SAFE_INTEGER||owned.lastEdit.revision!==previous+1||owned.lastEdit.sourceRevision!==base.revision||owned.lastEdit.ticks!==base.clock.ticks.toString())invalid('prepared edit identity');
  const token=Object.freeze({kind:'prepared-subsurface-structure-edit-v1'});plans.set(token,{base,revision:base.revision,world:base.world,grid:base.grid,fields:base.fields,clock:base.clock,ledger:base.ledger,bank:base.subsurface,structure:base.subsurfaceStructure,previous,owned});return token;
}
export function resolveSubsurfaceStructurePlan(plan,base){const record=plans.get(plan);if(!record||record.base!==base||record.revision!==base.revision||record.world!==base.world||record.grid!==base.grid||record.fields!==base.fields||record.clock!==base.clock||record.ledger!==base.ledger||record.bank!==base.subsurface||record.structure!==base.subsurfaceStructure||(base.subsurfaceStructure?.lastEdit?.revision??0)!==record.previous)invalid('forged or stale edit plan');return record.owned;}
