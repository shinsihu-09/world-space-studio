"""Select the longest uninterrupted admissible span in the F08-044 archive."""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e-f08-erie-feed"))
from intake import audit, PIN


def longest_span(windows):
    longest = []
    current = []
    for row in windows:
        if not row["waterEndpointsInRange"]:
            current = []
            continue
        if current and row["epochSeconds"] != current[-1]["epochSeconds"] + audit.SLOT:
            current = []
        current.append(row)
        if len(current) > len(longest):
            longest = current.copy()
    return longest


def freeze(source):
    if sha256(source.read_bytes()).hexdigest() != PIN:
        raise ValueError("Expected the NOAA archive pinned in F08-044")
    source_rows = audit.read_observations(source)
    matched = audit.windows(source_rows, int(audit.START.timestamp()), int(audit.END.timestamp()))
    span = longest_span(matched)
    if len(span) != 180 or span[0]["utc"] != "2025-10-14T06:00:00+00:00":
        raise ValueError("Archive does not reproduce the span frozen by F08-046")
    rows = []
    for window in span:
        t = window["epochSeconds"]
        water = [source_rows[t + i * audit.HOUR][0] for i in range(4)]
        if not audit.in_domain(water) or audit.temperature_mean(water) != window["waterMeanC"]:
            raise ValueError("Selected observations do not match the pinned span")
        rows.append({"startUtc": window["utc"], "waterC": water})
    end = datetime.fromtimestamp(span[-1]["epochSeconds"]+audit.SLOT, timezone.utc).isoformat()
    return {"schema": "erie-45005-water-continuous-v1", "archiveSha256": PIN,
            "startUtc": span[0]["utc"], "endUtc": end, "rows": rows}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    payload = freeze(args.archive)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, indent=2) + "\n")
