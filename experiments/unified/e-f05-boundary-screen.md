# F05-030 Durham lower-boundary intake screen

Run from repository root with Python 3.11 or later:

    python experiments/unified/e-f05-boundary-screen.py /path/to/archived-inputs

The input directory contains the NOAA 2025 hourly source from F05-029 and eight
complete USGS OGC API v1 collections. Catalogue and metadata requests used
bbox -79.16,35.915,-79.02,36.025 with pagination checked. The catalogue includes
GW sites. Time-series and field-measurement metadata use the individually
archived parameter codes 72019, 72020 and 62610. Daily values use station
USGS-355944079013401, parameter 72019, statistic 00003, and the interval
2025-08-01T00:00:00Z/2025-10-01T00:00:00Z.

This is a source qualification audit. The NOAA and USGS data remain separately
measured at their respective sites. The observed well near Eubanks is a
regional comparator. A location ID match or independently established hydraulic
connectivity, geometry/datum, and conductivity would be needed to treat a
groundwater series as an F05-029 model boundary. The existing F05-029 solver is
unchanged and its original lower boundary does not implement capillary return
from groundwater. F05 remains blocked for scientific acceptance.
