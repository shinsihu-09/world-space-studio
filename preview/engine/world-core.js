/**
 * World Space Studio · spatial foundation, version 1.
 * Original implementation. No geographic, ecological or geological observations
 * are encoded here. The seeded field is explicitly synthetic system-test data.
 * Coordinates: metres, right handed, +Y north, longitude 0 on +X.
 * Cube tiles are addresses into one continuous sphere, never separate worlds.
 */

import { validateSimulationSurface, sampleSurfaceOffset, surfaceOffsetGradient } from './simulation-surface.js';
import { resolvePreparedDisplaySurfaceSampler } from './prepared-display-surface.js';

export const WORLD_SCHEMA_VERSION = 1;
export const FACE_NAMES = Object.freeze(['PX', 'NX', 'PY', 'NY', 'PZ', 'NZ']);
export const DEFAULT_WORLD = Object.freeze({
  schemaVersion: WORLD_SCHEMA_VERSION,
  radius: 6_371_000,
  seed: 20261020,
  heightScale: 1,
});
export const MATERIALS = Object.freeze([
  Object.freeze({ id: 0, name: 'empty', label: '빈 공간' }),
  Object.freeze({ id: 1, name: 'sediment', label: '시험 퇴적층' }),
  Object.freeze({ id: 2, name: 'surface', label: '시험 표층' }),
  Object.freeze({ id: 3, name: 'rock', label: '시험 암석층' }),
  Object.freeze({ id: 4, name: 'bedrock', label: '시험 기반암' }),
]);

const DEG = Math.PI / 180;
const MAX_LEVEL = 22;
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const mix = (a, b, x) => a + (b - a) * x;
const smooth = x => x * x * (3 - 2 * x);
const smoothstep = (a, b, x) => smooth(clamp((x - a) / (b - a), 0, 1));

export function validateWorldConfig(input = DEFAULT_WORLD) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('World config must be an object.');
  const world = { ...DEFAULT_WORLD, ...input };
  if (world.schemaVersion !== WORLD_SCHEMA_VERSION) throw new RangeError('Unsupported world schema version.');
  if (!Number.isFinite(world.radius) || world.radius < 100_000 || world.radius > 1e9) throw new RangeError('Radius must be between 100,000 and 1,000,000,000 metres.');
  if (!Number.isSafeInteger(world.seed) || world.seed < 0 || world.seed > 0xffffffff) throw new RangeError('Seed must be a 32-bit unsigned integer.');
  if (!Number.isFinite(world.heightScale) || world.heightScale < 0 || world.heightScale > 10) throw new RangeError('Height scale must be between 0 and 10.');
  return { schemaVersion: WORLD_SCHEMA_VERSION, radius: world.radius, seed: world.seed, heightScale: world.heightScale };
}

function normalized(v) {
  if (!v || v.length < 3) throw new TypeError('A three-component vector is required.');
  const [x, y, z] = v;
  const length = Math.hypot(x, y, z);
  if (!Number.isFinite(length) || length === 0) throw new RangeError('Direction must be finite and nonzero.');
  return [x / length, y / length, z / length];
}

/** u/v are cube-face coordinates; values just outside [-1,1] are useful for adjacency. */
export function faceUVToDirection(face, u, v) {
  if (!Number.isFinite(u) || !Number.isFinite(v)) throw new TypeError('Face coordinates must be finite.');
  let p;
  switch (face) {
    case 'PX': p = [1, v, -u]; break;
    case 'NX': p = [-1, v, u]; break;
    case 'PY': p = [u, 1, -v]; break;
    case 'NY': p = [u, -1, v]; break;
    case 'PZ': p = [u, v, 1]; break;
    case 'NZ': p = [-u, v, -1]; break;
    default: throw new RangeError(`Unknown cube face: ${face}`);
  }
  return normalized(p);
}

