import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as P03 from '../w09-recovery/generated/world-p03.mjs';
import { openWorldSession } from './world-session.mjs';

const folder = process.argv[2];
assert(folder, 'Pass a directory containing the four pinned P03 human checkpoints');
const cap = Math.min(2 ** 31, Math.floor(os.freemem() * .7));
const sha = raw => createHash('sha256').update(raw).digest('hex');
const options = { maxObservers: 128 };
const pinned = new Map([
  [1, 'dbd6c96bb862cd80be86f2a85dfb2a7158075e9681e74e01a216d10e7118402e'],
  [7, '409d44c1598734a15b3ffaccbe4ec4eaf299696bbaa7f30cfc18614b2b91dd4e'],
  [45, '8920c9240a491c574d06b6113dcb4cb2313e9ad1d7ab74bf1cd83270a2a6438e'],
  [90, 'acc5e8dc7da92d4f0f1c573ac573982db8846eae6dded3cb1b91830c55761c4f'],
]);

function ledger(result) {
  for (const value of Object.values(result.balance)) assert(Math.abs(value) < 1e-6);
  assert.equal(result.economy.currencyResidual, 0);
  assert.equal(result.economy.creditResidual, 0);
  assert.equal(result.city.materialResidual, 0);
  assert.equal(result.city.energyResidualJ, 0);
}

const rows = [];
for (const [day, expectedHash] of pinned) {
  const file = path.join(folder, `human-${day}.json`);
  assert((await stat(file)).size < 50_000_000);
  const raw = await readFile(file, 'utf8');
  assert.equal(sha(raw), expectedHash);
  const session = await openWorldSession(raw, options);
  const reference = await P03.restore(raw);
  const start = session.summary();
  assert.equal(start.revision, 1440 * day);
  assert.equal(start.tickUs, (BigInt(start.revision) * 60_000_000n).toString());
  assert.equal(start.population, reference.life.initial.population + reference.life.counts.births - reference.life.counts.deaths);
  const live = new Set(reference.life.cognition.people.filter(person => person.alive).map(person => person.id));
  const people = reference.life.people.filter(person => live.has(person.id));
  for (const id of new Set(people.map(person => person.household))) {
    const group = people.filter(person => person.household === id);
    const household = session.household(id);
    assert.equal(household.members, group.length);
    assert.deepEqual(household.cells, [...new Set(group.map(person => person.cellId))].sort());
    assert.equal(household.walletTotal, group.reduce((sum, person) => sum + reference.economy.wallets[person.id], 0));
    assert.equal(household.revision, start.revision);
    assert(Object.isFrozen(household.cells));
  }

  const person = people[0];
  const key = { namespace: 'P03_NATIVE', worldId: start.worldId, agentId: person.id };
  const observation = session.observe(key);
  assert.deepEqual(Object.keys(observation), ['read']);
  assert.throws(() => session.observe(key), /P07_ADMISSION_BOUND/);
  assert.throws(() => session.observe({ ...key, namespace: 'P05_RESEARCH' }), /P07_ADMISSION_NATIVE_IDENTITY/);
  assert.throws(() => session.observe({ ...key, worldId: 'foreign' }), /P07_ADMISSION_NATIVE_IDENTITY/);
  assert.throws(() => session.advanceOne(start.revision - 1), /U2_STALE_REVISION/);
  assert.equal(session.summary(), start);
  assert.equal(await session.save(), raw);
  const seen = observation.read();
  assert.equal(seen.observation.facts.find(fact => fact.key === 'waterM3').value, person.waterM3);
  assert.equal(seen.observation.facts.find(fact => fact.key === 'foodKgC').value, person.foodKgC);
  assert.equal(seen.metricPosition, null);
  assert.equal(seen.metricDistance, null);
  assert.equal(seen.lineOfSight, 'unknown');

  const after = session.advanceOne(start.revision);
  const nextSave = await session.save();
  assert.equal(nextSave, await P03.save(P03.advance(reference)));
  const resumed = await openWorldSession(nextSave);
  assert.deepEqual(resumed.summary(), after);
  assert.equal(observation.read().revision, after.revision);
  assert.equal(await resumed.save(), nextSave);
  assert.equal(sha(await readFile(file)), expectedHash);
  const result = session.metrics();
  ledger(result);
  assert.equal(result.population, reference.life.initial.population + result.births - result.deaths);
  rows.push({ day, opening: start, next: after, rawSha256: expectedHash, nextSha256: sha(nextSave), balance: result.balance });
}
const corrupt = JSON.parse(await readFile(path.join(folder, 'human-1.json'), 'utf8'));
corrupt.sha256 = '0'.repeat(64);
await assert.rejects(openWorldSession(JSON.stringify(corrupt)), /W04_HASH/);

let reference = P03.createVillage(100, 'shortage', 'normal', 'normal', 'infrastructure', 'adaptive', 'normal', 2);
const openingRaw = await P03.save(reference);
const session = await openWorldSession(openingRaw);
const observers = new Map(reference.life.people.map(person => [
  person.id, session.observe({ namespace: 'P03_NATIVE', worldId: session.summary().worldId, agentId: person.id }),
]));
let acceptedMoves = 0;
let observerChecks = 0;
for (let tick = 0; tick < 8; tick++) {
  reference = P03.advance(reference);
  const current = session.advanceOne(tick);
  const byId = new Map(reference.life.people.map(person => [person.id, person]));
  for (const receipt of reference.life.last) {
    const visible = observers.get(receipt.agentId).read();
    assert.equal(visible.revision, current.revision);
    assert.equal(visible.feedback.kind, receipt.kind);
    assert.equal(visible.region.id, byId.get(receipt.agentId).cellId);
    if (receipt.kind === 'move' && receipt.accepted) {
      assert.equal(visible.region.id, receipt.destination);
      acceptedMoves++;
    }
    observerChecks++;
  }
  assert.equal(await session.save(), await P03.save(reference));
  ledger(session.metrics());
}
assert(acceptedMoves > 0);
const highWaterRss = process.resourceUsage().maxRSS * 1024;
assert(highWaterRss < Math.min(cap, 1.5 * 2 ** 30));
console.log(JSON.stringify({ rows, shortage: { ticks: 8, acceptedMoves, observerChecks }, node: process.version,
  capBytes: cap, highWaterRssBytes: highWaterRss }, null, 2));
