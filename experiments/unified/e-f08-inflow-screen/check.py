"""Compare same-clock tailwater releases and oxygen readings without assuming travel time."""
import csv
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
from math import isfinite
from pathlib import Path
import sys

START = datetime.fromisoformat('2020-11-19T03:00:00+00:00')
END = START + timedelta(hours=24)
HOUR = timedelta(hours=1)
USGS = {
    'upstream': ('07053450', '7a98e55b2b404e6dacaa5ee604cd5d4a'),
    'downstream': ('07053600', '3bc9c03f4a324c9eafc998938f1e3e5a'),
}
OUTFLOW = 'Table_Rock_Dam.Flow-Res Out.Ave.1Hour.1Hour.Regi-Comp'

def oxygen(raw, site, series):
    page = json.loads((raw/f'{site}-00300.json').read_bytes())
    if page['numberReturned'] != len(page['features']) or any(x['rel']=='next' for x in page['links']):
        raise ValueError('Incomplete USGS response')
    values = {}
    for feature in page['features']:
        p = feature['properties']
        if (p['monitoring_location_id'],p['time_series_id'],p['parameter_code'],p['statistic_id'],p['unit_of_measure']) != (
            'USGS-'+site,series,'00300','00011','mg/l'
        ):
            raise ValueError('Unexpected USGS oxygen series')
        if p['value'] is None or p['approval_status']!='Approved' or p['qualifier'] is not None:
            continue
        t,value = datetime.fromisoformat(p['time']),float(p['value'])
        if t.utcoffset()!=timedelta(0) or t in values or not isfinite(value) or value<0:
            raise ValueError('Invalid or duplicate USGS oxygen observation')
        values[t] = value
    return values

def discharge(raw):
    data = json.loads((raw/'cwms-outflow.json').read_bytes())
    if (data['name'],data['office-id'],data['units'],data['interval'],data['total']) != (
        OUTFLOW,'SWL','cfs','PT1H',len(data['values'])
    ):
        raise ValueError('Unexpected or incomplete CWMS response')
    values = {}
    for epoch,flow,quality in data['values']:
        t = datetime.fromtimestamp(epoch/1000,timezone.utc)
        if t in values:
            raise ValueError('Duplicate CWMS timestamp')
        if flow is not None and isfinite(flow) and flow>=0:
            values[t] = flow,quality
    return values

def bounds(xs):
    return [min(xs),max(xs)]

def main(raw,out):
    sources = {key:oxygen(raw,*pair) for key,pair in USGS.items()}
    flows = discharge(raw)
    rows = []
    for i in range(25):
        t = START+i*HOUR
        cfs,quality = flows[t]
        up,down = (values[t] for values in sources.values())
        q = cfs*0.028316846592
        rows.append(dict(utc=t.isoformat(),flowCfs=cfs,flowQualityCode=quality,flowM3s=q,
                         tailwaterDoMgL=up,downstreamDoMgL=down,
                         tailwaterOxygenFluxProxyKgS=q*up/1000))
    assert datetime.fromisoformat(rows[-1]['utc'])==END
    baseline_volume_m3 = 100
    report = {'schema':'F08-056-release-intake-v1','phase':'boundary-data-screen',
              'exactHourMatches':len(rows),'start':rows[0],'end':rows[-1],
              'units':{'flow':'m3/s','oxygen':'mg/L','fluxProxy':'kg/s'},
              'flowM3sRange':bounds([r['flowM3s'] for r in rows]),
              'upstreamOxygenRangeMgL':bounds([r['tailwaterDoMgL'] for r in rows]),
              'downstreamOxygenRangeMgL':bounds([r['downstreamDoMgL'] for r in rows]),
              'oxygenFluxProxyRangeKgS':bounds([r['tailwaterOxygenFluxProxyKgS'] for r in rows]),
              'unscaledTurnoverSecondsRange':bounds([baseline_volume_m3/r['flowM3s'] for r in rows if r['flowM3s']>0]),
              'modelVolumeM3':baseline_volume_m3,'hindcastReady':False,
              'unverified':['2020 downstream sensor depth','travel time and dispersion','reach volume and effective exchange'],
              'scope':'CWMS hourly average release x simultaneous USGS left-bank point DO; screening estimate only, no lag, no flow-weighted cross-section',
              'hashes':{p.name:sha256(p.read_bytes()).hexdigest() for p in sorted(raw.glob('*.json'))}}
    out.mkdir(parents=True,exist_ok=True)
    with (out/'aligned.csv').open('w',newline='') as f:
        writer = csv.DictWriter(f,fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    text=json.dumps(report,indent=2)+'\n'
    (out/'summary.json').write_text(text)
    print(text,end='')

if __name__=='__main__':
    main(*map(Path,sys.argv[1:]))
