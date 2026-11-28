/** Explicit trial conductivity on authored strata; fixed storage is unchanged. */
import { parseTileId } from './world-core.js';
import { validateSubsurface } from './subsurface-contract.js';
import { validateSubsurfaceStructure } from './subsurface-structure-contract.js';

export const SUBSURFACE_HYDRAULICS_MODEL_VERSION = 'authored-strata-vertical-resistance-test-v1';
export const SUBSURFACE_HYDRAULICS_PARAMETER_SOURCE = 'explicit-model-input-not-observed-v1';
export const MAX_SUBSURFACE_HYDRAULIC_CONDUCTIVITY_MM_PER_HOUR = 10000;
const MAX_PROFILES = 64, MAX_STRATA = 8, plans = new WeakMap();
const invalid = reason => { throw new RangeError(`Invalid subsurface hydraulics: ${reason}.`); };
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function keys(value, expected, name) {
  if (!plain(value) || Reflect.ownKeys(value).length !== expected.length
    || Reflect.ownKeys(value).some(key => typeof key !== 'string' || !expected.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(d => !d.enumerable || !Object.hasOwn(d, 'value'))) invalid(name);
}
function dense(value, maximum, name) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > maximum
    || Reflect.ownKeys(value).length !== value.length + 1) invalid(name);
  for (let i = 0; i < value.length; i++) {
    const d = Object.getOwnPropertyDescriptor(value, String(i));
    if (!d || !d.enumerable || !Object.hasOwn(d, 'value')) invalid(name);
  }
}
const nonnegative = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && !Object.is(value, -0);
const counter = value => Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0);
/** Prepared-source checks inspect descriptors before reading mutable roots. */
export function readSubsurfaceHydraulicSourceComponent(state, key) {
  const descriptor = Object.getOwnPropertyDescriptor(state, key);
  if (!descriptor) { if (key in state) invalid('component must be an owned data property'); return undefined; }
  if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value') || descriptor.value === undefined) invalid('component must be an owned data property');
  return descriptor.value;
}
function column(value) {
  if (typeof value !== 'string') invalid('column address');
  const parsed = parseTileId(value); if (parsed.level > 7) invalid('column level');
}
export function validateSubsurfaceHydraulicSourceLabel(value) {
  if (typeof value !== 'string' || value.trim().length < 1 || value.length > 160 || /[\u0000-\u001f\u007f]/.test(value)) invalid('explicit parameter source label');
  return value;
}
export function validateSubsurfaceHydraulicConductivity(value) {
  if (!nonnegative(value) || value > MAX_SUBSURFACE_HYDRAULIC_CONDUCTIVITY_MM_PER_HOUR) invalid('conductivity mm/h range');
  return value;
}
function shape(value) {
  keys(value, ['schemaVersion', 'modelVersion', 'parameterSource', 'profiles', 'lastEdit'], 'metadata keys');
  if (value.schemaVersion !== 1 || value.modelVersion !== SUBSURFACE_HYDRAULICS_MODEL_VERSION
    || value.parameterSource !== SUBSURFACE_HYDRAULICS_PARAMETER_SOURCE) invalid('model or parameter-source version');
  dense(value.profiles, MAX_PROFILES, 'profiles'); let previous = '';
  for (const profile of value.profiles) {
    keys(profile, ['columnId', 'strata', 'sourceLabel'], 'profile keys'); column(profile.columnId);
    if (profile.columnId <= previous) invalid('profile order or duplicate'); previous = profile.columnId;
    validateSubsurfaceHydraulicSourceLabel(profile.sourceLabel); dense(profile.strata, MAX_STRATA, 'strata');
    if (!profile.strata.length) invalid('empty strata');
    let depth = 0; const ids = new Set();
    for (const stratum of profile.strata) {
      keys(stratum, ['stratumId', 'topDepthM', 'bottomDepthM', 'conductivityMmPerHour'], 'stratum keys');
      if (typeof stratum.stratumId !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(stratum.stratumId) || ids.has(stratum.stratumId)) invalid('stratum identity');
      ids.add(stratum.stratumId);
      if (!nonnegative(stratum.topDepthM) || !nonnegative(stratum.bottomDepthM) || stratum.topDepthM !== depth
        || stratum.bottomDepthM <= stratum.topDepthM || stratum.bottomDepthM > 50) invalid('stratum depth partition');
      depth = stratum.bottomDepthM; validateSubsurfaceHydraulicConductivity(stratum.conductivityMmPerHour);
    }
    if (depth !== 50) invalid('complete fixed-column depth support');
  }
  const edit = value.lastEdit; keys(edit, ['kind', 'columnId', 'sourceRevision', 'revision', 'ticks'], 'last edit keys');
  column(edit.columnId);
  if (!['set-profile', 'remove-profile'].includes(edit.kind) || !counter(edit.sourceRevision) || !counter(edit.revision)
    || edit.revision !== edit.sourceRevision + 1 || typeof edit.ticks !== 'string' || !/^(0|[1-9]\d{0,99})$/.test(edit.ticks)) invalid('edit identity');
  const exists = value.profiles.some(profile => profile.columnId === edit.columnId);
  if (edit.kind === 'set-profile' && !exists || edit.kind === 'remove-profile' && exists) invalid('edit profile presence');
  return value;
}

