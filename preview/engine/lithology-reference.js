/** Read-only native GLiM categories; no calibration or physical state changes. */
import { faceUVToDirection, directionToLatLon, latLonToDirection, parseTileId } from './world-core.js';
import { gridCellIndex } from './simulation-grid.js';
import { validateSimulationState, getCellState } from './simulation-state.js';
import { GEOGRAPHIC_INITIAL_TERRAIN_VERSION } from './geographic-contract.js';
import { ROCK_PROFILES } from './materials-contract.js';

export const MAX_LITHOLOGY_REFERENCE_JSON_BYTES = 2 * 1024 * 1024;
const ID = 'glim-v1-0p5-global-reference-v1';
const FILE = 'hartmann-moosdorf_2012.zip';
const RECORD_URL = 'https://doi.pangaea.de/10.1594/PANGAEA.788537';
const DOWNLOAD_URL = 'https://world-space-studio.shinsihu20616.chatgpt.site/data/glim-v1-0p5-lithology-reference.json';
const GRID = Object.freeze({ horizontalCrs: 'EPSG:4326', crsEvidence: 'wgs84-filename-no-explicit-crs-tag-v1',
  registration: 'ascii-corner-area-grid-v1', width: 720, height: 360, west: -180, south: -90, north: 90, east: 180,
  pixelSizeDegrees: 0.5, latitudeOrder: 'descending', longitudeOrder: 'ascending', layout: 'latitude-major-row-major', sourceNoDataValue: -9999 });
const REFERENCE = Object.freeze({ quantity: 'native-gridded-lithology-category-v1',
  spatialMeaning: 'single-source-cell-category-not-local-bedrock-observation-v1',
  aggregationMethod: 'source-gridding-method-not-specified-v1', temporalMeaning: 'static-compilation-not-simultaneous-observation-v1',
  physicalMapping: 'none-no-calibrated-coefficients-v1', lookup: 'floor-north-west-half-open-poles-clamped-antimeridian-wrapped-v1' });
const ENCODING = Object.freeze({ method: 'row-major-rle-u8-v1', noDataCode: 0, tupleOrder: 'length-code-v1', decodedLength: 259200 });
const LEGEND = Object.freeze([
  ['su', 'Unconsolidated sediments'], ['vb', 'Basic volcanic rocks'], ['ss', 'Siliciclastic sedimentary rocks'],
  ['pb', 'Basic plutonic rocks'], ['sm', 'Mixed sedimentary rocks'], ['sc', 'Carbonate sedimentary rocks'],
  ['va', 'Acid volcanic rocks'], ['mt', 'Metamorphics'], ['pa', 'Acid plutonic rocks'],
  ['vi', 'Intermediate volcanic rocks'], ['wb', 'Water Bodies'], ['py', 'Pyroclastics'],
  ['pi', 'Intermediate plutonic rocks'], ['ev', 'Evaporites'], ['nd', 'No Data'], ['ig', 'Ice and Glaciers'],
].map(([code, labelEnglish], i) => Object.freeze({ value: i + 1, code, labelEnglish,
  kind: i === 10 ? 'water' : i === 14 ? 'no-lithology-data' : i === 15 ? 'ice' : 'lithology' })));
const EXCLUSIONS = Object.freeze(['different-classification-systems', 'native-grid-versus-model-cell', 'static-compilation-versus-current-state', 'independence-not-established']);
const nativeRasters = new WeakMap();
const now = () => globalThis.performance?.now?.() ?? Date.now();
const invalid = name => { throw new RangeError(`Invalid lithology reference ${name}.`); };

