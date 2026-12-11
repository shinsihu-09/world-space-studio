# F08-057 Reach geometry and temperature-lag screen

Use the F08-056 two USGS temperature payloads and the F08-057 TMDL and USGS
stage payloads from the evidence archive.

    python screen.py F08_056_RAW OUTPUT_DIRECTORY
    pdftotext -layout tmdl.pdf tmdl.txt
    python hydraulics.py tmdl.txt F08_057_SOURCES OUTPUT_DIRECTORY

Lag correlation uses first differences of approved unqualified hourly
temperature, from 0 to 12 hours on the same samples for every lag within
each bracket. An event-specific peak does not identify a hydraulic travel
time. It is screened against the adjacent windows without estimating model
parameters. The TMDL cross-section CSV lists locations. Actual surveyed
station/elevation arrays and the 2020 sensor depth are separate inputs.
Stage measurements use feet NAVD88 and preserve gaps as empty CSV cells.