export function directionToFaceUV(direction) {
  const [x, y, z] = normalized(direction);
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  if (ax >= ay && ax >= az) return x >= 0 ? { face: 'PX', u: -z / ax, v: y / ax } : { face: 'NX', u: z / ax, v: y / ax };
  if (ay >= az) return y >= 0 ? { face: 'PY', u: x / ay, v: -z / ay } : { face: 'NY', u: x / ay, v: z / ay };
  return z >= 0 ? { face: 'PZ', u: x / az, v: y / az } : { face: 'NZ', u: -x / az, v: y / az };
}

export function directionToLatLon(direction) {
  const [x, y, z] = normalized(direction);
  return { lat: Math.asin(clamp(y, -1, 1)) / DEG, lon: Math.atan2(z, x) / DEG };
}

export function latLonToDirection(lat, lon) {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon)) throw new RangeError('Latitude must be within ±90 degrees and longitude finite.');
  const latitude = lat * DEG, longitude = lon * DEG, c = Math.cos(latitude);
  return [c * Math.cos(longitude), Math.sin(latitude), c * Math.sin(longitude)];
}

export function createTileId(face, level, x, y) {
  if (!FACE_NAMES.includes(face)) throw new RangeError('Invalid tile face.');
  if (!Number.isInteger(level) || level < 0 || level > MAX_LEVEL) throw new RangeError(`Tile level must be between 0 and ${MAX_LEVEL}.`);
  const count = 2 ** level;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= count || y >= count) throw new RangeError('Tile coordinates are outside this level.');
  return `${face}/${level}/${x}/${y}`;
}

export function parseTileId(id) {
  if (typeof id !== 'string') throw new TypeError('Tile ID must be a string.');
  const match = /^(PX|NX|PY|NY|PZ|NZ)\/(0|[1-9]\d*)\/(0|[1-9]\d*)\/(0|[1-9]\d*)$/.exec(id);
  if (!match) throw new RangeError('Invalid tile ID.');
  const [, face, l, a, b] = match, level = Number(l), x = Number(a), y = Number(b);
  createTileId(face, level, x, y);
  return { id, face, level, x, y };
}

export function getTileParent(id) {
  const tile = parseTileId(id);
  return tile.level === 0 ? null : createTileId(tile.face, tile.level - 1, Math.floor(tile.x / 2), Math.floor(tile.y / 2));
}

export function getTileChildren(id) {
  const t = parseTileId(id);
  if (t.level === MAX_LEVEL) return [];
  return [createTileId(t.face, t.level + 1, t.x * 2, t.y * 2), createTileId(t.face, t.level + 1, t.x * 2 + 1, t.y * 2), createTileId(t.face, t.level + 1, t.x * 2, t.y * 2 + 1), createTileId(t.face, t.level + 1, t.x * 2 + 1, t.y * 2 + 1)];
}

export function getTileBounds(id) {
  const t = typeof id === 'string' ? parseTileId(id) : parseTileId(id.id);
  const span = 2 / 2 ** t.level;
  return { uMin: -1 + t.x * span, uMax: -1 + (t.x + 1) * span, vMin: -1 + t.y * span, vMax: -1 + (t.y + 1) * span };
}

export function directionToTile(direction, level = 0) {
  const { face, u, v } = directionToFaceUV(direction), count = 2 ** level;
  return createTileId(face, level, clamp(Math.floor((u + 1) * 0.5 * count), 0, count - 1), clamp(Math.floor((v + 1) * 0.5 * count), 0, count - 1));
}

/** N/S denote positive/negative face-v, not geographic north at every face. */
export function getTileNeighbors(id) {
  const t = parseTileId(id), b = getTileBounds(id), span = b.uMax - b.uMin;
  const uc = (b.uMin + b.uMax) * 0.5, vc = (b.vMin + b.vMax) * 0.5, epsilon = span * 1e-6;
  return {
    N: directionToTile(faceUVToDirection(t.face, uc, b.vMax + epsilon), t.level),
    E: directionToTile(faceUVToDirection(t.face, b.uMax + epsilon, vc), t.level),
    S: directionToTile(faceUVToDirection(t.face, uc, b.vMin - epsilon), t.level),
    W: directionToTile(faceUVToDirection(t.face, b.uMin - epsilon, vc), t.level),
  };
}

