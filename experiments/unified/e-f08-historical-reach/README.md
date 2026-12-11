# F08-058 Historical reach overlap and oxygen mass check

`sections.csv` transcribes the six upper rows shared by Tables 1 and 26 of
USGS WRI 89-4160. Table 1 uses 1987 surveyed cross-sectional areas at the
historical reference water elevation of 700 ft NGVD29. Table 26 contains
modeled mean velocities for two steady discharges. These products are not
a 2020 hydraulic reconstruction.

    python reference.py sections.csv F08_056_SUMMARY_JSON OUTPUT_DIRECTORY

The report compares distances from the Ozark Beach Dam origin used in the
historical survey to river mile differences in the 2010 TMDL. It uses the
approximate overlap of those along-channel coordinates. It integrates
linear areas and inverse linear velocities only inside that overlap. An
independent one-hour synthetic fixed-volume mixing test checks oxygen mass
conservation under each historical discharge. No parameter is fitted to
the 2020 event. Site geometry, sensor depth and operating conditions are
required for a field run.

Sources
- https://pubs.usgs.gov/wri/1989/4160/report.pdf#page=22
- https://pubs.usgs.gov/wri/1989/4160/report.pdf#page=32
- https://dnr.mo.gov/document-search/lake-taneycomo-dissolved-oxygen-total-maximum-daily-load
