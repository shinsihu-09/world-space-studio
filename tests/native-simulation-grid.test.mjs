import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_WORLD, directionToTile, faceUVToDirection, getTileChildren } from '../preview/engine/world-core.js';
import { createSimulationGrid, gridCellIndex, getGridCell } from '../preview/engine/simulation-grid.js';

function compensatedSum(array) {
  let sum = 0, correction = 0;
  for (const value of array) { const y = value - correction, next = sum + y; correction = (next - sum) - y; sum = next; }
  return sum;
}

test('solver grid covers the sphere with its actual positive spherical cell areas', () => {
  for (const level of [0, 1, 2, 4]) {
    const grid = createSimulationGrid({ level });
    assert.equal(grid.cellCount, 6 * 4 ** level);
    assert.equal(grid.edgeCount, 2 * grid.cellCount);
    assert.ok(grid.areas.every(area => Number.isFinite(area) && area > 0));
    const exactArea = 4 * Math.PI * DEFAULT_WORLD.radius ** 2;
    assert.ok(Math.abs(compensatedSum(grid.areas) / exactArea - 1) < 1e-12);
    if (level >= 2) assert.notEqual(Math.min(...grid.areas), Math.max(...grid.areas));
  }
});

test('all six cube seams have one shared canonical edge and opposite outward signs', () => {
  for (const level of [0, 1, 3]) {
    const g = createSimulationGrid({ level });
    const incidences = new Uint8Array(g.edgeCount);
    let seamCount = 0;
    assert.equal(new Set(g.edgeIds).size, g.edgeCount);
    for (let i = 0; i < g.cellCount; i++) {
      const c = getGridCell(g, i);
      assert.equal(new Set(c.neighbors).size, 4);
      assert.equal(new Set(c.edges).size, 4);
      for (let s = 0; s < 4; s++) {
        const e = c.edges[s], j = c.neighbors[s];
        const otherSides = Array.from(g.neighbors.subarray(4 * j, 4 * j + 4));
        const reverse = otherSides.indexOf(i);
        assert.ok(reverse >= 0);
        assert.equal(g.cellEdges[4 * j + reverse], e);
        assert.equal(g.edgeSigns[4 * j + reverse], -c.edgeSigns[s]);
        assert.equal(g.edgeCells[2 * e], Math.min(i, j));
        assert.equal(g.edgeCells[2 * e + 1], Math.max(i, j));
        assert.equal(c.edgeSigns[s], i < j ? 1 : -1);
        assert.ok(g.edgeLengths[e] > 0 && Number.isFinite(g.edgeLengths[e]));
        assert.ok(g.centerDistances[e] > 0 && Number.isFinite(g.centerDistances[e]));
        incidences[e]++;
        if (g.cellIds[i].slice(0, 2) !== g.cellIds[j].slice(0, 2)) seamCount++;
      }
    }
    assert.ok(incidences.every(count => count === 2));
    assert.equal(seamCount, 24 * 2 ** level);
  }
});

test('base cube cells reproduce known spherical geometry and radius scaling', () => {
  const radius = 100_000;
  const g = createSimulationGrid({ level: 0, radius });
  const scaled = createSimulationGrid({ level: 0, radius: 2 * radius });
  for (let i = 0; i < g.cellCount; i++) assert.ok(Math.abs(g.areas[i] / radius ** 2 - 2 * Math.PI / 3) < 1e-14);
  for (let e = 0; e < g.edgeCount; e++) {
    assert.ok(Math.abs(g.edgeLengths[e] / radius - Math.acos(1 / 3)) < 1e-14);
    assert.ok(Math.abs(g.centerDistances[e] / radius - Math.PI / 2) < 1e-14);
    assert.equal(scaled.edgeLengths[e], 2 * g.edgeLengths[e]);
    assert.equal(scaled.centerDistances[e], 2 * g.centerDistances[e]);
  }
  for (let i = 0; i < g.cellCount; i++) assert.equal(scaled.areas[i], 4 * g.areas[i]);
});

test('refinement preserves each parent area rather than assuming equal-area children', () => {
  for (const level of [0, 1, 2]) {
    const coarse = createSimulationGrid({ level }), fine = createSimulationGrid({ level: level + 1 });
    for (let i = 0; i < coarse.cellCount; i++) {
      const children = getTileChildren(coarse.cellIds[i]);
      const fineArea = compensatedSum(children.map(id => fine.areas[fine.cellIndex.get(id)]));
      assert.ok(Math.abs(fineArea / coarse.areas[i] - 1) < 2e-14);
    }
  }
});

test('spatial lookups and geometry ordering are deterministic at faces and poles', () => {
  const g = createSimulationGrid({ level: 2 }), again = createSimulationGrid({ level: 2 });
  assert.deepEqual(g.cellIds, again.cellIds);
  for (const key of ['areas', 'centers', 'edgeIds', 'edgeCells', 'edgeLengths', 'centerDistances', 'cellEdges', 'edgeSigns', 'neighbors']) assert.deepEqual(g[key], again[key]);
  for (let i = 0; i < g.cellCount; i++) {
    const cell = getGridCell(g, i);
    assert.equal(gridCellIndex(g, cell.center), i);
    assert.deepEqual(getGridCell(g, cell.id), cell);
    assert.ok(Math.abs(Math.hypot(...cell.center) - 1) < 1e-15);
  }
  for (const face of ['PX', 'NX', 'PY', 'NY', 'PZ', 'NZ']) for (const [u, v] of [[-1, -1], [1, 1], [0, 0], [-1, 0], [0, 1]]) {
    const direction = faceUVToDirection(face, u, v);
    assert.equal(g.cellIds[gridCellIndex(g, direction)], directionToTile(direction, g.level));
  }
});

test('invalid grid budgets, radius, cell addresses and directions are rejected', () => {
  for (const level of [-1, 8, 1.5, NaN, Infinity, '4']) assert.throws(() => createSimulationGrid({ level }));
  for (const radius of [0, 1e10, Infinity, NaN]) assert.throws(() => createSimulationGrid({ radius }));
  const g = createSimulationGrid({ level: 0 });
  for (const index of [-1, g.cellCount, 0.5, 'PX/1/0/0', null]) assert.throws(() => getGridCell(g, index));
  assert.throws(() => gridCellIndex(g, [0, 0, 0]));
});
