import { postDay } from './ledger.mjs';

const aboveground = ['herb_leaf', 'herb_stem'];
const tissueNames = [...aboveground, 'herb_root', 'woody_leaf', 'woody_stem', 'woody_root'];
const elements = ['C', 'N', 'P'];

export function harvestHerbAboveground(opening, outcome, fraction) {
  if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1) {
    throw new Error('Harvest fraction must be between 0 and 1');
  }
  if (fraction === 0) return outcome;
  const { ledger, tissueState } = outcome;
  if (!tissueState || tissueState.day !== ledger.day || ledger.day !== opening.day + 1) {
    throw new Error('Harvest needs the current tissue state and the opening ledger');
  }
  const patches = { ...tissueState.patches };
  const records = [];
  for (const patch of Object.keys(ledger.config.initialPoolsPerPatch)) {
    const tissues = patches[patch];
    if (!elements.every(element => tissueNames.every(name =>
      Number.isFinite(tissues?.[element]?.[name]) && tissues[element][name] >= 0))) {
      throw new Error('Invalid harvest tissue pools');
    }
    const source = patch + '/plant';
    const stock = ledger.pools[source];
    const carbon = tissues.C;
    const total = tissueNames.reduce((sum, name) => sum + carbon[name], 0);
    if (stock.carbonKg > 0 && total <= 0) throw new Error('Missing plant tissue carbon');
    if (stock.carbonKg === 0 || total === 0) continue;
    const plantFraction = ((carbon.herb_leaf + carbon.herb_stem) / total) * fraction;
    if (plantFraction === 0) continue;
    records.push({
      id: patch + '/harvest', day: ledger.day, process: 'harvest', source, destination: 'harvest',
      amounts: { waterKg: 0, carbonKg: stock.carbonKg * plantFraction,
        nitrogenKg: stock.nitrogenKg * plantFraction, phosphorusKg: stock.phosphorusKg * plantFraction }
    });
    // Keep the F07 tissue proportions after clipping. The shared ledger retains its fixed C:N:P.
    patches[patch] = Object.fromEntries(elements.map(element => {
      const remaining = { ...tissues[element] };
      for (const name of aboveground) remaining[name] *= 1 - fraction;
      return [element, remaining];
    }));
  }
  if (records.length === 0) return outcome;
  return {
    ...outcome,
    ledger: postDay(opening, [...ledger.days.at(-1), ...records]),
    tissueState: { ...tissueState, patches }
  };
}
