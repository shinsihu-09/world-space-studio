"""Audit colocated GLOS WE02 water-temperature, oxygen and fluorescence coverage."""
import argparse
from collections import Counter
import csv
from datetime import datetime, timezone
from hashlib import sha256
import json
from math import isfinite
from pathlib import Path

LABELS = ("sea_surface_temperature", "air_temperature",
          "mass_concentration_of_oxygen_in_sea_water", "chlorophyll_fluorescence")
UNITS = ("K", "K", r"kg/m\u00b3", "RFU")
LIMITS = ((263, 333), (228, 338), (0, 50), (-2, 100))
FLAGS = frozenset((1, 2, 3, 4, 9))
HOUR = 3600
SLOT = 3*HOUR
TARGET = 720


def valid(text, limits):
    try:
        value = float(text)
    except ValueError:
        return None
    return value if isfinite(value) and limits[0] <= value <= limits[1] else None


def read(path, year):
    timeline = {}
    flags = {label: Counter() for label in LABELS}
    with path.open(newline="") as f:
        rows = csv.DictReader(f)
        units = next(rows)
        if units["time"]!="UTC" or tuple(units[x] for x in LABELS)!=UNITS:
            raise ValueError("Unexpected WE02 measurement units")
        last = -1
        for row in rows:
            date = datetime.fromisoformat(row["time"])
            stamp = int(date.timestamp())
            if date.utcoffset().total_seconds()!=0 or date.year!=year or stamp<=last:
                raise ValueError("Timestamp is out of order, repeated, outside UTC/year")
            lat, lon = float(row["latitude"]), float(row["longitude"])
            if not (abs(lat-41.762)<=.001 and abs(lon+83.331)<=.001):
                raise ValueError("Unexpected WE02 coordinates")
            last=stamp
            values=tuple(valid(row[label], limits) for label,limits in zip(LABELS,LIMITS))
            quality=tuple(int(row[label+"_aggregate_test"]) for label in LABELS)
            if any(q not in FLAGS for q in quality):
                raise ValueError("Unknown QARTOD flag")
            for label,q in zip(LABELS,quality):
                flags[label][q]+=1
            timeline[stamp]=(values,quality)
    if not timeline:
        raise ValueError("Empty WE02 archive")
    return timeline,flags


def span(stamps, step):
    best=[]
    run=[]
    for stamp in stamps:
        if run and stamp!=run[-1]+step:
            run=[]
        run.append(stamp)
        if len(run)>len(best):
            best=run.copy()
    return {
        "count":len(stamps),"longestSlots":len(best),"longestHours":len(best)*step/3600,
        "startUtc":utc(best[0]) if best else None,
        "endUtc":utc(best[-1]+step) if best else None,
    }


def utc(t):
    return datetime.fromtimestamp(t,timezone.utc).isoformat()


def accepts(sample, length, good_only):
    values,flags=sample
    if any(x is None for x in values[:length]):
        return False
    if not 10 <= values[0]-273.15 <= 30:
        return False
    return not good_only or all(x==1 for x in flags[:length])


def windows(timeline, length, phase, good_only):
    valid={t for t,s in timeline.items() if t%HOUR==phase and accepts(s,length,good_only)}
    return span([t for t in sorted(valid) if (t-phase)%SLOT==0 and
                 all(t+i*HOUR in valid for i in (1,2,3))],SLOT)


def audit(path, year):
    timeline,flags=read(path,year)
    same_row=sum(all(v is not None for v in values) for values,_ in timeline.values())
    results={}
    for name,phase,n,good in (
        ("strictThermal",0,2,True),("strictJoint",0,4,True),
        ("nativePhaseThermalGood",60,2,True),("nativePhaseJointGood",60,4,True),
        ("nativePhaseThermalNumeric",60,2,False),("nativePhaseJointNumeric",60,4,False),
    ):
        results[name]=windows(timeline,n,phase,good)
    return {"year":year,"sha256":sha256(path.read_bytes()).hexdigest(),"rows":len(timeline),
            "firstUtc":utc(min(timeline)),"lastUtc":utc(max(timeline)),
            "minuteSecondsCounts":dict(Counter(t%HOUR for t in timeline)),
            "finiteSameRowCount":same_row,"flagCounts":flags,"windows":results,
            "formal90dEligible":results["strictJoint"]["longestSlots"]>=TARGET}


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("directory",type=Path)
    p.add_argument("output",type=Path)
    a=p.parse_args()
    r={"schema":"F08-WE02-joint-v1","site":"GLERLWE2",
       "utcRequiredSlots":TARGET,"years":[audit(a.directory/f"{y}.csv",y) for y in (2023,2024)],
       "scope":"Strict original UTC phase and GOOD flag. Phase +60 s and numeric-only series are diagnostics. RFU is a fluorescence proxy."}
    a.output.write_text(json.dumps(r,indent=2)+"\n")
    for x in r["years"]:
        print(x["year"],x["rows"],x["finiteSameRowCount"])
        for k,v in x["windows"].items():
            print(k,v)