function keys(value, expected, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => typeof key !== 'string')
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(d => !d.enumerable || !Object.hasOwn(d, 'value'))
    || Object.keys(value).sort().join('|') !== [...expected].sort().join('|')) invalid(`${name} structure`);
}
function exact(value, expected, name) { if (!Object.is(value, expected)) invalid(name); }
function fixedObject(value, expected, name) {
  keys(value, Object.keys(expected), name);
  for (const [key, item] of Object.entries(expected)) exact(value[key], item, `${name}.${key}`);
}
function text(value, name, maximum = 2048) {
  if (typeof value !== 'string' || !value.length || value.length > maximum || value.trim() !== value || /[\u0000-\u001f\u007f]/u.test(value)) invalid(name);
}
function denseArray(value, count, name) {
  if (!Array.isArray(value) || value.length !== count || Object.keys(value).length !== count
    || value.some((_, i) => !Object.hasOwn(value, i))) invalid(name);
}
function nonnegativeInteger(value, maximum, name) {
  if (!Number.isSafeInteger(value) || Object.is(value, -0) || value < 0 || value > maximum) invalid(name);
}
function hash(value, name) { if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) invalid(name); }
function iso(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|\+00:00)$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 19) !== value.slice(0, 19)) invalid('retrievedAt');
}
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}
function requireRaster(reference) {
  const raster = reference && nativeRasters.get(reference);
  if (!raster) throw new TypeError('A validated lithology reference is required.');
  return raster;
}
async function sha256(value) {
  if (!globalThis.crypto?.subtle) throw new Error('Lithology reference requires SHA-256 support.');
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Decode once into a private Uint8Array; callers cannot mutate native values. */
export async function parseLithologyReference(textInput, { expectedSha256 } = {}) {
  if (typeof textInput !== 'string') throw new TypeError('Lithology reference must be JSON text.');
  if (textInput.length > MAX_LITHOLOGY_REFERENCE_JSON_BYTES || new TextEncoder().encode(textInput).byteLength > MAX_LITHOLOGY_REFERENCE_JSON_BYTES) throw new RangeError('Lithology reference exceeds its byte limit.');
  if (expectedSha256 !== undefined && (typeof expectedSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(expectedSha256))) throw new RangeError('Invalid expected lithology SHA-256.');
  const assetSha256 = await sha256(textInput);
  if (expectedSha256 !== undefined && assetSha256 !== expectedSha256) throw new Error('Lithology reference SHA-256 does not match.');
  let value;
  try { value = JSON.parse(textInput); } catch { invalid('JSON'); }
  keys(value, ['schemaVersion', 'id', 'title', 'provider', 'source', 'grid', 'reference', 'legend', 'encoding', 'runs', 'statistics'], 'dataset');
  exact(value.schemaVersion, 1, 'schemaVersion'); exact(value.id, ID, 'id');
  text(value.title, 'title', 160); text(value.provider, 'provider', 160);
  const source = value.source;
  keys(source, ['version', 'publishedDate', 'recordUrl', 'doi', 'paperDoi', 'fileUrl', 'advertisedFileUrl', 'fileName', 'license', 'licenseUrl', 'citation', 'retrievedAt', 'archiveBytes', 'archiveSha256', 'gridMember', 'legendMember', 'manifestSha256'], 'source');
  for (const [key, expected] of Object.entries({ version: '1.0', publishedDate: '2012-09-12', recordUrl: RECORD_URL,
    doi: '10.1594/PANGAEA.788537', paperDoi: '10.1029/2012GC004370', fileUrl: `https://epic.awi.de/id/eprint/31092/1/${FILE}`,
    advertisedFileUrl: `https://epic.awi.de/31092/1/${FILE}`, fileName: FILE, license: 'CC-BY-3.0', licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    archiveBytes: 38670, archiveSha256: '43b4ce3276b155d804db8ff9fb227d620b4c35015a4cf564eac4d06d2b69d88e' })) exact(source[key], expected, `source.${key}`);
  text(source.citation, 'citation'); iso(source.retrievedAt); hash(source.manifestSha256, 'manifest SHA-256');
  fixedObject(source.gridMember, { name: 'glim_wgs84_0point5deg.txt.asc', bytes: 1235039, sha256: '2323b29b970f032f6630332ba2aa04d648ee1275f96935efb532bdbeadea3f3a' }, 'grid member');
  fixedObject(source.legendMember, { name: 'Classnames.txt', bytes: 452, sha256: '046c46bda603676a3d41e9b8167c513625bf14f58bc867f6ad76568f3625c956' }, 'legend member');
  fixedObject(value.grid, GRID, 'grid'); fixedObject(value.reference, REFERENCE, 'reference'); fixedObject(value.encoding, ENCODING, 'encoding');
  denseArray(value.legend, LEGEND.length, 'legend');
  for (let i = 0; i < LEGEND.length; i++) fixedObject(value.legend[i], LEGEND[i], `legend ${i + 1}`);
  if (!Array.isArray(value.runs) || !value.runs.length || value.runs.length > ENCODING.decodedLength) invalid('run count');
  denseArray(value.runs, value.runs.length, 'runs');
  const raster = new Uint8Array(ENCODING.decodedLength), histogram = new Array(16).fill(0);
  let decodedLength = 0, previousCode = -1, fileMissingCount = 0;
  for (const run of value.runs) {
    denseArray(run, 2, 'run'); const [length, code] = run;
    nonnegativeInteger(length, ENCODING.decodedLength, 'run length'); if (length === 0) invalid('empty run');
    nonnegativeInteger(code, LEGEND.length, 'run code');
    if (code === previousCode || decodedLength + length > ENCODING.decodedLength) invalid('noncanonical run or decoded overflow');
    raster.fill(code, decodedLength, decodedLength + length); decodedLength += length; previousCode = code;
    if (code === 0) fileMissingCount += length; else histogram[code - 1] += length;
  }
  exact(decodedLength, ENCODING.decodedLength, 'decoded length');
  keys(value.statistics, ['cellCount', 'fileMissingCount', 'classCellCounts'], 'statistics');
  exact(value.statistics.cellCount, ENCODING.decodedLength, 'cell count'); exact(value.statistics.fileMissingCount, fileMissingCount, 'file missing count');
  denseArray(value.statistics.classCellCounts, LEGEND.length, 'class histogram');
  for (let i = 0; i < LEGEND.length; i++) exact(value.statistics.classCellCounts[i], histogram[i], `class ${i + 1} count`);
  const { runs, ...metadata } = value;
  const reference = deepFreeze({ ...metadata, assetSha256 });
  nativeRasters.set(reference, raster); return reference;
}

/** Exact native category lookup; longitude +180 wraps to the -180 source edge. */
export function sampleLithologyReference(reference, latitude, longitude) {
  const raster = requireRaster(reference);
  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) throw new RangeError('Lithology query latitude/longitude must lie within the global source bounds.');
  const sourceRow = Math.min(GRID.height - 1, Math.floor((GRID.north - latitude) / GRID.pixelSizeDegrees));
  const wrappedLongitude = longitude === 180 ? -180 : longitude;
  const sourceColumn = Math.floor((wrappedLongitude - GRID.west) / GRID.pixelSizeDegrees);
  const code = raster[sourceRow * GRID.width + sourceColumn], legend = code === 0 ? null : LEGEND[code - 1];
  const west = GRID.west + sourceColumn * GRID.pixelSizeDegrees, north = GRID.north - sourceRow * GRID.pixelSizeDegrees;
  return deepFreeze({ latitude, longitude, sourceRow, sourceColumn,
    pixelBounds: { south: north - GRID.pixelSizeDegrees, north, west, east: west + GRID.pixelSizeDegrees },
    pixelCenter: { latitude: north - GRID.pixelSizeDegrees / 2, longitude: west + GRID.pixelSizeDegrees / 2 },
    sourceValue: code === 0 ? GRID.sourceNoDataValue : code, classCode: legend?.code ?? null,
    classLabelEnglish: legend?.labelEnglish ?? null, kind: legend?.kind ?? 'file-missing' });
}