// Integer-hashed, smoothly interpolated 3-D value noise. Evaluated in global
// coordinates, so samples do not depend on tile, level, generation order or face.
function hash3(x, y, z, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483647.5 - 1;
}

function noise3(x, y, z, seed) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = smooth(x - ix), fy = smooth(y - iy), fz = smooth(z - iz);
  const a = mix(hash3(ix, iy, iz, seed), hash3(ix + 1, iy, iz, seed), fx);
  const b = mix(hash3(ix, iy + 1, iz, seed), hash3(ix + 1, iy + 1, iz, seed), fx);
  const c = mix(hash3(ix, iy, iz + 1, seed), hash3(ix + 1, iy, iz + 1, seed), fx);
  const d = mix(hash3(ix, iy + 1, iz + 1, seed), hash3(ix + 1, iy + 1, iz + 1, seed), fx);
  return mix(mix(a, b, fy), mix(c, d, fy), fz);
}

function fractal(x, y, z, seed, octaves) {
  let total = 0, amplitude = 1, weight = 0;
  for (let i = 0; i < octaves; i++) {
    total += noise3(x, y, z, (seed + Math.imul(i, 1013)) >>> 0) * amplitude;
    weight += amplitude;
    x = x * 2.07 + 19.1; y = y * 2.07 + 7.3; z = z * 2.07 + 31.7;
    amplitude *= 0.49;
  }
  return total / weight;
}

function terrainHeight(x, y, z, world) {
  const seed = world.seed;
  const continental = fractal(x * 2.15 + 9.8, y * 2.15 + 4.3, z * 2.15 - 7.1, seed, 4);
  const land = smoothstep(-0.15, 0.17, continental);
  const ridge = 1 - Math.abs(fractal(x * 13.7 - 3, y * 13.7 + 2, z * 13.7 + 5, seed ^ 0x5bd1e995, 4));
  const mountainMask = smoothstep(0.04, 0.38, continental);
  const detail = fractal(x * 57, y * 57, z * 57, seed ^ 0x27d4eb2d, 3);
  return (mix(-4300 + continental * 900, 380 + continental * 1700, land) + mountainMask * ridge ** 5 * 5800 + detail * 190 * land) * world.heightScale;
}

// Analytical field derivatives reuse the eight hash samples of each noise
// evaluation. Four finite-difference height calls per vertex would repeat those
// hashes; this gives continuous terrain normals with one field evaluation.
function noiseGradient(x, y, z, seed, out) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const tx = x - ix, ty = y - iy, tz = z - iz;
  const fx = smooth(tx), fy = smooth(ty), fz = smooth(tz);
  const dx = 6 * tx * (1 - tx), dy = 6 * ty * (1 - ty), dz = 6 * tz * (1 - tz);
  const a0 = hash3(ix, iy, iz, seed), a1 = hash3(ix + 1, iy, iz, seed);
  const b0 = hash3(ix, iy + 1, iz, seed), b1 = hash3(ix + 1, iy + 1, iz, seed);
  const c0 = hash3(ix, iy, iz + 1, seed), c1 = hash3(ix + 1, iy, iz + 1, seed);
  const d0 = hash3(ix, iy + 1, iz + 1, seed), d1 = hash3(ix + 1, iy + 1, iz + 1, seed);
  const a = mix(a0, a1, fx), b = mix(b0, b1, fx), c = mix(c0, c1, fx), d = mix(d0, d1, fx);
  const low = mix(a, b, fy), high = mix(c, d, fy);
  out[0] = mix(low, high, fz);
  out[1] = mix(mix(a1 - a0, b1 - b0, fy), mix(c1 - c0, d1 - d0, fy), fz) * dx;
  out[2] = mix(b - a, d - c, fz) * dy;
  out[3] = (high - low) * dz;
}

