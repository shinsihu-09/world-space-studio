/** Optional project routing law, independent of observed geology or pressure. */
import { SUBSURFACE_LAYERS, validateSubsurface, cloneSubsurface, freezeSubsurface, sameSubsurface, subsurfaceTransferTolerance } from './subsurface-contract.js';
import { getSimulationTileArea } from './simulation-grid.js';
import { getSubsurfaceNetworkGeometry } from './subsurface-network-geometry.js';
import { secondsToTicks } from './simulation-contract.js';
import { validateSubsurfaceFlowWorkspaceIdentity, getSubsurfaceFlowWorkspacePlanSnapshot } from './subsurface-flow.js';
import { prepareSubsurfaceHydraulicConductivities, cloneSubsurfaceHydraulics, sameSubsurfaceHydraulics, readSubsurfaceHydraulicSourceComponent } from './subsurface-hydraulics-contract.js';
import { prepareSubsurfaceFractureConductances, cloneSubsurfaceFractureHydraulics, addSubsurfaceFractureConductance } from './subsurface-fracture-hydraulics-contract.js';
import { cloneSubsurfaceCavityStorage,freezeSubsurfaceCavityStorage,validateSubsurfaceCavityStorage,getSubsurfaceCavityEntries,sameSubsurfaceCavityParameters,SUBSURFACE_CAVITY_FLOW_KEYS } from './subsurface-cavity-storage-contract.js';
export const SUBSURFACE_FLOW_MODEL_VERSION = 'fixed-column-downward-routing-test-v1';
export const DEFAULT_SUBSURFACE_FLOW_CONFIG = Object.freeze({ enabled: false, surfaceInfiltrationMmPerHour: 1, upperDrainagePerSecond: 1 / 86400 });
export const SUBSURFACE_HEAD_FLOW_MODEL_VERSION = 'fixed-column-head-exchange-test-v1';
export const DEFAULT_SUBSURFACE_HEAD_FLOW_CONFIG = Object.freeze({ enabled: false, surfaceConductivityMmPerHour: 1, interlayerConductivityMmPerHour: 1, upperStorativity: 0.01, lowerStorativity: 0.01 });
export const SUBSURFACE_NETWORK_FLOW_MODEL_VERSION = 'fixed-column-network-head-test-v1';
export const DEFAULT_SUBSURFACE_NETWORK_FLOW_CONFIG = Object.freeze({...DEFAULT_SUBSURFACE_HEAD_FLOW_CONFIG, lateralConductivityMmPerHour: 1});
const CONFIG_KEYS = Object.keys(DEFAULT_SUBSURFACE_FLOW_CONFIG), HEAD_CONFIG_KEYS = Object.keys(DEFAULT_SUBSURFACE_HEAD_FLOW_CONFIG), NETWORK_CONFIG_KEYS = Object.keys(DEFAULT_SUBSURFACE_NETWORK_FLOW_CONFIG);
const RUN_KEYS = ['seconds', 'substeps', 'startTicks', 'endTicks', 'sourceRevision', 'revision', 'columnIds', 'initialWaterM3', 'surfaceToUpperM3', 'upperToLowerM3'];
const HEAD_RUN_KEYS = [...RUN_KEYS, 'upperToSurfaceM3', 'lowerToUpperM3'];
const NETWORK_RUN_KEYS = [...HEAD_RUN_KEYS, 'lateralLinkIds', 'lateralForwardM3', 'lateralReverseM3'];
const plans = new WeakMap();
const invalid = name => { throw new RangeError(`Invalid subsurface flow: ${name}.`); };
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function keys(value, expected, name) {
  if (!plain(value) || Reflect.ownKeys(value).some(key => typeof key !== 'string') || Object.values(Object.getOwnPropertyDescriptors(value)).some(d => !d.enumerable || !Object.hasOwn(d, 'value'))
    || Object.keys(value).sort().join('|') !== [...expected].sort().join('|')) invalid(name);
}
function dense(value, count, name) {
  if (!Array.isArray(value) || value.length !== count || Reflect.ownKeys(value).length !== count + 1) invalid(name);
  for (let i = 0; i < count; i++) { const d = Object.getOwnPropertyDescriptor(value, String(i)); if (!d || !d.enumerable || !Object.hasOwn(d, 'value')) invalid(name); }
}
function nonnegative(value, name) { if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || Object.is(value, -0)) invalid(name); return value; }
function counter(value, name) { if (!Number.isSafeInteger(value) || value < 0) invalid(name); }
function ticks(value, name) { if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value) || value.length > 100) invalid(name); return BigInt(value); }
export function subsurfaceFlowSum(values) { let sum = 0, correction = 0; for (const value of values) { const next = sum + value; correction += Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum; sum = next; } return sum + correction; }
export function assertSubsurfaceFlowClose(expected, actual, scale = Math.max(Math.abs(expected), Math.abs(actual))) {
  if (!Number.isFinite(expected) || !Number.isFinite(actual) || Math.abs(expected - actual) > subsurfaceTransferTolerance(scale, scale)) invalid('transfer-sized local closure');
}
function exactJSON(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
export function validateSubsurfaceFlowConfig(input = DEFAULT_SUBSURFACE_FLOW_CONFIG) {
  if (!plain(input) || Reflect.ownKeys(input).some(key => typeof key !== 'string' || !CONFIG_KEYS.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(input)).some(d => !d.enumerable || !Object.hasOwn(d, 'value'))) invalid('config keys');
  const result = { ...DEFAULT_SUBSURFACE_FLOW_CONFIG, ...input };
  if (typeof result.enabled !== 'boolean') invalid('enabled');
  nonnegative(result.surfaceInfiltrationMmPerHour, 'surface rate'); nonnegative(result.upperDrainagePerSecond, 'upper drainage rate');
  if (result.surfaceInfiltrationMmPerHour > 10000 || result.upperDrainagePerSecond > 1) invalid('config range');
  return Object.freeze(result);
}
export function validateSubsurfaceHeadFlowConfig(input = DEFAULT_SUBSURFACE_HEAD_FLOW_CONFIG) {
  if (!plain(input) || Reflect.ownKeys(input).some(key => typeof key !== 'string' || !HEAD_CONFIG_KEYS.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(input)).some(d => !d.enumerable || !Object.hasOwn(d, 'value'))) invalid('head config keys');
  const result = {...DEFAULT_SUBSURFACE_HEAD_FLOW_CONFIG, ...input};
  if (typeof result.enabled !== 'boolean') invalid('head enabled');
  for (const key of ['surfaceConductivityMmPerHour', 'interlayerConductivityMmPerHour']) { nonnegative(result[key], key); if (result[key] > 10000) invalid('head conductivity range'); }
  for (const key of ['upperStorativity', 'lowerStorativity']) if (typeof result[key] !== 'number' || !Number.isFinite(result[key]) || result[key] < 1e-6 || result[key] > 1) invalid('head storativity range');
  return Object.freeze(result);
}
export function validateSubsurfaceNetworkFlowConfig(input = DEFAULT_SUBSURFACE_NETWORK_FLOW_CONFIG) {
  if (!plain(input) || Reflect.ownKeys(input).some(key => typeof key !== 'string' || !NETWORK_CONFIG_KEYS.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(input)).some(d => !d.enumerable || !Object.hasOwn(d, 'value'))) invalid('network config keys');
  const result = {...DEFAULT_SUBSURFACE_NETWORK_FLOW_CONFIG, ...input}, shared = Object.fromEntries(HEAD_CONFIG_KEYS.map(key=>[key,result[key]]));
  validateSubsurfaceHeadFlowConfig(shared); nonnegative(result.lateralConductivityMmPerHour, 'lateral conductivity');
  if (result.lateralConductivityMmPerHour > 10000) invalid('lateral conductivity range');
  return Object.freeze(result);
}
function sameGeometry(a, b) {
  if (!a || !b || a.schemaVersion !== b.schemaVersion || a.modelVersion !== b.modelVersion || a.geometry !== b.geometry || !exactJSON(a.layers, b.layers) || !exactJSON(a.columnIds, b.columnIds)
    || a.topElevationM.length !== b.topElevationM.length) return false;
  for (let i = 0; i < a.topElevationM.length; i++) if (!Object.is(a.topElevationM[i], b.topElevationM[i])) return false;
  return true;
}
function validateRun(run, state, config, headModel = false, networkModel = false) {
  keys(run, networkModel ? NETWORK_RUN_KEYS : headModel ? HEAD_RUN_KEYS : RUN_KEYS, 'run keys');
  if (typeof run.seconds !== 'number' || !Number.isFinite(run.seconds) || run.seconds <= 0 || run.seconds > 86400) invalid('run duration');
  counter(run.substeps, 'substeps');
  const start = ticks(run.startTicks, 'start ticks'), end = ticks(run.endTicks, 'end ticks');
  if (end - start !== secondsToTicks(run.seconds) || end !== state.clock.ticks) invalid('run interval');
  if (headModel && BigInt(run.substeps) > end - start) invalid('head substep count exceeds microsecond clock resolution');
  counter(run.sourceRevision, 'source revision'); counter(run.revision, 'revision');
  if (run.revision !== run.sourceRevision + 1 || run.revision > state.revision) invalid('run revisions');
  const bank = state.subsurface, count = bank.columnIds.length;
  const cavityStorage=readSubsurfaceHydraulicSourceComponent(state,'subsurfaceCavityStorage'),cavityIn=Array.from({length:2*count},()=>[]),cavityOut=Array.from({length:2*count},()=>[]);
  if(cavityStorage!==undefined) {
    validateSubsurfaceCavityStorage(cavityStorage,{...state,subsurfaceFlow:{...state.subsurfaceFlow,lastRun:run}});
    const cr=cavityStorage.lastRun;if(cr===null)invalid('missing cavity exchange run');
    const entries=getSubsurfaceCavityEntries(cavityStorage);
    for(let j=0;j<entries.length;j++) {const c=bank.columnIds.indexOf(entries[j].columnId);cavityOut[2*c].push(cr.upperToCavityM3[j]);cavityIn[2*c].push(cr.cavityToUpperM3[j]);cavityOut[2*c+1].push(cr.lowerToCavityM3[j]);cavityIn[2*c+1].push(cr.cavityToLowerM3[j]);}
  }
  dense(run.columnIds, count, 'run column ids'); dense(run.initialWaterM3, 2 * count, 'initial water'); dense(run.surfaceToUpperM3, count, 'surface to upper'); dense(run.upperToLowerM3, count, 'upper to lower');
  if (headModel) { dense(run.upperToSurfaceM3, count, 'upper to surface'); dense(run.lowerToUpperM3, count, 'lower to upper'); }
  let lateralIn, lateralOut;
  if (networkModel) {
    const {links} = getSubsurfaceNetworkGeometry(state,{claimPreparation:false});
    dense(run.lateralLinkIds,links.length,'lateral link ids'); dense(run.lateralForwardM3,links.length,'lateral forward'); dense(run.lateralReverseM3,links.length,'lateral reverse');
    lateralIn = Array.from({length:2*count},()=>[]); lateralOut = Array.from({length:2*count},()=>[]);
    for (let l = 0; l < links.length; l++) {
      const link = links[l], a = 2*link.aColumnIndex+link.layerIndex, b = 2*link.bColumnIndex+link.layerIndex;
      if (run.lateralLinkIds[l] !== link.id) invalid('lateral topology identity');
      const forward = nonnegative(run.lateralForwardM3[l],'lateral forward'), reverse = nonnegative(run.lateralReverseM3[l],'lateral reverse');
      if (run.substeps === 0 && (forward !== 0 || reverse !== 0) || config.lateralConductivityMmPerHour === 0 && (forward !== 0 || reverse !== 0)) invalid('zero-step or zero-conductivity lateral transfer');
      const layer = SUBSURFACE_LAYERS[link.layerIndex], storativity = link.layerIndex === 0 ? config.upperStorativity : config.lowerStorativity;
      const maxPsi = layer.thicknessM*layer.porosity/storativity, topDifference = state.subsurface.topElevationM[link.aColumnIndex]-state.subsurface.topElevationM[link.bColumnIndex];
      const maxDifference = Math.max(Math.abs(topDifference-maxPsi),Math.abs(topDifference+maxPsi));
      const conductance = config.lateralConductivityMmPerHour/3_600_000*link.sharedBoundaryLengthM*link.verticalOverlapM/link.centerDistanceM;
      const bound = conductance*maxDifference*run.seconds;
      if (!Number.isFinite(bound) || forward+reverse > bound+1e-12*Math.max(bound,forward+reverse)) invalid('lateral integrated rate bound');
      lateralOut[a].push(forward); lateralIn[b].push(forward); lateralOut[b].push(reverse); lateralIn[a].push(reverse);
    }
    lateralIn = lateralIn.map(subsurfaceFlowSum); lateralOut = lateralOut.map(subsurfaceFlowSum);
  }

  const authored = headModel && Object.hasOwn(state, 'subsurfaceHydraulics') ? prepareSubsurfaceHydraulicConductivities(state) : null;
  const fractures = headModel && Object.hasOwn(state, 'subsurfaceFractureHydraulics') ? prepareSubsurfaceFractureConductances(state) : null;
  for (let i = 0; i < count; i++) {
    if (run.columnIds[i] !== bank.columnIds[i]) invalid('run fixed columns');
    const area = getSimulationTileArea(bank.columnIds[i], state.world.radius), upper = 2 * i, lower = upper + 1;
    const initialUpper = nonnegative(run.initialWaterM3[upper], 'initial upper'), initialLower = nonnegative(run.initialWaterM3[lower], 'initial lower');
    if (initialUpper > area * SUBSURFACE_LAYERS[0].thicknessM * SUBSURFACE_LAYERS[0].porosity || initialLower > area * SUBSURFACE_LAYERS[1].thicknessM * SUBSURFACE_LAYERS[1].porosity) invalid('initial capacity');
    const down = nonnegative(run.surfaceToUpperM3[i], 'surface transfer'), percolated = nonnegative(run.upperToLowerM3[i], 'layer transfer');
    const returned = headModel ? nonnegative(run.upperToSurfaceM3[i], 'upper return') : 0, raised = headModel ? nonnegative(run.lowerToUpperM3[i], 'lower return') : 0;
    if (run.substeps === 0 && (down !== 0 || percolated !== 0 || returned !== 0 || raised !== 0)) invalid('zero-step transfer');
    if (headModel) {
      const selected = authored?.byColumn.get(bank.columnIds[i]), surfaceK = selected?.surfaceConductivityMmPerHour ?? config.surfaceConductivityMmPerHour,
        interlayerK = selected?.interlayerConductivityMmPerHour ?? config.interlayerConductivityMmPerHour;
      const fracture = fractures?.byColumn.get(bank.columnIds[i]), surfaceFractureG = fracture?.surfaceConductanceM2PerSecond ?? 0,
        interlayerFractureG = fracture?.interlayerConductanceM2PerSecond ?? 0;
      if (surfaceK === 0 && surfaceFractureG === 0 && (down !== 0 || returned !== 0) || interlayerK === 0 && interlayerFractureG === 0 && (percolated !== 0 || raised !== 0)) invalid('zero-conductivity transfer');
      const upperCapacity = area * SUBSURFACE_LAYERS[0].thicknessM * SUBSURFACE_LAYERS[0].porosity, lowerCapacity = area * SUBSURFACE_LAYERS[1].thicknessM * SUBSURFACE_LAYERS[1].porosity;
      const upperBudget = upperCapacity * run.substeps, lowerBudget = lowerCapacity * run.substeps;
      const withinBudget = (value, bound) => Number.isFinite(bound) && value <= bound + 1e-12 * Math.max(value, bound);
      if (!withinBudget(down + raised, upperBudget) || !withinBudget(returned + percolated, upperBudget) || !withinBudget(percolated, lowerBudget) || !withinBudget(raised, lowerBudget)) invalid('gross old-capacity routing budget');
      // Every possible bank head lies in these fixed, capacity-bounded ranges.
      // This bound checks a summary; it does not replay the accepted microsteps.
      const upperHeadMax = SUBSURFACE_LAYERS[0].thicknessM * SUBSURFACE_LAYERS[0].porosity / config.upperStorativity;
      const lowerHeadMax = SUBSURFACE_LAYERS[1].thicknessM * SUBSURFACE_LAYERS[1].porosity / config.lowerStorativity;
      const maximumDifference = Math.max(25 + upperHeadMax, Math.abs(25 - lowerHeadMax));
      const matrixG = interlayerK / 3_600_000 * area / 25;
      if ((selected || interlayerFractureG > 0) && interlayerK > 0 && matrixG === 0) invalid('positive authored conductance is not representable');
      const interlayerG = interlayerFractureG === 0 ? matrixG : addSubsurfaceFractureConductance(matrixG, interlayerFractureG);
      const bound = interlayerG * maximumDifference * run.seconds;
      if (!Number.isFinite(bound) || percolated + raised > bound + 8 * Number.EPSILON * Math.max(bound, initialUpper, initialLower)) invalid('head interlayer rate bound');
      if (run.substeps === 1 && (returned + percolated > initialUpper + 8 * Number.EPSILON * initialUpper || raised > initialLower + 8 * Number.EPSILON * initialLower)) invalid('single-step old-donor budget');
      if (run.substeps === 1 && (down + raised > upperCapacity - initialUpper + 8 * Number.EPSILON * upperCapacity || percolated > lowerCapacity - initialLower + 8 * Number.EPSILON * lowerCapacity)) invalid('single-step old-receiver room');
    } else {
      const surfaceBound = config.surfaceInfiltrationMmPerHour / 3_600_000 * area * run.seconds;
      const drainageFraction = -Math.expm1(-config.upperDrainagePerSecond * run.seconds), drainageBound = (initialUpper + down) * drainageFraction;
      if ((config.surfaceInfiltrationMmPerHour === 0 && down !== 0) || (config.upperDrainagePerSecond === 0 && percolated !== 0)) invalid('zero-rate transfer');
      const rateRoundoff = (bound, stock) => 8 * Number.EPSILON * Math.max(Math.abs(bound), Math.abs(stock));
      if (down > surfaceBound + rateRoundoff(surfaceBound, initialUpper) || percolated > drainageBound + rateRoundoff(drainageBound, initialUpper + down)) invalid('duration-integrated routing rate bound');
    }
    const inUpper = networkModel ? lateralIn[upper] : 0, outUpper = networkModel ? lateralOut[upper] : 0, inLower = networkModel ? lateralIn[lower] : 0, outLower = networkModel ? lateralOut[lower] : 0;
    const cavityInUpper=subsurfaceFlowSum(cavityIn[upper]),cavityOutUpper=subsurfaceFlowSum(cavityOut[upper]),cavityInLower=subsurfaceFlowSum(cavityIn[lower]),cavityOutLower=subsurfaceFlowSum(cavityOut[lower]);
    if (networkModel || cavityStorage!==undefined) {
      const upperCapacity = area*SUBSURFACE_LAYERS[0].thicknessM*SUBSURFACE_LAYERS[0].porosity, lowerCapacity = area*SUBSURFACE_LAYERS[1].thicknessM*SUBSURFACE_LAYERS[1].porosity;
      const upperIn = subsurfaceFlowSum([down,raised,inUpper,cavityInUpper]), upperOut = subsurfaceFlowSum([returned,percolated,outUpper,cavityOutUpper]), lowerIn = subsurfaceFlowSum([percolated,inLower,cavityInLower]), lowerOut = subsurfaceFlowSum([raised,outLower,cavityOutLower]);
      const within = (v,bound) => Number.isFinite(bound) && v <= bound + 1e-12*Math.max(v,bound);
      if (!within(upperIn,upperCapacity*run.substeps) || !within(upperOut,upperCapacity*run.substeps) || !within(lowerIn,lowerCapacity*run.substeps) || !within(lowerOut,lowerCapacity*run.substeps)) invalid('combined network capacity budget');
      if (run.substeps === 1 && (!within(upperOut,initialUpper) || !within(lowerOut,initialLower) || !within(upperIn,upperCapacity-initialUpper) || !within(lowerIn,lowerCapacity-initialLower))) invalid('combined single-step old storage budget');
    }
    const upperChange = bank.waterM3[upper] - initialUpper, lowerChange = bank.waterM3[lower] - initialLower;
    const gross = Math.max(down, returned, percolated, raised, inUpper, outUpper, inLower, outLower,cavityInUpper,cavityOutUpper,cavityInLower,cavityOutLower, Math.abs(upperChange), Math.abs(lowerChange));
    assertSubsurfaceFlowClose(cavityStorage!==undefined?subsurfaceFlowSum([down,raised,inUpper,cavityInUpper,-returned,-percolated,-outUpper,-cavityOutUpper]):networkModel ? subsurfaceFlowSum([down,raised,inUpper,-returned,-percolated,-outUpper]) : down + raised - returned - percolated, upperChange, gross);
    assertSubsurfaceFlowClose(cavityStorage!==undefined?subsurfaceFlowSum([percolated,inLower,cavityInLower,-raised,-outLower,-cavityOutLower]):networkModel ? subsurfaceFlowSum([percolated,inLower,-raised,-outLower]) : percolated - raised, lowerChange, Math.max(percolated, raised, inLower, outLower,cavityInLower,cavityOutLower, Math.abs(lowerChange)));
    if (down === 0 && returned === 0 && percolated === 0 && raised === 0 && inUpper === 0 && outUpper === 0 && inLower === 0 && outLower === 0 && cavityInUpper===0&&cavityOutUpper===0&&cavityInLower===0&&cavityOutLower===0 && (bank.waterM3[upper] !== initialUpper || bank.waterM3[lower] !== initialLower)) invalid('zero-flow column changed');
  }
}
export function validateSubsurfaceFlow(value, state) {
  keys(value, ['schemaVersion', 'modelVersion', 'config', 'lastRun'], 'metadata keys');
  const networkModel = value.schemaVersion === 3 && value.modelVersion === SUBSURFACE_NETWORK_FLOW_MODEL_VERSION, headModel = networkModel || value.schemaVersion === 2 && value.modelVersion === SUBSURFACE_HEAD_FLOW_MODEL_VERSION;
  if ((!headModel && (value.schemaVersion !== 1 || value.modelVersion !== SUBSURFACE_FLOW_MODEL_VERSION)) || !state?.subsurface) invalid('model or missing bank');
  keys(value.config, networkModel ? NETWORK_CONFIG_KEYS : headModel ? HEAD_CONFIG_KEYS : CONFIG_KEYS, 'full config');
  (networkModel ? validateSubsurfaceNetworkFlowConfig : headModel ? validateSubsurfaceHeadFlowConfig : validateSubsurfaceFlowConfig)(value.config);
  if (value.lastRun !== null) { if (!value.config.enabled) invalid('disabled run'); validateRun(value.lastRun, state, value.config, headModel, networkModel); }
  return value;
}
function deepFreeze(value) { if (value && typeof value === 'object' && !ArrayBuffer.isView(value)) { for (const child of Object.values(value)) deepFreeze(child); if (!Object.isFrozen(value)) Object.freeze(value); } return value; }
export function freezeSubsurfaceFlow(value) { if (value !== undefined) deepFreeze(value); return value; }
export function cloneSubsurfaceFlow(value) { return value === undefined ? undefined : structuredClone(value); }
export function validateSubsurfaceFlowTransition(base, result, { physicalRevision = base.revision + 1, gridChanged = false } = {}) {
  const baseCavity=readSubsurfaceHydraulicSourceComponent(base,'subsurfaceCavityStorage'),nextCavity=readSubsurfaceHydraulicSourceComponent(result,'subsurfaceCavityStorage');
  if(!sameSubsurfaceCavityParameters(baseCavity,nextCavity))invalid('flow changed fixed cavity parameters or manual history');
  if (Object.hasOwn(base, 'subsurfaceFractureHydraulics') !== Object.hasOwn(result, 'subsurfaceFractureHydraulics')
    || !sameSubsurfaceHydraulics(readSubsurfaceHydraulicSourceComponent(base, 'subsurfaceFractureHydraulics'), readSubsurfaceHydraulicSourceComponent(result, 'subsurfaceFractureHydraulics'))) invalid('flow changed authored fracture metadata');
  if (Object.hasOwn(base, 'subsurfaceHydraulics') !== Object.hasOwn(result, 'subsurfaceHydraulics')
    || !sameSubsurfaceHydraulics(readSubsurfaceHydraulicSourceComponent(base, 'subsurfaceHydraulics'), readSubsurfaceHydraulicSourceComponent(result, 'subsurfaceHydraulics'))) invalid('flow changed authored conductivity metadata');
  const source = base.subsurfaceFlow;
  if (!source?.config.enabled) {
    if(!sameSubsurfaceHydraulics(baseCavity,nextCavity))invalid('inactive cavity storage changed');
    if (Object.hasOwn(base, 'subsurface') && !sameSubsurface(base.subsurface, result.subsurface)) invalid('inactive bank changed');
    if (Object.hasOwn(base, 'subsurfaceFlow') !== Object.hasOwn(result, 'subsurfaceFlow') || !exactJSON(source, result.subsurfaceFlow)) invalid('inactive metadata changed');
    return true;
  }
  validateSubsurfaceFlow(source, base); validateSubsurfaceFlow(result.subsurfaceFlow, result);
  if (!sameGeometry(base.subsurface, result.subsurface) || !exactJSON(base.subsurface.lastTransfer, result.subsurface.lastTransfer) || source.schemaVersion !== result.subsurfaceFlow.schemaVersion || source.modelVersion !== result.subsurfaceFlow.modelVersion || !exactJSON(source.config, result.subsurfaceFlow.config)) invalid('flow changed fixed geometry, manual history or config');
  const run = result.subsurfaceFlow.lastRun;
  if(baseCavity!==undefined) {
    const before=getSubsurfaceCavityEntries(baseCavity),cr=nextCavity.lastRun;
    if(!cr||before.length!==cr.initialWaterM3.length||before.some((e,i)=>e.id!==cr.cavityIds[i]||!Object.is(e.cavity.waterM3,cr.initialWaterM3[i])))invalid('flow initial cavity water');
  }
  if (!run || run.sourceRevision !== base.revision || run.revision !== physicalRevision || run.startTicks !== base.clock.ticks.toString() || run.endTicks !== result.clock.ticks.toString()) invalid('flow request identity');
  for (let i = 0; i < run.initialWaterM3.length; i++) if (!Object.is(run.initialWaterM3[i], base.subsurface.waterM3[i])) invalid('flow initial column water');
  const down = result.drainage?.lastFlow?.subsurfaceDownByCell;
  if (down !== undefined) {
    if (!(down instanceof Float64Array) || down.length !== result.grid.cellCount) invalid('surface exchange history');
    for (const item of down) nonnegative(item, 'surface exchange history value');
    assertSubsurfaceFlowClose(subsurfaceFlowSum(run.surfaceToUpperM3), subsurfaceFlowSum(down));
  } else if (!gridChanged) invalid('missing current-grid exchange history');
  if (source.schemaVersion >= 2) {
    if (!gridChanged && result.hydrology?.lastRun && run.substeps !== result.hydrology.lastRun.substeps) invalid('head and hydrology accepted-step counts differ');
    const up = result.drainage?.lastFlow?.subsurfaceUpByCell;
    if (up !== undefined) {
      if (!(up instanceof Float64Array) || up.length !== result.grid.cellCount) invalid('surface return history');
      for (const value of up) nonnegative(value, 'surface return history value');
      assertSubsurfaceFlowClose(subsurfaceFlowSum(run.upperToSurfaceM3), subsurfaceFlowSum(up));
    } else if (!gridChanged) invalid('missing current-grid return history');
  }
  return true;
}
function sourceIdentity(base) {
  const hydraulics = readSubsurfaceHydraulicSourceComponent(base, 'subsurfaceHydraulics'), fractures = readSubsurfaceHydraulicSourceComponent(base, 'subsurfaceFractureHydraulics'), cavity=readSubsurfaceHydraulicSourceComponent(base,'subsurfaceCavityStorage'), structure = hydraulics === undefined && fractures === undefined && cavity===undefined ? undefined : readSubsurfaceHydraulicSourceComponent(base, 'subsurfaceStructure');
  return {base, revision: base.revision, grid: base.grid, fields: base.fields, clock: base.clock, ledger: base.ledger, bank: base.subsurface, flow: base.subsurfaceFlow,
    ...(hydraulics === undefined && fractures === undefined && cavity===undefined ? {} : {hydraulics, fractures, cavity, structure, cavitySnapshot:cloneSubsurfaceCavityStorage(cavity),hydraulicsSnapshot: cloneSubsurfaceHydraulics(hydraulics), fracturesSnapshot: cloneSubsurfaceFractureHydraulics(fractures), structureSnapshot: structure === undefined ? undefined : structuredClone(structure)})};
}
function checkSource(record, base) {
  if (record.base !== base || record.revision !== base.revision || record.grid !== base.grid || record.fields !== base.fields || record.clock !== base.clock || record.ledger !== base.ledger || record.bank !== base.subsurface || record.flow !== base.subsurfaceFlow) invalid('forged or stale timed plan');
  if (record.hydraulics !== undefined || record.fractures !== undefined || record.cavity!==undefined || 'subsurfaceHydraulics' in base || 'subsurfaceFractureHydraulics' in base || 'subsurfaceCavityStorage' in base) {
    const hydraulics = readSubsurfaceHydraulicSourceComponent(base, 'subsurfaceHydraulics'), structure = readSubsurfaceHydraulicSourceComponent(base, 'subsurfaceStructure'), fractures = readSubsurfaceHydraulicSourceComponent(base, 'subsurfaceFractureHydraulics'), cavity=readSubsurfaceHydraulicSourceComponent(base,'subsurfaceCavityStorage');
    if (record.hydraulics !== hydraulics || record.structure !== structure
      || record.fractures !== fractures || !sameSubsurfaceHydraulics(record.fracturesSnapshot, fractures)
      || record.cavity!==cavity || !sameSubsurfaceHydraulics(record.cavitySnapshot,cavity)
      || !sameSubsurfaceHydraulics(record.hydraulicsSnapshot, hydraulics)
      || !sameSubsurfaceHydraulics(record.structureSnapshot, structure)) invalid('authored conductivity or structure changed after timed plan preparation');
  }
}
export function prepareSubsurfaceFlowPlan(base, input) {
  if (!base.subsurfaceFlow?.config.enabled) invalid('timed flow requires enabled config');
  const duration = secondsToTicks(input?.seconds);
  if (duration <= 0n || input.seconds > 86400) invalid('timed plan duration');
  let snapshot;
  if (Object.hasOwn(input, 'workspace')) {
    keys(input, ['seconds', 'workspace'], 'workspace plan keys');
    validateSubsurfaceFlowWorkspaceIdentity(input.workspace, base); snapshot = () => getSubsurfaceFlowWorkspacePlanSnapshot(input.workspace, base);
  } else {
    const headModel = base.subsurfaceFlow.schemaVersion >= 2, networkModel = base.subsurfaceFlow.schemaVersion === 3;
    keys(input, ['seconds', 'bank', 'surfaceDownByCell', 'surfaceToUpperM3', 'upperToLowerM3', 'substeps', ...(headModel ? ['surfaceUpByCell', 'upperToSurfaceM3', 'lowerToUpperM3'] : []), ...(networkModel ? ['lateralLinkIds','lateralForwardM3','lateralReverseM3'] : []),...(Object.hasOwn(base,'subsurfaceCavityStorage')?['cavityStorage','cavityIds',...SUBSURFACE_CAVITY_FLOW_KEYS]:[])], 'aggregate plan keys');
    const owned = {bank: cloneSubsurface(input.bank), surfaceDownByCell: input.surfaceDownByCell.slice(), surfaceToUpperM3: [...input.surfaceToUpperM3], upperToLowerM3: [...input.upperToLowerM3], substeps: input.substeps, seconds: input.seconds};
    if (headModel) Object.assign(owned, {surfaceUpByCell: input.surfaceUpByCell.slice(), upperToSurfaceM3: [...input.upperToSurfaceM3], lowerToUpperM3: [...input.lowerToUpperM3]});
    if (networkModel) Object.assign(owned,{lateralLinkIds:[...input.lateralLinkIds],lateralForwardM3:[...input.lateralForwardM3],lateralReverseM3:[...input.lateralReverseM3]});
    if(Object.hasOwn(base,'subsurfaceCavityStorage'))Object.assign(owned,{cavityStorage:cloneSubsurfaceCavityStorage(input.cavityStorage),cavityIds:[...input.cavityIds],...Object.fromEntries(SUBSURFACE_CAVITY_FLOW_KEYS.map(k=>[k,[...input[k]]]))});
    snapshot = () => owned;
  }
  const token = Object.freeze({kind: 'prepared-timed-subsurface-flow-v1'}); plans.set(token, {...sourceIdentity(base), seconds: input.seconds, duration, snapshot}); return token;
}
export function resolveSubsurfaceFlowPlan(plan, base, {fields, seconds}) {
  const record = plans.get(plan); if (!record) invalid('unprepared timed plan'); checkSource(record, base);
  if (secondsToTicks(seconds) !== record.duration) invalid('timed plan interval');
  const data = record.snapshot();
  if (secondsToTicks(data.seconds) !== record.duration || (data.surfaceWater !== undefined && data.surfaceWater !== fields.surfaceWater)) invalid('timed draft identity or covered duration');
  const bank = cloneSubsurface(data.bank); validateSubsurface(bank, base.world);
  if (!sameGeometry(base.subsurface, bank)) invalid('timed geometry changed');
  // Internal multirate branches clear rebased manual history; restore the public
  // original instead of publishing either temporary history or a new manual port.
  bank.lastTransfer = base.subsurface.lastTransfer === null ? null : {...base.subsurface.lastTransfer};
  const lastRun = {seconds, substeps: data.substeps, startTicks: base.clock.ticks.toString(), endTicks: (base.clock.ticks + record.duration).toString(), sourceRevision: base.revision, revision: base.revision + 1,
    columnIds: bank.columnIds.slice(), initialWaterM3: Array.from(base.subsurface.waterM3), surfaceToUpperM3: [...data.surfaceToUpperM3], upperToLowerM3: [...data.upperToLowerM3]};
  const headModel = base.subsurfaceFlow.schemaVersion >= 2, networkModel = base.subsurfaceFlow.schemaVersion === 3;
  if (headModel) Object.assign(lastRun, {upperToSurfaceM3: [...data.upperToSurfaceM3], lowerToUpperM3: [...data.lowerToUpperM3]});
  if (networkModel) Object.assign(lastRun,{lateralLinkIds:[...data.lateralLinkIds],lateralForwardM3:[...data.lateralForwardM3],lateralReverseM3:[...data.lateralReverseM3]});
  const flow = {schemaVersion: base.subsurfaceFlow.schemaVersion, modelVersion: base.subsurfaceFlow.modelVersion, config: {...base.subsurfaceFlow.config}, lastRun};
  let cavityStorage;
  if(Object.hasOwn(base,'subsurfaceCavityStorage')) {
    const entries=getSubsurfaceCavityEntries(base.subsurfaceCavityStorage),emptyLegacy=!headModel&&entries.length===0&&data.cavityStorage===undefined;
    cavityStorage=cloneSubsurfaceCavityStorage(emptyLegacy?base.subsurfaceCavityStorage:data.cavityStorage);if(cavityStorage===undefined)invalid('missing timed cavity storage');
    cavityStorage.lastEdit=structuredClone(base.subsurfaceCavityStorage.lastEdit);cavityStorage.lastTransfer=structuredClone(base.subsurfaceCavityStorage.lastTransfer);cavityStorage.lastRun=null;
    const candidate=getSubsurfaceCavityEntries(cavityStorage),ids=emptyLegacy?[]:data.cavityIds;
    if(!sameSubsurfaceCavityParameters(base.subsurfaceCavityStorage,cavityStorage)||entries.length!==ids?.length||entries.some((e,i)=>e.id!==ids[i]||e.id!==candidate[i]?.id))invalid('timed cavity parameter or identity changed');
    cavityStorage.lastRun={seconds,substeps:data.substeps,startTicks:lastRun.startTicks,endTicks:lastRun.endTicks,sourceRevision:base.revision,revision:base.revision+1,cavityIds:entries.map(e=>e.id),initialWaterM3:entries.map(e=>e.cavity.waterM3),...Object.fromEntries(SUBSURFACE_CAVITY_FLOW_KEYS.map(k=>[k,emptyLegacy?[]:[...data[k]]]))};
  } else if(data.cavityStorage!==undefined)invalid('unexpected timed cavity storage');
  const resultState={...base,subsurface:bank,subsurfaceFlow:flow,...(cavityStorage===undefined?{}:{subsurfaceCavityStorage:cavityStorage}),clock:{...base.clock,ticks:base.clock.ticks+record.duration},revision:base.revision+1};
  validateSubsurfaceFlow(flow,resultState);
  if (!(data.surfaceDownByCell instanceof Float64Array) || data.surfaceDownByCell.length !== base.grid.cellCount) invalid('timed surface ports');
  for (const value of data.surfaceDownByCell) nonnegative(value, 'timed surface withdrawal');
  assertSubsurfaceFlowClose(subsurfaceFlowSum(data.surfaceDownByCell), subsurfaceFlowSum(lastRun.surfaceToUpperM3));
  if (headModel) {
    if (!(data.surfaceUpByCell instanceof Float64Array) || data.surfaceUpByCell.length !== base.grid.cellCount) invalid('timed surface return ports');
    for (const value of data.surfaceUpByCell) nonnegative(value, 'timed surface return');
    assertSubsurfaceFlowClose(subsurfaceFlowSum(data.surfaceUpByCell), subsurfaceFlowSum(lastRun.upperToSurfaceM3));
  }
  return {subsurface: freezeSubsurface(bank), subsurfaceFlow: freezeSubsurfaceFlow(flow),...(cavityStorage===undefined?{}:{cavityStorage:freezeSubsurfaceCavityStorage(cavityStorage)})};
}
