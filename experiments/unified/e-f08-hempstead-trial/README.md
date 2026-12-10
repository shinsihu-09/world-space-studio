# F08-051 freshwater observation screen and Hempstead trial

Download USGS continuous data with the fixed windows in download.py. Copy
the archived Maumelle metadata into the raw directory first. The screen
treats failed retrieval or incomplete pagination as unavailable evidence.
It accepts approved, unqualified measurements at four exact UTC endpoints
per three-hour slot and applies the existing 10–30 °C water domain.

    python download.py RAW_DIRECTORY
    python screen.py RAW_DIRECTORY SCREEN_OUTPUT_DIRECTORY
    python prepare.py 404028073384601-longest-paired.csv hempstead-forcing.json
    node trial.mjs hempstead-forcing.json TRIAL_OUTPUT_DIRECTORY

The CSV is the pinned Hempstead export from F08-050. The diagnostic compares
consumer temperature rates driven by observed water temperature against
fixed 20 °C. Initial stocks, light, oxygen processes and water exchange
are identical model settings between runs. Field oxygen records were used
for coverage screening only. No biological outcome is compared with field
observations. This trial does not meet F08's 90-day acceptance criterion.