function fractalGradient(x, y, z, seed, octaves, out, temp) {
  let total = 0, gx = 0, gy = 0, gz = 0, amplitude = 1, weight = 0, frequency = 1;
  for (let i = 0; i < octaves; i++) {
    noiseGradient(x, y, z, (seed + Math.imul(i, 1013)) >>> 0, temp);
    total += temp[0] * amplitude;
    const derivativeWeight = amplitude * frequency;
    gx += temp[1] * derivativeWeight; gy += temp[2] * derivativeWeight; gz += temp[3] * derivativeWeight;
    weight += amplitude;
    x = x * 2.07 + 19.1; y = y * 2.07 + 7.3; z = z * 2.07 + 31.7;
    amplitude *= 0.49; frequency *= 2.07;
  }
  out[0] = total / weight; out[1] = gx / weight; out[2] = gy / weight; out[3] = gz / weight;
}

function terrainGradient(x, y, z, world, out, scratch) {
  const [continental, mountain, detail, temp] = scratch;
  fractalGradient(x * 2.15 + 9.8, y * 2.15 + 4.3, z * 2.15 - 7.1, world.seed, 4, continental, temp);
  fractalGradient(x * 13.7 - 3, y * 13.7 + 2, z * 13.7 + 5, world.seed ^ 0x5bd1e995, 4, mountain, temp);
  fractalGradient(x * 57, y * 57, z * 57, world.seed ^ 0x27d4eb2d, 3, detail, temp);
  const c = continental[0], ridge = 1 - Math.abs(mountain[0]);
  const landT = clamp((c + 0.15) / 0.32, 0, 1), mountainT = clamp((c - 0.04) / 0.34, 0, 1);
  const land = smooth(landT), mask = smooth(mountainT);
  const landDerivative = 6 * landT * (1 - landT) / 0.32, maskDerivative = 6 * mountainT * (1 - mountainT) / 0.34;
  const low = -4300 + c * 900, high = 380 + c * 1700;
  out[0] = (mix(low, high, land) + mask * ridge ** 5 * 5800 + detail[0] * 190 * land) * world.heightScale;
  const continentalWeight = 900 + 800 * land + (high - low + detail[0] * 190) * landDerivative + maskDerivative * ridge ** 5 * 5800;
  const mountainWeight = -Math.sign(mountain[0]) * mask * 5 * ridge ** 4 * 5800;
  for (let axis = 1; axis <= 3; axis++) out[axis] = (continental[axis] * 2.15 * continentalWeight + mountain[axis] * 13.7 * mountainWeight + detail[axis] * 57 * 190 * land) * world.heightScale;
}

export function sampleSurfaceNormal(direction, config = DEFAULT_WORLD, surface = null) {
  const world = validateWorldConfig(config), unit = normalized(direction), result = new Float64Array(4);
  validateSimulationSurface(surface, world);
  terrainGradient(...unit, world, result, Array.from({ length: 4 }, () => new Float64Array(4)));
  if (surface) { const offset = surfaceOffsetGradient(surface, unit); for (let i = 0; i < 4; i++) result[i] += offset[i]; }
  const radialGradient = unit[0] * result[1] + unit[1] * result[2] + unit[2] * result[3], r = world.radius + result[0];
  return normalized(unit.map((value, axis) => value - (result[axis + 1] - value * radialGradient) / r));
}

export function sampleHeight(direction, config = DEFAULT_WORLD, surface = null) {
  const world = validateWorldConfig(config), unit = normalized(direction);
  validateSimulationSurface(surface, world);
  return terrainHeight(...unit, world) + sampleSurfaceOffset(surface, unit);
}

function surfaceMaterial(height) { return height < 50 ? 1 : height > 2400 ? 3 : 2; }

export function sampleTerrain(direction, config = DEFAULT_WORLD, surface = null) {
  const world = validateWorldConfig(config), unit = normalized(direction);
  validateSimulationSurface(surface, world);
  const height = terrainHeight(unit[0], unit[1], unit[2], world) + sampleSurfaceOffset(surface, unit), latlon = directionToLatLon(unit);
  return { height, elevation: height, material: surfaceMaterial(height), ...latlon, radius: world.radius + height, source: surface ? 'simulation-surface-v1' : 'synthetic-test-field-v1' };
}

