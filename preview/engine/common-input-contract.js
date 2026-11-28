/** Explicit recipe for a fresh world assembled from existing variable inputs.
 * Sharing model coordinates does not establish native joint support, matching
 * observation dates or a common vertical datum. Actual pinned descriptors stay
 * in the existing source records rather than being copied into this marker.
 */
export const COMMON_INPUT_METADATA = Object.freeze({
  schemaVersion: 1,
  id: 'soil-rock-120h-common-model-input-v1',
  initialization: 'fresh-world-single-grid-existing-variable-marginals-v1',
  modelSpace: 'same-existing-spherical-leaf-grid-v1',
  modelTime: 'power-utc-epoch-for-forcing-not-initial-observation-date-v1',
  nativeJointSupport: 'not-established-v1',
  temporalAlignment: 'not-established-v1',
  verticalAlignment: 'not-established-v1',
  calibration: 'none-existing-trial-response-coefficients-v1',
  futureGridPolicy: 'inherit-current-state-not-reapply-sources-v1',
});

const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const invalid = name => { throw new RangeError(`Invalid common-input source metadata: ${name}.`); };

/** Inspect exact own data properties without invoking caller accessors. */
export function validateCommonInputMetadata(value) {
  if (!plain(value) || Reflect.ownKeys(value).some(key => typeof key !== 'string')
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(descriptor => !descriptor.enumerable || !Object.hasOwn(descriptor, 'value'))
    || Object.keys(value).sort().join('|') !== Object.keys(COMMON_INPUT_METADATA).sort().join('|')) invalid('keys');
  for (const [key, expected] of Object.entries(COMMON_INPUT_METADATA)) {
    if (!Object.is(value[key], expected)) invalid(key);
  }
  return value;
}

export function createCommonInputMetadata() {
  // All fields are primitives; the returned owned record is deeply immutable.
  return Object.freeze({ ...COMMON_INPUT_METADATA });
}
