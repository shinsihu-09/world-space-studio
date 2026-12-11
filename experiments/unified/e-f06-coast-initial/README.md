# F09 entry evidence 061 · July coastal initialization

The 30-day trial compares the E-060 NOAA surface-heat run against the same
forcing with warmer initial ocean stocks. The river thermal boundary
remains an assumed 2 °C. The 20 m layer depth, initial land snow, cell areas,
and model equations are shared.

The initialization uses the nearest HYCOM GOFS 3.1 analysis profiles at
2020-07-01 00:00 UTC. Temperature and practical salinity are vertically
averaged from 0 through 20 m using trapezoidal integration. Practical
salinity is used as a numerical proxy for g/kg. The warm profile has no
initial sea ice in the model. The OISST ice concentration is missing at
both nearest grid centers, so the ice-free assignment is an assumption.
OISST surface temperature and the USGS Jamesville daily river temperature
series are recorded as context. The latter stays outside the experiment
because a route from that gauge to the modeled outlet remains unverified.

## Reproduce

Use Node.js 22 or newer, libnetcdf, Python 3, SciPy and NumPy 2. Extract the
E-060 and E-061 evidence archives at the same working directory and run
the following commands from the repository root.

    python experiments/unified/e-f06-coast-initial/intake.py audit061/raw audit061/initial.json
    node experiments/unified/e-f06-coast-continuity/run.mjs audit061/heat-control --noaa30 audit060/noaa30.json --heat
    node experiments/unified/e-f06-coast-continuity/run.mjs audit061/initialized --noaa30 audit060/noaa30.json --heat --initial audit061/initial.json
    python experiments/unified/e-f06-coast-initial/evaluate.py audit060/comparison.json audit061/heat-control/summary.json audit061/initialized/summary.json audit061/comparison.json

The archives provide the HYCOM NCSS slice, NOAA OISST daily file, USGS API
result, source URLs and hashes, and the prior buoy comparison with its raw
record. The model preserves E-060 minute stepping, the checkpoint at day
15, and forcing exhaustion checks. The diagnostics score both all covered
days and the days after initialization. One buoy and one summer period
give a limited site diagnostic. The comparison leaves the distinction
between a point surface measurement and a model layer average visible.
