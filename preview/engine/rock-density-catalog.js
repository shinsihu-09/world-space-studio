/** Fixed published dry-bulk density rows and explicit representative-rock choices.
 * No erodibility/permeability mapping; GLiM classes are not measured densities.
 */
import { sampleLithologyReference } from './lithology-reference.js';
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}
export const ROCK_DENSITY_SOURCE = deepFreeze({
  "schemaVersion": 1,
  "id": "usgs-b2218-t6-1-selected-dry-density-v1",
  "title": "USGS Bulletin 2218 선택 암석 건조 bulk 밀도",
  "provider": "U.S. Geological Survey",
  "source": {
    "version": "2004-1.0",
    "reportDoi": "10.3133/b2218",
    "reportUrl": "https://pubs.usgs.gov/bul/b2218/b2218.pdf",
    "metadataUrl": "https://www.usgs.gov/publications/assessment-metallic-mineral-resources-humboldt-river-basin-northern-nevada-a-section",
    "table": "6-1",
    "printedPage": 96,
    "reportTitle": "Assessment of metallic mineral resources in the Humboldt River Basin, Northern Nevada, with a section on Platinum-Group-Element (PGE) potential of the Humboldt mafic complex",
    "authors": [
      "Alan R. Wallace",
      "Steve Ludington",
      "Mark J. Mihalasky",
      "Stephen G. Peters",
      "Ted G. Theodore",
      "David A. Ponce",
      "David A. John",
      "Byron R. Berger",
      "Michael L. Zientek",
      "Gary B. Sidder",
      "Robert A. Zierenberg"
    ],
    "license": "US-government-data-public-domain-not-CC0-declaration",
    "licenseUrl": "https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits",
    "credit": "U.S. Geological Survey",
    "temporalMeaning": "published-regional-rock-measurement-summary-not-current-geographic-field-v1",
    "studyRegion": "Humboldt River Basin and adjacent northern Nevada, USA",
    "sourceQuantity": "dry-bulk-density",
    "sourceUnit": "g/cm3",
    "modelUnit": "kg/m3",
    "unitMultiplier": 1000,
    "retrievalDate": "2026-10-23",
    "retrievalMethod": "primary-pdf-indexed-table-extraction-not-full-pdf-byte-validation-v1",
    "fullPdfSha256": null,
    "fullPdfByteValidation": false,
    "numericSelection": "Four explicitly named DBD rows; no grain/saturated density or uncertainty inferred. Reported rock-type counts are not claimed as the count of individual dry-density measurements.",
    "use": "regional-measurement-derived-explicit-scenario-not-GLiM-calibration-v1",
    "chapter": 6,
    "chapterTitle": "Geophysical Methods and Application",
    "chapterAuthor": "David A. Ponce",
    "samplingDescription": "Samples collected near gravity stations and other outcrops when time permitted; regional convenience sampling, not a global random sample.",
    "statisticMeaning": "reported-table-row-summary-not-verified-as-mean-or-median-v1",
    "uncertainty": null
  },
  "measurements": [
    {
      "id": "granite",
      "label": "화강암",
      "sourceRockType": "Granite",
      "reportedRockTypeSampleCount": 13,
      "densityMeasurementCount": null,
      "dryBulkDensityGPerCm3": "2.62",
      "densityKgM3": 2620,
      "standardDeviationKgM3": null,
      "rangeKgM3": null
    },
    {
      "id": "basalt",
      "label": "현무암",
      "sourceRockType": "Basalt",
      "reportedRockTypeSampleCount": 68,
      "densityMeasurementCount": null,
      "dryBulkDensityGPerCm3": "2.57",
      "densityKgM3": 2570,
      "standardDeviationKgM3": null,
      "rangeKgM3": null
    },
    {
      "id": "limestone",
      "label": "석회암",
      "sourceRockType": "Limestone",
      "reportedRockTypeSampleCount": 69,
      "densityMeasurementCount": null,
      "dryBulkDensityGPerCm3": "2.60",
      "densityKgM3": 2600,
      "standardDeviationKgM3": null,
      "rangeKgM3": null
    },
    {
      "id": "rhyolite",
      "label": "유문암",
      "sourceRockType": "Rhyolite",
      "reportedRockTypeSampleCount": 24,
      "densityMeasurementCount": null,
      "dryBulkDensityGPerCm3": "2.29",
      "densityKgM3": 2290,
      "standardDeviationKgM3": null,
      "rangeKgM3": null
    }
  ]
});
export const ROCK_DENSITY_CROSSWALK = deepFreeze([
  {
    "classCode": "pa",
    "representativeRockId": "granite",
    "densityKgM3": 2620,
    "label": "산성 심성암 → 화강암 시험 대응",
    "assumption": "project-selected-representative-rock-not-whole-class-observation-v1"
  },
  {
    "classCode": "vb",
    "representativeRockId": "basalt",
    "densityKgM3": 2570,
    "label": "염기성 화산암 → 현무암 시험 대응",
    "assumption": "project-selected-representative-rock-not-whole-class-observation-v1"
  },
  {
    "classCode": "sc",
    "representativeRockId": "limestone",
    "densityKgM3": 2600,
    "label": "탄산염 퇴적암 → 석회암 시험 대응",
    "assumption": "project-selected-representative-rock-not-whole-class-observation-v1"
  },
  {
    "classCode": "va",
    "representativeRockId": "rhyolite",
    "densityKgM3": 2290,
    "label": "산성 화산암 → 유문암 시험 대응",
    "assumption": "project-selected-representative-rock-not-whole-class-observation-v1"
  }
]);
export const ROCK_DENSITY_ASSET = Object.freeze({
  "path": "./data/usgs-b2218-rock-density-scenario.json",
  "notice": "./data/ROCK-DENSITY-NOTICE.md",
  "sha256": "385fd90dc82b5ff19fe0cd91a5c777ceb88ab98fee76c50366135d1eb891b897",
  "bytes": 5014
});
const byCode = new Map(ROCK_DENSITY_CROSSWALK.map(row => [row.classCode, row]));
/** The branded native sampler rejects a forged or cloned reference. */
export function getLithologyDensityCandidate(reference, latitude, longitude) {
  const sample = sampleLithologyReference(reference, latitude, longitude);
  const row = byCode.get(sample.classCode);
  return Object.freeze({ ...sample, densityKgM3: row?.densityKgM3 ?? null,
    representativeRockId: row?.representativeRockId ?? null,
    assumption: row?.assumption ?? 'unsupported-no-density-inference-v1' });
}
