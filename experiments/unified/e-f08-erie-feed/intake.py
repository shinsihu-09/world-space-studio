"""Freeze the first fully admissible 7-day freshwater forcing from F08-044."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e-f08-erie"))
import audit

PIN = "7af08d91a972c8a4deeec223287eba8209cc73c5ae00f8f5393620c34445f46b"


def freeze(source):
    if sha256(source.read_bytes()).hexdigest() != PIN:
        raise ValueError("Expected the NOAA archive pinned in F08-044")
    source_rows = audit.read_observations(source)
    start, end = int(audit.START.timestamp()), int(audit.END.timestamp())
    matched = audit.windows(source_rows, start, end)
    by_stamp = {row["epochSeconds"]: row for row in matched}
    candidates = audit.weeks(matched, start)
    first = next(w["startUtc"] for w in candidates if w["waterAllWindowsPass"])
    t0 = next(r["epochSeconds"] for r in matched if r["utc"] == first)
    rows = []
    for t in range(t0, t0 + audit.WEEK, audit.SLOT):
        water = [source_rows[t + i * audit.HOUR][0] for i in range(4)]
        selected = by_stamp[t]
        if not audit.in_domain(water) or audit.temperature_mean(water) != selected["waterMeanC"]:
            raise ValueError("Selected observations do not match the pinned complete week")
        rows.append({"startUtc": selected["utc"], "waterC": water})
    return {"schema": "erie-45005-water-7d-v1", "archiveSha256": PIN, "firstWeekUtc": first,
            "source": "NOAA NDBC 45005, Lake Erie, 2025, observed water temperature",
            "rows": rows}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(freeze(args.archive), indent=2) + "\n")
