/**
 * Original transient sediment closure on the accepted spherical water graph.
 * SPACE-inspired cover factors are used with actual outgoing graph discharge;
 * this is not the quasi-steady SPACE solver or a calibrated Earth model.
 * Suspended material moves only with accepted water transfers. Hillslope soil
 * transport is a separate conservative bulk-volume diffusion approximation.
 */
import { advanceCoupledHydrology } from './hydrology.js';
import { validateSimulationState } from './simulation-state.js';
import { DEFAULT_EROSION_CONFIG, validateErosionConfig } from './erosion-contract.js';
import { createMaterialResponse } from './material-properties.js';
import { evolveVegetationCover, stripVegetationCover } from './vegetation.js';

const now = () => globalThis.performance?.now?.() ?? Date.now();
function finite(value, label) {
  if (!Number.isFinite(value)) throw new RangeError(`Landscape ${label} overflowed.`);
  return value;
}
function sum() {
  let value = 0, correction = 0;
  return { add(x) { const next = value + x; correction += Math.abs(value) >= Math.abs(x) ? (value - next) + x : (x - next) + value; value = next; }, get() { return value + correction; } };
}

/** One coupled water/material transaction, advancing the physical clock once. */
export function advanceLandscape(state, options = {}) {
  return advanceLandscapeKernel(state, options);
}

/** Internal reference operator with global work/capture hooks for a one-microsecond fallback. */
export function advanceReferenceLandscape(state, options = {}, internal = {}) {
  return advanceLandscapeKernel(state, options, internal);
}

/** Internal fast operator: water and its sediment processes, without slow creep/weathering. */
export function advanceFastLandscape(state, options = {}, internal = {}) {
  return advanceLandscapeKernel(state, options, { ...internal, fastOnly: true });
}

