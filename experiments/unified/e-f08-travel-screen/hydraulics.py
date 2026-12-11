"""Extract published cross-section positions and align observed 2020 water levels."""
import csv
from datetime import datetime, timedelta
from hashlib import sha256
import json
from math import isfinite
from pathlib import Path
import re
import sys

SERIES = {
    '07053600':'cf5373406ac8469cb1e08255e3693a5f',
    '07053820':'586d6ace0f8945429ff66fc8a7256f43',
}
START = datetime.fromisoformat('2020-11-19T03:00:00+00:00')
HOUR = timedelta(hours=1)

def extract_sections(text):
    table=text.split('Table 1. USACE Surveyed and Estimated Cross-Sections used in the model',1)[1].split(
        'E* - USACE estimated cross-section',1
    )[0]
    rows=[]
    for line in table.splitlines():
        m=re.fullmatch(r'\s*((?:TC92|WR73)[-.]\S*(?: Bridge)?)\s+(\d+\.\d{3})\s+(\d+\+\d+)\s*(.*?)\s*',line)
        if m:
            name,mile,station,note=m.groups()
            rows.append(dict(id=name,riverMile=float(mile),streamStationFt=station,
                             type='estimated' if name.endswith('E*') else 'surveyed',note=note))
    assert len(rows)==35 and sum(r['type']=='surveyed' for r in rows)==27
    assert all(a['riverMile']<b['riverMile'] for a,b in zip(rows,rows[1:]))
    return rows

def stages(path,site,series):
    data=json.loads(path.read_bytes())
    if data['numberReturned']!=len(data['features']) or any(x['rel']=='next' for x in data['links']):
        raise ValueError('Incomplete stage response')
    rows={}
    for f in data['features']:
        x=f['properties']
        if (x['monitoring_location_id'],x['time_series_id'],x['parameter_code'],x['statistic_id'],x['unit_of_measure']) != (
            'USGS-'+site,series,'62615','00011','ft'
        ):
            raise ValueError('Unexpected stage product')
        if x['approval_status']!='Approved' or x['qualifier'] is not None or x['value'] is None:
            continue
        timestamp,value=datetime.fromisoformat(x['time']),float(x['value'])
        if timestamp.utcoffset()!=timedelta() or timestamp in rows or not isfinite(value):
            raise ValueError('Invalid or duplicate stage')
        rows[timestamp]=value
    return rows

def main(tmdl,raw,out):
    sections=extract_sections(tmdl.read_text())
    levels={site:stages(raw/(site+'-62615.json'),site,series) for site,series in SERIES.items()}
    window=[START+i*HOUR for i in range(25)]
    joined=[(stamp.isoformat(),*(levels[site].get(stamp) for site in SERIES)) for stamp in window]
    out.mkdir(parents=True,exist_ok=True)
    with (out/'sections.csv').open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(sections[0]))
        w.writeheader()
        w.writerows(sections)
    with (out/'stage.csv').open('w',newline='') as f:
        w=csv.writer(f)
        w.writerow(['utc',*(site+'_ft_NAVD88' for site in SERIES)])
        w.writerows(joined)
    report={'scope':'section positions and observed water surface elevation only',
            'sectionCount':len(sections),'surveyedCount':sum(r['type']=='surveyed' for r in sections),
            'subreachSections':[r['id'] for r in sections if 524.035<=r['riverMile']<=528.572],
            'stageRangeFtNavd88':{site:[min(v),max(v)] if (v:=[levels[site][t] for t in window if t in levels[site]]) else None
                                  for site in SERIES},
            'completeStageHours':sum(None not in row for row in joined),
            'fieldHindcastReady':False,
            'missing':['surveyed station-elevation arrays or versioned HEC-RAS geometry',
                       '2020 sensor measurement depth','independent transport timing'],
            'sourceSha256':{p.name:sha256(p.read_bytes()).hexdigest() for p in [tmdl,*(raw/(s+'-62615.json') for s in SERIES)]}}
    content=json.dumps(report,indent=2)+'\n'
    (out/'hydraulics.json').write_text(content)
    print(content,end='')

if __name__=='__main__':
    main(*map(Path,sys.argv[1:]))
