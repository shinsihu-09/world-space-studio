"""Compare published MOFLUX leaf area to a synthetic F07 contrast, without fitting."""
import csv
import hashlib
import json
import statistics
import sys
from datetime import date, timedelta
from pathlib import Path

SOURCE_MD5 = "0c883fbdb9cb9e3b4d222349263cffad"
SOURCE = "https://doi.org/10.5281/zenodo.7477879"
TRANSECTS = ("LAI_SE", "LAI_S", "LAI_SW", "LAI_W", "LAI_NW")
EVENT_YEAR, PRE_RAIN_DAY = 2012, 243
OFFSETS = (0, 7, 28)
SYNTHETIC_PRE_RAIN_DAY = 60

def observations(path):
    raw = path.read_bytes()
    if hashlib.md5(raw).hexdigest() != SOURCE_MD5:
        raise ValueError("MOFLUX source checksum mismatch")
    records = {}
    skipped = 0
    for row in csv.DictReader(raw.decode("utf-8-sig").splitlines()):
        if row["Year"] == "-":
            continue
        key = (int(row["Year"]), int(row["DOY"]))
        if key in records:
            raise ValueError(f"Duplicate year/day: {key}")
        values = [float(row[name]) for name in TRANSECTS]
        skipped += values.count(-9999)
        records[key] = dict(zip(TRANSECTS, values))
    pre = records[EVENT_YEAR, PRE_RAIN_DAY]
    result = []
    for offset in OFFSETS:
        day = PRE_RAIN_DAY + offset
        values = records[EVENT_YEAR,day]
        paired = [k for k in TRANSECTS if pre[k] != -9999 and values[k] != -9999]
        before = statistics.mean(pre[k] for k in paired)
        after = statistics.mean(values[k] for k in paired)
        result.append({
            "doy":day, "date":str(date(EVENT_YEAR,1,1)+timedelta(days=day-1)), "offset":offset,
            "paired_count":len(paired), "observed_lai":after,
            "relative_to_paired_pre_pct":100*(after/before-1),
            "transect_difference":{k:round(values[k]-pre[k], 8) for k in paired},
        })
    return {"source":SOURCE, "records":len(records), "missing_cells":skipped, "event_rows":result}

def synthetic(path):
    run = next(x for x in json.loads(path.read_text())["results"] if x["summary"]["scenario"] == "drought")
    # SLA in m²/kgC from e-f07-bgc.js TYPES. Tissue carbon values already use kgC/m².
    rows = []
    for offset in OFFSETS:
        day = SYNTHETIC_PRE_RAIN_DAY + offset
        points = [x for x in run["tissueRows"] if x["day"] == day]
        if len(points) != 2 or len({x["patch"] for x in points}) != 2:
            raise ValueError(f"Expected two patch rows on day {day}")
        lai = statistics.mean(x["closing"]["C"]["herb_leaf"]*22 +
                              x["closing"]["C"]["woody_leaf"]*12 for x in points)
        rows.append({"day":day, "offset":offset, "synthetic_lai":lai})
    start = rows[0]["synthetic_lai"]
    for row in rows:
        row["relative_to_pre_pct"] = 100*(row["synthetic_lai"]/start-1)
    return rows

def main():
    observed, model, output = map(Path, sys.argv[1:])
    result = {"observation":observations(observed), "synthetic":synthetic(model),
              "scope":"Descriptive relative trajectories; no matched forcing, calibration, or skill score."}
    output.write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps(result,indent=2))

if __name__ == "__main__":
    main()
