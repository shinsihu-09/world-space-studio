/**
 * Original conservative storage-cell Manning graph approximation.
 * This is not a full 2-D shallow-water or local-inertial solver. It has no
 * momentum or Coriolis. Optional trial subsurface routing is a separate
 * accepted-step internal transfer. Its opt-in head mode is a lumped trial model, not a resolved aquifer solver. Optional landscape coupling uses
 * the same accepted water substeps; advanceHydrology alone leaves sediment fixed. Display geometry
 * is never a solver input. All integrated quantities use metres, m³ and seconds.
 */
import { applySimulationTransaction, validateSimulationState } from './simulation-state.js';
import { secondsToTicks } from './simulation-contract.js';
import { DEFAULT_HYDROLOGY_CONFIG, validateHydrologyConfig } from './hydrology-contract.js';
import { createMaterialResponse, updateMaterialCoverResponse } from './material-properties.js';
import { createHydrologyNormalWorkspace, updateHydrologyNormalFactors, estimateHydrologyNormalScratchBytes } from './hydrology-normal.js';
import { createHydrologyQuadraticWorkspace, updateHydrologyQuadraticSlopes, estimateHydrologyQuadraticScratchBytes } from './hydrology-quadratic.js';
import { createHydrologyFaceIntegralWorkspace, updateHydrologyFaceIntegralSlopes, integrateHydrologyFaceIntegralRate, estimateHydrologyFaceIntegralScratchBytes } from './hydrology-face-integral.js';
import { createHydrologyFluxCorrectionWorkspace, limitHydrologyFluxCorrection, estimateHydrologyFluxCorrectionScratchBytes } from './hydrology-flux-correction.js';
import { validateRainfallHydrologyConfig } from './rainfall-input-contract.js';
import { prepareRainfallContext, validateRainfallContext } from './rainfall-forcing.js';
import { validateEvaporationHydrologyConfig } from './evaporation-input-contract.js';
import { prepareEvaporationContext, validateEvaporationContext } from './evaporation-forcing.js';
import { prepareSubsurfaceFlowWorkspace, advanceSubsurfaceFlow, getSubsurfaceFlowWorkspaceResult } from './subsurface-flow.js';
import { prepareSubsurfaceFlowPlan } from './subsurface-flow-contract.js';

const MICROS = 1_000_000;
const MM_PER_HOUR_TO_METRES_PER_SECOND = 1 / 3_600_000;
const MAX_CELL_TRIAL_WORK = 10_000_000;
const now = () => globalThis.performance?.now?.() ?? Date.now();

function accumulator() {
  let sum = 0, correction = 0;
  return {
    add(value) {
      const next = sum + value;
      correction += Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum;
      sum = next;
    },
    value() { return sum + correction; },
  };
}
function finite(value, what) {
  if (!Number.isFinite(value)) throw new RangeError(`Hydrology ${what} overflowed.`);
  return value;
}

/**
 * One public call is one atomic model transaction. Sources and edge fluxes are
 * subcycled on integer microseconds; rejected trials cannot change accepted
 * arrays, time, source totals or history. Configuration is stored with the result.
 */
export function advanceHydrology(state, options = {}) {
  return advanceCoupledHydrology(state, options);
}

