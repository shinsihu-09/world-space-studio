/**
 * Original, bounded conservative prolongation of accepted spherical cell means.
 * This infers a limited local slope; it does not recover unrecorded fine history.
 * No procedural terrain sample, physical clock, ledger or random state is used.
 */
import { gridCellEdgeRange } from './simulation-grid.js';
import { compensatedSum } from './simulation-state.js';

const EXTENSIVE = Object.freeze(['bedrockErodedMass', 'sedimentMass', 'suspendedSedimentMass', 'surfaceWater', 'soilWater']);
const RECONSTRUCTED = Object.freeze(['bedrockElevation', 'vegetationCover', ...EXTENSIVE]);
const SAME_MATERIAL = Object.freeze(['materialId', 'rockTypeId', 'soilTypeId', 'solidDensity', 'bedrockDensity', 'porosity']);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const roundoff = (...values) => 128 * Number.EPSILON * Math.max(...values.map(Math.abs)) + 8 * Number.MIN_VALUE;

// Keep the legacy proportional proof, including rejection of positive
// quantities too small to store in every child. The automatic preflight uses
// this same arithmetic. Every limited candidate can fall back to this result.
function constantSplit(total, weights) {
  if (total === 0) return new Float64Array(weights.length);
  const parts = new Float64Array(weights.length);
  for (let k = 0; k < parts.length - 1; k++) parts[k] = total * weights[k];
  parts[parts.length - 1] = total - compensatedSum(parts.subarray(0, -1));
  for (let attempt = 0; attempt < 2; attempt++) {
    const residual = total - compensatedSum(parts);
    if (residual === 0) break;
    parts[parts.length - 1] += residual;
  }
  if (parts.some((value, k) => !Number.isFinite(value) || value < 0 || (weights[k] > 0 && value === 0))) throw new RangeError('이 양은 현재 정밀도로 모든 하위 셀에 분할할 수 없습니다.');
  if (Math.abs(compensatedSum(parts) - total) > 32 * Number.EPSILON * Math.abs(total) + 8 * Number.MIN_VALUE) throw new RangeError('격자 분할의 보존 잔차가 허용 범위를 넘었습니다.');
  return parts;
}

function tangentFrame(center) {
  const axis = Math.abs(center[0]) <= Math.abs(center[1]) && Math.abs(center[0]) <= Math.abs(center[2]) ? [1, 0, 0] : Math.abs(center[1]) <= Math.abs(center[2]) ? [0, 1, 0] : [0, 0, 1];
  const first = cross(axis, center), length = Math.hypot(...first);
  for (let d = 0; d < 3; d++) first[d] /= length;
  return [first, cross(center, first)];
}

// Logarithmic map in angular units avoids cube-face coordinate seams and
// radius-dependent conditioning. Neighbors can be on another cube face.
function tangentOffset(center, direction, frame) {
  const cosine = dot(center, direction), sine = Math.hypot(...cross(center, direction));
  if (!(sine > 0) || !Number.isFinite(sine)) return null;
  const factor = Math.atan2(sine, cosine) / sine;
  return [dot(direction, frame[0]) * factor, dot(direction, frame[1]) * factor];
}

/**
 * Limited-only path. Caller has already copied inherited categorical/material
 * fields and supplies the exact spherical weights used by legacy restriction.
 * Result arrays align with children, never with the entire target grid.
 */
