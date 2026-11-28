/** Exact, bounded provenance for a fresh regional representative-rock scenario.
 * Source table values are retained separately from the project crosswalk.
 * A category-center scenario is not a measured whole-cell rock density.
 */
import { ROCK_DENSITY_SOURCE, ROCK_DENSITY_CROSSWALK } from './rock-density-catalog.js';
import { faceUVToDirection, directionToLatLon } from './world-core.js';

export const LITHOLOGY_DENSITY_INPUT_ID = 'glim-usgs-bedrock-density-scenario-v1';
export const LITHOLOGY_DENSITY_MAPPING = Object.freeze({
  method: 'initial-regional-leaf-center-representative-rock-v1',
  south: 33, northExclusive: 39, west: 124, eastExclusive: 130,
  coordinateMapping: 'wgs84-degrees-on-model-sphere-v1',
  sourceSelection: 'one-native-category-at-initial-leaf-center-v1',
  physicalScope: 'whole-model-leaf-density-scenario-not-geological-observation-v1',
  quantity: 'bedrock-bulk-density-kg-m3-v1',
  outsideAndUnsupported: 'retain-neutral-test-2650-kg-m3-v1',
  fallbackDensityKgM3: 2650,
  otherProperties: 'retain-trial-rock-id-erodibility-weathering-and-soil-v1',
  futureGridPolicy: 'inherit-approved-density-no-source-reinitialization-v1',
  subsequentEditing: 'initial-history-current-values-may-be-edited-v1',
});
const FIXED_LITHOLOGY_DATASET = {
  "schemaVersion": 1,
  "id": "glim-v1-0p5-global-reference-v1",
  "title": "GLiM v1.0 native 0.5° global lithology reference",
  "provider": "Hartmann, Jens; Moosdorf, Nils / PANGAEA",
  "source": {
    "version": "1.0",
    "publishedDate": "2012-09-12",
    "recordUrl": "https://doi.pangaea.de/10.1594/PANGAEA.788537",
    "doi": "10.1594/PANGAEA.788537",
    "paperDoi": "10.1029/2012GC004370",
    "fileUrl": "https://epic.awi.de/id/eprint/31092/1/hartmann-moosdorf_2012.zip",
    "advertisedFileUrl": "https://epic.awi.de/31092/1/hartmann-moosdorf_2012.zip",
    "fileName": "hartmann-moosdorf_2012.zip",
    "license": "CC-BY-3.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/3.0/",
    "citation": "Hartmann, Jens; Moosdorf, Nils (2012): Global Lithological Map Database v1.0 (gridded to 0.5° spatial resolution) [dataset]. PANGAEA, https://doi.org/10.1594/PANGAEA.788537.",
    "retrievedAt": "2026-10-22T22:50:21.671Z",
    "archiveBytes": 38670,
    "archiveSha256": "43b4ce3276b155d804db8ff9fb227d620b4c35015a4cf564eac4d06d2b69d88e",
    "gridMember": {
      "name": "glim_wgs84_0point5deg.txt.asc",
      "bytes": 1235039,
      "sha256": "2323b29b970f032f6630332ba2aa04d648ee1275f96935efb532bdbeadea3f3a"
    },
    "legendMember": {
      "name": "Classnames.txt",
      "bytes": 452,
      "sha256": "046c46bda603676a3d41e9b8167c513625bf14f58bc867f6ad76568f3625c956"
    },
    "manifestSha256": "7037b37142767ab7570eb172679f45903f5792b37121d1470d35f1e9e3a71f67"
  },
  "grid": {
    "horizontalCrs": "EPSG:4326",
    "crsEvidence": "wgs84-filename-no-explicit-crs-tag-v1",
    "registration": "ascii-corner-area-grid-v1",
    "width": 720,
    "height": 360,
    "west": -180,
    "south": -90,
    "north": 90,
    "east": 180,
    "pixelSizeDegrees": 0.5,
    "latitudeOrder": "descending",
    "longitudeOrder": "ascending",
    "layout": "latitude-major-row-major",
    "sourceNoDataValue": -9999
  },
  "reference": {
    "quantity": "native-gridded-lithology-category-v1",
    "spatialMeaning": "single-source-cell-category-not-local-bedrock-observation-v1",
    "aggregationMethod": "source-gridding-method-not-specified-v1",
    "temporalMeaning": "static-compilation-not-simultaneous-observation-v1",
    "physicalMapping": "none-no-calibrated-coefficients-v1",
    "lookup": "floor-north-west-half-open-poles-clamped-antimeridian-wrapped-v1"
  },
  "legend": [
    {
      "value": 1,
      "code": "su",
      "labelEnglish": "Unconsolidated sediments",
      "kind": "lithology"
    },
    {
      "value": 2,
      "code": "vb",
      "labelEnglish": "Basic volcanic rocks",
      "kind": "lithology"
    },
    {
      "value": 3,
      "code": "ss",
      "labelEnglish": "Siliciclastic sedimentary rocks",
      "kind": "lithology"
    },
    {
      "value": 4,
      "code": "pb",
      "labelEnglish": "Basic plutonic rocks",
      "kind": "lithology"
    },
    {
      "value": 5,
      "code": "sm",
      "labelEnglish": "Mixed sedimentary rocks",
      "kind": "lithology"
    },
    {
      "value": 6,
      "code": "sc",
      "labelEnglish": "Carbonate sedimentary rocks",
      "kind": "lithology"
    },
    {
      "value": 7,
      "code": "va",
      "labelEnglish": "Acid volcanic rocks",
      "kind": "lithology"
    },
    {
      "value": 8,
      "code": "mt",
      "labelEnglish": "Metamorphics",
      "kind": "lithology"
    },
    {
      "value": 9,
      "code": "pa",
      "labelEnglish": "Acid plutonic rocks",
      "kind": "lithology"
    },
    {
      "value": 10,
      "code": "vi",
      "labelEnglish": "Intermediate volcanic rocks",
      "kind": "lithology"
    },
    {
      "value": 11,
      "code": "wb",
      "labelEnglish": "Water Bodies",
      "kind": "water"
    },
    {
      "value": 12,
      "code": "py",
      "labelEnglish": "Pyroclastics",
      "kind": "lithology"
    },
    {
      "value": 13,
      "code": "pi",
      "labelEnglish": "Intermediate plutonic rocks",
      "kind": "lithology"
    },
    {
      "value": 14,
      "code": "ev",
      "labelEnglish": "Evaporites",
      "kind": "lithology"
    },
    {
      "value": 15,
      "code": "nd",
      "labelEnglish": "No Data",
      "kind": "no-lithology-data"
    },
    {
      "value": 16,
      "code": "ig",
      "labelEnglish": "Ice and Glaciers",
      "kind": "ice"
    }
  ],
  "encoding": {
    "method": "row-major-rle-u8-v1",
    "noDataCode": 0,
    "tupleOrder": "length-code-v1",
    "decodedLength": 259200
  },
  "statistics": {
    "cellCount": 259200,
    "fileMissingCount": 172102,
    "classCellCounts": [
      14687,
      2560,
      11574,
      634,
      11579,
      4866,
      667,
      8959,
      4178,
      1255,
      553,
      365,
      268,
      163,
      47,
      24743
    ]
  },
  "assetSha256": "1634fead7ec7332413b4e1a832ae0bb2534624bc932ac211b9fbf82ad359e65c"
};
// Bounded native codes at rows102..114/columns608..619 are copied losslessly
// from the pinned CC BY3.0 GLiM grid above. They verify saved initialization
// choices without fetching or decoding a global raster during validation.
const NATIVE_ROI_CODES = Object.freeze([0, 0, 8, 3, 8, 6, 8, 8, 9, 0, 0, 0, 0, 0, 8, 8, 9, 8, 2, 9, 9, 0, 0, 0, 0, 0, 0, 0, 0, 8, 9, 4, 4, 9, 0, 0, 0, 0, 0, 0, 0, 4, 9, 9, 6, 6, 4, 0, 0, 0, 0, 0, 8, 9, 9, 8, 9, 9, 3, 0, 0, 0, 0, 0, 0, 3, 9, 8, 4, 3, 7, 0, 0, 0, 0, 0, 0, 9, 3, 9, 3, 3, 9, 0, 0, 0, 0, 0, 0, 8, 9, 4, 3, 9, 7, 0, 0, 0, 0, 0, 0, 9, 4, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0]);
// This scenario v1 fixes the original regional partition contract. Explicit
// expected supports prevent omitted/duplicated initialization claims even in a
// checksum-resigned file. They are source history, never current grid demands.
const INITIAL_SUPPORT = {
  "1587": {
    "scopeCellCount": 7,
    "mappedCellCount": 2,
    "assignmentCellIds": [
      "PZ/5/3/30",
      "PZ/5/3/31"
    ]
  },
  "1707": {
    "scopeCellCount": 32,
    "mappedCellCount": 7,
    "assignmentCellIds": [
      "PZ/6/7/60",
      "PZ/6/7/61",
      "PZ/6/6/62",
      "PZ/6/7/62",
      "PZ/6/6/63",
      "PZ/6/7/63",
      "PZ/6/8/63"
    ]
  },
  "2115": {
    "scopeCellCount": 140,
    "mappedCellCount": 31,
    "assignmentCellIds": [
      "PY/7/13/0",
      "PY/7/14/0",
      "PY/7/14/1",
      "PY/7/16/0",
      "PZ/7/10/119",
      "PZ/7/11/122",
      "PZ/7/11/123",
      "PZ/7/14/120",
      "PZ/7/15/120",
      "PZ/7/12/122",
      "PZ/7/14/122",
      "PZ/7/15/122",
      "PZ/7/15/123",
      "PZ/7/11/124",
      "PZ/7/13/124",
      "PZ/7/12/125",
      "PZ/7/13/125",
      "PZ/7/15/124",
      "PZ/7/14/125",
      "PZ/7/15/125",
      "PZ/7/12/126",
      "PZ/7/13/126",
      "PZ/7/12/127",
      "PZ/7/15/126",
      "PZ/7/14/127",
      "PZ/7/15/127",
      "PZ/7/16/119",
      "PZ/7/16/121",
      "PZ/7/16/123",
      "PZ/7/17/126",
      "PZ/7/16/127"
    ]
  }
};
const MAX_INITIAL_CELLS = 4096;
const invalid = name => { throw new RangeError(`Invalid lithology-density source metadata: ${name}.`); };
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function keys(value, expected, name) {
  if (!plain(value) || Reflect.ownKeys(value).some(k => typeof k !== 'string')
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(d => !d.enumerable || !Object.hasOwn(d, 'value'))
    || Object.keys(value).sort().join('|') !== [...expected].sort().join('|')) invalid(name);
}
function denseArray(value, name, maximum) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > maximum
    || Reflect.ownKeys(value).length !== value.length + 1 || Object.keys(value).length !== value.length || Object.values(Object.getOwnPropertyDescriptors(value)).some((d, i) => i < value.length && (!d.enumerable || !Object.hasOwn(d, 'value')))
    || Reflect.ownKeys(value).some(k => typeof k !== 'string')) invalid(name);
}
function exactJson(value, expected, name) {
  if (Array.isArray(expected)) {
    denseArray(value, name, expected.length);
    if (value.length !== expected.length) invalid(name);
    for (let i = 0; i < expected.length; i++) exactJson(value[i], expected[i], `${name}[${i}]`);
  } else if (plain(expected)) {
    keys(value, Object.keys(expected), name);
    for (const key of Object.keys(expected)) exactJson(value[key], expected[key], `${name}.${key}`);
  } else if (!Object.is(value, expected)) invalid(name);
}
function integer(value, maximum, name) {
  if (!Number.isSafeInteger(value) || value < 0 || value > maximum || Object.is(value, -0)) invalid(name);
}
function parseLeafId(id) {
  if (typeof id !== 'string' || !/^(PX|NX|PY|NY|PZ|NZ)\/[0-7]\/\d+\/\d+$/.test(id)) invalid('assignment leaf id');
  const [face, l, x, y] = id.split('/'), level = Number(l);
  if ([x, y].some(v => String(Number(v)) !== v || Number(v) >= 2 ** level)) invalid('assignment leaf coordinates');
  return { face, level, x: Number(x), y: Number(y) };
}
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child); Object.freeze(value);
  }
  return value;
}