function advanceLandscapeKernel(state, { seconds = 60, config = state?.erosion?.config ?? DEFAULT_EROSION_CONFIG, hydrologyConfig = state?.hydrology?.config } = {}, internal = {}) {
  const started = now();
  validateSimulationState(state);
  const checked = validateErosionConfig(config);
  const response = internal.materialResponse === undefined ? createMaterialResponse(state) : internal.materialResponse, materialConfig = state.materials.config;
  const vegetationConfig = state.vegetation.config, vegetationEnabled = vegetationConfig.enabled;
  const { grid } = state, count = grid.cellCount, edges = grid.edgeCount;
  // Every buffer is reused across accepted steps and rejected trials. The
  // proposed arrays are never written into the accepted draft until commit.
  const bedrock = new Float64Array(count), soil = new Float64Array(count), suspended = new Float64Array(count);
  const netWater = new Float64Array(count), netSuspended = new Float64Array(count), netSoil = new Float64Array(count);
  const power = new Float64Array(count), width = new Float64Array(count), hillslopeOut = new Float64Array(count);
  const hillslopeScale = new Float64Array(count), soilRemaining = new Float64Array(count), diffusionSum = new Float64Array(count), dryDeposit = new Float64Array(count);
  const hillslopeRates = new Float64Array(edges);
  // Enabled materials add only two cell buffers; legacy disabled calls keep the
  // original scratch footprint. Trial production never enters accepted totals.
  const trialProducedThickness = response && !internal.fastOnly ? new Float64Array(count) : null;
  const producedThickness = response && !internal.fastOnly ? new Float64Array(count) : null;
  const trialCover = vegetationEnabled ? new Float64Array(count) : null;
  const vegetationTotals = vegetationEnabled ? { coverAreaGainedM2: sum(), coverAreaLostM2: sum(), erosionCoverAreaLostM2: sum() } : null;
  const weatheredMass = sum();
  const totals = { bedrockConverted: sum(), soilEntrained: sum(), deposited: sum(), advectedMass: sum(), hillslopeTransferred: sum(), exfiltratedWater: sum() };
  let trialStats = null, maximumChange = 0;

  const coupling = {
    skipWeathering: Boolean(internal.fastOnly),
    trial({ fields, elevation, provisionalSurface, provisionalSoil, head, edgeRates, dt, safetyFactor }) {
      netWater.fill(0); netSuspended.fill(0); netSoil.fill(0); power.fill(0); width.fill(0);
      hillslopeOut.fill(0); diffusionSum.fill(0); dryDeposit.fill(0);
      trialProducedThickness?.fill(0);
      trialStats = { weatheredMass: sum(), bedrockConverted: sum(), soilEntrained: sum(), deposited: sum(), advectedMass: sum(), hillslopeTransferred: sum(), maxAbsTerrainChange: 0 };
      if (vegetationEnabled) for (const key of Object.keys(vegetationTotals)) trialStats[key] = sum();
      let stableSeconds = Infinity, activeHillslope = false;
      for (let e = 0; e < edges; e++) {
        const a = grid.edgeCells[2 * e], b = grid.edgeCells[2 * e + 1];
        const q = edgeRates[e], volume = q * dt;
        netWater[a] -= volume; netWater[b] += volume;
        if (q !== 0) {
          const donor = q > 0 ? a : b;
          power[donor] += Math.abs(q) * Math.abs(head[a] - head[b]) / grid.centerDistances[e];
          width[donor] += grid.edgeLengths[e];
        }
        const slopeFactor = response ? (response.hillslopeFactor[a] + response.hillslopeFactor[b]) / 2 : 1;
        const conductance = internal.fastOnly ? 0 : checked.hillslopeDiffusivityM2PerS * slopeFactor * grid.edgeLengths[e] / grid.centerDistances[e];
        const bulkA = fields.solidDensity[a] * (1 - fields.porosity[a]);
        const bulkB = fields.solidDensity[b] * (1 - fields.porosity[b]);
        // Mass crosses once; each receiving cell converts it with its own bulk
        // density. Include density ratios in the explicit diffusion bound.
        diffusionSum[a] += conductance * Math.max(1, bulkB / bulkA);
        diffusionSum[b] += conductance * Math.max(1, bulkA / bulkB);
        const qBulk = conductance * (elevation[a] - elevation[b]);
        const hillslopeDonor = qBulk >= 0 ? a : b;
        const massRate = fields.sedimentMass[hillslopeDonor] === 0 ? 0 : finite(qBulk * (qBulk >= 0 ? bulkA : bulkB), 'hillslope rate');
        hillslopeRates[e] = massRate;
        if (massRate > 0) hillslopeOut[a] += massRate;
        else hillslopeOut[b] -= massRate;
      }
      for (let i = 0; i < count; i++) {
        const area = grid.areas[i], density = fields.solidDensity[i], bulk = density * (1 - fields.porosity[i]);
        finite(hillslopeOut[i], 'aggregate hillslope outflow'); finite(diffusionSum[i], 'aggregate hillslope conductance');
        const thickness = fields.sedimentMass[i] / bulk / area;
        const cover = Math.exp(-thickness / checked.coverDepthM);
        const omega = width[i] > 0 ? power[i] / width[i] : 0;
        const excess = Math.max(0, omega - checked.criticalStreamPowerM2PerS);
        const requestedRockDrop = finite(checked.bedrockErodibilityPerM * (response ? response.rockErodibilityFactor[i] : 1) * excess * cover * dt, 'bedrock lowering');
        const lowered = fields.bedrockElevation[i] - requestedRockDrop;
        // Credit the actual representable lowering; a sub-ULP request has zero
        // material production, rather than creating mass from unchanged rock.
        const actualRockDrop = fields.bedrockElevation[i] - lowered;
        const produced = finite(actualRockDrop * area * fields.bedrockDensity[i], 'bedrock conversion');
        const requestedSoil = finite(checked.sedimentErodibilityPerM * (response ? response.soilErodibilityFactor[i] : 1) * excess * (-Math.expm1(-thickness / checked.coverDepthM)) * dt * area * density, 'soil entrainment');
        const entrained = Math.min(fields.sedimentMass[i], requestedSoil);
        bedrock[i] = lowered;
        soil[i] = fields.sedimentMass[i] - entrained;
        suspended[i] = finite(fields.suspendedSedimentMass[i] + produced + entrained, 'mobile sediment');
        trialStats.bedrockConverted.add(produced); trialStats.soilEntrained.add(entrained);
        soilRemaining[i] = soil[i];
        const requestedOut = finite(hillslopeOut[i] * dt, 'requested hillslope outflow');
        // A bare donor has exactly zero soil flux. Finite supply is a physical
        // constraint, independent of the diffusion stability bound.
        hillslopeScale[i] = requestedOut > 0 ? Math.min(1, soil[i] / requestedOut) : 1;
      }
      for (let e = 0; e < edges; e++) {
        const a = grid.edgeCells[2 * e], b = grid.edgeCells[2 * e + 1], q = edgeRates[e];
        if (q !== 0) {
          const donor = q > 0 ? a : b, receiver = q > 0 ? b : a;
          const availableWater = provisionalSurface[donor];
          if (!(availableWater > 0)) throw new RangeError('Sediment advection has a dry water donor.');
          const fraction = Math.abs(q) * dt / availableWater;
          if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1) throw new RangeError('Sediment advection exceeds available donor water.');
          const mass = finite(suspended[donor] * fraction, 'advected mass');
          netSuspended[donor] -= mass; netSuspended[receiver] += mass;
          trialStats.advectedMass.add(mass);
        }
        const rate = hillslopeRates[e], donor = rate >= 0 ? a : b, receiver = rate >= 0 ? b : a;
        const mass = Math.min(soilRemaining[donor], finite(Math.abs(rate) * dt * hillslopeScale[donor], 'hillslope mass'));
        if (mass > 0) activeHillslope = true;
        soilRemaining[donor] -= mass; netSoil[receiver] += mass;
        trialStats.hillslopeTransferred.add(mass);
      }
      for (let i = 0; i < count; i++) {
        const area = grid.areas[i], bulk = fields.solidDensity[i] * (1 - fields.porosity[i]);
        if (activeHillslope && diffusionSum[i] > 0) stableSeconds = Math.min(stableSeconds, safetyFactor * area / diffusionSum[i]);
        soil[i] = soilRemaining[i] + netSoil[i]; suspended[i] += netSuspended[i];
        if (!Number.isFinite(soil[i]) || soil[i] < 0 || !Number.isFinite(suspended[i]) || suspended[i] < 0) throw new RangeError('Landscape produced invalid material storage.');
        const finalWater = provisionalSurface[i] + netWater[i];
        if (!Number.isFinite(finalWater) || finalWater < 0) throw new RangeError('Landscape received invalid water storage.');
        // Exact integration of dS/dt=−v*A*S/W holds W at the post-transfer
        // water volume for this split substep. It remains positive at any dt.
        const fraction = finalWater === 0 ? 1 : -Math.expm1(-checked.effectiveSettlingVelocityMPerS * (response ? response.settlingFactor[i] : 1) * area * dt / finalWater);
        const deposited = suspended[i] * fraction;
        if (finalWater === 0) dryDeposit[i] = deposited;
        suspended[i] -= deposited; soil[i] += deposited;
        trialStats.deposited.add(deposited);
        if (!internal.fastOnly && response && materialConfig.weatheringRateMPerS > 0 && response.weatheringFactor[i] > 0) {
          // Analytical isolated weathering with fixed material properties:
          // dH/dt=alpha*P0*exp(-H/Hstar), alpha=rhoRock/rhoBulk.
          // This split phase converts rock directly into deposited soil.
          const depthScale = materialConfig.weatheringDecayDepthM;
          const shielding = Math.exp(-(soil[i] / bulk / area) / depthScale);
          if (shielding > 0) {
            const alpha = finite(fields.bedrockDensity[i] / bulk, 'weathering density ratio');
            if (!(alpha > 0)) throw new RangeError('Weathering density ratio is not representable.');
            const argument = finite(alpha * materialConfig.weatheringRateMPerS * response.weatheringFactor[i] * dt * shielding / depthScale, 'weathering increment');
            const requestedDrop = finite(depthScale * Math.log1p(argument) / alpha, 'weathering lowering');
            const afterWeathering = bedrock[i] - requestedDrop;
            const actualDrop = bedrock[i] - afterWeathering;
            const mass = finite(actualDrop * area * fields.bedrockDensity[i], 'weathered mass');
            bedrock[i] = afterWeathering;
            soil[i] = finite(soil[i] + mass, 'weathered soil');
            trialProducedThickness[i] = finite(mass / bulk / area, 'produced soil thickness');
            trialStats.weatheredMass.add(mass); trialStats.bedrockConverted.add(mass);
          }
        }
        const newElevation = finite(bedrock[i] + soil[i] / bulk / area, 'surface elevation');
        const change = Math.abs(newElevation - elevation[i]);
        trialStats.maxAbsTerrainChange = Math.max(trialStats.maxAbsTerrainChange, change);
        // Dry suspension settling is an instantaneous phase correction and
        // cannot be made smaller by reducing dt. All continuous deformation
        // remains bounded, including wet settling and bedrock/soil changes.
        const continuousChange = (fields.bedrockElevation[i] - bedrock[i]) + Math.abs((soil[i] - fields.sedimentMass[i] - dryDeposit[i]) / bulk / area);
        if (continuousChange > checked.maxTerrainChangeM) stableSeconds = Math.min(stableSeconds, dt * 0.8 * checked.maxTerrainChangeM / continuousChange);
        if (vegetationEnabled) {
          // Gross entrainment/creep loss precedes incoming soil and weathering.
          // Deposition cannot resurrect cover stripped earlier in this trial.
          const original = fields.vegetationCover[i];
          const stripped = stripVegetationCover(original, fields.sedimentMass[i] - soilRemaining[i], fields.sedimentMass[i]);
          const capacity = fields.porosity[i] * soil[i] / bulk;
          const saturation = capacity > 0 ? Math.min(provisionalSoil[i], capacity) / capacity : 0;
          const cover = internal.fastOnly ? stripped : evolveVegetationCover(stripped, soil[i] / bulk / area, saturation, dt, vegetationConfig);
          trialCover[i] = cover;
          const removedArea = (original - stripped) * area;
          trialStats.erosionCoverAreaLostM2.add(removedArea);
          trialStats.coverAreaLostM2.add(removedArea + Math.max(0, stripped - cover) * area);
          trialStats.coverAreaGainedM2.add(Math.max(0, cover - stripped) * area);
        }
      }
      return stableSeconds;
    },
    commit(fields) {
      for (let i = 0; i < count; i++) {
        fields.bedrockElevation[i] = bedrock[i]; fields.sedimentMass[i] = soil[i]; fields.suspendedSedimentMass[i] = suspended[i];
        if (vegetationEnabled) fields.vegetationCover[i] = trialCover[i];
        fields.bedrockErodedMass[i] = state.fields.bedrockErodedMass[i] + (state.fields.bedrockElevation[i] - bedrock[i]) * grid.areas[i] * fields.bedrockDensity[i];
        if (producedThickness) producedThickness[i] += trialProducedThickness[i];
        const capacity = fields.porosity[i] * (soil[i] / (fields.solidDensity[i] * (1 - fields.porosity[i])));
        const excess = Math.max(0, fields.soilWater[i] - capacity);
        if (excess > 0) {
          fields.soilWater[i] = capacity; fields.surfaceWater[i] += excess;
          totals.exfiltratedWater.add(excess);
        }
      }
      for (const key of ['bedrockConverted', 'soilEntrained', 'deposited', 'advectedMass', 'hillslopeTransferred']) totals[key].add(trialStats[key].get());
      weatheredMass.add(trialStats.weatheredMass.get());
      if (vegetationEnabled) for (const key of Object.keys(vegetationTotals)) vegetationTotals[key].add(trialStats[key].get());
      maximumChange = Math.max(maximumChange, trialStats.maxAbsTerrainChange);
    },
    finish(hydroStats) {
      const lastRun = { seconds: hydroStats.seconds, substeps: hydroStats.substeps,
        ...Object.fromEntries(Object.entries(totals).map(([key, value]) => [key, finite(value.get(), key)])),
        maxAbsTerrainChange: maximumChange, minSubstepSeconds: hydroStats.minSubstepSeconds, processingMs: now() - started };
      return Object.freeze({ schemaVersion: 1, config: Object.freeze({ ...checked }), lastRun: Object.freeze(lastRun) });
    },
    finishMaterials(hydroStats) {
      if (!response || internal.fastOnly) return Object.freeze({ ...state.materials, lastRun: null });
      internal.onProducedThickness?.(producedThickness);
      let weatheredCells = 0, maxProducedSoilThickness = 0;
      for (let i = 0; i < count; i++) {
        if (producedThickness[i] > 0) weatheredCells++;
        maxProducedSoilThickness = Math.max(maxProducedSoilThickness, producedThickness[i]);
      }
      return Object.freeze({ schemaVersion: 1, config: Object.freeze({ ...materialConfig }), lastRun: Object.freeze({
        seconds: hydroStats.seconds, substeps: hydroStats.substeps, weatheredMass: finite(weatheredMass.get(), 'integrated weathering'),
        weatheredCells, maxProducedSoilThickness, minSubstepSeconds: hydroStats.minSubstepSeconds, processingMs: now() - started,
      }) });
    },
    finishVegetation(hydroStats) {
      if (!vegetationEnabled) return Object.freeze({ ...state.vegetation, lastRun: null });
      return Object.freeze({ schemaVersion: 1, config: vegetationConfig, lastRun: Object.freeze({
        seconds: hydroStats.seconds, substeps: hydroStats.substeps,
        ...Object.fromEntries(Object.entries(vegetationTotals).map(([key, value]) => [key, finite(value.get(), key)])), processingMs: now() - started,
      }) });
    },
  };
  return advanceCoupledHydrology(state, { seconds, config: hydrologyConfig }, coupling, response, internal.workBudget, internal);
}

/** Additional landscape scratch only, excluding water scratch/history/drafts. */
export function estimateErosionScratchBytes(grid, { materialsEnabled = false, vegetationEnabled = false } = {}) { return (((materialsEnabled ? 15 : 13) + (vegetationEnabled ? 1 : 0)) * grid.cellCount + grid.edgeCount) * Float64Array.BYTES_PER_ELEMENT; }