/** Internal process seam: trial is scratch-only and commit runs once per accepted substep. */
export function advanceCoupledHydrology(state, { seconds = 60, config = state?.hydrology?.config ?? DEFAULT_HYDROLOGY_CONFIG } = {}, coupling = null, materialResponse = undefined, workBudget = null, internal = {}) {
  const started = now();
  validateSimulationState(state);
  const response = materialResponse === undefined ? createMaterialResponse(state) : materialResponse;
  const checked = validateHydrologyConfig(config, state.grid);
  const rainfallInput = state.provenance?.rainfallInput;
  validateRainfallHydrologyConfig(rainfallInput, checked);
  const evaporationInput = state.provenance?.evaporationInput;
  validateEvaporationHydrologyConfig(evaporationInput, checked);
  const durationTicks = secondsToTicks(seconds);
  if (durationTicks <= 0n || seconds > 86400) throw new RangeError('Hydrology duration must be positive and at most 86,400 seconds per call.');
  const duration = Number(durationTicks), maxStep = Number(secondsToTicks(checked.maxSubstepSeconds));
  if (!Number.isSafeInteger(duration) || maxStep < 1) throw new RangeError('Hydrology time must use representable integer microseconds.');
  const rainfallStartTicks = internal.rainfallStartTicks ?? state.clock.ticks;
  if (rainfallInput && rainfallStartTicks !== state.clock.ticks) throw new RangeError('Rainfall physical start must match the kernel clock.');
  const rainfall = internal.rainfallContext === undefined
    ? prepareRainfallContext(state.grid, rainfallInput, rainfallStartTicks, rainfallStartTicks + durationTicks)
    : validateRainfallContext(internal.rainfallContext, state.grid, rainfallInput, rainfallStartTicks, rainfallStartTicks + durationTicks);
  const evaporation = internal.evaporationContext === undefined
    ? prepareEvaporationContext(state.grid, evaporationInput, rainfallInput, rainfall, rainfallStartTicks, rainfallStartTicks + durationTicks)
    : validateEvaporationContext(internal.evaporationContext, state.grid, evaporationInput, rainfallInput, rainfall, rainfallStartTicks, rainfallStartTicks + durationTicks);
  const rainfallAreas = rainfall?.areaByCell, evaporationAreas = evaporation?.areaByCell;
  const { grid } = state, count = grid.cellCount, edges = grid.edgeCount;
  const subsurfaceWorkspace = prepareSubsurfaceFlowWorkspace(state);
  const subsurfaceHeadModel = state.subsurfaceFlow?.schemaVersion === 2 || state.subsurfaceFlow?.schemaVersion === 3;
  const subsurfaceFlowPlan = subsurfaceWorkspace ? prepareSubsurfaceFlowPlan(state, { seconds: duration / MICROS, workspace: subsurfaceWorkspace }) : null;
  const rainRate = checked.rainfallMmPerHour * MM_PER_HOUR_TO_METRES_PER_SECOND;
  const evaporationRate = checked.evaporationMmPerHour * MM_PER_HOUR_TO_METRES_PER_SECOND;
  const infiltrationRate = checked.infiltrationMmPerHour * MM_PER_HOUR_TO_METRES_PER_SECOND;
  const rainCell = checked.rainfallScope === 'cell' ? grid.cellIndex.get(checked.rainfallCell) : -1;
  if (checked.rainfallScope === 'cell' && !Number.isInteger(rainCell)) throw new RangeError('Rainfall cell is not in the calculation grid.');

  // Scratch buffers are allocated once per transaction, never per edge or step.
  const elevation = new Float64Array(count), poreCapacity = new Float64Array(count);
  const provisionalSurface = new Float64Array(count), provisionalSoil = new Float64Array(count);
  const trialRainByCell = new Float64Array(count), trialEvaporationByCell = new Float64Array(count);
  const head = new Float64Array(count), conductivitySum = new Float64Array(count);
  const outflow = new Float64Array(count), netVolume = new Float64Array(count);
  const edgeRates = new Float64Array(edges);
  // The optional normal-gradient fit owns only reusable scratch. Geometry is
  // cached by its accepted read-only partition; heads are refitted after every
  // source trial, including rejected trials with a smaller source interval.
  const normalWorkspace = checked.edgeSlope === 'limited-normal-v1' ? createHydrologyNormalWorkspace(grid) : null;
  const faceIntegrated = checked.edgeSlope === 'cell-integrated-quadratic-v1';
  const cellCorrected = checked.edgeSlope === 'cell-limited-quadratic-v1' || faceIntegrated;
  const quadraticWorkspace = checked.edgeSlope === 'cell-limited-quadratic-v1' ? createHydrologyQuadraticWorkspace(grid) : null;
  const faceIntegralWorkspace = faceIntegrated ? createHydrologyFaceIntegralWorkspace(grid) : null;
  const fluxCorrectionWorkspace = cellCorrected ? createHydrologyFluxCorrectionWorkspace(grid) : null;
  const lowRates = cellCorrected ? new Float64Array(edges) : null, highRates = cellCorrected ? new Float64Array(edges) : null;
  // Accepted-step history is separate from reusable trial scratch. Keep gross
  // forward/reverse volumes so a later reversal does not erase real exchange.
  const edgeForward = new Float64Array(edges), edgeReverse = new Float64Array(edges);
  const rainByCell = new Float64Array(count), evaporationByCell = new Float64Array(count), initialWaterByCell = new Float64Array(count);
  for (let i = 0; i < count; i++) initialWaterByCell[i] = state.fields.surfaceWater[i] + state.fields.soilWater[i];
  const rainTotal = accumulator(), evaporationTotal = accumulator(), infiltrationTotal = accumulator(), transferTotal = accumulator();
  const stats = { seconds: duration / MICROS, substeps: 0, retries: 0, rainInput: 0, evaporated: 0, infiltrated: 0, transferredVolume: 0,
    maxDischarge: 0, maxDepth: 0, minSubstepSeconds: duration / MICROS, processingMs: 0 };

  const accepted = applySimulationTransaction(state, {
    seconds: duration / MICROS, label: coupling ? '물·침식·토사 운반·퇴적' : '강수·증발·침투·지표수 이동',
    processIds: [...(coupling ? ['hydrology.graph-manning', 'erosion.water-coupled'] : ['hydrology.graph-manning']),
      ...(response ? ['materials.response'] : []), ...(coupling && !coupling.skipWeathering && response && state.materials.config.weatheringRateMPerS > 0 ? ['materials.weathering'] : []),
      ...(coupling && state.vegetation.config.enabled ? ['vegetation.cover-dynamics'] : []), ...(rainfall ? [rainfall.processId ?? 'forcing.power-hourly-patch'] : []), ...(evaporation ? ['forcing.power-evland-withdrawal'] : []), ...(subsurfaceWorkspace ? [state.subsurfaceFlow.schemaVersion === 3 ? 'subsurface.head-network-test' : subsurfaceHeadModel ? 'subsurface.head-exchange-test' : 'subsurface.downward-routing-test'] : [])],
    internalBedrockConversion: Boolean(coupling),
    ...(subsurfaceWorkspace ? { subsurfaceFlowPlan } : {}),
    update({ fields }) {
      const updateGeometry = () => { for (let i = 0; i < count; i++) {
        const soilVolume = fields.sedimentMass[i] / (fields.solidDensity[i] * (1 - fields.porosity[i]));
        elevation[i] = finite(fields.bedrockElevation[i] + soilVolume / grid.areas[i], 'elevation');
        poreCapacity[i] = finite(fields.porosity[i] * soilVolume, 'soil capacity');
        stats.maxDepth = Math.max(stats.maxDepth, fields.surfaceWater[i] / grid.areas[i]);
      } };
      updateGeometry();
      let remaining = duration, trialWork = subsurfaceWorkspace?.preparationWorkUnits ?? 0;
      if (trialWork) workBudget?.consume(trialWork, 'control');
      if (trialWork > MAX_CELL_TRIAL_WORK) throw new RangeError('Hydrology subsurface preparation work budget exceeded.');
      while (remaining > 0) {
        if (coupling && stats.substeps > 0) updateGeometry();
        // Coarse/fine branches and accepted substeps may have different cover.
        // Static material buffers remain cached; only current cover is refit.
        if (coupling && state.vegetation.config.enabled) updateMaterialCoverResponse(response, fields, state.materials.config.vegetationRoughnessGain);
        if (stats.substeps >= checked.maxSubsteps) throw new RangeError('Hydrology substep budget exceeded; reduce duration or inspect flow conditions.');
        let stepTicks = Math.min(remaining, maxStep);
        let forcingRate = 0, forcingEvaporationRate = 0, forcingTicks;
        if (rainfall) {
          const absoluteTicks = rainfallStartTicks + BigInt(duration - remaining);
          stepTicks = Math.min(stepTicks, Number(rainfall.nextBoundary(absoluteTicks) - absoluteTicks));
          if (rainfall.spatiallyDistributed) forcingTicks = absoluteTicks;
          else forcingRate = rainfall.rateAt(absoluteTicks);
        }
        if (evaporation) {
          const absoluteTicks = rainfallStartTicks + BigInt(duration - remaining);
          stepTicks = Math.min(stepTicks, Number(evaporation.nextBoundary(absoluteTicks) - absoluteTicks));
          forcingEvaporationRate = evaporation.rateAt(absoluteTicks);
        }
        let trialRain, trialEvaporation, trialInfiltration, trialMaxDischarge;
        for (let attempt = 0; ; attempt++) {
          if (attempt > 64) throw new RangeError('Hydrology timestep did not converge.');
          trialWork += count;
          workBudget?.consume(count, 'fast');
          if (trialWork > MAX_CELL_TRIAL_WORK) throw new RangeError('Hydrology cell-trial work budget exceeded; reduce the calculation duration.');
          const dt = stepTicks / MICROS;
          trialRain = accumulator(); trialEvaporation = accumulator(); trialInfiltration = accumulator();
          for (let i = 0; i < count; i++) {
            const area = grid.areas[i];
            const rain = rainfall ? (rainfall.spatiallyDistributed ? rainfall.rateByCellAt(forcingTicks, i) : forcingRate) * rainfallAreas[i] * dt : (rainCell < 0 || i === rainCell) ? rainRate * area * dt : 0;
            let surface = finite(fields.surfaceWater[i] + rain, 'surface water');
            let soil = fields.soilWater[i];
            // The source prescribes a volume bound on its overlap area. A partial
            // coarse leaf supplies its whole well-mixed stocks; only actual loss
            // enters output history and the conservation ledger.
            const demand = evaporation ? forcingEvaporationRate * evaporationAreas[i] * dt : evaporationRate * area * dt;
            const surfaceLoss = Math.min(surface, demand);
            surface -= surfaceLoss;
            const soilLoss = Math.min(soil, demand - surfaceLoss);
            soil -= soilLoss;
            const infiltration = Math.min(surface, infiltrationRate * (response ? response.infiltrationFactor[i] : 1) * area * dt, Math.max(0, poreCapacity[i] - soil));
            surface -= infiltration; soil += infiltration;
            provisionalSurface[i] = surface; provisionalSoil[i] = soil;
            trialRainByCell[i] = rain; trialEvaporationByCell[i] = surfaceLoss + soilLoss;
            head[i] = finite(elevation[i] + surface / area, 'water surface elevation');
            trialRain.add(rain); trialEvaporation.add(surfaceLoss + soilLoss); trialInfiltration.add(infiltration);
          }
          conductivitySum.fill(0); outflow.fill(0); trialMaxDischarge = 0;
          const normalFactors = normalWorkspace ? updateHydrologyNormalFactors(grid, head, normalWorkspace) : null;
          const quadraticSlopes = quadraticWorkspace ? updateHydrologyQuadraticSlopes(grid, head, quadraticWorkspace) : null;
          for (let e = 0; e < edges; e++) {
            const a = grid.edgeCells[2 * e], b = grid.edgeCells[2 * e + 1];
            const difference = head[a] - head[b];
            const flowingDepth = Math.max(0, Math.max(head[a], head[b]) - Math.max(elevation[a], elevation[b]));
            let conductance = 0;
            if (flowingDepth > 0) {
              const distance = grid.centerDistances[e];
              let slope = Math.abs(difference) / distance;
              if (normalFactors) slope *= normalFactors[e];
              const edgeManning = response ? checked.manningN * (response.roughnessFactor[a] + response.roughnessFactor[b]) / 2 : checked.manningN;
              conductance = finite(grid.edgeLengths[e] * flowingDepth ** (5 / 3) / edgeManning / distance / Math.sqrt(Math.max(slope, checked.slopeFloor)), 'edge conductance');
              // A bounded positive factor retains discharge = conductance *
              // the original head jump. Thus the frozen graph remains convex
              // under the existing conductance bound, and the independent
              // actual-donor bound still protects nonnegative water storage.
              // This is a limited correction, not a consistency/order proof.
              if (normalFactors) conductance = finite(conductance * normalFactors[e], 'normal edge conductance');
            }
            const discharge = finite(conductance * difference, 'edge discharge');
            edgeRates[e] = discharge;
            if (faceIntegralWorkspace) lowRates[e] = discharge;
            else if (cellCorrected) {
              lowRates[e] = discharge;
              // A failed high-order fit leaves the exact low reference rate.
              // A counter-head candidate may use the shallower cell as donor;
              // its flowing depth cannot exceed that donor's actual storage.
              let candidate = discharge;
              const slope = quadraticSlopes[e];
              if (Number.isFinite(slope)) {
                const donor = slope > 0 ? b : a;
                const highDepth = Math.min(flowingDepth, provisionalSurface[donor] / grid.areas[donor]);
                const edgeManning = response ? checked.manningN * (response.roughnessFactor[a] + response.roughnessFactor[b]) / 2 : checked.manningN;
                candidate = highDepth > 0 ? finite(-grid.edgeLengths[e] * highDepth ** (5 / 3) / edgeManning * slope / Math.sqrt(Math.max(Math.abs(slope), checked.slopeFloor)), 'quadratic edge discharge') : 0;
              }
              highRates[e] = candidate;
            }
            conductivitySum[a] += conductance; conductivitySum[b] += conductance;
            if (discharge > 0) outflow[a] += discharge;
            else outflow[b] -= discharge;
            trialMaxDischarge = Math.max(trialMaxDischarge, Math.abs(discharge));
          }
          let stableSeconds = Infinity;
          for (let i = 0; i < count; i++) {
            if (!Number.isFinite(conductivitySum[i]) || !Number.isFinite(outflow[i])) throw new RangeError('Hydrology cell rates overflowed.');
            // The frozen graph diffusion step is convex in water-surface head.
            // The independent donor bound enforces nonnegative actual storage.
            // A globally zero flux trial has no diffusion update. Applying a
            // stiffness bound there would reject an exact stationary solution.
            // Keep every edge conductance when any other edge is flowing.
            if (trialMaxDischarge > 0 && conductivitySum[i] > 0) stableSeconds = Math.min(stableSeconds, checked.safetyFactor * grid.areas[i] / conductivitySum[i]);
            if (outflow[i] > 0) stableSeconds = Math.min(stableSeconds, checked.safetyFactor * provisionalSurface[i] / outflow[i]);
          }
          const stableTicks = Math.floor(stableSeconds * MICROS);
          if (stableTicks < stepTicks) {
            if (stableTicks < 1) throw new RangeError('Hydrology stability requires a step below one microsecond.');
            stepTicks = stableTicks; stats.retries++;
            continue; // Recompute sources from the unchanged pre-trial state.
          }
          if (faceIntegralWorkspace) {
            // The low graph may already reject this source interval. Defer the
            // more expensive candidate until that unchanged proof succeeds;
            // each evaluated profile still uses this trial's current head.
            updateHydrologyFaceIntegralSlopes(grid, head, faceIntegralWorkspace);
            for (let e = 0; e < edges; e++) {
              const a = grid.edgeCells[2 * e], b = grid.edgeCells[2 * e + 1];
              const flowingDepth = Math.max(0, Math.max(head[a], head[b]) - Math.max(elevation[a], elevation[b]));
              const edgeManning = response ? checked.manningN * (response.roughnessFactor[a] + response.roughnessFactor[b]) / 2 : checked.manningN;
              // Sign intervals each use their actual donor depth. One net Q
              // enters FCT and shared water/sediment history exactly once.
              const integrated = integrateHydrologyFaceIntegralRate(faceIntegralWorkspace, e, flowingDepth,
                provisionalSurface[a] / grid.areas[a], provisionalSurface[b] / grid.areas[b], edgeManning, checked.slopeFloor);
              highRates[e] = Number.isNaN(integrated) ? lowRates[e] : finite(integrated, 'integrated edge discharge');
            }
          }
          if (cellCorrected) {
            // The low graph has already met its diffusion and donor bounds.
            // Limit conservative anti-flux volumes against cell head/storage
            // bounds, then recheck gross ACTUAL donors (not only net storage).
            edgeRates.set(limitHydrologyFluxCorrection(grid, { head, elevation, provisionalSurface, lowRates, highRates, dt }, fluxCorrectionWorkspace));
            outflow.fill(0); trialMaxDischarge = 0;
            for (let e = 0; e < edges; e++) {
              const discharge = finite(edgeRates[e], 'corrected edge discharge');
              const a = grid.edgeCells[2 * e], b = grid.edgeCells[2 * e + 1];
              if (discharge > 0) outflow[a] += discharge; else outflow[b] -= discharge;
              trialMaxDischarge = Math.max(trialMaxDischarge, Math.abs(discharge));
            }
            let actualStableSeconds = Infinity;
            for (let i = 0; i < count; i++) {
              if (!Number.isFinite(outflow[i])) throw new RangeError('Hydrology corrected donor outflow overflowed.');
              if (outflow[i] > 0) actualStableSeconds = Math.min(actualStableSeconds, checked.safetyFactor * provisionalSurface[i] / outflow[i]);
            }
            const actualStableTicks = Math.floor(actualStableSeconds * MICROS);
            if (actualStableTicks < stepTicks) {
              if (actualStableTicks < 1) throw new RangeError('Hydrology corrected stability requires a step below one microsecond.');
              stepTicks = actualStableTicks; stats.retries++;
              continue;
            }
          }
          if (coupling) {
            const landscapeSeconds = coupling.trial({ fields, elevation, provisionalSurface, provisionalSoil, head, edgeRates, dt, safetyFactor: checked.safetyFactor });
            const landscapeTicks = Math.floor(landscapeSeconds * MICROS);
            if (landscapeTicks < stepTicks) {
              if (landscapeTicks < 1) throw new RangeError('Landscape stability requires a step below one microsecond.');
              stepTicks = landscapeTicks; stats.retries++;
              continue;
            }
          }
          break;
        }
        const dt = stepTicks / MICROS;
        netVolume.fill(0);
        for (let e = 0; e < edges; e++) {
          const volume = edgeRates[e] * dt;
          netVolume[grid.edgeCells[2 * e]] -= volume;
          netVolume[grid.edgeCells[2 * e + 1]] += volume;
          if (volume >= 0) edgeForward[e] += volume;
          else edgeReverse[e] -= volume;
          transferTotal.add(Math.abs(volume));
        }
        for (let i = 0; i < count; i++) {
          const water = provisionalSurface[i] + netVolume[i];
          if (!Number.isFinite(water) || water < 0 || !Number.isFinite(provisionalSoil[i]) || provisionalSoil[i] < 0) throw new RangeError('Hydrology produced invalid storage.');
          fields.surfaceWater[i] = water; fields.soilWater[i] = provisionalSoil[i];
          // Rejected CFL trials never reach here and cannot enter history.
          rainByCell[i] += trialRainByCell[i]; evaporationByCell[i] += trialEvaporationByCell[i];
          stats.maxDepth = Math.max(stats.maxDepth, water / grid.areas[i]);
        }
        if (coupling) {
          coupling.commit(fields);
          for (let i = 0; i < count; i++) stats.maxDepth = Math.max(stats.maxDepth, fields.surfaceWater[i] / grid.areas[i]);
        }
        if (subsurfaceWorkspace) {
          // Only accepted lateral and landscape steps reach the vertical law.
          // Rejected CFL/landscape trials never mutate its private bank.
          const { workUnits, maxSurfaceDepthM } = advanceSubsurfaceFlow(subsurfaceWorkspace, fields, dt);
          if (maxSurfaceDepthM !== undefined) stats.maxDepth = Math.max(stats.maxDepth, maxSurfaceDepthM);
          trialWork += workUnits; workBudget?.consume(workUnits, 'control');
          if (trialWork > MAX_CELL_TRIAL_WORK) throw new RangeError('Hydrology vertical work budget exceeded.');
        }
        rainTotal.add(trialRain.value()); evaporationTotal.add(trialEvaporation.value()); infiltrationTotal.add(trialInfiltration.value());
        stats.maxDischarge = Math.max(stats.maxDischarge, trialMaxDischarge);
        stats.minSubstepSeconds = Math.min(stats.minSubstepSeconds, dt);
        stats.substeps++; remaining -= stepTicks;
      }
      stats.rainInput = finite(rainTotal.value(), 'integrated rainfall');
      stats.evaporated = finite(evaporationTotal.value(), 'integrated evaporation');
      stats.infiltrated = finite(infiltrationTotal.value(), 'integrated infiltration');
      stats.transferredVolume = finite(transferTotal.value(), 'integrated internal transfers');
      return { waterInput: stats.rainInput, waterOutput: stats.evaporated };
    },
  });
  stats.processingMs = now() - started;
  const vertical = subsurfaceWorkspace ? getSubsurfaceFlowWorkspaceResult(subsurfaceWorkspace) : null;
  const lastFlow = Object.freeze({ schemaVersion: vertical ? subsurfaceHeadModel ? 3 : 2 : 1, startTicks: state.clock.ticks, endTicks: accepted.clock.ticks,
    baseRevision: state.revision, revision: accepted.revision,
    edgeForward, edgeReverse, rainByCell, evaporationByCell, initialWaterByCell,
    ...(vertical ? { subsurfaceDownByCell: vertical.surfaceDownByCell, ...(subsurfaceHeadModel ? { subsurfaceUpByCell: vertical.surfaceUpByCell } : {}) } : {}) });
  const result = { ...accepted, hydrology: Object.freeze({ schemaVersion: 1, config: Object.freeze({ ...checked }), lastRun: Object.freeze(stats) }),
    drainage: Object.freeze({ schemaVersion: 1, model: 'terrain-connectivity-v1', lastFlow }),
    ...(coupling ? { erosion: coupling.finish(stats), materials: coupling.finishMaterials(stats), vegetation: coupling.finishVegetation(stats) } : {}) };
  validateSimulationState(result);
  return Object.freeze(result);
}