/** Return an owned source descriptor; only the source parser can brand raster values. */
export function getLithologyDensityDatasetMetadata(reference) {
  const descriptor = Object.fromEntries(Object.keys(FIXED_LITHOLOGY_DATASET).map(key => [key, structuredClone(reference?.[key])]));
  exactJson(descriptor, FIXED_LITHOLOGY_DATASET, 'lithology descriptor');
  return deepFreeze(descriptor);
}

/** Source history may survive edits/remesh; do not compare current density to initial choices. */
export function validateLithologyDensityInputMetadata(value) {
  keys(value, ['schemaVersion', 'id', 'lithologyDataset', 'densitySource', 'crosswalk', 'mapping', 'initialAssignment'], 'input keys');
  if (value.schemaVersion !== 1 || value.id !== LITHOLOGY_DENSITY_INPUT_ID) invalid('input version/id');
  exactJson(value.lithologyDataset, FIXED_LITHOLOGY_DATASET, 'lithology descriptor');
  exactJson(value.densitySource, ROCK_DENSITY_SOURCE, 'density source');
  exactJson(value.crosswalk, ROCK_DENSITY_CROSSWALK, 'project crosswalk');
  exactJson(value.mapping, LITHOLOGY_DENSITY_MAPPING, 'mapping');
  const initial = value.initialAssignment;
  keys(initial, ['initialCellCount', 'scopeCellCount', 'mappedCellCount', 'unmappedScopeCellCount', 'classCounts', 'assignments'], 'initial assignment keys');
  integer(initial.initialCellCount, MAX_INITIAL_CELLS, 'initial cell count');
  if (initial.initialCellCount < 1536) invalid('initial cell count');
  for (const key of ['scopeCellCount', 'mappedCellCount', 'unmappedScopeCellCount']) integer(initial[key], initial.initialCellCount, key);
  if (initial.mappedCellCount + initial.unmappedScopeCellCount !== initial.scopeCellCount) invalid('scope cell counts');
  const support = INITIAL_SUPPORT[initial.initialCellCount];
  if (!support || support.scopeCellCount !== initial.scopeCellCount || support.mappedCellCount !== initial.mappedCellCount) invalid('initial regional support');
  denseArray(initial.assignments, 'assignments', initial.initialCellCount);
  if (initial.assignments.length !== initial.mappedCellCount) invalid('mapped assignment count');
  const cellIds = new Set(), counts = new Map();
  for (const row of initial.assignments) {
    keys(row, ['cellId', 'sourceRow', 'sourceColumn', 'classCode', 'densityKgM3'], 'assignment row');
    const leaf = parseLeafId(row.cellId), scale = 2 ** leaf.level;
    const location = directionToLatLon(faceUVToDirection(leaf.face, -1 + 2 * (leaf.x + 0.5) / scale, -1 + 2 * (leaf.y + 0.5) / scale));
    if (location.lat < LITHOLOGY_DENSITY_MAPPING.south || location.lat >= LITHOLOGY_DENSITY_MAPPING.northExclusive
      || location.lon < LITHOLOGY_DENSITY_MAPPING.west || location.lon >= LITHOLOGY_DENSITY_MAPPING.eastExclusive) invalid('assignment outside initial regional scope');
    if (row.sourceRow !== Math.floor((90 - location.lat) / 0.5) || row.sourceColumn !== Math.floor((location.lon + 180) / 0.5)) invalid('assignment native source coordinates');
    const nativeCode = NATIVE_ROI_CODES[(row.sourceRow - 102) * 12 + row.sourceColumn - 608];
    if (!nativeCode || FIXED_LITHOLOGY_DATASET.legend[nativeCode - 1]?.code !== row.classCode) invalid('assignment native category');
    if (cellIds.has(row.cellId)) invalid('duplicate assignment leaf'); cellIds.add(row.cellId);
    integer(row.sourceRow, 359, 'source row'); integer(row.sourceColumn, 719, 'source column');
    const entry = ROCK_DENSITY_CROSSWALK.find(candidate => candidate.classCode === row.classCode);
    if (!entry || row.densityKgM3 !== entry.densityKgM3) invalid('assignment crosswalk density');
    counts.set(row.classCode, (counts.get(row.classCode) ?? 0) + 1);
  }
  exactJson(initial.assignments.map(row => row.cellId), support.assignmentCellIds, 'ordered initial assignment support');
  denseArray(initial.classCounts, 'class counts', ROCK_DENSITY_CROSSWALK.length);
  if (initial.classCounts.length !== counts.size) invalid('class count length');
  let previousCode = '';
  for (const row of initial.classCounts) {
    keys(row, ['classCode', 'cellCount'], 'class count row');
    if (typeof row.classCode !== 'string' || row.classCode <= previousCode || row.cellCount !== counts.get(row.classCode)) invalid('class histogram');
    previousCode = row.classCode;
  }
  return value;
}

export function createLithologyDensityInputMetadata(reference, initialAssignment) {
  const input = { schemaVersion: 1, id: LITHOLOGY_DENSITY_INPUT_ID,
    lithologyDataset: getLithologyDensityDatasetMetadata(reference), densitySource: structuredClone(ROCK_DENSITY_SOURCE),
    crosswalk: structuredClone(ROCK_DENSITY_CROSSWALK), mapping: { ...LITHOLOGY_DENSITY_MAPPING }, initialAssignment };
  validateLithologyDensityInputMetadata(input); return deepFreeze(input);
}
