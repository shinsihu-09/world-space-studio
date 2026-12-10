"""Compare colocated NDBC water and air as inputs to the existing F08 domain."""
import argparse
from collections import Counter
import csv
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
import math
from pathlib import Path
from statistics import fmean

from scipy.io import netcdf_file

STATION = b"45005"
START = datetime(2025, 1, 1, tzinfo=timezone.utc)
END = datetime(2026, 1, 1, tzinfo=timezone.utc)
HOUR = 3600
SLOT = 3 * HOUR
WEEK = 7 * 24 * HOUR
LOW, HIGH = 10.0, 30.0


def read_observations(path, *, station=STATION, latitude=41.677, longitude=-82.398,
                      start=START, end=END):
    with netcdf_file(path, mmap=False) as f:
        clock = f.variables["time"]
        if (f.station != station or clock.units != b"seconds since 1970-01-01 00:00:00 UTC"
            or abs(float(f.variables["latitude"].data[0]) - latitude) > 0.001
            or abs(float(f.variables["longitude"].data[0]) - longitude) > 0.001):
            raise ValueError("Unexpected station coordinates or time contract")
        names = ("sea_surface_temperature", "air_temperature")
        values = [f.variables[name] for name in names]
        if any(v.units != b"degree_Celsius" or v.data.shape != (len(clock.data), 1, 1)
               for v in values):
            raise ValueError("Unexpected temperature axes or units")
        out = {}
        previous_time = None
        for i, raw in enumerate(clock.data):
            t = int(raw)
            if (t != raw or not int(start.timestamp()) <= t < int(end.timestamp())
                or (previous_time is not None and t <= previous_time)):
                raise ValueError("Unexpected, duplicate or unordered timestamp")
            previous_time = t
            pair = tuple(
                None if not math.isfinite(float(v.data[i, 0, 0])) or v.data[i, 0, 0] == v._FillValue
                else float(v.data[i, 0, 0])
                for v in values
            )
            out[t] = pair
        return out


def summarize(values):
    low = sum(v < LOW for v in values)
    high = sum(v > HIGH for v in values)
    return {"minC": min(values), "maxC": max(values), "below": low, "above": high,
            "inRange": len(values) - low - high}


def in_domain(values):
    return all(LOW <= v <= HIGH for v in values)


def temperature_mean(values):
    first, second, third, last = values
    return (first + 2 * second + 2 * third + last) / 6


def windows(observations, start, end):
    results = []
    for t in range(start, end - SLOT + 1, SLOT):
        samples = [observations.get(t + i * HOUR, (None, None)) for i in range(4)]
        if any(v is None for pair in samples for v in pair):
            continue
        water, air = zip(*samples)
        finer = [observations.get(t + i * 600, (None, None))[0] for i in range(19)]
        results.append({
            "utc": datetime.fromtimestamp(t, timezone.utc).isoformat(),
            "epochSeconds": t,
            "waterMeanC": temperature_mean(water),
            "airMeanC": temperature_mean(air),
            "waterEndpointsInRange": in_domain(water),
            "airEndpointsInRange": in_domain(air),
            "waterTenMinutesInRange": None if None in finer else in_domain(finer),
        })
    return results


def compare(rows):
    counts = Counter((r["waterEndpointsInRange"], r["airEndpointsInRange"]) for r in rows)
    residual = [r["airMeanC"] - r["waterMeanC"] for r in rows]
    finer = [r for r in rows if r["waterTenMinutesInRange"] is not None]
    return {
        "pairedWindows": len(rows),
        "waterWindowMeans": summarize([r["waterMeanC"] for r in rows]),
        "airWindowMeans": summarize([r["airMeanC"] for r in rows]),
        "endpointDecisions": {
            "bothPass": counts[True, True], "bothReject": counts[False, False],
            "airPassWaterReject": counts[False, True], "airRejectWaterPass": counts[True, False],
        },
        "airMinusWater": {"biasC": fmean(residual), "maeC": fmean(map(abs, residual)),
                          "rmseC": math.sqrt(fmean(x * x for x in residual))},
        "allTenMinuteSamples": {
            "completeWindows": len(finer),
            "hourlyWaterPassFineReject": sum(
                r["waterEndpointsInRange"] and not r["waterTenMinutesInRange"] for r in finer),
        },
    }


def weeks(rows, start):
    by_time = {r["epochSeconds"]: r for r in rows}
    result = []
    for t in range(start, int(END.timestamp()) - WEEK + 1, WEEK):
        group = [by_time.get(t + s) for s in range(0, WEEK, SLOT)]
        if None in group:
            continue
        result.append({
            "startUtc": datetime.fromtimestamp(t, timezone.utc).isoformat(),
            "waterAllWindowsPass": all(r["waterEndpointsInRange"] for r in group),
            "airAllWindowsPass": all(r["airEndpointsInRange"] for r in group),
        })
    return result


def run(data, output):
    observations = read_observations(data)
    start, end = int(START.timestamp()), int(END.timestamp())
    rows = windows(observations, start, end)
    if not rows:
        raise ValueError("No complete paired observations")
    week_rows = weeks(rows, start)
    result = {
        "schema": "F08-NDBC-45005-thermal-audit-v1",
        "source": {
            "station": STATION.decode(), "sha256": sha256(data.read_bytes()).hexdigest(),
            "url": "https://dods.ndbc.noaa.gov/thredds/fileServer/data/stdmet/45005/45005h2025.nc",
            "utcFirst": datetime.fromtimestamp(min(observations), timezone.utc).isoformat(),
            "utcLast": datetime.fromtimestamp(max(observations), timezone.utc).isoformat(),
            "archiveRows": len(observations),
        },
        "method": {
            "boundsC": [LOW, HIGH], "utcSlotHours": 3,
            "slotRule": "Four paired observations at exact consecutive UTC hour boundaries. No imputation.",
            "meanRule": "Trapezoid on four hourly observations, weights 1:2:2:1.",
            "weeklyRule": "Consecutive non-overlapping UTC weeks beginning January 1. All 56 paired windows required.",
        },
        "allPeriod": compare(rows),
        "byMonth": {str(m): compare(month_rows) for m in range(1, 13)
                    if (month_rows := [r for r in rows if int(r["utc"][5:7]) == m])},
        "weeks": week_rows,
        "weekCounts": {
            "complete": len(week_rows),
            "waterAllPass": sum(w["waterAllWindowsPass"] for w in week_rows),
            "airAllPass": sum(w["airAllWindowsPass"] for w in week_rows),
        },
        "scope": "One freshwater mooring-season audit. Air is a comparison only; F04's synthetic skin temperature and ecological response are not validated.",
    }
    output.mkdir(parents=True, exist_ok=True)
    (output / "report.json").write_text(json.dumps(result, indent=2) + "\n")
    with (output / "matched-windows.csv").open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    result = run(args.data, args.output)
    print(json.dumps({k: result[k] for k in ("source", "allPeriod", "weekCounts")}, indent=2))