/** This check is safe before structuredClone, so getters cannot become data. */
export function cloneSubsurfaceHydraulics(value) {
  if (value === undefined) return undefined;
  shape(value); return structuredClone(value);
}
function deepFreeze(value) {
  if (value && typeof value === 'object') { for (const child of Object.values(value)) deepFreeze(child); Object.freeze(value); }
  return value;
}
export const freezeSubsurfaceHydraulics = value => value === undefined ? undefined : deepFreeze(value);
// Snapshot another optional hydraulic component without creating an import
// cycle or invoking mutable source accessors. Its own contract owns its shape.
export function cloneSubsurfaceHydraulicSourceSnapshot(value) {
  let nodes = 0;
  function copy(v, depth) {
    if (++nodes > 10000 || depth > 16) invalid('hydraulic source snapshot bounds');
    if (v === null || ['string','boolean'].includes(typeof v) || typeof v === 'number' && Number.isFinite(v)) return v;
    if (!v || typeof v !== 'object' || !(Array.isArray(v) ? Object.getPrototypeOf(v) === Array.prototype : plain(v))) invalid('hydraulic source data tree');
    const result = Array.isArray(v) ? [] : {}, own = Reflect.ownKeys(v);
    if (Array.isArray(v)) dense(v,10000,'hydraulic source dense array');
    for (const key of own) {
      if (Array.isArray(v) && key === 'length') continue;
      const d = Object.getOwnPropertyDescriptor(v,key);
      if (typeof key !== 'string' || !d.enumerable || !Object.hasOwn(d,'value')) invalid('hydraulic source data property');
      Object.defineProperty(result,key,{value:copy(d.value,depth+1),enumerable:true,writable:true,configurable:true});
    }
    if (Array.isArray(v) && result.length !== v.length) invalid('hydraulic source dense array'); return result;
  }
  return value === undefined ? undefined : copy(value,0);
}
export function sameSubsurfaceHydraulics(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  if (!Array.isArray(a) && (!plain(a) || !plain(b))) return false;
  const ak = Reflect.ownKeys(a), bk = Reflect.ownKeys(b);
  if (ak.some(key => typeof key !== 'string') || bk.some(key => typeof key !== 'string')) return false;
  ak.sort(); bk.sort();
  return ak.length === bk.length && ak.every((key, i) => {
    if (key !== bk[i]) return false;
    const ad = Object.getOwnPropertyDescriptor(a, key), bd = Object.getOwnPropertyDescriptor(b, key);
    return ad && bd && Object.hasOwn(ad, 'value') && Object.hasOwn(bd, 'value') && ad.enumerable === bd.enumerable && sameSubsurfaceHydraulics(ad.value, bd.value);
  });
}

