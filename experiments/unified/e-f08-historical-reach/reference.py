"""Use printed historical tables within their overlap and test a passive oxygen ledger."""
import csv
from hashlib import sha256
import json
from math import log1p
from pathlib import Path
import sys

FT3_TO_M3 = 0.028316846592
RM_OUTLET, RM_SENSOR, RM_UPSTREAM = 506.100, 524.035, 528.572
FLOWS_CFS = [7500,17500]

def overlap_segments(rows):
    lo=(RM_SENSOR-RM_OUTLET)*5280
    hi=(RM_UPSTREAM-RM_OUTLET)*5280
    for left,right in zip(rows,rows[1:]):
        xa,xb=left[0],right[0]
        a,b=max(lo,xa),min(hi,xb)
        if b<=a:
            continue
        def at(x):
            return [va+(vb-va)*(x-xa)/(xb-xa) for va,vb in zip(left[1:],right[1:])]
        yield a,b,at(a),at(b)

def transit(distance,va,vb):
    # Integral of inverse velocity when velocity varies linearly over the segment.
    return distance/va if va==vb else distance*log1p((vb-va)/va)/(vb-va)

def transport_check(volume,flow):
    # Closed-form mixing of a well-mixed fixed-volume test cell over one hour.
    # This deliberately uses a synthetic concentration contrast, not field DO.
    from math import exp, isclose
    start_mgl,in_mgl=8.0,2.0
    end_mgl=in_mgl+(start_mgl-in_mgl)*exp(-flow*3600/volume)
    initial=volume*start_mgl/1000
    final=volume*end_mgl/1000
    inbound=flow*3600*in_mgl/1000
    outbound=inbound+volume*(start_mgl-in_mgl)*(1-exp(-flow*3600/volume))/1000
    assert isclose(initial+inbound-outbound,final,rel_tol=0,abs_tol=1e-9)
    assert in_mgl<=end_mgl<=start_mgl
    return {'initialKg':initial,'inKg':inbound,'outKg':outbound,'finalKg':final,
            'balanceResidualKg':initial+inbound-outbound-final,'endMgL':end_mgl}

def main(table,field,out):
    with table.open(newline='') as f:
        rows=sorted((float(r['feet_upstream_of_ozark_beach']),float(r['area_1987_sqft']),
                     *(float(r[f'velocity_at_{q}_cfs_fts']) for q in FLOWS_CFS)) for r in csv.DictReader(f))
    assert len(rows)==6 and all(a[0]<b[0] for a,b in zip(rows,rows[1:]))
    assert all(v>0 for row in rows for v in row)
    parts=list(overlap_segments(rows))
    distance=sum(b-a for a,b,_,_ in parts)
    domain_ft=(RM_UPSTREAM-RM_SENSOR)*5280
    assert 0<distance<domain_ft
    volume=sum((b-a)*(x[0]+y[0])/2 for a,b,x,y in parts)*FT3_TO_M3
    discharge=json.loads(field.read_bytes())['flowM3sRange']
    assert max(discharge)<min(FLOWS_CFS)*FT3_TO_M3
    historical=[]
    for i,q in enumerate(FLOWS_CFS,1):
        flight=sum(transit(b-a,x[i],y[i]) for a,b,x,y in parts)
        historical.append({'steadyFlowCfs':q,'steadyTravelHours':flight/3600,
                           'wellMixedLedgerTest':transport_check(volume,q*FT3_TO_M3)})
    report={'schema':'F08-058-historical-reach-reference-v1',
            'scope':'historical reference over shared coverage; no 2020 extrapolation or site validation',
            'areaStageFtNgvd29':700,'sharedDistanceKm':distance*.0003048,
            'coverageFraction':distance/domain_ft,'approximateHistoricalVolumeM3':volume,
            'fieldFlowM3sRange':discharge,'historicalScenarios':historical,'hindcastReady':False,
            'tableSha256':sha256(table.read_bytes()).hexdigest(),
            'fieldSummarySha256':sha256(field.read_bytes()).hexdigest()}
    out.mkdir(parents=True,exist_ok=True)
    text=json.dumps(report,indent=2)+'\n'
    (out/'reference.json').write_text(text)
    print(text,end='')

if __name__=='__main__':
    main(*map(Path,sys.argv[1:]))
