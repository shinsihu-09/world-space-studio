"""Freeze the first fully admissible 7-day freshwater forcing from F08-044."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e-f08-erie"))
import audit

PIN = "7af08d91a972c8a4deeec223287eba8209cc73c5ae00f8f5393620c34445f46b"


def freeze_weeks(source):
    if sha256(source.read_bytes()).hexdigest() != PIN:
        raise ValueError("Expected the NOAA archive pinned in F08-044")
    source_rows = audit.read_observations(source)
    start, end = int(audit.START.timestamp()), int(audit.END.timestamp())
    matched = audit.windows(source_rows, start, end)
    by_stamp = {row["epochSeconds"]: row for row in matched}
    by_date = {row["utc"]: row["epochSeconds"] for row in matched}
    candidates = audit.weeks(matched, start)
    eligible = []
    for candidate in candidates:
        if not candidate["waterAllWindowsPass"]:
            continue
        week = candidate["startUtc"]
        t0 = by_date[week]
        rows = []
        for t in range(t0, t0 + audit.WEEK, audit.SLOT):
            water = [source_rows[t + i * audit.HOUR][0] for i in range(4)]
            selected = by_stamp[t]
            if not audit.in_domain(water) or audit.temperature_mean(water) != selected["waterMeanC"]:
                raise ValueError("Selected observations do not match the pinned complete week")
            rows.append({"startUtc": selected["utc"], "waterC": water})
        eligible.append({"schema": "erie-45005-water-7d-v1", "archiveSha256": PIN,
                         "firstWeekUtc": week,
                         "source": "NOAA NDBC 45005, Lake Erie, 2025, observed water temperature",
                         "rows": rows})
    return eligible


def freeze(source):
    return freeze_weeks(source)[0]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--all-weeks", action="store_true", help="write all January-anchored eligible weeks")
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    payload = freeze_weeks(args.archive) if args.all_weeks else freeze(args.archive)
    args.output.write_text(json.dumps(payload, indent=2) + "\n")
