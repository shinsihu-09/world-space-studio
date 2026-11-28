/** Derived material coefficients only; no accepted state mutation. */
import { ROCK_PROFILES, SOIL_PROFILES } from './materials-contract.js';

const RESPONSE_NAMES = Object.freeze(['rockErodibilityFactor', 'soilErodibilityFactor', 'settlingFactor', 'hillslopeFactor', 'infiltrationFactor', 'roughnessFactor', 'weatheringFactor']);

function factors(rock, soil, cover, gain) {
  return { rockErodibilityFactor: rock.erodibilityFactor, soilErodibilityFactor: soil.erodibilityFactor * (1 - cover),
    settlingFactor: soil.settlingFactor, hillslopeFactor: soil.hillslopeFactor, infiltrationFactor: soil.infiltrationFactor,
    roughnessFactor: Math.sqrt(1 + (gain * cover) ** 2), weatheringFactor: rock.weatheringFactor };
}

/** Call once after validating an accepted state. Disabled means the exact legacy path. */
export function createMaterialResponse(state) {
  if (!state.materials.config.enabled) return null;
  const response = Object.fromEntries(RESPONSE_NAMES.map(key => [key, new Float64Array(state.grid.cellCount)]));
  const fields = state.fields, gain = state.materials.config.vegetationRoughnessGain;
  for (let i = 0; i < state.grid.cellCount; i++) {
    const rock = ROCK_PROFILES[fields.rockTypeId[i]], soil = SOIL_PROFILES[fields.soilTypeId[i]], cover = fields.vegetationCover[i];
    response.rockErodibilityFactor[i] = rock.erodibilityFactor;
    response.soilErodibilityFactor[i] = soil.erodibilityFactor * (1 - cover);
    response.settlingFactor[i] = soil.settlingFactor; response.hillslopeFactor[i] = soil.hillslopeFactor;
    response.infiltrationFactor[i] = soil.infiltrationFactor;
    response.roughnessFactor[i] = Math.sqrt(1 + (gain * cover) ** 2);
    response.weatheringFactor[i] = rock.weatheringFactor;
  }
  return Object.freeze(response);
}

/** Refresh only the two cover-dependent buffers; no per-substep allocation. */
export function updateMaterialCoverResponse(response, fields, gain) {
  if (!response) return;
  for (let i = 0; i < fields.vegetationCover.length; i++) {
    const cover = fields.vegetationCover[i];
    response.soilErodibilityFactor[i] = SOIL_PROFILES[fields.soilTypeId[i]].erodibilityFactor * (1 - cover);
    response.roughnessFactor[i] = Math.sqrt(1 + (gain * cover) ** 2);
  }
}

export function getCellMaterialProperties(state, index) {
  if (!Number.isInteger(index) || index < 0 || index >= state.grid.cellCount) throw new RangeError('Cell index is outside the grid.');
  const f = state.fields, config = state.materials.config, enabled = config.enabled;
  const rockTypeId = f.rockTypeId[index], soilTypeId = f.soilTypeId[index];
  const rockProfile = ROCK_PROFILES[rockTypeId], soilProfile = SOIL_PROFILES[soilTypeId];
  const response = enabled ? factors(rockProfile, soilProfile, f.vegetationCover[index], config.vegetationRoughnessGain) : Object.fromEntries(RESPONSE_NAMES.map(key => [key, 1]));
  return { enabled, rockProfile, soilProfile, rockTypeId, soilTypeId,
    bedrockDensity: f.bedrockDensity[index], solidDensity: f.solidDensity[index], porosity: f.porosity[index], vegetationCover: f.vegetationCover[index],
    ...response, weatheringRateMPerS: enabled ? config.weatheringRateMPerS * response.weatheringFactor : 0,
    weatheringDecayDepthM: config.weatheringDecayDepthM };
}

/** Additional typed-array storage, excluding draft/worker/display memory. */
export function estimateMaterialResponseBytes(grid) { return RESPONSE_NAMES.length * grid.cellCount * Float64Array.BYTES_PER_ELEMENT; }
