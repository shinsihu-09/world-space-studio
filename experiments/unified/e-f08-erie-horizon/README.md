# F08-048 Great Lakes horizon screen and 780-hour freshwater trial

The catalogue is frozen to West Erie 45005 (2023, 2024, 2025), South Michigan
45007 (2025) and South Huron 45008 (2025). Place the official station-year
NetCDF files named in screen.py in a raw directory.

    python experiments/unified/e-f08-erie-horizon/screen.py raw out/report.json
    python experiments/unified/e-f08-erie-horizon/benchmark.py raw/45005h2024.nc out/benchmark/forcing.json
    node experiments/unified/e-f08-erie-horizon/benchmark.mjs out/benchmark/forcing.json out/benchmark
    python -m http.server --directory out/benchmark

The screen uses F08-044's exact paired UTC endpoints, archive missing-value
handling and the 10–30 °C water endpoint rule. It reports separate longest
paired and in-domain spans. The archive records are neither joined across
years or stations nor filled. No candidate met 720 consecutive slots.

The benchmark is an independent test on the longest eligible span, 260 slots
in 2024 West Erie, comparing observed-temperature and constant 20 °C consumer
rates. Slot count, UTC bounds, and original archive hash are frozen. Both
conditions use the same initial synthetic states, daylight, water exchange and
oxygen settings from the already-tested F08-047 freshwater model. The
checkpoint contract binds each state to the exact forcing and mode.
Open lab.html from the local server. This extension does not complete the
90-day acceptance or validate species dynamics, ecological equilibrium,
or physical suitability of the original synthetic F08 hindcast.
