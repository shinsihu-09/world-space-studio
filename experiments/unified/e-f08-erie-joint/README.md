# F08-049 WE02 colocated water-quality coverage screen

Archive source: GLOS Seagull ERDDAP, GLERLWE2_archive. The original NOAA NCEI
WE02 accession 0190201 documents the station and programme but is a distinct
older archive. The executed screen uses the supplied GLOS annual CSV slices
for 2023 and 2024, plus the variable metadata documented in the evidence.

    python experiments/unified/e-f08-erie-joint/screen.py raw-dir report.json

Each three-hour slot needs four hourly endpoints and no interpolation.
The strict screen uses times at :00 UTC and only aggregate GOOD (1) readings.
A separate diagnostic uses the buoy's :01 hourly phase. Numeric diagnostics
also count reported values within metadata limits without treating their
aggregate flags as good. Both preserve the 10–30 °C water threshold.
A missing or nonconforming timestamp breaks a contiguous run.

Oxygen is stored as kg/m³ and fluorescence as RFU. Fluorescence is an optical
proxy for photosynthetic organisms, with no translation to chlorophyll
concentration, carbon stock, or observed consumer populations. The input is
a single surface-station slice, not a depth-resolved ecosystem record.
