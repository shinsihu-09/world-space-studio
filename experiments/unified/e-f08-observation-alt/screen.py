"""Check exact hourly temperature and oxygen coverage in approved USGS data."""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
from itertools import groupby
import json
from math import isfinite
from pathlib import Path

SITES={
 "07053600": ("Lake Taneycomo", "b63b44499509452b99a08c324c858a9e","3bc9c03f4a324c9eafc998938f1e3e5a"),
 "404028073384601": ("Hempstead Lake", "e2f2c0c2d10d4113b2a0bb33a28ed5aa","bae0196080044a6fab0eb89a65530360"),
}
START=int(datetime(2025,5,1,tzinfo=timezone.utc).timestamp())
INITIAL_END=int(datetime(2025,10,1,tzinfo=timezone.utc).timestamp())
EXTENDED_END=int(datetime(2025,11,15,tzinfo=timezone.utc).timestamp())
HOUR=3600
SLOT=3*HOUR
TARGET_SLOTS=720
PARAMETERS={"00010":"degC","00300":"mg/l"}


def iso(t):
    return datetime.fromtimestamp(t,timezone.utc).isoformat()


def collection(path):
    raw=path.read_bytes()
    doc=json.loads(raw)
    rows=doc["features"]
    if len(rows)!=doc["numberReturned"] or any(link["rel"]=="next" for link in doc["links"]):
        raise ValueError(f"Incomplete dataset: {path.name}")
    return rows,sha256(raw).hexdigest()


def load(raw, site, code, series, end):
    observations={}
    sources={}
    for label in ("a","b","c") if end==EXTENDED_END else ("a","b"):
        p=raw/f"{site}-{code}-{label}.json"
        rows,sources[p.name]=collection(p)
        for row in rows:
            x=row["properties"]
            if (x["time_series_id"],x["monitoring_location_id"],x["parameter_code"],x["statistic_id"],x["unit_of_measure"])!=(
                series,"USGS-"+site,code,"00011",PARAMETERS[code]
            ):
                raise ValueError(f"Unexpected series metadata: {p.name} {x}")
            date=datetime.fromisoformat(x["time"])
            t=int(date.timestamp())
            if date.utcoffset().total_seconds()!=0 or not START<=t<=end or date.microsecond:
                raise ValueError(f"Unexpected time: {x['time']}")
            data=(x["value"],x["approval_status"],x["qualifier"])
            if t in observations and observations[t]!=data:
                raise ValueError(f"Conflicting retrieval overlap at {x['time']}")
            observations[t]=data

    approved={}
    for t,(value,status,qualifier) in observations.items():
        if value is None or status!="Approved" or qualifier is not None:
            continue
        val=float(value)
        if isfinite(val) and (code!="00300" or val>=0):
            approved[t]=val
    return approved,sources,len(observations)


def longest(timestamps):
    return max((list(group) for _,group in groupby(enumerate(timestamps),
                lambda pair:pair[1]-pair[0]*SLOT)),key=len,default=[])


def assess(raw, site):
    name,ts,ds=SITES[site]
    end=EXTENDED_END if site=="404028073384601" else INITIAL_END
    temp,ts_hash,ts_rows=load(raw,site,"00010",ts,end)
    oxygen,ds_hash,ds_rows=load(raw,site,"00300",ds,end)
    paired_hours={t for t in temp.keys()&oxygen.keys() if t%HOUR==0}
    paired_slots=[t for t in range(START,end-SLOT+1,SLOT)
                  if all(t+i*HOUR in paired_hours for i in range(4))]
    thermal_slots=[t for t in paired_slots if all(10<=temp[t+i*HOUR]<=30 for i in range(4))]
    span=longest(thermal_slots)
    starts=[t for _,t in span]
    endpoints=sorted({t+i*HOUR for t in starts for i in range(4)})
    def limits(values):
        return [min(values[t] for t in endpoints),max(values[t] for t in endpoints)] if endpoints else None
    next_failures=[]
    if starts and starts[-1]+2*SLOT<=end:
        for t in range(starts[-1]+SLOT,starts[-1]+2*SLOT+1,HOUR):
            if t not in temp:
                next_failures.append({"utc":iso(t),"reason":"temperature missing"})
            elif not 10<=temp[t]<=30:
                next_failures.append({"utc":iso(t),"reason":"temperature outside 10–30°C","waterC":temp[t]})
            if t not in oxygen:
                next_failures.append({"utc":iso(t),"reason":"oxygen missing"})
        if not next_failures:
            raise ValueError("Selected longest span is unexpectedly extendable")
    result={"site":site,"name":name,"queryEndUtc":iso(end),"inFile":{"temperature":ts_rows,"oxygen":ds_rows},
            "approvedUnqualified":{"temperature":len(temp),"oxygen":len(oxygen)},
            "pairedHourlyEndpoints":len(paired_hours),"pairedSlots":len(paired_slots),
            "thermalSlots":len(thermal_slots),"longestSlots":len(span),"longestHours":len(span)*3,
            "spanStartUtc":iso(starts[0]) if starts else None,
            "spanEndUtc":iso(starts[-1]+SLOT) if starts else None,
            "temperatureC":limits(temp),"oxygenMgL":limits(oxygen),
            "eligible90dPaired":len(span)>=TARGET_SLOTS,"nextWindowFailures":next_failures,
            "sha256":ts_hash|ds_hash}
    return result,[(iso(t),temp[t],oxygen[t]) for t in endpoints]


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("raw",type=Path)
    p.add_argument("output",type=Path)
    a=p.parse_args()
    a.output.mkdir(parents=True,exist_ok=True)
    out={"schema":"F08-USGS-050-alternate-coverage-v1","scope":"USGS paired approved unqualified water temperature and oxygen only; no air-temperature or biological matching",
         "startUtc":iso(START),"requiredSlots":TARGET_SLOTS,"sites":[]}
    for site in SITES:
        result,aligned=assess(a.raw,site)
        out["sites"].append(result)
        rows=["utc,waterTemperatureC,dissolvedOxygenMgL",*(f"{t},{w},{o}" for t,w,o in aligned)]
        (a.output/f"{site}-longest-paired.csv").write_text("\n".join(rows)+"\n")
        print(site,result["longestHours"],result["spanStartUtc"],result["spanEndUtc"],
              result["temperatureC"],result["oxygenMgL"],result["eligible90dPaired"])
    (a.output/"report.json").write_text(json.dumps(out,indent=2)+"\n")