/** Temporary typed arrays only; excludes accepted-state drafts and JS metadata. */
export function estimateHydrologyScratchBytes(grid, config = DEFAULT_HYDROLOGY_CONFIG) {
  return (10 * grid.cellCount + grid.edgeCount) * Float64Array.BYTES_PER_ELEMENT
    + (config.edgeSlope === 'limited-normal-v1' ? estimateHydrologyNormalScratchBytes(grid) : 0)
    + (config.edgeSlope === 'cell-limited-quadratic-v1' ? 2 * grid.edgeCount * Float64Array.BYTES_PER_ELEMENT
      + estimateHydrologyQuadraticScratchBytes(grid) + estimateHydrologyFluxCorrectionScratchBytes(grid) : 0)
    + (config.edgeSlope === 'cell-integrated-quadratic-v1' ? 2 * grid.edgeCount * Float64Array.BYTES_PER_ELEMENT
      + estimateHydrologyFaceIntegralScratchBytes(grid) + estimateHydrologyFluxCorrectionScratchBytes(grid) : 0);
}

/** Accepted gross-flow history only; separate from scratch and state drafts. */
export function estimateDrainageHistoryBytes(grid, { subsurfaceFlowEnabled = false, subsurfaceHeadFlowEnabled = false } = {}) { return (2 * grid.edgeCount + (subsurfaceHeadFlowEnabled ? 5 : subsurfaceFlowEnabled ? 4 : 3) * grid.cellCount) * Float64Array.BYTES_PER_ELEMENT; }