function descriptor(reference) {
  const fields = ['schemaVersion', 'id', 'title', 'provider', 'source', 'grid', 'reference', 'legend', 'assetSha256'];
  return { ...Object.fromEntries(fields.map(key => [key, structuredClone(reference[key])])), downloadUrl: DOWNLOAD_URL,
    usageNotice: 'GLiM v1.0 gridded0.5deg by Jens Hartmann and Nils Moosdorf (2012), DOI10.1594/PANGAEA.788537, CC BY3.0. Changes: lossless categorical RLE/JSON packaging and selected native-cell lookups. No provider endorsement.',
    physicalModelAttribution: 'project-test-model-not-supplied-by-glim-v1' };
}

/** One validation and ten actual-leaf reads; does not mutate or advance a world. */
export function inspectLithologyReference(simulation, reference, options = {}) {
  const started = now(); requireRaster(reference);
  keys(options, ['selectedTileId'], 'inspection options');
  const tile = parseTileId(options.selectedTileId);
  if (tile.level > 20) throw new RangeError('Lithology selected tile level must not exceed20.');
  const n = 2 ** tile.level, u = -1 + 2 * (tile.x + 0.5) / n, v = -1 + 2 * (tile.y + 0.5) / n;
  const selectedLocation = directionToLatLon(faceUVToDirection(tile.face, u, v));
  validateSimulationState(simulation);
  if (simulation.provenance.initialTerrainVersion !== GEOGRAPHIC_INITIAL_TERRAIN_VERSION || !simulation.provenance.terrainInput
    || simulation.world.radius !== 6371000 || simulation.world.heightScale !== 0) throw new RangeError('Lithology inspection requires an approved geographic Earth world.');
  const queries = [{ id: 'S0', queryRole: 'selected-tile-center', latitude: selectedLocation.lat, longitude: selectedLocation.lon }];
  for (const latitude of [35.2, 35.3, 35.4]) for (const longitude of [128.9, 129, 129.1]) {
    queries.push({ id: `Y${queries.length}`, queryRole: 'predeclared-yangsan-reference', latitude, longitude });
  }
  const points = queries.map(query => {
    const point = sampleLithologyReference(reference, query.latitude, query.longitude);
    const index = gridCellIndex(simulation.grid, latLonToDirection(query.latitude, query.longitude)), cell = getCellState(simulation, index);
    if (!Number.isFinite(cell.soilThickness) || !Number.isFinite(cell.bedrockDensity)) throw new RangeError('Lithology inspection produced nonfinite modeled properties.');
    return { ...point, id: query.id, queryRole: query.queryRole, cellId: cell.id, cellLevel: parseTileId(cell.id).level, cellAreaM2: cell.area,
      modelRockTypeId: cell.rockTypeId, modelRockLabel: ROCK_PROFILES[cell.rockTypeId].label,
      modelBedrockDensityKgM3: cell.bedrockDensity, modelSoilThicknessM: cell.soilThickness };
  });
  const uniqueCount = array => new Set(array.map(point => `${point.sourceRow}/${point.sourceColumn}`)).size;
  const countKind = kind => points.filter(point => point.kind === kind).length;
  return deepFreeze({ schemaVersion: 1, kind: 'lithology-reference-inspection-v1', referenceDataset: descriptor(reference),
    query: { selectedTileId: tile.id, latitude: selectedLocation.lat, longitude: selectedLocation.lon },
    model: { world: { ...simulation.world }, provenance: structuredClone(simulation.provenance),
      clock: { ticks: simulation.clock.ticks.toString(), dtTicks: simulation.clock.dtTicks.toString(), step: simulation.clock.step }, revision: simulation.revision,
      grid: { topology: simulation.grid.topology, cellCount: simulation.grid.cellCount, edgeCount: simulation.grid.edgeCount,
        minLevel: simulation.grid.minLevel ?? simulation.grid.level, maxLevel: simulation.grid.level } },
    method: { sourceLookup: 'native-category-no-interpolation-v1', modelQuantity: 'current-synthetic-test-rock-properties-v1',
      spatialSupport: 'native-source-cell-versus-model-leaf-v1', temporalAlignment: 'not-aligned-v1', physicalUpdate: 'none-read-only-v1',
      coefficientMapping: 'not-calibrated-v1', accuracyInterpretation: 'different-classifications-no-accuracy-statistics-v1' },
    summary: { pointCount: points.length, fileMissingCount: countKind('file-missing'), noLithologyDataCount: countKind('no-lithology-data'),
      waterCount: countKind('water'), iceCount: countKind('ice'), lithologyCount: countKind('lithology'), uniqueNativeCellCount: uniqueCount(points),
      predeclaredPointCount: 9, predeclaredUniqueNativeCellCount: uniqueCount(points.slice(1)), accuracyEligibleCount: 0, accuracyStatistics: null,
      accuracyExclusionReasons: [...EXCLUSIONS] }, points,
    cost: { pointCount: points.length, cellLookups: points.length, validatedCellCount: simulation.grid.cellCount,
      validatedEdgeCount: simulation.grid.edgeCount, processingMs: Math.max(0, now() - started) } });
}
