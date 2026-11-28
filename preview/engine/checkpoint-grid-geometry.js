/** CP33 keeps the accepted solver geometry, rather than recomputing its bits.
 * Topology still comes from the canonical cell partition. This module adds no
 * numerical equivalence tolerance and never substitutes regenerated metrics.
 */
import { MAX_SIMULATION_CELLS, SIMULATION_GRID_TOPOLOGY, validateSimulationGrid } from './simulation-grid.js';

export const CHECKPOINT_GRID_GEOMETRY_ENCODING = 'ieee754-binary64-be-hex-v1';
export const CHECKPOINT_GRID_GEOMETRY_FIELDS = Object.freeze(['centers', 'areas', 'edgeLengths', 'centerDistances']);
const KEYS = Object.freeze(['schemaVersion', 'encoding', ...CHECKPOINT_GRID_GEOMETRY_FIELDS]);
const HEX = /^[0-9a-f]{16}$/;

function invalid(reason) { throw new Error(`저장된 계산 격자 기하가 올바르지 않습니다: ${reason}`); }
function record(value, expected) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) invalid('닫힌 객체 형식');
  const names = Reflect.ownKeys(value);
  if (names.length !== expected.length || names.some(key => typeof key !== 'string' || !expected.includes(key))) invalid('기하 항목 구성');
  const result = {};
  for (const key of expected) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) invalid('접근자 항목');
    result[key] = descriptor.value;
  }
  return result;
}
function data(value, key) {
  const descriptor = Object.getOwnPropertyDescriptor(value ?? {}, key);
  if (!descriptor || !Object.hasOwn(descriptor, 'value')) invalid('격자 메타데이터 접근자');
  return descriptor.value;
}
function counts(grid) {
  const n = data(grid, 'cellCount');
  if (!Number.isSafeInteger(n) || n < 6 || n > MAX_SIMULATION_CELLS) invalid('셀 수 한도');
  const topology = data(grid, 'topology');
  const e = Object.hasOwn(grid, 'edgeCount') ? data(grid, 'edgeCount') : topology === SIMULATION_GRID_TOPOLOGY ? 2 * n : null;
  if (e !== null && (!Number.isSafeInteger(e) || e < 12 || e > 4 * n)) invalid('경계 수 한도');
  return { n, e };
}
function array(values, expected, maximum) {
  if (!Array.isArray(values) || Object.getPrototypeOf(values) !== Array.prototype || values.length > maximum
    || (expected !== null && values.length !== expected) || (expected === null && values.length < 12)) invalid('기하 배열 길이');
  if (Reflect.ownKeys(values).length !== values.length + 1) invalid('희소·추가 배열 항목');
  for (let i = 0; i < values.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(values, String(i));
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) invalid('희소·접근자 배열 항목');
    if (typeof descriptor.value !== 'string' || !HEX.test(descriptor.value)) invalid('binary64 16자리 소문자 형식');
  }
}

/** Strictly inspect original descriptors before structuredClone can run getters. */
export function validateCheckpointGridGeometryInput(input, grid) {
  const value = record(input, KEYS), { n, e } = counts(grid);
  if (value.schemaVersion !== 1 || value.encoding !== CHECKPOINT_GRID_GEOMETRY_ENCODING) invalid('기하 버전·인코딩');
  array(value.centers, 3 * n, 3 * MAX_SIMULATION_CELLS);
  array(value.areas, n, MAX_SIMULATION_CELLS);
  array(value.edgeLengths, e, 4 * n);
  array(value.centerDistances, e, 4 * n);
  if (value.edgeLengths.length !== value.centerDistances.length) invalid('경계 배열 구성');
  return true;
}

/** Return owned JSON strings before the caller reaches its first async yield. */
export function captureCheckpointGridGeometry(grid) {
  validateSimulationGrid(grid, { force: true, checkPartition: true });
  const payload = { schemaVersion: 1, encoding: CHECKPOINT_GRID_GEOMETRY_ENCODING };
  const bytes = new DataView(new ArrayBuffer(8));
  for (const key of CHECKPOINT_GRID_GEOMETRY_FIELDS) {
    const values = data(grid, key);
    if (!(values instanceof Float64Array) || values.constructor !== Float64Array
      || Reflect.ownKeys(values).length !== values.length) invalid('Float64 배열 형식');
    payload[key] = Array.from(values, value => {
      if (!Number.isFinite(value)) invalid('유한하지 않은 기하 값');
      bytes.setFloat64(0, value, false);
      return bytes.getUint32(0, false).toString(16).padStart(8, '0') + bytes.getUint32(4, false).toString(16).padStart(8, '0');
    });
  }
  validateCheckpointGridGeometryInput(payload, grid);
  return payload;
}

/** The supplied grid owns canonical topology; only the four metrics are stored. */
export function restoreCheckpointGridGeometry(grid, input) {
  validateCheckpointGridGeometryInput(input, grid);
  const arrays = {}, bytes = new DataView(new ArrayBuffer(8));
  for (const key of CHECKPOINT_GRID_GEOMETRY_FIELDS) {
    arrays[key] = Float64Array.from(input[key], hex => {
      bytes.setUint32(0, Number.parseInt(hex.slice(0, 8), 16), false);
      bytes.setUint32(4, Number.parseInt(hex.slice(8), 16), false);
      const value = bytes.getFloat64(0, false);
      if (!Number.isFinite(value)) invalid('유한하지 않은 binary64 값');
      return value;
    });
  }
  const restored = Object.freeze({ ...grid, ...arrays });
  validateSimulationGrid(restored, { force: true, checkPartition: true });
  return restored;
}