/** Queries and displayed meshes observe the same private epoch snapshot. */
export function samplePreparedTerrain(direction,token,config=DEFAULT_WORLD) {
  const sampler=resolvePreparedDisplaySurfaceSampler(token,config),world=validateWorldConfig(config),unit=normalized(direction);
  const height=terrainHeight(unit[0],unit[1],unit[2],world)+sampler.offset(unit),latlon=directionToLatLon(unit);
  return{height,elevation:height,material:surfaceMaterial(height),...latlon,radius:world.radius+height,source:sampler.hasSurface?'simulation-surface-v1':'synthetic-test-field-v1'};
}

/**
 * Signed volumetric field: density > 0 is solid, density < 0 is empty.
 * This is a queryable foundation for underground data; it does not simulate
 * geology or render a full voxel planet. Synthetic caves are confined below
 * a roof and above a depth limit, and are evaluated lazily in metre units.
 */
// Callers validate world/surface and derive the local surface height once.
// Slice columns share this height across rows; no O(surface vertices) validation
// or seeded-height reevaluation is needed for every underground sample.
function subsurfaceAtPosition(positionWorld, world, height) {
  const radius = Math.hypot(...positionWorld), altitude = radius - world.radius;
  const depth = height - altitude;
  if (depth <= 0) return { density: depth, depth, altitude, height, cave: false, material: 0 };
  // Tangled global-space fields make one continuous cave volume across tiles.
  // Dimensionless noise is converted to a signed distance-like metre value.
  const [x, y, z] = positionWorld;
  const n1 = noise3(x / 460, y / 460, z / 460, world.seed ^ 0x6a09e667);
  const n2 = noise3(x / 510 + 37, y / 510 - 29, z / 510 + 11, world.seed ^ 0x3c6ef372);
  const tunnel = (Math.max(Math.abs(n1), Math.abs(n2)) - 0.17) * 460;
  const caveSolid = Math.max(tunnel, 35 - depth, depth - 2200);
  const density = Math.min(depth, caveSolid);
  return { density, depth, altitude, height, cave: density < 0, material: density < 0 ? 0 : depth < 8 ? surfaceMaterial(height) : depth < 120 ? 3 : 4 };
}

export function sampleSubsurface(positionWorld, config = DEFAULT_WORLD, surface = null) {
  const world = validateWorldConfig(config), unit = normalized(positionWorld);
  validateSimulationSurface(surface, world);
  const height = terrainHeight(unit[0], unit[1], unit[2], world) + sampleSurfaceOffset(surface, unit);
  return subsurfaceAtPosition(positionWorld, world, height);
}

export function sampleDensity(positionWorld, config = DEFAULT_WORLD, surface = null) { return sampleSubsurface(positionWorld, config, surface).density; }

/** Build a tangent-space underground slice without allocating a whole volume. */
export function generateSubsurfaceSlice(direction, options = {}) {
  const world = validateWorldConfig(options.world), unit = normalized(direction), surface = validateSimulationSurface(options.surface, options.world);
  return buildSubsurfaceSlice(unit,options,world,surface===null?null:{hasSurface:true,offset:d=>sampleSurfaceOffset(surface,d)});
}

/** Private capability path; the ordinary public surface path still validates. */
export function generatePreparedSubsurfaceSlice(direction,token,options={}) {
  preparedOptions(options,['world','width','height','span','maxDepth']);
  const sampler=resolvePreparedDisplaySurfaceSampler(token,options.world),world=validateWorldConfig(options.world),unit=normalized(direction);
  return buildSubsurfaceSlice(unit,options,world,sampler);
}