export function validateSubsurfaceHydraulics(value, state) {
  shape(value);
  readSubsurfaceHydraulicSourceComponent(state, 'subsurfaceHydraulics');
  const structure = readSubsurfaceHydraulicSourceComponent(state, 'subsurfaceStructure');
  if (!state?.subsurface) invalid('missing fixed column bank');
  validateSubsurface(state.subsurface, state.world);
  if (!state.subsurface.columnIds.includes(value.lastEdit.columnId) || !counter(state.revision)
    || value.lastEdit.revision > state.revision || typeof state.clock?.ticks !== 'bigint' || BigInt(value.lastEdit.ticks) > state.clock.ticks) invalid('edit source state');
  if (value.profiles.length) {
    const flow = state.subsurfaceFlow;
    if (!(flow?.schemaVersion === 2 && flow.modelVersion === 'fixed-column-head-exchange-test-v1'
      || flow?.schemaVersion === 3 && flow.modelVersion === 'fixed-column-network-head-test-v1')) invalid('requires configured head or network flow');
    if (!structure) invalid('requires authored strata');
    validateSubsurfaceStructure(structure, state);
  }
  for (const profile of value.profiles) {
    const actual = structure.profiles.find(item => item.columnId === profile.columnId);
    if (!actual || actual.strata.length !== profile.strata.length) invalid('authored stratum binding; detach hydraulics before changing strata');
    for (let i = 0; i < profile.strata.length; i++) {
      const a = actual.strata[i], p = profile.strata[i];
      if (a.id !== p.stratumId || !Object.is(a.topDepthM, p.topDepthM) || !Object.is(a.bottomDepthM, p.bottomDepthM)) invalid('authored stratum binding; detach hydraulics before changing strata');
    }
    // Reject positive inputs that cannot form finite representable resistances.
    getPath(profile, 0, 5); getPath(profile, 5, 30);
  }
  return value;
}

/** Sum saturated series resistances only on the existing center-to-center path.
 * mm/h stays in the coefficient here; the solver retains its m/s conversion.
 */
function getPath(profile, topDepthM, bottomDepthM) {
  const lengthM = bottomDepthM - topDepthM; let sum = 0, correction = 0, coveredDepthM = topDepthM, segments = 0, firstK, homogeneous = true, blocked = false;
  for (const stratum of profile.strata) {
    const from = Math.max(topDepthM, stratum.topDepthM), to = Math.min(bottomDepthM, stratum.bottomDepthM), length = Math.max(0, to - from);
    if (length === 0) continue;
    if (from !== coveredDepthM) invalid('vertical path coverage'); coveredDepthM = to;
    segments++; const k = stratum.conductivityMmPerHour;
    if (firstK === undefined) firstK = k; else if (!Object.is(firstK, k)) homogeneous = false;
    if (k === 0) blocked = true;
  }
  if (coveredDepthM !== bottomDepthM || segments === 0) invalid('vertical path coverage');
  // An explicit impermeable segment is decisive; irrelevant positive segment
  // reciprocals need not be representable in a path that is already blocked.
  for (const stratum of blocked ? [] : profile.strata) {
    const length = Math.max(0, Math.min(bottomDepthM, stratum.bottomDepthM) - Math.max(topDepthM, stratum.topDepthM));
    if (length === 0) continue;
    const k = stratum.conductivityMmPerHour;
    const resistance = length / k;
    if (!Number.isFinite(resistance) || !(resistance > 0)) invalid('positive series resistance is not representable');
    const next = sum + resistance;
    correction += Math.abs(sum) >= Math.abs(resistance) ? (sum - next) + resistance : (resistance - next) + sum; sum = next;
  }
  const resistanceMPerMmPerHour = blocked ? null : sum + correction;
  const conductivityMmPerHour = blocked ? 0 : homogeneous ? firstK : lengthM / resistanceMPerMmPerHour;
  if (!blocked && (!Number.isFinite(resistanceMPerMmPerHour) || !(resistanceMPerMmPerHour > 0)
    || !Number.isFinite(conductivityMmPerHour) || !(conductivityMmPerHour > 0))) invalid('effective vertical conductivity is not representable');
  return { topDepthM, bottomDepthM, lengthM, conductivityMmPerHour, blocked, resistanceMPerMmPerHour, segments };
}

