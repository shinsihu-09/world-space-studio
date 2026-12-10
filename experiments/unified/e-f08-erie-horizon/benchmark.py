"""Extract the longest screened West Erie span, without filling any observations."""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path

from screen import audit, longest, utc

PIN="98c90d2f54575f2c95c3f4f96eb1867ba214a32be5fe1fa1dea0112d9b0d116f"
START="2024-05-19T06:00:00+00:00"
END="2024-06-20T18:00:00+00:00"
SLOTS=260


def freeze(path):
    if sha256(path.read_bytes()).hexdigest()!=PIN:
        raise ValueError("Unexpected West Erie 2024 archive")
    start=datetime(2024,1,1,tzinfo=timezone.utc)
    end=datetime(2025,1,1,tzinfo=timezone.utc)
    values=audit.read_observations(path,start=start,end=end)
    matched=audit.windows(values,int(start.timestamp()),int(end.timestamp()))
    chosen=longest([r for r in matched if r["waterEndpointsInRange"]])
    if (len(chosen)!=SLOTS or chosen[0][1]["utc"]!=START or
        utc(chosen[-1][1]["epochSeconds"]+audit.SLOT)!=END):
        raise ValueError("The archived observations do not reproduce the screened span")
    rows=[]
    for _, entry in chosen:
        t=entry["epochSeconds"]
        water=[values[t+i*audit.HOUR][0] for i in range(4)]
        if not audit.in_domain(water) or audit.temperature_mean(water)!=entry["waterMeanC"]:
            raise ValueError("Archived observations do not reproduce screened temperature")
        rows.append({"startUtc":entry["utc"],"waterC":water})
    return {"schema":"erie-45005-water-continuous-v1","archiveSha256":PIN,
            "startUtc":START,"endUtc":END,"rows":rows}


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive",type=Path)
    parser.add_argument("output",type=Path)
    args=parser.parse_args()
    fixture=freeze(args.archive)
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(fixture,indent=2)+"\n")
