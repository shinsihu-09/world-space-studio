# F09 entry evidence 060 · Thirty-day river to coast experiment

This isolated experiment extends the F059 trial to 2020-07-01 through
2020-07-30 UTC. It runs the same river/coast solver under two surface heat
settings. The control keeps the previous seasonal surface equation. The second
run uses daily NOAA reanalysis net surface heat from the nearest grid point
to each model cell. Both start with the existing synthetic marine initial
state and keep the assumed river temperature at 2 °C.

## Reproduce

Use Node.js 22 or newer, Python 3, libnetcdf and SciPy. Run from the repository
root. Either use the extracted `audit060/noaa30.json` from the evidence ZIP or
recreate it. Fetch the 2020 daily Gaussian-grid annual files from the
[NOAA PSL dataset directory](https://downloads.psl.noaa.gov/Datasets/ncep.reanalysis2.dailyavgs/gaussian_grid/).
Save the files named `<variable>.sfc.gauss.2020.nc` as `<variable>.nc` in
`audit060/raw` for `prate`, `lhtfl`, `dswrf`, `uswrf`, `dlwrf`, `ulwrf` and `shtfl`.
The extraction records the full source URLs, sizes and SHA-256 checksums.

    python experiments/unified/e-f06-coast-30d/intake.py audit060/raw audit060/noaa30.json
    node experiments/unified/e-f06-coast-continuity/run.mjs audit060/control --noaa30 audit060/noaa30.json
    node experiments/unified/e-f06-coast-continuity/run.mjs audit060/heat --noaa30 audit060/noaa30.json --heat

Use `41025h2020.nc` from the
[NOAA NDBC THREDDS catalog](https://dods.ndbc.noaa.gov/thredds/catalog/data/stdmet/41025/catalog.html)
for comparison.

    python experiments/unified/e-f06-coast-30d/compare.py audit060/raw/41025h2020.nc audit060/control/summary.json audit060/heat/summary.json audit060/comparison.json

The comparison uses UTC daily means. The 24 modeled hourly endpoints
represent each modeled day. Observation samples first form hourly means,
then the available hours receive equal weight. Days with fewer than 18
observed hours are omitted from the error metrics. The station is a point
reference near the model cell. One month at one station gives a diagnostic
of the thermal state, with both the point-to-cell difference and the
difference in temporal sampling left in the comparison.

## Acceptance limits

The trial checks transfers each minute, confirms exact replay of the state
from hour 360, and rejects any step past the available forcing. The control
preserves the previous 24-hour result. The experimental surface flux is
downward minus upward shortwave and longwave, minus upward sensible and latent
heat. A separate observation comparison measures coastal temperature error.
The surface-flux run does not validate the sea initial state, salinity,
sediment transport, land heat, a human-AI interface, UI, or deployment.
