"""Fetch fixed NEON site-month package indexes."""
from concurrent.futures import ThreadPoolExecutor
import json
from os import environ
from pathlib import Path
import sys
from urllib.request import Request, urlopen
from itertools import product

BASE = 'https://data.neonscience.org/api/v0'
SITES = ('CRAM','LIRO')
CORE = ('DP1.20264.001','DP1.20288.001')
MONTHS = tuple(f'2024-{m:02}' for m in range(5,11))
BIO = 'DP1.20166.001'

def catalog(task):
    product,site,month = task
    key = f'{product}_{site}_{month}'
    token = environ.get('NEON_API_TOKEN')
    request = Request(f'{BASE}/data/{product}/{site}/{month}?release=RELEASE-2026')
    if token:
        request.add_unredirected_header('X-API-Token',token)
    try:
        with urlopen(request,timeout=22) as response:
            data = response.read()
        doc = json.loads(data)['data']
        (out/(key+'.json')).write_bytes(data)
        print(key,len(doc['files']),flush=True)
    except (OSError,ValueError,KeyError) as error:
        print(key,repr(error),flush=True)

if __name__ == '__main__':
    out = Path(sys.argv[1])
    out.mkdir(parents=True,exist_ok=True)
    tasks = [(p,s,m) for p in CORE for s in SITES for m in MONTHS]
    tasks += [(BIO,s,'2024-07') for s in SITES]
    if len(sys.argv)>2 and sys.argv[2]=='air':
        tasks = list(product(('DP1.20271.001',),SITES,MONTHS))
    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(catalog,tasks))