function buildSubsurfaceSlice(unit,options,world,sampler) {
  const hasSurface=sampler?.hasSurface??false;
  const width = options.width ?? 64, height = options.height ?? 40;
  const span = options.span ?? 6000, maxDepth = options.maxDepth ?? 2400;
  if (!Number.isInteger(width) || width < 2 || width > 256 || !Number.isInteger(height) || height < 2 || height > 256 || !Number.isFinite(span) || span <= 0 || span > 100_000 || !Number.isFinite(maxDepth) || maxDepth <= 0 || maxDepth > 10_000) throw new RangeError('Invalid underground slice dimensions.');
  const tangent = normalized(Math.abs(unit[1]) < 0.95 ? [-unit[2], 0, unit[0]] : [1, 0, 0]);
  const density = new Float32Array(width * height), materials = new Uint8Array(width * height);
  for (let col = 0; col < width; col++) {
    const offset = (col / (width - 1) - 0.5) * span;
    const d = normalized([unit[0] + tangent[0] * offset / world.radius, unit[1] + tangent[1] * offset / world.radius, unit[2] + tangent[2] * offset / world.radius]);
    const h = terrainHeight(d[0], d[1], d[2], world) + (hasSurface?sampler.offset(d):0);
    for (let row = 0; row < height; row++) {
      const depth = row / (height - 1) * maxDepth, r = world.radius + h - depth;
      const sample = subsurfaceAtPosition([d[0] * r, d[1] * r, d[2] * r], world, h), index = row * width + col;
      density[index] = sample.density; materials[index] = sample.material;
    }
  }
  return { width, height, span, maxDepth, density, materials, source: hasSurface ? 'simulation-surface-v1' : 'synthetic-test-field-v1' };
}

function preparedOptions(options,allowed) {
  if(!options||typeof options!=='object'||Array.isArray(options)||![Object.prototype,null].includes(Object.getPrototypeOf(options))
    ||Reflect.ownKeys(options).some(key=>typeof key!=='string'||!allowed.includes(key))
    ||Object.values(Object.getOwnPropertyDescriptors(options)).some(d=>!d.enumerable||!Object.hasOwn(d,'value')))throw new TypeError('Prepared display options require closed own data.');
}

function writeColor(target, offset, elevation) {
  let low, high, fraction;
  if (elevation < 0) { low = [0.045, 0.12, 0.18]; high = [0.10, 0.26, 0.32]; fraction = clamp((elevation + 5500) / 5500, 0, 1); }
  else if (elevation < 200) { low = [0.49, 0.47, 0.33]; high = [0.35, 0.44, 0.30]; fraction = elevation / 200; }
  else if (elevation < 2000) { low = [0.35, 0.44, 0.30]; high = [0.39, 0.42, 0.35]; fraction = (elevation - 200) / 1800; }
  else { low = [0.39, 0.42, 0.35]; high = [0.77, 0.79, 0.76]; fraction = clamp((elevation - 2000) / 4000, 0, 1); }
  target[offset] = mix(low[0], high[0], fraction); target[offset + 1] = mix(low[1], high[1], fraction); target[offset + 2] = mix(low[2], high[2], fraction);
}

/**
 * A mesh is a disposable view of authoritative procedural samples. Its display
 * resolution does not alter sample precision. Float64 origin plus Float32 local
 * positions limits render precision loss when inspecting small regions.
 */
export function generateTile(id, options = {}) {
  const tile = parseTileId(id), world = validateWorldConfig(options.world), resolution = options.resolution ?? 24;
  const surface = validateSimulationSurface(options.surface, world);
  return buildTile(tile,world,resolution,surface===null?null:{hasSurface:true,offset:direction=>sampleSurfaceOffset(surface,direction),gradient:(direction,out)=>surfaceOffsetGradient(surface,direction,out)});
}

/** A prepared epoch cannot be forged by a public validation flag or clone. */
export function generatePreparedTile(id,token,options={}) {
  preparedOptions(options,['world','resolution']);
  const sampler=resolvePreparedDisplaySurfaceSampler(token,options.world),tile=parseTileId(id),world=validateWorldConfig(options.world),resolution=options.resolution??24;
  return buildTile(tile,world,resolution,sampler);
}

