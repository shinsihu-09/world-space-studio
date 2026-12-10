# F08-047 continuous observed-temperature freshwater run

Use the NOAA NDBC West Erie 45005 archive pinned in F08-044.

    python experiments/unified/e-f08-erie-continuous/intake.py 45005h2025.nc out/forcing.json
    node experiments/unified/e-f08-erie-continuous/continuous.mjs out/forcing.json out
    python -m http.server --directory out

Open lab.html from the local server. The intake independently reproduces the
longest span reported in F08-046. Only complete paired hourly endpoint windows
with water temperatures within the existing model domain are eligible. Gaps
break the span, and equal-length spans keep the earlier start. The result is
2025-10-14 06:00 through 2025-11-05 18:00 UTC, 180 slots and 540 hours.

Each condition starts from the same initial state and advances continuously.
The model does not reset between days or weeks. Exact resumption is checked
with independent midpoint checkpoint reconstruction at 270 hours. Temperatures
affect the existing consumer rates. The day/night schedule, oxygen settings,
initial stocks and spatial exchange remain synthetic. Outputs describe model
behavior, not observed population sizes or a calibrated Lake Erie trajectory.
The earlier weekly entry points and report/checkpoint formats remain available.
This run supplies a bounded 22.5-day study and leaves the F08 90-day acceptance
requirement separate.
