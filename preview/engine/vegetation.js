/**
 * Original fractional-area test closure, not biomass, carbon or an Earth fit.
 * Resource suitability is frozen for each split phase. No water is consumed.
 * Callers validate the configuration once before entering their cell loops.
 */
export function vegetationSuitability(soilThicknessM, moistureSaturation, config) {
  if (!Number.isFinite(soilThicknessM) || soilThicknessM < 0 || !Number.isFinite(moistureSaturation) || moistureSaturation < 0) throw new RangeError('Invalid vegetation resource input.');
  const moisture = Math.max(0, Math.min(1, (moistureSaturation - config.moistureLow) / (config.moistureHigh - config.moistureLow)));
  return moisture * Math.min(1, soilThicknessM / config.rootDepthM);
}

/** Exact frozen-resource solution of c'=g*s*c*(1-c)-m*(1-s)*c. */
export function evolveVegetationCover(cover, soilThicknessM, moistureSaturation, seconds, config) {
  if (!Number.isFinite(cover) || cover < 0 || cover > 1 || !Number.isFinite(seconds) || seconds < 0 || seconds > 86400) throw new RangeError('Invalid vegetation phase.');
  if (cover === 0 || seconds === 0) return cover;
  const suitability = vegetationSuitability(soilThicknessM, moistureSaturation, config);
  const birth = config.growthRatePerS * suitability, death = config.mortalityRatePerS * (1 - suitability);
  if (birth === 0) return cover * Math.exp(-death * seconds);
  if (death === 0) return cover / (cover + (1 - cover) * Math.exp(-birth * seconds));
  const linear = birth - death, x = linear * seconds;
  // expm1(x)/x has the continuous value 1 at zero: do not divide by a
  // near-zero difference of growth/death rates or approximate the dynamics.
  const relativeExponential = x === 0 ? 1 : Math.expm1(-x) / -x;
  const next = cover / (Math.exp(-x) + birth * cover * seconds * relativeExponential);
  if (!Number.isFinite(next) || next < 0 || next > 1 + 8 * Number.EPSILON) throw new RangeError('Vegetation phase exceeded its bounded cover domain.');
  // Only the roundoff of a mathematical [0,1] solution can reach this cap.
  return Math.min(1, next);
}

/** Uniform root stripping by actual gross outgoing soil, before deposition. */
export function stripVegetationCover(cover, removedSoilMass, initialSoilMass) {
  if (!Number.isFinite(cover) || cover < 0 || cover > 1 || !Number.isFinite(initialSoilMass) || initialSoilMass < 0 || !Number.isFinite(removedSoilMass) || removedSoilMass < 0 || removedSoilMass > initialSoilMass) throw new RangeError('Invalid vegetation soil-removal phase.');
  if (removedSoilMass === 0) return cover;
  return cover * ((initialSoilMass - removedSoilMass) / initialSoilMass);
}
