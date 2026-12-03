import { openLedger, restoreLedger, saveLedger } from './ledger.mjs';
import { stepFoodWeb } from './food-web.mjs';

const ids = ['scenario','patch','run','step','reset','save','load','file','source','status','error',
  'legend','trend','warning','stocks','flows','balance'];
const ui = Object.fromEntries(ids.map(id => [id, document.getElementById(id)]));
const series = [
  ['plant', '식물', '#b9e584'], ['herbivore', '초식동물', '#ffd180'],
  ['predator', '포식자', '#ff9b9c'], ['decomposer', '분해자', '#80dcca']
];
const limit = 365;
let config, ledger, trace, timer;
let loading = false;

function carbon(pools) {
  return Object.fromEntries(Object.entries(pools).map(([id, mass]) => [id, mass.carbonKg]));
}

function makeTrace(state) {
  const inventory = carbon(state.opening);
  const result = [{ ...inventory }];
  for (const records of state.days) {
    for (const { source, destination, amounts } of records) {
      if (Object.hasOwn(inventory, source)) inventory[source] -= amounts.carbonKg;
      if (Object.hasOwn(inventory, destination)) inventory[destination] += amounts.carbonKg;
    }
    result.push({ ...inventory });
  }
  return result;
}

const patches = () => ui.patch.value ? [ui.patch.value] : Object.keys(config.initialPoolsPerPatch);
const sumStock = (pool, element) => patches().reduce((sum, patch) =>
  sum + ledger.pools[patch + '/' + pool][element], 0);
const format = n => n === 0 ? '0' : Math.abs(n) < 0.001 ? n.toExponential(3) :
  n.toLocaleString('ko-KR', { maximumFractionDigits: 5 });
const displayed = (n, unit) => format(n) + ' ' + unit;

function table(target, rows) {
  target.replaceChildren(...rows.map(([label, value]) => {
    const row = document.createElement('tr');
    const key = document.createElement('th');
    key.scope = 'row';
    key.textContent = label;
    const output = document.createElement('td');
    output.textContent = value;
    row.append(key, output);
    return row;
  }));
}

function draw() {
  if (!ledger) return;
  const canvas = ui.trend;
  const { width, height } = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const pad = 40;
  const curves = series.map(([pool]) => trace.map(point =>
    patches().reduce((sum, patch) => sum + (point[patch + '/' + pool] ?? 0), 0)));
  const values = curves.flat();
  const top = Math.ceil(Math.log10(Math.max(1, ...values)));
  const bottom = Math.max(-12, Math.floor(Math.log10(Math.min(0.01, ...values.filter(n => n > 0)))));
  const x = day => pad + day / Math.max(1, ledger.day) * (width - pad - 12);
  const y = log => 8 + (top - log) / (top - bottom) * (height - 32);
  ctx.font = '11px system-ui';
  ctx.fillStyle = '#b1c5b9';
  ctx.strokeStyle = '#365143';
  for (let level = top; level >= bottom; level -= Math.max(1, Math.ceil((top - bottom) / 5))) {
    ctx.fillText('10^' + level, 2, y(level) + 4);
    ctx.beginPath(); ctx.moveTo(pad, y(level)); ctx.lineTo(width - 12, y(level)); ctx.stroke();
  }
  ctx.fillText('0일', pad, height - 3);
  ctx.textAlign = 'right';
  ctx.fillText(ledger.day + '일', width - 12, height - 3);
  curves.forEach((curve, i) => {
    ctx.strokeStyle = ctx.fillStyle = series[i][2];
    ctx.lineWidth = 2;
    ctx.beginPath();
    let started = false;
    curve.forEach((n, day) => {
      if (n <= 0) { started = false; return; }
      const yPos = y(Math.max(bottom, Math.log10(n)));
      if (started) ctx.lineTo(x(day), yPos);
      else ctx.moveTo(x(day), yPos);
      started = true;
    });
    ctx.stroke();
    const last = curve.at(-1);
    if (last > 0) {
      ctx.beginPath(); ctx.arc(x(ledger.day), y(Math.max(bottom, Math.log10(last))), 3, 0, Math.PI * 2); ctx.fill();
    }
  });
}

