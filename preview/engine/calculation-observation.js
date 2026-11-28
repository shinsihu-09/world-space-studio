/** Measurements from one completed solver interval, indexed by its end state. */
export const CALCULATION_LAYERS = Object.freeze([
  ['terrain', '기본 지형'],
  ['water', '지표수 수심'],
  ['rainfall-interval', '최근 강수'],
  ['soil-moisture', '토양수분'],
  ['surface-change', '침식·퇴적'],
]);
export const CALCULATION_DISPLAY_GAINS = Object.freeze({
  water: Object.freeze([1, 10, 100, 1000]),
  'rainfall-interval': Object.freeze([1, 10, 100, 1000]),
  'soil-moisture': Object.freeze([1, 2, 5, 10]),
  'surface-change': Object.freeze([1, 100, 10_000, 1_000_000]),
});

const intervals = new WeakMap();

function soilVolume(fields, index) {
  return fields.sedimentMass[index] / (fields.solidDensity[index] * (1 - fields.porosity[index]));
}

export function soilWaterSaturation(state, index) {
  const { fields } = state;
  const capacity = fields.porosity[index] * soilVolume(fields, index);
  return capacity > 0 ? fields.soilWater[index] / capacity : null;
}

function samePartition(a, b) {
  return a === b || (a.radius === b.radius && a.cellCount === b.cellCount
    && a.cellIds.every((id, i) => id === b.cellIds[i]));
}

export function recordCalculationInterval(previous, next) {
  if (!previous || next.clock.ticks <= previous.clock.ticks) return;
  const { fields, grid } = next, before = previous.fields;
  let elevationChangeM = null;
  if (samePartition(previous.grid, grid)) {
    elevationChangeM = new Float64Array(grid.cellCount);
    for (let i = 0; i < grid.cellCount; i++) {
      elevationChangeM[i] = (fields.bedrockElevation[i] - before.bedrockElevation[i])
        + (soilVolume(fields, i) - soilVolume(before, i)) / grid.areas[i];
    }
  }
  intervals.set(next, { durationSeconds: Number(next.clock.ticks - previous.clock.ticks) / 1e6, elevationChangeM });
}

export function calculationInterval(state) { return intervals.get(state) ?? null; }

export function calculationLayerValue(state, mode, index) {
  if (!state) return null;
  if (mode === 'water') return state.fields.surfaceWater[index] / state.grid.areas[index];
  if (mode === 'rainfall-interval') {
    const flow = state.drainage?.lastFlow;
    return flow?.endTicks === state.clock.ticks && flow.rainByCell?.length === state.grid.cellCount
      ? flow.rainByCell[index] / state.grid.areas[index] : null;
  }
  if (mode === 'soil-moisture') return soilWaterSaturation(state, index);
  if (mode === 'grid-size') return state.grid.cellLevels?.[index] ?? state.grid.level;
  if (mode === 'surface-change') return calculationInterval(state)?.elevationChangeM?.[index] ?? null;
  return null;
}

export function strongestCalculationCell(state, mode) {
  if (!state || mode === 'terrain' || mode === 'grid-size') return null;
  let best = null, magnitude = 0;
  for (let i = 0; i < state.grid.cellCount; i++) {
    const value = calculationLayerValue(state, mode, i);
    if (value !== null && Math.abs(value) > magnitude) {
      magnitude = Math.abs(value);
      best = state.grid.cellIds[i];
    }
  }
  return best;
}