export function reconstructSimulationChildren(state, parentIndex, targetGrid, children, weights) {
  const { fields, grid } = state, count = children.length;
  if (count < 1 || weights.length !== count) throw new RangeError('재구성 하위 셀과 면적 비율이 일치하지 않습니다.');
  const constant = {
    bedrockElevation: new Float64Array(count).fill(fields.bedrockElevation[parentIndex]),
    vegetationCover: new Float64Array(count).fill(fields.vegetationCover[parentIndex]),
  };
  for (const key of EXTENSIVE) constant[key] = constantSplit(fields[key][parentIndex], weights);
  const [start, end] = gridCellEdgeRange(grid, parentIndex), neighbors = Array.from(grid.neighbors.subarray(start, end));
  // No mixture law is available: never extrapolate across a material contact.
  if (neighbors.some(index => SAME_MATERIAL.some(key => fields[key][index] !== fields[key][parentIndex]))) return constant;
  const center = grid.centers.subarray(3 * parentIndex, 3 * parentIndex + 3), frame = tangentFrame(center);
  const offsets = neighbors.map(index => tangentOffset(center, grid.centers.subarray(3 * index, 3 * index + 3), frame));
  if (offsets.some(value => value === null)) return constant;
  const scale = Math.max(...offsets.map(value => Math.hypot(...value)));
  if (!(scale > 0) || !Number.isFinite(scale)) return constant;
  let xx = 0, xy = 0, yy = 0;
  for (const offset of offsets) {
    offset[0] /= scale; offset[1] /= scale;
    const inverse = 1 / (offset[0] ** 2 + offset[1] ** 2);
    xx += offset[0] ** 2 * inverse; xy += offset[0] * offset[1] * inverse; yy += offset[1] ** 2 * inverse;
  }
  const determinant = xx * yy - xy * xy;
  if (!Number.isFinite(determinant) || determinant <= 1e-12 * (xx + yy) ** 2) return constant;
  const childOffsets = children.map(index => tangentOffset(center, targetGrid.centers.subarray(3 * index, 3 * index + 3), frame));
  if (childOffsets.some(value => value === null)) return constant;
  for (let d = 0; d < 2; d++) {
    const mean = compensatedSum(childOffsets.map((offset, k) => offset[d] / scale * weights[k]));
    for (const offset of childOffsets) offset[d] = offset[d] / scale - mean;
    childOffsets[count - 1][d] = -compensatedSum(childOffsets.slice(0, -1).map((offset, k) => offset[d] * weights[k])) / weights[count - 1];
  }
  const bases = {}, bounds = {}, deltas = {};
  let theta = 1;
  for (const key of RECONSTRUCTED) {
    const extensive = EXTENSIVE.includes(key), base = extensive ? fields[key][parentIndex] / grid.areas[parentIndex] : fields[key][parentIndex];
    const values = neighbors.map(index => extensive ? fields[key][index] / grid.areas[index] : fields[key][index]);
    if (!Number.isFinite(base) || values.some(value => !Number.isFinite(value))) return constant;
    let bx = 0, by = 0;
    for (let k = 0; k < neighbors.length; k++) {
      const [x, y] = offsets[k], difference = values[k] - base, inverse = 1 / (x * x + y * y);
      bx += x * difference * inverse; by += y * difference * inverse;
    }
    const gx = (yy * bx - xy * by) / determinant, gy = (xx * by - xy * bx) / determinant;
    if (!Number.isFinite(gx) || !Number.isFinite(gy)) return constant;
    const delta = Float64Array.from(childOffsets, offset => gx * offset[0] + gy * offset[1]);
    delta[count - 1] = -compensatedSum(Array.from(delta.subarray(0, -1), (value, k) => value * weights[k])) / weights[count - 1];
    if (delta.some(value => !Number.isFinite(value))) return constant;
    const low = Math.min(base, ...values), high = Math.max(base, ...values);
    for (const value of delta) {
      if (value > 0) theta = Math.min(theta, (high - base) / value);
      else if (value < 0) theta = Math.min(theta, (low - base) / value);
    }
    bases[key] = base; bounds[key] = [low, high]; deltas[key] = delta;
  }
  const bulkDensity = fields.solidDensity[parentIndex] * (1 - fields.porosity[parentIndex]), poreRatio = fields.porosity[parentIndex] / bulkDensity;
  const poreSlack = poreRatio * bases.sedimentMass - bases.soilWater;
  const poreTolerance = roundoff(poreRatio * bases.sedimentMass, bases.soilWater);
  const surfaceRadius = state.world.radius + bases.bedrockElevation + bases.sedimentMass / bulkDensity;
  for (let k = 0; k < count; k++) {
    const poreDelta = poreRatio * deltas.sedimentMass[k] - deltas.soilWater[k];
    if (poreDelta < 0) theta = Math.min(theta, (Math.max(0, poreSlack) + poreTolerance) / -poreDelta);
    const surfaceDelta = deltas.bedrockElevation[k] + deltas.sedimentMass[k] / bulkDensity;
    if (surfaceDelta < 0) theta = Math.min(theta, surfaceRadius / -surfaceDelta);
  }
  if (!(theta > 0) || !Number.isFinite(theta)) return constant;
  theta = Math.min(1, theta) * (1 - 64 * Number.EPSILON);
  // A single limiter is shared by bedrock, soil and water. Thus a homogeneous,
  // fully wet constant free-surface relation is retained to floating roundoff;
  // independently limited slopes would destroy that linear relation.
  for (let attempt = 0; attempt < 8; attempt++, theta *= 0.5) {
    const candidate = {};
    for (const key of RECONSTRUCTED) {
      const output = new Float64Array(count), extensive = EXTENSIVE.includes(key);
      for (let k = 0; k < count - 1; k++) output[k] = extensive ? constant[key][k] + theta * deltas[key][k] * targetGrid.areas[children[k]] : bases[key] + theta * deltas[key][k];
      if (extensive) {
        output[count - 1] = fields[key][parentIndex] - compensatedSum(output.subarray(0, -1));
        for (let retry = 0; retry < 2; retry++) output[count - 1] += fields[key][parentIndex] - compensatedSum(output);
      } else output[count - 1] = bases[key] - compensatedSum(Array.from(output.subarray(0, -1), (value, k) => (value - bases[key]) * weights[k])) / weights[count - 1];
      candidate[key] = output;
    }
    let valid = true;
    for (const key of RECONSTRUCTED) {
      const extensive = EXTENSIVE.includes(key), [low, high] = bounds[key], tolerance = roundoff(low, high, bases[key]);
      for (let k = 0; k < count; k++) {
        const stored = candidate[key][k], value = extensive ? stored / targetGrid.areas[children[k]] : stored;
        if (!Number.isFinite(stored) || !Number.isFinite(value) || value < low - tolerance || value > high + tolerance || (extensive && (stored < 0 || (fields[key][parentIndex] > 0 && stored === 0))) || (key === 'vegetationCover' && (stored < 0 || stored > 1))) valid = false;
      }
      if (extensive && Math.abs(compensatedSum(candidate[key]) - fields[key][parentIndex]) > 32 * Number.EPSILON * Math.abs(fields[key][parentIndex]) + 8 * Number.MIN_VALUE) valid = false;
    }
    for (let k = 0; k < count; k++) {
      const area = targetGrid.areas[children[k]], soilVolume = candidate.sedimentMass[k] / bulkDensity, capacity = fields.porosity[parentIndex] * soilVolume;
      const radius = state.world.radius + candidate.bedrockElevation[k] + soilVolume / area, waterRadius = radius + candidate.surfaceWater[k] / area;
      if (!Number.isFinite(soilVolume) || !Number.isFinite(capacity) || !Number.isFinite(radius) || !(radius > 0) || !Number.isFinite(waterRadius) || candidate.soilWater[k] > capacity + roundoff(capacity, candidate.soilWater[k])) valid = false;
    }
    if (valid) return candidate;
  }
  return constant;
}
