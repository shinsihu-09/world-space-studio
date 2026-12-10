# F08-045 West Erie observed-temperature freshwater run

The NOAA West Erie 45005 archive is pinned by SHA-256 in the intake. Regenerate
the forcing, then run the isolated model:

    python experiments/unified/e-f08-erie-feed/intake.py 45005h2025.nc out/forcing.json
    node experiments/unified/e-f08-erie-feed/run.mjs out/forcing.json out
    cp experiments/unified/e-f08-erie-feed/lab.html out/
    python -m http.server --directory out

Open lab.html from the server. Choose the first complete admissible disjoint
week from F08-044. This gives 2025-05-14 00:00 through 2025-05-21 00:00 UTC,
56 slots using the existing four-endpoint trapezoidal contract. The 20 °C
control shares identical stocks, synthetic daylight, mixing, initial oxygen,
gas exchange parameters and biological coefficients. Both modeled patches use
the same freshwater temperature series.

Temperature is applied to the existing consumer rate computation. DO targets,
photosynthesis, light and habitat geometry retain their existing synthetic
definitions. No observations of these quantities are assimilated. This is not
a reconstruction of Lake Erie or of the paired synthetic F08-043 traces. The
legacy one-argument call remains at 20 °C. Checkpoints include mode, source
hash, experiment options and state, and are checked by replay before resuming.
