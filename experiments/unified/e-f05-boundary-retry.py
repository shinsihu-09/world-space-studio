"""Retrieve a pinned reference drainage boundary; do not infer basin discharge skill."""
import datetime, hashlib, json, math, pathlib, urllib.request
out=pathlib.Path('e-f05-basin-retry');out.mkdir(exist_ok=True)
url='https://api.water.usgs.gov/nldi/linked-data/nwissite/USGS-02085000/basin?f=json&simplified=false&splitCatchment=false'
with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio-research/1.0'}),timeout=120) as r:
    raw=r.read(16*1024*1024+1)
    assert 0<len(raw)<=16*1024*1024
    meta={'url':url,'finalUrl':r.geturl(),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),'retrievedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'lastModified':r.headers.get('Last-Modified')}
(out/'basin.geojson').write_bytes(raw);(out/'metadata.json').write_text(json.dumps(meta,indent=2))
d=json.loads(raw);assert d['type']=='FeatureCollection' and len(d['features'])==1
g=d['features'][0]['geometry'];assert g['type'] in ['Polygon','MultiPolygon']
polygons=[g['coordinates']] if g['type']=='Polygon' else g['coordinates']
def ring_area(ring):
    assert len(ring)>=4 and ring[0]==ring[-1] and all(-180<=p[0]<=180 and -90<=p[1]<=90 for p in ring)
    return abs(math.fsum(math.radians(b[0]-a[0])*(math.sin(math.radians(a[1]))+math.sin(math.radians(b[1]))) for a,b in zip(ring,ring[1:])))*6371000**2/2
area=math.fsum(ring_area(p[0])-math.fsum(ring_area(r) for r in p[1:]) for p in polygons)
assert area>0 and math.isfinite(area)
coords=[p for poly in polygons for ring in poly for p in ring]
reported=66*1609.344**2
report={'site':'02085000','geometryType':g['type'],'vertices':len(coords),'bounds':[min(p[0] for p in coords),min(p[1] for p in coords),max(p[0] for p in coords),max(p[1] for p in coords)],'areaM2SphericalApproximation':area,'reportedDrainageAreaM2':reported,'relativeDifference':(area-reported)/reported,'modelPriorAreaM2':688459872037.1212,'priorToDelineatedRatio':688459872037.1212/area,'source':meta,'scope':'USGS NLDI non-split derived upstream polygon (catchment outlet approximation), spherical area approximation; official gauge area is a reference; actual polygon obtained does not establish basin meteorology, initial groundwater or observed discharge skill; no model state changes'}
(out/'comparison.json').write_text(json.dumps(report,indent=2));print('E_F05_BASIN_BOUNDARY_ACQUIRED',json.dumps(report))
