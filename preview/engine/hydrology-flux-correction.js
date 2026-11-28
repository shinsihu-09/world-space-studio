/**
 * Original conservative cell-budget flux correction for one frozen-bed trial.
 * A valid monotone reference update supplies the admissible water/head range.
 * Pairwise corrections share one coefficient, retaining local conservation.
 * This is a one-step bound, not a theorem for a complete nonlinear PDE solver.
 */
import { gridCellEdgeRange, validateSimulationGrid } from './simulation-grid.js';

const proofs = new WeakMap();
const MARGIN = 64 * Number.EPSILON;
const tolerance = (a, b, c, d) => 128 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d)) + 8 * Number.MIN_VALUE;
const correctionRatio = (budget, proposed) => proposed === 0 ? 1 : proposed >= budget ? Math.min(1, budget / proposed) * (1 - MARGIN) : 1;
const finite = (value, name) => {
  if (!Number.isFinite(value)) throw new RangeError(`Flux correction ${name} is not finite.`);
  return value;
};

/** Reusable call-local buffers; no physical state or geometry is cached here. */
export function createHydrologyFluxCorrectionWorkspace(grid) {
  validateSimulationGrid(grid);
  const count = grid.cellCount, rates = new Float64Array(grid.edgeCount);
  const workspace = Object.freeze({ rates });
  proofs.set(workspace, { grid, rates, lowNet: new Float64Array(count), lowWater: new Float64Array(count),
    lower: new Float64Array(count), upper: new Float64Array(count), positive: new Float64Array(count), negative: new Float64Array(count),
    positiveRatio: new Float64Array(count), negativeRatio: new Float64Array(count),
    stats: { candidateEdges: 0, limitedEdges: 0, correctedEdges: 0, roundoffReductions: 0, referenceFallback: false } });
  return workspace;
}

/**
 * Both inputs are signed a->b rates. The caller first proves reference CFL and
 * donor bounds, then checks actual final gross outflow before accepting a step.
 * Inputs remain unchanged and must not alias this workspace's output buffer.
 */
