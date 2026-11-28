/** Explicit fresh global world. Initialization never runs on restoration/regrids. */
import { DEFAULT_WORLD, faceUVToDirection, directionToLatLon, getTileBounds, parseTileId } from './world-core.js';
import { createAdaptiveGeographicSimulation } from './geographic-input.js';
import { createGlobalMacroGrid } from './global-macro-grid.js';
import { getGlobalSoilDatasetMetadata, getGlobalCoverDatasetMetadata, sampleGlobalSoilRaster, sampleGlobalCoverRaster } from './global-input.js';
import { GLOBAL_LITHOLOGY_ASSET } from './global-input-contract.js';
import { createGlobalMacroInputMetadata, GLOBAL_MACRO_INITIAL_GRID } from './global-macro-contract.js';
import { sampleLithologyReference } from './lithology-reference.js';
import { createGlobalRainfallInput, getGlobalClimateDatasetMetadata } from './global-climate-forcing.js';
import { GLOBAL_RAINFALL_FORCING_VERSION } from './global-climate-contract.js';
import { freezeSimulationProvenance } from './geographic-contract.js';
import { compensatedSum, validateSimulationState } from './simulation-state.js';
function accumulator() { let sum = 0, correction = 0; return {add(value) { const next = sum + value; correction += Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum; sum = next; }, value() { return sum + correction; }}; }

export async function createGlobalMacroSimulation(background, soil, cover, climate, lithology, { seed = DEFAULT_WORLD.seed } = {}) {
  const { soilCoverSamplesPerAxis: samplesPerAxis } = GLOBAL_MACRO_INITIAL_GRID;
  const soilMetadata = getGlobalSoilDatasetMetadata(soil), coverMetadata = getGlobalCoverDatasetMetadata(cover), climateMetadata = getGlobalClimateDatasetMetadata(climate);
  sampleLithologyReference(lithology, 0, 0); // Reject forged source before allocating the world.
  if (lithology.id !== GLOBAL_LITHOLOGY_ASSET.id || lithology.assetSha256 !== GLOBAL_LITHOLOGY_ASSET.assetSha256) throw new RangeError('Global initialization requires the pinned native GLiM source.');
  const { grid: macroGrid, initialGrid } = await createGlobalMacroGrid(background);
  const base = createAdaptiveGeographicSimulation(background, macroGrid, initialGrid, seed);
  const {grid} = base, sedimentMass = new Float64Array(grid.cellCount), porosity = base.fields.porosity.slice(), bedrockElevation = base.fields.bedrockElevation.slice(), vegetationCover = new Float64Array(grid.cellCount);
  const soilArea = accumulator(), coverArea = accumulator(), modelArea = accumulator(), classValues = [];
  let soilCells = 0, coverCells = 0;
  for (let i = 0; i < grid.cellCount; i++) {
    const tile = parseTileId(grid.cellIds[i]), bounds = getTileBounds(tile.id), delta = (bounds.uMax - bounds.uMin) / samplesPerAxis;
    const whole = accumulator(), validSoil = accumulator(), bulk = accumulator(), validCover = accumulator(), green = accumulator();
    for (let y = 0; y < samplesPerAxis; y++) for (let x = 0; x < samplesPerAxis; x++) {
      const u = bounds.uMin + (x + .5) * delta, v = bounds.vMin + (y + .5) * delta, weight = (1 + u * u + v * v) ** -1.5;
      const {lat, lon} = directionToLatLon(faceUVToDirection(tile.face, u, v));
      const sourceSoil = sampleGlobalSoilRaster(soil, lat, lon), sourceCover = sampleGlobalCoverRaster(cover, lat, lon);
      whole.add(weight);
      if (sourceSoil.valid) { validSoil.add(weight); bulk.add(weight * sourceSoil.bulkDensityKgM3); }
      if (sourceCover.valid) { validCover.add(weight); green.add(weight * sourceCover.coverFraction); }
    }
    const weight = whole.value(), area = grid.areas[i], validWeight = validSoil.value(), greenWeight = validCover.value(); modelArea.add(area);
    if (validWeight > 0) {
      const meanBulk = bulk.value() / validWeight;
      const poreFraction = 1 - meanBulk / 2650;
      const mass = area * .30 * (bulk.value() / weight);
      // Use the state's exact represented-depth arithmetic to preserve the DEM.
      const depth = (mass / (2650 * (1 - poreFraction))) / area;
      if (!Number.isFinite(mass) || mass <= 0 || !Number.isFinite(depth) || depth <= 0 || poreFraction < 0 || poreFraction >= 1) throw new RangeError('Global initial soil moments are not representable.');
      sedimentMass[i] = mass; porosity[i] = poreFraction; bedrockElevation[i] -= depth; soilCells++; soilArea.add(area * validWeight / weight);
    }
    if (greenWeight > 0) { vegetationCover[i] = green.value() / weight; coverCells++; coverArea.add(area * greenWeight / weight); }
    const location = directionToLatLon(grid.centers.subarray(i * 3, i * 3 + 3)), category = sampleLithologyReference(lithology, location.lat, location.lon);
    classValues.push(category.sourceValue === -9999 ? 0 : category.sourceValue);
  }
  const coverage = (metadata, cells, area) => ({sourceCellCount: metadata.sourceCellCount, sourceValidCellCount: metadata.sourceValidCellCount, modelCellCount: grid.cellCount, modelCellsWithSupport: cells, representedAreaM2: area, modelAreaM2: modelArea.value()});
  const globalInput = createGlobalMacroInputMetadata({soilCoverage: coverage(soilMetadata, soilCells, soilArea.value()), coverCoverage: coverage(coverMetadata, coverCells, coverArea.value()), classValues, climateAssetSha256: climateMetadata.assetSha256, adaptiveGrid: initialGrid});
  const fields = Object.freeze({...base.fields, sedimentMass, porosity, bedrockElevation, vegetationCover});
  const initialized = {...base, fields, ledger: Object.freeze({...base.ledger, initialSediment: compensatedSum(sedimentMass)})};
  const rainfallInput = createGlobalRainfallInput(climate, initialized, {samplesPerAxis: 4});
  const provenance = {...base.provenance, globalInput, rainfallInput, forcingVersion: GLOBAL_RAINFALL_FORCING_VERSION}; freezeSimulationProvenance(provenance);
  const state = {...initialized, provenance, hydrology: Object.freeze({...base.hydrology, config: Object.freeze({...base.hydrology.config, rainfallMmPerHour: 0, rainfallScope: 'global', rainfallCell: null, evaporationMmPerHour: 0})}),
    lastStep: Object.freeze({label: '전 지구 입력 세계 · 토양·녹색피복·분포 강수·암질 참조', processIds: Object.freeze([]), processingMs: 0, changedCells: 0})};
  validateSimulationState(state); return Object.freeze(state);
}
