# F08-056 Tailwater boundary observation screen

Run `python check.py RAW_DIRECTORY OUTPUT_DIRECTORY` on the archived
F08-056 USGS and CWMS JSON responses. It uses the event window from
2020-11-19 03:00 UTC to 2020-11-20 03:00 UTC, inclusive. Each row pairs an
approved, unqualified oxygen reading at both USGS sites with an hourly
CWMS mean release bearing the same UTC timestamp. The release quality code
is retained verbatim. A gap fails the run rather than being filled.

The oxygen flux column multiplies the left-bank point concentration below
the dam by the total release. It is a screening proxy without a
flow-weighted oxygen profile. The reported turnover is a dimensional check
for applying scale-incompatible total dam release to the F08 100 m³ domain.
The computed timestamps are source-clock matches. No transport lag, depth
match or eventual lake concentration is inferred.