export function limitHydrologyFluxCorrection(grid, input, workspace) {
  const proof = proofs.get(workspace);
  if (!proof || proof.grid !== grid) throw new RangeError('Flux-correction workspace belongs to a different grid.');
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).sort().join('|') !== 'dt|elevation|head|highRates|lowRates|provisionalSurface') throw new TypeError('Invalid flux-correction trial.');
  const { head, elevation, provisionalSurface, lowRates, highRates, dt } = input;
  if (!Number.isFinite(dt) || !(dt > 0)) throw new RangeError('Flux-correction duration must be finite and positive.');
  for (const [key, values, count] of [['head', head, grid.cellCount], ['elevation', elevation, grid.cellCount], ['provisional surface', provisionalSurface, grid.cellCount], ['reference rates', lowRates, grid.edgeCount], ['candidate rates', highRates, grid.edgeCount]]) {
    if (!(values instanceof Float64Array) || values.length !== count || values.buffer === proof.rates.buffer) throw new TypeError(`Invalid flux-correction ${key}.`);
    for (const value of values) finite(value, key);
  }
  const { rates, lowNet, lowWater, lower, upper, positive, negative, positiveRatio, negativeRatio, stats } = proof;
  stats.candidateEdges = 0; stats.limitedEdges = 0; stats.correctedEdges = 0; stats.roundoffReductions = 0; stats.referenceFallback = false;
  lowNet.fill(0); positive.fill(0); negative.fill(0);
  for (let e = 0; e < grid.edgeCount; e++) {
    const a = grid.edgeCells[2 * e], b = grid.edgeCells[2 * e + 1];
    const volume = finite(lowRates[e] * dt, 'reference volume');
    lowNet[a] -= volume; lowNet[b] += volume;
    const correction = finite((highRates[e] - lowRates[e]) * dt, 'correction volume');
    if (correction >= 0) { negative[a] += correction; positive[b] += correction; }
    else { positive[a] -= correction; negative[b] -= correction; }
    if (highRates[e] !== lowRates[e]) stats.candidateEdges++;
  }
  for (let i = 0; i < grid.cellCount; i++) {
    const water = provisionalSurface[i], area = grid.areas[i];
    if (water < 0 || finite(elevation[i] + water / area, 'provisional head') !== head[i]) throw new RangeError('Flux-correction provisional water and head do not agree.');
    let minimum = head[i], maximum = head[i];
    const [start, end] = gridCellEdgeRange(grid, i);
    for (let p = start; p < end; p++) { const value = head[grid.neighbors[p]]; minimum = Math.min(minimum, value); maximum = Math.max(maximum, value); }
    // Algebraically A*(headExtreme-elevation), written relative to the actual
    // stored water. A large elevation datum must not erase a tiny wet volume.
    lower[i] = Math.max(0, finite(water + finite(area * (minimum - head[i]), 'lower displacement'), 'lower water bound'));
    upper[i] = finite(water + finite(area * (maximum - head[i]), 'upper displacement'), 'upper water bound');
    lowWater[i] = finite(water + finite(lowNet[i], 'reference net volume'), 'reference water');
    const lowerAllowance = tolerance(water, lowNet[i], lowWater[i], lower[i]), upperAllowance = tolerance(water, lowNet[i], lowWater[i], upper[i]);
    if (lowWater[i] < 0 || lowWater[i] < lower[i] - lowerAllowance || lowWater[i] > upper[i] + upperAllowance) throw new RangeError('Flux-correction reference update violates its cell bounds.');
    const plus = Math.max(0, upper[i] - lowWater[i]), minus = Math.max(0, lowWater[i] - lower[i]);
    finite(positive[i], 'positive correction sum'); finite(negative[i], 'negative correction sum');
    positiveRatio[i] = correctionRatio(plus, positive[i]); negativeRatio[i] = correctionRatio(minus, negative[i]);
  }
  // Re-evaluate the actual stored update, not a differently grouped sum of
  // low state and corrections. Kernel history uses exactly rates[e]*dt once.
  let shrink = 1;
  for (let attempt = 0; attempt < 9; attempt++) {
    lowNet.fill(0); stats.limitedEdges = 0; stats.correctedEdges = 0;
    for (let e = 0; e < grid.edgeCount; e++) {
      const a = grid.edgeCells[2 * e], b = grid.edgeCells[2 * e + 1], difference = highRates[e] - lowRates[e];
      const alpha = (difference >= 0 ? Math.min(negativeRatio[a], positiveRatio[b]) : Math.min(positiveRatio[a], negativeRatio[b])) * shrink;
      rates[e] = difference === 0 || alpha === 0 ? lowRates[e] : alpha === 1 ? highRates[e] : finite(lowRates[e] + alpha * difference, 'limited rate');
      if (difference !== 0 && alpha < 1) stats.limitedEdges++;
      if (rates[e] !== lowRates[e]) stats.correctedEdges++;
      const volume = finite(rates[e] * dt, 'limited volume');
      lowNet[a] -= volume; lowNet[b] += volume;
    }
    let valid = true;
    for (let i = 0; i < grid.cellCount; i++) {
      const water = finite(provisionalSurface[i] + finite(lowNet[i], 'limited net volume'), 'limited water');
      const lowerAllowance = tolerance(provisionalSurface[i], lowNet[i], lowWater[i], lower[i]), upperAllowance = tolerance(provisionalSurface[i], lowNet[i], lowWater[i], upper[i]);
      if (water < 0 || water < lower[i] - lowerAllowance || water > upper[i] + upperAllowance) valid = false;
    }
    if (valid) return rates;
    stats.roundoffReductions++;
    shrink *= 1 - MARGIN;
  }
  // Finite-precision interpolation can still lose a tiny boundary remainder.
  // An explicit, diagnosed return to the proved reference keeps every physical
  // quantity; no negative storage is clipped or balancing water manufactured.
  rates.set(lowRates); stats.referenceFallback = true; stats.correctedEdges = 0; stats.limitedEdges = stats.candidateEdges;
  return rates;
}

export function getHydrologyFluxCorrectionDiagnostics(workspace) {
  const proof = proofs.get(workspace);
  if (!proof) throw new RangeError('Unknown flux-correction workspace.');
  return Object.freeze({ ...proof.stats });
}

/** Dynamic typed buffers only; accepted fields and source/geometry are separate. */
export function estimateHydrologyFluxCorrectionScratchBytes(grid) {
  return (8 * grid.cellCount + grid.edgeCount) * Float64Array.BYTES_PER_ELEMENT;
}
