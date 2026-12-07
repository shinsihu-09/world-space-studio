"""Bounded OSCAR historical forcing intake. Analysis fields, not direct in-situ observations.
Source NOAA CoastWatch/ESR jplOscar v2009.0, metadata 2011-12-06 to 2014-10-06.
No actual-current simulation unless data coverage passes; no extrapolation.
"""
import csv,datetime as dt,hashlib,io,json,math,pathlib,urllib.request,urllib.parse
out=pathlib.Path('e-f06-oscar-intake');out.mkdir(exist_ok=True)
root='https://coastwatch.pfeg.noaa.gov/erddap/griddap/jplOscar'
query='u[(2013-07-01T00:00:00Z):1:(2013-08-01T00:00:00Z)][(15)][(0.6666667):1:(-0.6666667)][(209.3333333):1:(210.6666667)],v[(2013-07-01T00:00:00Z):1:(2013-08-01T00:00:00Z)][(15)][(0.6666667):1:(-0.6666667)][(209.3333333):1:(210.6666667)]'
url=root+'.csv?'+urllib.parse.quote(query,safe='(),:[]')
def fetch(url,name):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio-research/1.0'}),timeout=45) as r:
        raw=r.read(1000001);assert 0<len(raw)<=1000000
    (out/name).write_bytes(raw)
    return raw,{'url':url,'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()}
metadata,meta=fetch(root+'.das','metadata.das')
raw,src=fetch(url,'currents.csv')
rows=list(csv.reader(io.StringIO(raw.decode())))
assert rows[0]==['time','depth','latitude','longitude','u','v'],rows[0]
assert rows[1][4] in ('meter/sec','m/s','m s-1') and rows[1][5]==rows[1][4],rows[1]
seen=set();dates=set();speeds=[]
for time,depth,lat,lon,u,v in rows[2:]:
    t=dt.datetime.fromisoformat(time.replace('Z','+00:00'));d,la,lo,x,y=map(float,(depth,lat,lon,u,v))
    assert d==15 and abs(la)<=.67 and 209.33<=lo<=210.67 and all(map(math.isfinite,(x,y)))
    assert dt.date(2013,6,25)<=t.date()<=dt.date(2013,8,7)
    key=(time,la,lo);assert key not in seen;seen.add(key);dates.add(t);speeds.append(math.hypot(x,y))
assert dates and len(seen)==len(dates)*15,(len(seen),len(dates))
report={'source':src,'metadata':meta,'rows':len(seen),'dates':[str(t) for t in sorted(dates)],'speedMps':{'min':min(speeds),'max':max(speeds)},'scope':'historical OSCAR analysis subset, no simulation or observed skill claim'}
(out/'report.json').write_text(json.dumps(report,indent=2));print(json.dumps(report))
