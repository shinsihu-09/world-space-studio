"""Screen a frozen Great Lakes buoy catalogue for a strict observed 90-day span."""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
from itertools import groupby
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "e-f08-erie"))
import audit

CATALOGUE = (
    ("45005", 2025, 41.677, -82.398),
    ("45005", 2024, 41.677, -82.398),
    ("45005", 2023, 41.677, -82.398),
    ("45007", 2025, 42.674, -87.026),
    ("45008", 2025, 44.283, -82.416),
)
SLOTS_NEEDED = 90*24*3600 // audit.SLOT


def key(item):
    index, row = item
    return row["epochSeconds"] - index * audit.SLOT


def longest(rows):
    """With sorted exact slots, the first longest run wins ties."""
    return max((list(group) for _, group in groupby(enumerate(rows),key)),
               key=len,default=[])


def utc(stamp):
    return datetime.fromtimestamp(stamp,timezone.utc).isoformat()


def span(rows):
    run = longest(rows)
    if not run:
        return {"slots":0,"hours":0,"startUtc":None,"endUtc":None}
    return {"slots":len(run),"hours":len(run)*3,
            "startUtc":run[0][1]["utc"],"endUtc":utc(run[-1][1]["epochSeconds"]+audit.SLOT)}


def screen(raw):
    cases=[]
    for station,year,latitude,longitude in CATALOGUE:
        filename=f"{station}h{year}.nc"
        path=raw/filename
        start=datetime(year,1,1,tzinfo=timezone.utc)
        end=datetime(year+1,1,1,tzinfo=timezone.utc)
        rows=audit.read_observations(path,station=station.encode(),latitude=latitude,
                                     longitude=longitude,start=start,end=end)
        paired=audit.windows(rows,int(start.timestamp()),int(end.timestamp()))
        eligible=[r for r in paired if r["waterEndpointsInRange"]]
        longest_paired=span(paired)
        longest_eligible=span(eligible)
        cases.append({
            "station":station,"year":year,"latitude":latitude,"longitude":longitude,
            "source":f"https://dods.ndbc.noaa.gov/thredds/fileServer/data/stdmet/{station}/{filename}",
            "sha256":sha256(path.read_bytes()).hexdigest(), "observations":len(rows),
            "firstObservationUtc":utc(min(rows)), "lastObservationUtc":utc(max(rows)),
            "pairedWindows":len(paired),"eligibleWindows":len(eligible),
            "longestPaired":longest_paired,"longestEligible":longest_eligible,
            "eligible90d":longest_eligible["slots"]>=SLOTS_NEEDED,
        })
    return {"schema":"F08-great-lakes-horizon-v1","requiredSlots":SLOTS_NEEDED,
            "scope":"exact hourly pairs and water at all four endpoints between 10 and 30 C; no joins, fills, or cross-site substitution",
            "cases":cases}


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    result=screen(args.directory)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(result,indent=2)+"\n")
    for r in result["cases"]:
        print(r["station"],r["year"],"paired",r["longestPaired"]["hours"],"eligible",r["longestEligible"]["hours"],r["eligible90d"])
