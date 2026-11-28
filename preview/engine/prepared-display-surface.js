/** Private owned display snapshots. This capability only avoids repeated
 * validation of its own immutable-by-ownership data, never caller arrays. */
import { DEFAULT_WORLD,validateWorldConfig } from './world-core.js';
import { SIMULATION_SURFACE_VERSION,validateSimulationSurface,sampleSurfaceOffset,surfaceOffsetGradient } from './simulation-surface.js';
import { planSurfaceUpdate } from './surface-update.js';

const records=new WeakMap();
const typedPrototype=Object.getPrototypeOf(Float64Array.prototype);
const typedLength=Object.getOwnPropertyDescriptor(typedPrototype,'length').get;
const typedBuffer=Object.getOwnPropertyDescriptor(typedPrototype,'buffer').get;
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const invalid=reason=>{throw new TypeError(`Invalid prepared display surface: ${reason}.`);};
function data(value,allowed,required=allowed) {
  if(!plain(value))invalid('plain own metadata');
  const descriptors=Object.getOwnPropertyDescriptors(value),keys=Reflect.ownKeys(descriptors);
  if(keys.some(key=>typeof key!=='string'||!allowed.includes(key))||required.some(key=>!Object.hasOwn(descriptors,key))
    ||keys.some(key=>!descriptors[key].enumerable||!Object.hasOwn(descriptors[key],'value')))invalid('closed own metadata without accessors');
  const captured={};for(const key of keys)captured[key]=descriptors[key].value;return captured;
}
function worldCopy(input=DEFAULT_WORLD) {
  const captured=data(input,['schemaVersion','radius','seed','heightScale'],[]);
  return Object.freeze(validateWorldConfig(captured));
}
function owned(token) {const record=records.get(token);if(!record)invalid('private capability required');return record;}
function sameWorld(a,b) {return a.radius===b.radius&&a.seed===b.seed&&a.heightScale===b.heightScale&&a.schemaVersion===b.schemaVersion;}
function cloneSnapshot(snapshot) {
  return snapshot===null?null:{version:snapshot.version,level:snapshot.level,world:{...snapshot.world},revision:snapshot.revision,values:new Float64Array(snapshot.values),maxAbsOffset:snapshot.maxAbsOffset};
}
/** Capture synchronously before callbacks or await, then validate that copy.
 * SharedArrayBuffer cannot provide this single-thread ownership contract. */
export function prepareDisplaySurface(raw,config=DEFAULT_WORLD) {
  const world=worldCopy(config);let snapshot=null;
  if(raw!==null&&raw!==undefined) {
    const captured=data(raw,['version','level','world','revision','values','maxAbsOffset']);
    const surfaceWorld=data(captured.world,['schemaVersion','radius','seed','heightScale'],['radius','seed','heightScale']);
    if(captured.version!==SIMULATION_SURFACE_VERSION||!Number.isInteger(captured.level)||captured.level<0||captured.level>7)invalid('bounded surface version and level');
    const values=captured.values;
    if(!ArrayBuffer.isView(values)||Object.getPrototypeOf(values)!==Float64Array.prototype)invalid('ordinary Float64Array values');
    const buffer=typedBuffer.call(values),length=typedLength.call(values),expected=6*(2**captured.level+1)**2;
    if(!(buffer instanceof ArrayBuffer)||length!==expected)invalid('bounded non-shared, attached values');
    // The typed-array constructor copies internal numeric elements, without
    // species, iterator, indexed accessor or source metadata callbacks.
    let copy;try{copy=new Float64Array(values);}catch{invalid('attached values');}
    snapshot={version:captured.version,level:captured.level,world:surfaceWorld,revision:captured.revision,values:copy,maxAbsOffset:captured.maxAbsOffset};
    validateSimulationSurface(snapshot,world);
    Object.freeze(snapshot.world);Object.freeze(snapshot);
  }
  const token=Object.freeze({kind:'prepared-display-surface-capability-v1'});
  const sampler=Object.freeze({hasSurface:snapshot!==null,
    offset:direction=>sampleSurfaceOffset(snapshot,direction),
    gradient:(direction,out)=>surfaceOffsetGradient(snapshot,direction,out)});
  const metadata=Object.freeze({world,level:snapshot?.level??null,revision:snapshot?.revision??null,valueBytes:snapshot?.values.byteLength??0,hasSurface:snapshot!==null});
  records.set(token,{world,snapshot,sampler,metadata});return token;
}
/** Only scalar metadata and closures escape; private Float64 values never do. */
export function resolvePreparedDisplaySurfaceSampler(token,config=DEFAULT_WORLD) {
  const record=owned(token),world=worldCopy(config);
  if(!sameWorld(record.world,world))throw new RangeError('Prepared display surface belongs to another world.');
  return record.sampler;
}
/** A new caller-owned packet for each Worker boundary; never the hidden copy. */
export function exportPreparedDisplaySurface(token) {return cloneSnapshot(owned(token).snapshot);}
export function inspectPreparedDisplaySurface(token) {return owned(token).metadata;}
/** Existing dependency logic observes two owned epoch snapshots. */
export function planPreparedSurfaceUpdate(previousToken,nextToken,input={}) {
  const previous=owned(previousToken),next=owned(nextToken),options=data(input,['samePartition'],[]);
  if(Object.hasOwn(options,'samePartition')&&typeof options.samePartition!=='boolean')invalid('samePartition boolean');
  return planSurfaceUpdate(previous.snapshot,next.snapshot,options);
}
