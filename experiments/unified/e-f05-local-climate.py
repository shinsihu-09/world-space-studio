"""Acquire gridded precipitation and derive approximate basin mean; no discharge fitting."""
import datetime as dt,hashlib,json,pathlib,urllib.request,urllib.parse
import numpy as np
import xarray as xr
from shapely import contains_xy
from shapely.geometry import shape
out=pathlib.Path('e-f05-local-climate');out.mkdir(exist_ok=True)
p=shape(json.loads(pathlib.Path('pinned-basin/basin.geojson').read_text())['features'][0]['geometry'])
w,s,e,n=p.bounds
args={'var':'prcp','north':n+.02,'south':s-.02,'west':w-.02,'east':e+.02,'disableProjSubset':'on','horizStride':1,'time_start':'2020-07-01T12:00:00Z','time_end':'2020-07-07T12:00:00Z','timeStride':1,'accept':'netcdf'}
url='https://thredds.daac.ornl.gov/thredds/ncss/ornldaac/1840/daymet_v4_daily_na_prcp_2020.nc?'+urllib.parse.urlencode(args)+'&var=lat&var=lon'
with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio-research/1.0'}),timeout=120) as r:
    raw=r.read(16*1024*1024+1);assert 0<len(raw)<=16*1024*1024
    meta={'url':url,'finalUrl':r.geturl(),'retrievedUtc':dt.datetime.now(dt.timezone.utc).isoformat(),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()}
(out/'daymet-prcp.nc').write_bytes(raw);(out/'metadata.json').write_text(json.dumps(meta,indent=2))
with xr.open_dataset(out/'daymet-prcp.nc') as ds:
    a=ds['prcp'];assert a.attrs['units'] in ('mm','mm/day','mm d-1'),a.attrs
    assert a.ndim==3 and 'time' in a.dims
    dates=[str(v)[:10] for v in ds.time.values]
    assert dates==[f'2020-07-{i:02}' for i in range(1,8)],dates
    lat=ds['lat'].values;lon=ds['lon'].values
    assert lat.shape==lon.shape and lat.ndim==2 and a.shape[1:]==lat.shape
    mask=contains_xy(p,lon,lat);assert int(mask.sum())>=100
    rows=[]
    for i,d in enumerate(dates):
        v=a.isel(time=i).values[mask];assert np.isfinite(v).all() and np.all(v>=0)
        rows.append({'dateAsProvided':d,'meanMm':float(v.mean()),'minMm':float(v.min()),'maxMm':float(v.max()),'n':int(len(v))})
    report={'schema':'e-f05-daymet-basin-screen-v1','source':meta,'units':a.attrs['units'],'pixelCentersInPolygon':int(mask.sum()),'nominalPixelSupportM2':int(mask.sum())*1000000,'daily':rows,'attributes':{k:str(v) for k,v in ds.attrs.items()},'scope':'Daymet V4 station-interpolated precipitation, equal-area 1km pixel center selection within NLDI approximate polygon, not exact fractional clipping or measured basin total; date labels not assumed UTC/gauge-local alignment; no observed discharge simulation.'}
(out/'report.json').write_text(json.dumps(report,indent=2));print('E_F05_DAYMET_PASS',json.dumps(report))
