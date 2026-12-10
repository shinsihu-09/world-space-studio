# F08-050 alternate paired observations

Quality and continuity screen for USGS Lake Taneycomo and Hempstead Lake, 2025.
Run `python screen.py INPUT_DIRECTORY OUTPUT_DIRECTORY` with the archived
USGS continuous API feature collections in the evidence package.

The request prefixes are fixed in screen.py. File suffixes a and b represent
May 1–July 15 and July 15–October 1 UTC. Hempstead also has suffix c for
October 1–November 15, because its first run ended at the original query
boundary. Both codes are 00010 (water temperature, degC) and 00300 (dissolved
oxygen, mg/l). Ingestion verifies the exact instantaneous series, units and
complete response pages. Duplicate chunk boundaries must agree. Only approved,
unqualified readings are accepted.

Every three-hour slot has paired measurements at four exact UTC hours and
all water measurements in 10–30 °C. Gaps are neither filled nor joined
across sites. The 90-day target is 720 consecutive slots. The paired
water/oxygen screen leaves air temperature and biological observation
coverage unassessed. It does not modify or run the food-web engine.
