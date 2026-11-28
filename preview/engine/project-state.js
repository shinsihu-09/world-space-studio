import { validateWorldConfig, parseTileId } from './world-core.js';

export const DEFAULT_VIEW = Object.freeze({ tool: 'space', grid: true, axes: false, panel: true, focus: false, mode: 'globe', selected: 'PZ/2/1/1', colorMode: 'terrain', wireframe: false, drainage: false, depth: 100 });
const tools = new Set(['space', 'geography', 'physics', 'time', 'project']);
const depths = new Set([0, 10, 100, 500, 1000, 5000, 10000]);

export function validTile(id) {
  try { return parseTileId(id).level <= 20; } catch { return false; }
}

export function normalizeView(input, base = DEFAULT_VIEW) {
  const view = { ...base };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return view;
  if (tools.has(input.tool)) view.tool = input.tool;
  for (const key of ['grid', 'axes', 'panel', 'focus', 'wireframe', 'drainage']) if (typeof input[key] === 'boolean') view[key] = input[key];
  if (['globe', 'region', 'subsurface'].includes(input.mode)) view.mode = input.mode;
  if (validTile(input.selected)) view.selected = input.selected;
  if (['terrain', 'height', 'water', 'basin', 'upstream', 'geology', 'soil', 'vegetation', 'resolution'].includes(input.colorMode)) view.colorMode = input.colorMode;
  if (depths.has(input.depth)) view.depth = input.depth;
  return view;
}

export function serializeProject(world, view) {
  return { format: 'world-space-studio', version: 1, world: validateWorldConfig(world), view: { ...normalizeView(view), focus: false }, dataKind: 'procedural-test-terrain' };
}

export function parseProject(data) {
  if (!data || data.format !== 'world-space-studio' || data.version !== 1 || !data.world || typeof data.world !== 'object') throw new Error('지원하지 않는 세계 설정 형식입니다.');
  if (!validTile(data.view?.selected)) throw new Error('구역 좌표가 올바르지 않습니다.');
  return { world: validateWorldConfig(data.world), view: { ...normalizeView(data.view), focus: false } };
}

/**
 * Save immutable accepted snapshots in order, coalescing pending work.
 * A snapshot superseded during serialization is skipped. A write already in
 * progress finishes before the replacement write begins, preventing rollback.
 */
export function createCheckpointSaveQueue({ serialize, save, onError = () => {} }) {
  if (typeof serialize !== 'function' || typeof save !== 'function' || typeof onError !== 'function') throw new TypeError('Checkpoint save callbacks must be functions.');
  let pending = null;
  let running = null;
  let generation = 0;
  async function drain() {
    while (pending) {
      const snapshot = pending; pending = null;
      try {
        const project = await serialize(snapshot.value);
        if (snapshot.generation !== generation) continue;
        await save(project);
      } catch (error) {
        if (snapshot.generation === generation) onError(error);
      }
    }
  }
  function schedule() {
    if (!running && pending) running = drain().finally(() => { running = null; if (pending) schedule(); });
  }
  return Object.freeze({
    enqueue(value) { pending = { value, generation: ++generation }; schedule(); },
    async flush() { while (running || pending) { schedule(); await running; } },
  });
}
