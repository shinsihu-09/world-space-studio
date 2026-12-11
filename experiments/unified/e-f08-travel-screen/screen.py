"""Check whether observed hourly temperature changes support a stable lag."""
import csv
from datetime import datetime, timedelta
from hashlib import sha256
import json
from math import isfinite
from pathlib import Path
from statistics import correlation, StatisticsError
import sys

HOUR = timedelta(hours=1)
STATIONS = (
    ('07053450','b8562d35bd7f433b993fa8fb1aaf18d4'),
    ('07053600','b63b44499509452b99a08c324c858a9e'),
)
WINDOWS = (
    ('before','2020-11-18T13:00:00+00:00','2020-11-19T03:00:00+00:00'),
    ('event','2020-11-19T03:00:00+00:00','2020-11-20T03:00:00+00:00'),
    ('after1','2020-11-20T03:00:00+00:00','2020-11-21T03:00:00+00:00'),
    ('after2','2020-11-21T03:00:00+00:00','2020-11-22T00:00:00+00:00'),
)
LAGS = range(13)

def temperatures(raw,site,series):
    src = (raw/f'{site}-00010.json').read_bytes()
    page = json.loads(src)
    if page['numberReturned']!=len(page['features']) or any(link['rel']=='next' for link in page['links']):
        raise ValueError('Incomplete USGS archive')
    values = {}
    for feature in page['features']:
        p = feature['properties']
        if (p['monitoring_location_id'],p['time_series_id'],p['parameter_code'],p['unit_of_measure'],p['statistic_id']) != (
            'USGS-'+site,series,'00010','degC','00011'
        ):
            raise ValueError('Unexpected station or series')
        if p['approval_status']!='Approved' or p['qualifier'] is not None or p['value'] is None:
            continue
        t,value = datetime.fromisoformat(p['time']),float(p['value'])
        if t.utcoffset()!=timedelta() or not isfinite(value) or t in values:
            raise ValueError('Unexpected observation')
        if not (t.minute or t.second or t.microsecond):
            values[t] = value
    return {t:values[t]-values[t-HOUR] for t in values if t-HOUR in values}, sha256(src).hexdigest()

def analyze(upstream,downstream,window):
    name,start,end = window
    lo,hi = map(datetime.fromisoformat,(start,end))
    times = [t for t in sorted(downstream) if lo<=t<hi and all(t-i*HOUR in upstream for i in LAGS)]
    target = [downstream[t] for t in times]
    results = []
    for lag in LAGS:
        try:
            r = correlation([upstream[t-lag*HOUR] for t in times],target)
        except StatisticsError:
            r = None
        results.append({'window':name,'lagHours':lag,'samples':len(times),'r':r})
    ranked = sorted((r for r in results if r['r'] is not None),key=lambda r:-r['r'])
    return results, {'window':name,'start':start,'endExclusive':end,'samples':len(times),
                     'best':ranked[0] if ranked else None,'runnerUp':ranked[1] if len(ranked)>1 else None}

def main(raw,out):
    (up,uh),(down,dh) = [temperatures(raw,*site) for site in STATIONS]
    series,summaries = [],[]
    for window in WINDOWS:
        lags,summary = analyze(up,down,window)
        series.extend(lags)
        summaries.append(summary)
    report = {'schema':'F08-057-temperature-lag-screen-v1','upstreamSha256':uh,'downstreamSha256':dh,
              'lagHours':[min(LAGS),max(LAGS)],'windows':summaries,
              'scope':'descriptive hourly change correlation, not a measured tracer transit time'}
    out.mkdir(parents=True,exist_ok=True)
    with (out/'lags.csv').open('w',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=list(series[0]))
        writer.writeheader()
        writer.writerows(series)
    content=json.dumps(report,indent=2)+'\n'
    (out/'report.json').write_text(content)
    print(content,end='')

if __name__=='__main__':
    main(*map(Path,sys.argv[1:]))