/** Validate once when preparing multiple columns; no per-microstep derivation. */
export function prepareSubsurfaceHydraulicConductivities(state) {
  const metadata = readSubsurfaceHydraulicSourceComponent(state, 'subsurfaceHydraulics');
  if (metadata === undefined) return { byColumn: new Map(), preparationWorkUnits: 0 };
  validateSubsurfaceHydraulics(metadata, state);
  const byColumn = new Map(); let preparationWorkUnits = 1;
  for (const profile of metadata.profiles) {
    const surface = getPath(profile, 0, 5), interlayer = getPath(profile, 5, 30);
    const work = 12 * profile.strata.length + 2;
    preparationWorkUnits += work;
    byColumn.set(profile.columnId, { surfaceConductivityMmPerHour: surface.conductivityMmPerHour,
      interlayerConductivityMmPerHour: interlayer.conductivityMmPerHour, authored: true, preparationWorkUnits: work,
      paths: { surface, interlayer } });
  }
  return { byColumn, preparationWorkUnits };
}
export function getSubsurfaceHydraulicConductivities(state, columnId) {
  if (!state?.subsurface?.columnIds.includes(columnId)) invalid('unknown column');
  const value = prepareSubsurfaceHydraulicConductivities(state).byColumn.get(columnId);
  if (value) return value;
  return { surfaceConductivityMmPerHour: state.subsurfaceFlow?.config.surfaceConductivityMmPerHour ?? 1,
    interlayerConductivityMmPerHour: state.subsurfaceFlow?.config.interlayerConductivityMmPerHour ?? 1, authored: false, preparationWorkUnits: 0 };
}

export function prepareSubsurfaceHydraulicsPlan(base, replacement) {
  const hydraulics = readSubsurfaceHydraulicSourceComponent(base, 'subsurfaceHydraulics'), structure = readSubsurfaceHydraulicSourceComponent(base, 'subsurfaceStructure'), fractures = readSubsurfaceHydraulicSourceComponent(base, 'subsurfaceFractureHydraulics'), cavity = readSubsurfaceHydraulicSourceComponent(base,'subsurfaceCavityStorage');
  if (!counter(base.revision) || base.revision === Number.MAX_SAFE_INTEGER) invalid('physical revision budget');
  validateSubsurfaceHydraulics(replacement, { ...base, revision: base.revision + 1 });
  const owned = freezeSubsurfaceHydraulics(cloneSubsurfaceHydraulics(replacement)), edit = owned.lastEdit;
  if (edit.sourceRevision !== base.revision || edit.revision !== base.revision + 1 || edit.ticks !== base.clock.ticks.toString()) invalid('prepared edit identity');
  const oldProfiles = hydraulics?.profiles ?? [];
  if (!sameSubsurfaceHydraulics(oldProfiles.filter(p => p.columnId !== edit.columnId), owned.profiles.filter(p => p.columnId !== edit.columnId))
    || edit.kind === 'remove-profile' && !oldProfiles.some(p => p.columnId === edit.columnId)) invalid('prepared edit changed unrelated profiles');
  const token = Object.freeze({ kind: 'prepared-subsurface-hydraulics-edit-v1' });
  plans.set(token, { base, revision: base.revision, grid: base.grid, fields: base.fields, clock: base.clock, ledger: base.ledger,
    bank: base.subsurface, structure, hydraulics, fractures, fracturesSnapshot: cloneSubsurfaceHydraulicSourceSnapshot(fractures), cavity, cavitySnapshot: cloneSubsurfaceHydraulicSourceSnapshot(cavity),
    hydraulicsSnapshot: cloneSubsurfaceHydraulics(hydraulics), structureSnapshot: structure === undefined ? undefined : structuredClone(structure), owned }); return token;
}
export function resolveSubsurfaceHydraulicsPlan(plan, base) {
  const r = plans.get(plan), hydraulics = readSubsurfaceHydraulicSourceComponent(base, 'subsurfaceHydraulics'), structure = readSubsurfaceHydraulicSourceComponent(base, 'subsurfaceStructure'), fractures = readSubsurfaceHydraulicSourceComponent(base, 'subsurfaceFractureHydraulics'), cavity = readSubsurfaceHydraulicSourceComponent(base,'subsurfaceCavityStorage');
  if (!r || r.base !== base || r.revision !== base.revision || r.grid !== base.grid || r.fields !== base.fields || r.clock !== base.clock
    || r.ledger !== base.ledger || r.bank !== base.subsurface || r.structure !== structure || r.hydraulics !== hydraulics
    || r.cavity !== cavity || !sameSubsurfaceHydraulics(r.cavitySnapshot,cavity) || r.fractures !== fractures || !sameSubsurfaceHydraulics(r.fracturesSnapshot, fractures) || !sameSubsurfaceHydraulics(r.hydraulicsSnapshot, hydraulics)
    || !sameSubsurfaceHydraulics(r.structureSnapshot, structure)) invalid('forged or stale hydraulics edit plan');
  validateSubsurfaceHydraulics(r.owned, { ...base, revision: base.revision + 1 }); return r.owned;
}