function buildTile(tile,world,resolution,sampler) {
  const id=tile.id,hasSurface=sampler?.hasSurface??false;
  if (!Number.isInteger(resolution) || resolution < 2 || resolution > 128) throw new RangeError('Tile resolution must be an integer between 2 and 128.');
  const bounds = getTileBounds(id), count = (resolution + 1) ** 2;
  const centerDirection = faceUVToDirection(tile.face, (bounds.uMin + bounds.uMax) / 2, (bounds.vMin + bounds.vMax) / 2);
  const centerHeight = terrainHeight(...centerDirection, world) + (hasSurface?sampler.offset(centerDirection):0);
  if (world.radius + centerHeight <= 0) throw new RangeError('Surface radius must be positive.');
  const center = new Float64Array(centerDirection.map(c => c * (world.radius + centerHeight)));
  const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3), colors = new Float32Array(count * 3), heights = new Float32Array(count);
  const indices = new Uint16Array(resolution * resolution * 6);
  const tileCount = 2 ** tile.level, gridCount = tileCount * resolution;
  const gradient = new Float64Array(4), residualGradient = hasSurface ? new Float64Array(4) : null, scratch = Array.from({ length: 4 }, () => new Float64Array(4));
  let minElevation = Infinity, maxElevation = -Infinity, sum = 0, maxDistanceSq = 0;
  for (let j = 0; j <= resolution; j++) {
    // Integer global-grid addresses preserve parent/child and neighbor samples.
    const v = -1 + 2 * (tile.y * resolution + j) / gridCount;
    for (let i = 0; i <= resolution; i++) {
      const u = -1 + 2 * (tile.x * resolution + i) / gridCount;
      const direction = faceUVToDirection(tile.face, u, v), vertex = j * (resolution + 1) + i, offset = vertex * 3;
      terrainGradient(...direction, world, gradient, scratch);
      if (hasSurface) { sampler.gradient(direction,residualGradient); for (let axis = 0; axis < 4; axis++) gradient[axis] += residualGradient[axis]; }
      const h = gradient[0], r = world.radius + h;
      if (r <= 0) throw new RangeError('Surface radius must be positive.');
      const radialGradient = direction[0] * gradient[1] + direction[1] * gradient[2] + direction[2] * gradient[3];
      let nx = direction[0] - (gradient[1] - direction[0] * radialGradient) / r;
      let ny = direction[1] - (gradient[2] - direction[1] * radialGradient) / r;
      let nz = direction[2] - (gradient[3] - direction[2] * radialGradient) / r;
      const normalLength = Math.hypot(nx, ny, nz); nx /= normalLength; ny /= normalLength; nz /= normalLength;
      let distanceSq = 0;
      for (let axis = 0; axis < 3; axis++) {
        const local = direction[axis] * r - center[axis];
        positions[offset + axis] = local; distanceSq += local * local;
      }
      normals[offset] = nx; normals[offset + 1] = ny; normals[offset + 2] = nz;
      heights[vertex] = h; minElevation = Math.min(minElevation, h); maxElevation = Math.max(maxElevation, h); sum += h; maxDistanceSq = Math.max(maxDistanceSq, distanceSq);
      writeColor(colors, offset, h);
    }
  }
  let index = 0;
  for (let j = 0; j < resolution; j++) for (let i = 0; i < resolution; i++) {
    const a = j * (resolution + 1) + i, b = a + 1, c = a + resolution + 1, d = c + 1;
    indices[index++] = a; indices[index++] = b; indices[index++] = c;
    indices[index++] = b; indices[index++] = d; indices[index++] = c;
  }
  const latlon = directionToLatLon(centerDirection);
  return {
    ...tile, resolution, center, positions, normals, colors, heights, indices, bounds,
    stats: { minElevation, maxElevation, meanElevation: sum / count, vertexCount: count, triangleCount: resolution * resolution * 2, bytes: center.byteLength + positions.byteLength + normals.byteLength + colors.byteLength + heights.byteLength + indices.byteLength, boundingRadius: Math.sqrt(maxDistanceSq), approximateSpanMeters: world.radius * 2 / tileCount, centerLat: latlon.lat, centerLon: latlon.lon },
    source: hasSurface ? 'simulation-surface-v1' : 'synthetic-test-field-v1',
  };
}

export function worldCacheKey(config = DEFAULT_WORLD) {
  const world = validateWorldConfig(config);
  return `${world.schemaVersion}:${world.radius}:${world.seed}:${world.heightScale}`;
}

export function tileBufferList(tile) {
  return [tile.center, tile.positions, tile.normals, tile.colors, tile.heights, tile.indices].map(array => array.buffer);
}
