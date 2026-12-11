"""Collect fixed historical USGS observation windows."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import sys
from urllib.parse import urlencode
from urllib.request import urlopen

BASE = 'https://api.waterdata.usgs.gov/ogcapi/v1/collections/continuous/items'

def download(task):
    site, code, start, end = task
    params = dict(f='json', monitoring_location_id='USGS-'+site, parameter_code=code,
                  datetime=f'{start}T00:00:00Z/{end}T00:00:00Z', limit=10000)
    target = raw/f'{site}_{code}_{start}_{end}_.json'
    try:
        with urlopen(BASE+'?'+urlencode(params),timeout=25) as response:
            data = response.read()
        doc = json.loads(data)
        if doc['numberReturned'] != len(doc['features']) or any(link['rel']=='next' for link in doc['links']):
            raise ValueError('Incomplete page')
        target.write_bytes(data)
        print(target.name,doc['numberReturned'],flush=True)
    except (ValueError, OSError) as error:
        print(target.name,repr(error),flush=True)

if __name__ == '__main__':
    windows,raw = map(Path,sys.argv[1:])
    raw.mkdir(parents=True,exist_ok=True)
    jobs = [(site,code,f'{year}-{a}',f'{year}-{b}')
            for _,site,year in json.loads(windows.read_bytes())
            for a,b in [('04-01','05-23'),('05-23','07-14'),('07-14','09-04'),('09-04','10-26'),('10-26','11-15')]
            for code in ['00010','00300']]
    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(download,jobs))