function render() {
  ui.status.textContent = ledger.day + '일차 / ' + (timer ? '실행 중' : ledger.day === limit ? '365일 실행 완료' : '정지');
  ui.run.textContent = timer ? '정지' : '실행';
  ui.run.disabled = ui.step.disabled = loading || ledger.day === limit;
  ui.step.disabled ||= Boolean(timer);
  for (const id of ['save','load','scenario','reset']) ui[id].disabled = loading;
  table(ui.stocks, [
    ...series.map(([key, label]) => [label, displayed(sumStock(key, 'carbonKg'), 'kgC')]),
    ['토양수', displayed(sumStock('soilWater', 'waterKg'), 'kg')],
    ['무기 질소', displayed(sumStock('mineral', 'nitrogenKg'), 'kgN')],
    ['무기 인', displayed(sumStock('mineral', 'phosphorusKg'), 'kgP')]
  ]);
  ui.warning.textContent = series.slice(1, 3).flatMap(([key, label]) => {
    const value = sumStock(key, 'carbonKg');
    if (value === 0) return [label + ' 생물량 0'];
    if (value < config.kgCPerIndividual[key]) return [label + ' 한 개체 환산량 미만'];
    return [];
  }).join(' · ');
  const records = ledger.days.at(-1) ?? [];
  const selected = patches();
  const flow = (names, element) => records.filter(record =>
    names.includes(record.process) && selected.some(p => record.id.startsWith(p + '/')))
    .reduce((sum, record) => sum + record.amounts[element], 0);
  table(ui.flows, [
    ['광합성', displayed(flow(['photosynthesis'], 'carbonKg'), 'kgC')],
    ['초식 섭식', displayed(flow(['herbivore-growth','herbivore-respiration','herbivore-waste'], 'carbonKg'), 'kgC')],
    ['포식 섭식', displayed(flow(['predator-growth','predator-respiration','predator-waste'], 'carbonKg'), 'kgC')],
    ['호흡', displayed(flow(['respiration','herbivore-respiration','predator-respiration'], 'carbonKg'), 'kgC')],
    ['낙엽 분해', displayed(flow(['assimilation','respiration'], 'carbonKg'), 'kgC')],
    ['분해 무기 질소 환원', displayed(flow(['mineralization'], 'nitrogenKg'), 'kgN')],
    ['분해 무기 인 환원', displayed(flow(['mineralization'], 'phosphorusKg'), 'kgP')]
  ]);
  const key = ui.patch.value || 'world';
  table(ui.balance, [['물','waterKg','kg'],['탄소','carbonKg','kgC'],['질소','nitrogenKg','kgN'],['인','phosphorusKg','kgP']]
    .map(([label, element, unit]) => [label, displayed(ledger.dailyBalance?.[key].residual[element] ?? 0, unit)
      + ' / ' + displayed(ledger.cumulativeBalance?.[key].residual[element] ?? 0, unit)]));
  draw();
}

function stop() { clearInterval(timer); timer = undefined; }

function advance() {
  try {
    ledger = stepFoodWeb(ledger).ledger;
    trace.push(carbon(ledger.pools));
    if (ledger.day === limit) stop();
  } catch (error) {
    stop();
    ui.error.textContent = '계산 중단 · ' + error.message;
  }
  render();
}

function reset() {
  stop();
  ledger = openLedger(config, ui.scenario.value);
  trace = [carbon(ledger.pools)];
  ui.error.textContent = '';
  render();
}

async function start() {
  config = globalThis.minimumEcosystemConfig ??
    await fetch(new URL('./trial-config.json', import.meta.url)).then(response => {
      if (!response.ok) throw new Error('시험 설정을 읽을 수 없습니다.');
      return response.json();
    });
  ui.source.textContent = config.forcing.source;
  for (const patch of Object.keys(config.initialPoolsPerPatch)) ui.patch.add(new Option(patch + ' 구획', patch));
  for (const [, label, color] of series) {
    const item = document.createElement('span');
    item.style.setProperty('--color', color); item.textContent = label; ui.legend.append(item);
  }
  ui.run.onclick = () => {
    if (timer) stop();
    else { ui.error.textContent = ''; timer = setInterval(advance, 85); }
    render();
  };
  ui.step.onclick = advance;
  ui.reset.onclick = ui.scenario.onchange = reset;
  ui.patch.onchange = render;
  ui.save.onclick = () => {
    const url = URL.createObjectURL(new Blob([saveLedger(ledger)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = 'ecosystem-' + ledger.day + '.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  ui.load.onclick = () => ui.file.click();
  ui.file.onchange = async () => {
    const file = ui.file.files[0];
    ui.file.value = '';
    if (!file) return;
    stop();
    loading = true;
    render();
    try {
      if (file.size > 5_000_000) throw new Error('저장본이 너무 큽니다.');
      const saved = await file.text();
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed.days) || parsed.days.length > limit) throw new Error('저장본 날짜 범위 오류');
      const restored = restoreLedger(config, saved);
      const restoredTrace = makeTrace(restored);
      ledger = restored;
      trace = restoredTrace;
      ui.scenario.value = ledger.scenario;
      ui.error.textContent = '';
    } catch (error) {
      ui.error.textContent = '복원 실패 · ' + error.message;
    } finally {
      loading = false;
      render();
    }
  };
  window.addEventListener('resize', draw);
  reset();
}

start().catch(error => { ui.status.textContent = '준비 실패'; ui.error.textContent = error.message; });
