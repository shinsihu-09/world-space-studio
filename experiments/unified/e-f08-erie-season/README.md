# F08-046 West Erie freshwater temperature comparisons

Use the pinned 2025 station 45005 NetCDF archive from F08-044 and the
F08-045 two-patch freshwater model. From the checkout root, run:

    python experiments/unified/e-f08-erie-feed/intake.py 45005h2025.nc out/forcing-weeks.json --all-weeks
    node experiments/unified/e-f08-erie-season/season.mjs out/forcing-weeks.json out
    python -m http.server --directory out

Open lab.html for the summary and links to each weekly result. The batch
requires the eight preselected, fully admissible 7-day blocks from F08-044
in their fixed chronological order. All use the same initial conditions
and parameters, each with observed water and its own fixed 20 °C control.
The batch verifies exact equality of the eight control states and checks the
original May result before writing the summary. Each weekly execution
preserves its own forcing identity and performs the F08-045 checkpoint tests.

These are separate 168-hour tests at one station with a cold-to-warm input
contrast. No consecutive 90-day forcing or long-term biological response is
implied. Initial stocks, light, exchange and O₂ target are synthetic; only
consumer rate temperature is driven by observations. No changing acceptance
criteria, parameter tuning, observed species prediction, or modification of
the original coupled synthetic candidate is performed by this experiment.
