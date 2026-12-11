# F08-052 historical freshwater observation trial

Four site/year windows were fixed before scoring. Download the USGS responses,
screen with the F08-051 rules and run the longest eligible water-temperature
trace for at most 720 slots.

    python intake.py windows.json RAW_DIRECTORY
    python horizon.py ../e-f08-hempstead-trial/screen.py windows.json RAW_DIRECTORY SCREEN_OUTPUT
    node trial.mjs SCREEN_OUTPUT TRIAL_OUTPUT

Each 3-hour slot requires four exact UTC endpoints for both approved,
unqualified water temperature and dissolved oxygen. Required water range is
10–30 °C. The raw observations are never filled or joined across site-years.
Downloads with missing pages are excluded. The model holds all inputs fixed
except consumer water temperature. Model oxygen is not forced by observations.
