"""Download the frozen F08-051 USGS query set."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

BASE = 'https://api.waterdata.usgs.gov/ogcapi/v1/collections/continuous/items'
WINDOWS = {
    '072632995': ['2025-05-01','2025-05-26','2025-06-20','2025-07-15','2025-08-09','2025-09-03','2025-10-01'],
    '360246114443010': ['2016-05-01','2016-07-15','2016-09-28'],
    '07053600': ['2024-05-01','2024-07-15','2024-10-01'],
}
def download(item):
    site, code, start, end, extra = item
    query = dict(f='json', monitoring_location_id='USGS-'+site, parameter_code=code,
                 datetime=f'{start}T00:00:00Z/{end}T00:00:00Z', limit=10000)
    query.update(extra)
    suffix = extra.get('time_series_id', '')[:6]
    path = raw / f'{site}_{code}_{start}_{end}_{suffix}.json'
    try:
        with urlopen(BASE+'?'+urlencode(query), timeout=28) as response:
            data = response.read()
        path.write_bytes(data)
        print(path.name, len(data), flush=True)
    except Exception as e:
        print(path.name, repr(e), flush=True)

if __name__ == '__main__':
    import json
    import sys
    raw = Path(sys.argv[1])
    maumelle = json.loads((raw/'072632995-metadata.json').read_bytes())
    jobs = []
    for site, dates in WINDOWS.items():
        for start,end in zip(dates,dates[1:]):
            for code in ('00010','00300'):
                if site == '072632995':
                    for f in maumelle['features']:
                        p = f['properties']
                        if p['parameter_code']==code and p['web_description'].split()[1] in ('1','10'):
                            jobs.append((site,code,start,end,{'time_series_id':p['id']}))
                else:
                    jobs.append((site,code,start,end,{}))
    with ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(download,jobs))
