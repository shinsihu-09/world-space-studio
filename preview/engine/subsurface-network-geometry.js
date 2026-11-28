/** Fixed-column side connectivity; independent of surface leaves and water.
 * Topology uses exact quadtree ancestry across the existing cube-face mapping.
 * Metrics use a common spherical radius with prismatic vertical side areas.
 */
import { parseTileId, getTileBounds, getTileNeighbors, faceUVToDirection } from './world-core.js';
const cache = new Map(), SIDES = ['N', 'E', 'S', 'W'];
const invalid = message => { throw new RangeError(`Subsurface network geometry ${message}.`); };
function angularDistance(a, b) {
  const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0];
  return Math.atan2(Math.hypot(x,y,z), a[0]*b[0] + a[1]*b[1] + a[2]*b[2]);
}
function within(fine, coarse) { const scale = 2 ** (fine.level - coarse.level); return fine.face === coarse.face && fine.level >= coarse.level && Math.floor(fine.x / scale) === coarse.x && Math.floor(fine.y / scale) === coarse.y; }
function endpoints(tile, side) {
  const b = tile.bounds;
  if (side === 'N') return [faceUVToDirection(tile.face,b.uMin,b.vMax), faceUVToDirection(tile.face,b.uMax,b.vMax)];
  if (side === 'E') return [faceUVToDirection(tile.face,b.uMax,b.vMin), faceUVToDirection(tile.face,b.uMax,b.vMax)];
  if (side === 'S') return [faceUVToDirection(tile.face,b.uMin,b.vMin), faceUVToDirection(tile.face,b.uMax,b.vMin)];
  return [faceUVToDirection(tile.face,b.uMin,b.vMin), faceUVToDirection(tile.face,b.uMin,b.vMax)];
}
export function getSubsurfaceNetworkGeometry(state, {claimPreparation = true} = {}) {
  const bank = state?.subsurface, radius = state?.world?.radius;
  if (!bank || !Array.isArray(bank.columnIds) || !bank.columnIds.length || bank.columnIds.length > 64 || !(bank.topElevationM instanceof Float64Array) || bank.topElevationM.length !== bank.columnIds.length || !Number.isFinite(radius) || radius <= 0) invalid('requires bounded fixed columns and radius');
  const count = bank.columnIds.length, signatureWorkUnits = 3 * count + 1;
  for (let c = 0; c < count; c++) if (!Number.isFinite(bank.topElevationM[c]) || c > 0 && bank.columnIds[c] <= bank.columnIds[c-1]) invalid('requires canonical columns and finite tops');
  const signature = JSON.stringify([radius, bank.columnIds, Array.from(bank.topElevationM)]);
  let entry = cache.get(signature), geometry = entry?.geometry, coldWorkUnits = 0;
  if (entry) { cache.delete(signature); cache.set(signature,entry); }
  else {
    const columns = bank.columnIds.map(id => {
      const tile = parseTileId(id), bounds = getTileBounds(id), adjacent = getTileNeighbors(id);
      if (tile.level > 7) invalid('exceeds the fixed-column level bound');
      return {...tile, bounds, neighbors: Object.fromEntries(SIDES.map(side => [side, parseTileId(adjacent[side])])), center: faceUVToDirection(tile.face,(bounds.uMin+bounds.uMax)/2,(bounds.vMin+bounds.vMax)/2)};
    });
    const links = [], candidatePairCount = count * (count - 1) / 2; let touchingPairCount = 0;
    for (let a = 0; a < count; a++) for (let b = a + 1; b < count; b++) {
      const first = columns[a], second = columns[b], fine = first.level >= second.level ? first : second, coarse = fine === first ? second : first;
      if (within(fine,coarse)) invalid('cannot connect overlapping fixed columns');
      const sides = SIDES.filter(side => within(fine.neighbors[side],coarse));
      if (!sides.length) continue;
      if (sides.length !== 1) invalid('has ambiguous shared sides');
      touchingPairCount++;
      const points = endpoints(fine,sides[0]), sharedBoundaryLengthM = radius * angularDistance(points[0],points[1]), centerDistanceM = radius * angularDistance(first.center,second.center);
      if (!Number.isFinite(sharedBoundaryLengthM) || sharedBoundaryLengthM <= 0 || !Number.isFinite(centerDistanceM) || centerDistanceM <= 0) invalid('has invalid side metrics');
      for (let layerIndex = 0; layerIndex < 2; layerIndex++) {
        const layer = layerIndex === 0 ? 'upper' : 'lower', topOffset = layerIndex === 0 ? 0 : 10, bottomOffset = layerIndex === 0 ? 10 : 50;
        const verticalOverlapM = Math.max(0, bottomOffset - topOffset - Math.abs(bank.topElevationM[a] - bank.topElevationM[b]));
        if (verticalOverlapM === 0) continue;
        if (!Number.isFinite(verticalOverlapM)) invalid('has invalid vertical overlap');
        links.push(Object.freeze({id: `${first.id}|${second.id}|${layer}`, aColumnId: first.id, bColumnId: second.id, aColumnIndex: a, bColumnIndex: b, layer, layerIndex, sharedBoundaryLengthM, verticalOverlapM, centerDistanceM}));
      }
    }
    geometry = Object.freeze({links: Object.freeze(links), candidatePairCount, touchingPairCount, disconnectedVerticalPairCount: touchingPairCount - new Set(links.map(link=>`${link.aColumnIndex}:${link.bColumnIndex}`)).size});
    entry = {geometry,pendingColdWorkUnits:12 * count + 8 * candidatePairCount + 3 * links.length};
    if (cache.size >= 4) cache.delete(cache.keys().next().value); cache.set(signature,entry);
  }
  if (claimPreparation) { coldWorkUnits = entry.pendingColdWorkUnits; entry.pendingColdWorkUnits = 0; }
  return Object.freeze({...geometry,coldWorkUnits,signatureWorkUnits,preparationWorkUnits:coldWorkUnits+signatureWorkUnits});
}
