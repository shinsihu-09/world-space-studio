"""Screen fixed USGS series against the F08 exact-hour observation contract."""
import csv
import json
from datetime import datetime, timezone
from hashlib import sha256
from itertools import groupby
from math import isfinite
from pathlib import Path
import sys

HOUR = 3600
SLOT = 3 * HOUR
UNITS = {'00010': 'degC', '00300': 'mg/l'}
CASES = [
    ('Maumelle sensor 1', '072632995', '1b7cc6d519d54e569766d6be8d1f78d4', '4c2157470cef45bf9d3d6b141ef02997',
     ['2025-05-01','2025-05-26','2025-06-20','2025-07-15','2025-08-09','2025-09-03','2025-10-01']),
    ('Maumelle sensor 10', '072632995', '4c16a0d97e6b4a3bab62a48f0fcc2476', '0d8585cd27fe487ea82b507a97c9b7d3',
     ['2025-05-01','2025-05-26','2025-06-20','2025-07-15','2025-08-09','2025-09-03','2025-10-01']),
    ('Mead 46 m', '360246114443010', '680c14e508c14da3ba24bf86176e6625', '1be348216b7f45da8792f12f6d7b6065',
     ['2016-05-01','2016-07-15','2016-09-28']),
    ('Taneycomo 2024', '07053600', 'b63b44499509452b99a08c324c858a9e', '3bc9c03f4a324c9eafc998938f1e3e5a',
     ['2024-05-01','2024-07-15','2024-10-01']),
]

def timestamp(date):
    return int(datetime.fromisoformat(date).replace(tzinfo=timezone.utc).timestamp())

def iso(epoch):
    return datetime.fromtimestamp(epoch,timezone.utc).isoformat()

def read_series(raw, site, code, series, dates):
    observations, shares, hashes = {}, set(), {}
    for start,end in zip(dates,dates[1:]):
        suffix = series[:6] if site == '072632995' else ''
        root = raw / f'{site}_{code}_{start}_{end}_{suffix}.json'
        pages = [root, *sorted(raw.glob(root.stem+'_*.json'))]
        expected_offset = 0
        expected_count = None
        for path in pages:
            data = path.read_bytes()
            page = json.loads(data)
            if page['numberReturned'] != len(page['features']):
                raise ValueError(f'Malformed page: {path.name}')
            expected_count = page.get('numberMatched',expected_count)
            expected_offset += page['numberReturned']
            hashes[path.name] = sha256(data).hexdigest()
            for feature in page['features']:
                p = feature['properties']
                shares.add(p['time_series_id'])
                if p['time_series_id'] != series:
                    continue
                if (p['monitoring_location_id'], p['parameter_code'], p['statistic_id'], p['unit_of_measure']) != (
                    'USGS-'+site,code,'00011',UNITS[code]
                ):
                    raise ValueError(f'Unexpected metadata: {path.name}')
                dt = datetime.fromisoformat(p['time'])
                if dt.utcoffset().total_seconds() or dt.microsecond:
                    raise ValueError(f'Unexpected UTC time: {p["time"]}')
                t = int(dt.timestamp())
                if not timestamp(start) <= t <= timestamp(end):
                    raise ValueError(f'Timestamp outside requested window: {path.name}')
                value = p['value'],p['approval_status'],p['qualifier']
                if t in observations and observations[t] != value:
                    raise ValueError(f'Conflicting duplicate at {p["time"]}')
                observations[t] = value
        if any(link['rel']=='next' for link in page['links']) or (
            expected_count is not None and expected_offset != expected_count
        ):
            raise ValueError(f'Incomplete pages: {root.name}')
    selected = {t:float(v) for t,(v,status,qualifier) in observations.items()
                if v is not None and status=='Approved' and qualifier is None and isfinite(float(v))
                and (code!='00300' or float(v)>=0)}
    return selected,hashes,{'records':len(observations),'approved':len(selected),'returnedSeries':sorted(shares)}

def assess(water, oxygen, start, end):
    endpoints = water.keys() if oxygen is None else water.keys() & oxygen.keys()
    slots = [t for t in range(start,end-SLOT+1,SLOT)
             if all(t+i*HOUR in endpoints and 10<=water[t+i*HOUR]<=30 for i in range(4))]
    span = max((list(group) for _,group in groupby(enumerate(slots),lambda pair:pair[1]-pair[0]*SLOT)),
               key=len,default=[])
    return [t for _,t in span]

def report_case(raw, case):
    name,site,ts,ds,dates = case
    water,wh,ws = read_series(raw,site,'00010',ts,dates)
    oxygen,oh,os = read_series(raw,site,'00300',ds,dates)
    span = assess(water,oxygen,timestamp(dates[0]),timestamp(dates[-1]))
    timed = sorted({t+i*HOUR for t in span for i in range(4)})
    return {'site':site,'name':name,'queryDates':dates,'water':ws,'oxygen':os,
            'pairedExactHours':sum(t%HOUR==0 for t in water.keys()&oxygen.keys()),
            'startUtc':iso(span[0]) if span else None,'endUtc':iso(span[-1]+SLOT) if span else None,
            'hours':len(span)*3,'slots':len(span),'eligible90dPaired':len(span)>=720,
            'waterC':[min(water[t] for t in timed),max(water[t] for t in timed)] if timed else None,
            'oxygenMgL':[min(oxygen[t] for t in timed),max(oxygen[t] for t in timed)] if timed else None,
            'rawSha256':wh|oh}, [(iso(t),water[t],oxygen[t]) for t in timed]

if __name__ == '__main__':
    raw,out = map(Path,sys.argv[1:])
    out.mkdir(parents=True,exist_ok=True)
    report = []
    for case in CASES:
        try:
            record, rows = report_case(raw,case)
        except (ValueError,OSError) as exc:
            report.append({'name':case[0],'site':case[1],'status':'incomplete','error':str(exc)})
            continue
        report.append(record)
        with (out/(case[0].replace(' ','-')+'.csv')).open('w',newline='') as f:
            writer = csv.writer(f)
            writer.writerow(['utc','waterTemperatureC','dissolvedOxygenMgL'])
            writer.writerows(rows)
    (out/'screen.json').write_text(json.dumps(report,indent=2)+'\n')
    print([{k:v for k,v in r.items() if k not in ('rawSha256','water','oxygen','queryDates')} for r in report])
