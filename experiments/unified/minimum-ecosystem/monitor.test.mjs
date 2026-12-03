import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { openLedger, saveLedger } from './ledger.mjs';
import { stepFoodWeb } from './food-web.mjs';

test('monitor handlers step, select patches, restore, warn and reject damaged saves', async t => {
  const config = JSON.parse(await readFile(new URL('./trial-config.json', import.meta.url), 'utf8'));
  const ctx = new Proxy({}, { get: () => () => {} });
  const nodes = new Map();
  const create = () => ({
    value: '', textContent: '', children: [], clicked: false, files: [],
    style: { setProperty() {} },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    add(option) { this.children.push(option); },
    click() { this.clicked = true; },
    getBoundingClientRect: () => ({ width: 640, height: 230 }),
    getContext: () => ctx
  });
  const get = id => {
    if (!nodes.has(id)) nodes.set(id, create());
    return nodes.get(id);
  };
  get('scenario').value = 'control';
  t.mock.method(URL, 'createObjectURL', blob => { savedBlob = blob; return 'blob:fixture'; });
  t.mock.method(URL, 'revokeObjectURL', () => {});
  t.mock.method(globalThis, 'setTimeout', callback => { callback(); });
  let savedBlob;
  let tick;
  t.mock.method(globalThis, 'setInterval', callback => { tick = callback; return 1; });
  t.mock.method(globalThis, 'clearInterval', () => { tick = undefined; });
  const globals = {
    document: { getElementById: get, createElement: create },
    window: { devicePixelRatio: 1, addEventListener() {} },
    Option: class Option { constructor(text, value) { Object.assign(this, {text,value}); } },
    minimumEcosystemConfig: config
  };
  for (const [key, value] of Object.entries(globals)) {
    globalThis[key] = value;
    t.after(() => delete globalThis[key]);
  }
  await import('./monitor.mjs');
  assert.match(get('status').textContent, /^0일차/);
  get('run').onclick();
  assert.match(get('status').textContent, /실행 중/);
  tick();
  get('run').onclick();
  assert.match(get('status').textContent, /^1일차.*정지/);
  get('step').onclick();
  assert.match(get('status').textContent, /^2일차/);
  const combined = get('stocks').children[0].children[1].textContent;
  get('patch').value = 'A';
  get('patch').onchange();
  assert.notEqual(get('stocks').children[0].children[1].textContent, combined);
  get('save').onclick();
  const saved = await savedBlob.text();
  assert.equal(JSON.parse(saved).days.length, 2);
  get('reset').onclick();
  const upload = async value => {
    get('file').files = [new Blob([value])];
    await get('file').onchange();
  };
  await upload(saved);
  assert.match(get('status').textContent, /^2일차/);
  get('step').onclick();
  let baseline = openLedger(config);
  for (let day = 0; day < 3; day++) baseline = stepFoodWeb(baseline).ledger;
  get('save').onclick();
  assert.equal(await savedBlob.text(), saveLedger(baseline));
  await upload('{broken');
  assert.match(get('error').textContent, /복원 실패/);
  assert.match(get('status').textContent, /^3일차/);
  get('patch').value = '';
  for (let day = 3; day < 50; day++) get('step').onclick();
  assert.match(get('warning').textContent, /초식동물 한 개체 환산량 미만/);
  get('scenario').value = 'drought';
  get('scenario').onchange();
  assert.match(get('status').textContent, /^0일차/);
  get('save').onclick();
  assert.equal(JSON.parse(await savedBlob.text()).scenario, 'drought');
});
