import { sampleGeographicElevation } from './geographic-input.js';
import { GLOBAL_MACRO_INITIAL_GRID } from './global-macro-contract.js';
import { createLeafSimulationGrid } from './simulation-grid.js';
import { FACE_NAMES, createTileId, faceUVToDirection, getTileBounds, getTileChildren } from './world-core.js';

const samplesPerAxis = 5;

function scoreTile(raster, tile) {
  const { uMin, uMax, vMin, vMax } = getTileBounds(tile.id);
  const delta = (uMax - uMin) / samplesPerAxis;
  let minLand = Infinity, maxLand = -Infinity, landSamples = 0;
  for (let y = 0; y < samplesPerAxis; y++) {
    for (let x = 0; x < samplesPerAxis; x++) {
      const direction = faceUVToDirection(tile.face, uMin + (x + 0.5) * delta, vMin + (y + 0.5) * delta);
      const elevation = sampleGeographicElevation(raster, direction);
      if (elevation <= 0) continue;
      landSamples++;
      minLand = Math.min(minLand, elevation);
      maxLand = Math.max(maxLand, elevation);
    }
  }
  if (!landSamples) return 0;
  const sampleCount = samplesPerAxis ** 2;
  if (landSamples < sampleCount) return 2 + Math.min(landSamples, sampleCount - landSamples) / sampleCount;
  const relief = maxLand - minLand;
  return relief / (relief + 1000);
}

export async function createGlobalMacroGrid(raster) {
  const { baseLevel, cellCount, radiusM } = GLOBAL_MACRO_INITIAL_GRID;
  const tiles = [], sideCount = 2 ** baseLevel;
  for (const face of FACE_NAMES) {
    for (let y = 0; y < sideCount; y++) {
      for (let x = 0; x < sideCount; x++) {
        const id = createTileId(face, baseLevel, x, y);
        tiles.push({ id, score: scoreTile(raster, { id, face }), index: tiles.length });
      }
    }
  }
  const refinements = (cellCount - tiles.length) / 3;
  const ranked = tiles.slice().sort((a, b) => b.score - a.score || a.index - b.index);
  const refined = new Set(ranked.slice(0, refinements).map(tile => tile.id));
  const leaves = tiles.flatMap(tile => refined.has(tile.id) ? getTileChildren(tile.id) : [tile.id]);
  const grid = createLeafSimulationGrid({ cellIds: leaves, radius: radiusM });
  if (grid.cellCount !== cellCount) throw new Error('Unexpected adaptive global grid cell count.');
  const partition = new TextEncoder().encode(JSON.stringify(grid.cellIds));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', partition));
  const partitionSha256 = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  return { grid, initialGrid: { ...GLOBAL_MACRO_INITIAL_GRID, partitionSha256 } };
}
