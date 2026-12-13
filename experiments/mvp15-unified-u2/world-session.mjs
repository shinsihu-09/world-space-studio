import { advance, metrics, restore, save } from '../w09-recovery/generated/world-p03.mjs';
import { createNativeAdmission } from './generated/admission.mjs';

function projectPopulation(world) {
  const live = new Set(world.life.cognition.people.filter(person => person.alive).map(person => person.id));
  const households = new Map();
  const byCell = new Map(world.life.sites.map(site => [site.id, 0]));

  for (const person of world.life.people) {
    if (!live.has(person.id)) continue;

    byCell.set(person.cellId, byCell.get(person.cellId) + 1);
    let household = households.get(person.household);
    if (!household) {
      household = { members: 0, cells: new Set(), walletTotal: 0 };
      households.set(person.household, household);
    }
    household.members++;
    household.cells.add(person.cellId);
    household.walletTotal += world.economy.wallets[person.id];
    if (!Number.isSafeInteger(household.walletTotal)) throw new RangeError('U2_WALLET_SUM');
  }

  const summary = Object.freeze({
    worldId: world.life.cognition.worldId,
    revision: world.revision,
    tickUs: world.life.cognition.tick,
    population: live.size,
    byCell: Object.freeze(Object.fromEntries(byCell)),
    households: households.size,
    crossRegionHouseholds: [...households.values()].filter(household => household.cells.size > 1).length,
    metricGeometry: 'unavailable',
  });
  return { households, summary };
}

// This factory is owned by the simulation coordinator. Agents receive only the
// frozen capability returned by observe(), and the diagnostic UI receives summary().
export async function openWorldSession(raw, options) {
  let world = await restore(raw);
  let population = projectPopulation(world);
  const observers = createNativeAdmission(world, options);

  function household(id) {
    const row = population.households.get(id);
    if (!row) return null;
    return Object.freeze({
      id,
      revision: population.summary.revision,
      members: row.members,
      cells: Object.freeze([...row.cells].sort()),
      walletTotal: row.walletTotal,
    });
  }

  function advanceOne(expectedRevision) {
    if (expectedRevision !== world.revision) throw new RangeError('U2_STALE_REVISION');
    const next = advance(world);
    const nextPopulation = projectPopulation(next);
    observers.advance(next);
    // The trusted channel commits only after checking every receipt. Commit the
    // other two references after it returns, in the same synchronous operation.
    world = next;
    population = nextPopulation;
    return population.summary;
  }

  return Object.freeze({
    summary: () => population.summary,
    household,
    observe: observers.open,
    advanceOne,
    save: () => save(world),
    metrics: () => metrics(world),
  });
}
