/** Initial soil columns and cover retain their independent horizontal supports.
 * Joint native density intervals stay inside the profile; this composite does
 * not assert joint soil/cover coverage or synchronized observations.
 */
import { validateSoilDensityInputMetadata } from './soil-density-contract.js';
import { validateSoilProfileInputMetadata } from './soil-profile-contract.js';
import { validateVegetationCoverDatasetMetadata } from './vegetation-input-contract.js';

const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const invalid = name => { throw new RangeError(`Invalid composite-input source metadata: ${name}.`); };
function keys(value, expected, name) {
  if (!plain(value) || Reflect.ownKeys(value).some(key => typeof key !== 'string')
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(d => !d.enumerable || !Object.hasOwn(d, 'value'))
    || Object.keys(value).sort().join('|') !== [...expected].sort().join('|')) invalid(name);
}
function exact(value, expected, name) { if (!Object.is(value, expected)) invalid(name); }

/** Validate either initial soil mapping and the independent cover descriptor. */
export function validateCompositeInputMetadata(value) {
  // Inspect the branch only after rejecting accessors and other non-JSON properties.
  keys(value, plain(value) ? Object.keys(value) : [], 'compositeInput JSON properties');
  if (value.schemaVersion === 2) {
    keys(value, ['schemaVersion', 'id', 'soilProfileInput', 'vegetationDataset', 'initialization'], 'compositeInput keys');
    exact(value.id, 'olm-profile-mod44b-initial-v1', 'id');
    validateSoilProfileInputMetadata(value.soilProfileInput);
    validateVegetationCoverDatasetMetadata(value.vegetationDataset);
    const expected = { method: 'profile-moments-and-independent-cover-v1', samplesPerAxis: 8,
      spatialCoupling: 'separate-soil-column-cover-support-v1', temporalAlignment: 'unmatched-source-periods-v1',
      modelClock: 'zero-origin-not-source-date-v1', initialWater: 'dry-assumption-not-observation-v1',
      coverMapping: 'quality-support-whole-cell-average-v1', modelQuantity: 'initial-lumped-mobile-column-not-live-stratigraphy-v1',
      initialSoil: 'source-native-prefix-moments-v1', noDataPolicy: 'preserve-independent-support-uninitialized-zero-v1',
      growthAndMaterialResponse: 'test-laws-disabled-at-initialization-v1' };
    keys(value.initialization, Object.keys(expected), 'initialization keys');
    for (const [key, expectedValue] of Object.entries(expected)) exact(value.initialization[key], expectedValue, `initialization.${key}`);
    return value;
  }
  keys(value, ['schemaVersion', 'id', 'soilMaterialInput', 'vegetationDataset', 'initialization'], 'compositeInput keys');
  exact(value.schemaVersion, 1, 'schemaVersion'); exact(value.id, 'olm-mod44b-independent-initial-v1', 'id');
  validateSoilDensityInputMetadata(value.soilMaterialInput);
  validateVegetationCoverDatasetMetadata(value.vegetationDataset);
  const expected = { method: 'independent-cell-marginals-v1', samplesPerAxis: 8,
    spatialCoupling: 'separate-support-no-joint-mask-v1', temporalAlignment: 'unmatched-source-periods-v1',
    modelClock: 'zero-origin-not-source-date-v1', initialWater: 'dry-assumption-not-observation-v1',
    coverMapping: 'quality-support-whole-cell-average-v1', sourceReconstruction: 'piecewise-constant-native-aggregate-cells-v1',
    modelQuantity: 'fractional-projected-cover-v1', mappingAssumption: 'vcf-cover-as-generic-model-cover-v1',
    initialSoil: 'separate-density-equivalent-layer-v1', noDataPolicy: 'preserve-independent-support-uninitialized-zero-v1',
    growthAndMaterialResponse: 'test-laws-disabled-at-initialization-v1' };
  keys(value.initialization, Object.keys(expected), 'initialization keys');
  for (const [key, expectedValue] of Object.entries(expected)) exact(value.initialization[key], expectedValue, `initialization.${key}`);
  return value;
}
