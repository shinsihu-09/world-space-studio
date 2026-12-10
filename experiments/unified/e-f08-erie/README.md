# F08 observed water temperature domain audit

The input is NOAA NDBC's 2025 NetCDF archive for West Erie buoy 45005:
https://dods.ndbc.noaa.gov/thredds/fileServer/data/stdmet/45005/45005h2025.nc
SHA-256 7af08d91a972c8a4deeec223287eba8209cc73c5ae00f8f5393620c34445f46b.
The buoy's station metadata is at https://www.ndbc.noaa.gov/station_page.php?station=45005.

Run with Python and SciPy:
`python experiments/unified/e-f08-erie/audit.py 45005h2025.nc destination`.

The primary analysis uses four colocated air and water observations on exact
consecutive UTC hour boundaries, in non-overlapping three-hour slots. It uses
the same trapezoid weights and 10–30 °C endpoint rule as the F08 weather
contract. Missing endpoints suppress the slot. No resampling, filling, or
parameter fitting affects the primary calculation. The independently stricter
10-minute check requires all 19 water readings, including both boundaries.
Disjoint weeks anchored January 1 require 56 complete paired slots. Reporting
uses the start timestamp for every slot and week.

The study quantifies forcing coverage and air-versus-water domain decisions.
The NetCDF water field is measured at the buoy and the station documents the
sensor depth as 1.3 m. This offshore freshwater mooring is neither the
synthetic F08 grid nor its physical land-surface proxy. Agreement in this
archive does not establish biological response outside the supported domain.
The ecological engine and issued checkpoints are not modified. This dataset
is a basis for a separate observation-driven freshwater intake.
