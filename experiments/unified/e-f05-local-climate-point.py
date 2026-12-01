"""Distinct official Daymet single-pixel service. Sparse point estimates, never a basin-average replacement."""
import csv,datetime as dt,hashlib,io,json,pathlib,urllib.parse,urllib.request,math
from shapely.geometry import shape,box
out=pathlib.Path('e-f05-local-climate-point');out.mkdir(exist_ok=True)
p=shape(json.loads(pathlib.Path('pinned-basin/basin.geojson').read_text())['features'][0]['geometry'])
w,s,e,n=p.bounds;meta={};points=[]
for i in range(3):
    part=p.intersection(box(w,s+(n-s)*i/3,e,s+(n-s)*(i+1)/3))
    assert part.area>0
    point=part.representative_point();assert p.contains(point)
    args={'lat':round(point.y,6),'lon':round(point.x,6),'vars':'prcp','start':'2020-07-01','end':'2020-07-07'}
    url='https://daymet.ornl.gov/single-pixel/api/data?'+urllib.parse.urlencode(args)
    name=f'point-{i}.csv'
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio-research/1.0'}),timeout=90) as r:
        raw=r.read(1024*1024+1);assert 0<len(raw)<=1024*1024
        meta[name]={'url':url,'finalUrl':r.geturl(),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),'retrievedUtc':dt.datetime.now(dt.timezone.utc).isoformat()}
    (out/name).write_bytes(raw);(out/'metadata.json').write_text(json.dumps(meta,indent=2))
    lines=raw.decode().splitlines()
    idx=next(j for j,line in enumerate(lines) if line.lower().strip().startswith('year,yday,'))
    reader=csv.DictReader(io.StringIO('\n'.join(lines[idx:])))
    k=next(k for k in reader.fieldnames if k.strip().lower().startswith('prcp'))
    assert 'mm' in k,k
    rows=[]
    for r in reader:
        d=dt.date(int(r['year']),1,1)+dt.timedelta(days=int(r['yday'])-1);v=float(r[k]);assert math.isfinite(v) and v>=0
        rows.append({'dateAsProvided':str(d),'precipMm':v})
    assert [r['dateAsProvided'] for r in rows]==[f'2020-07-{d:02}' for d in range(1,8)]
    points.append({'requestedLat':args['lat'],'requestedLon':args['lon'],'header':lines[:idx+1],'rows':rows})
report={'schema':'e-f05-daymet-sparse-reference-v1','points':points,'source':meta,'scope':'Official single-pixel service, three predetermined interior points by latitude bands, gridded station-interpolated values; not areal average, not a substitute for blocked NCSS gridded subset, no observed discharge validation.'}
(out/'report.json').write_text(json.dumps(report,indent=2));print('E_F05_DAYMET_POINTS_PASS',json.dumps({'points':len(points),'days':7,'values':points}))
