"""F01 research acquisition, never changes operational forcing."""
import datetime as dt, hashlib, json, pathlib, urllib.request
import netCDF4 as nc
import numpy as np
out=pathlib.Path('f01-source-evidence');out.mkdir(exist_ok=True)
old=json.loads(pathlib.Path('f01-pinned-five.json').read_text())
dates=[dt.date(2020,7,1)+dt.timedelta(days=i) for i in range(7)]
base='https://psl.noaa.gov/thredds/ncss/grid/Datasets/ncep.reanalysis2/Dailies/gaussian_grid/'
from urllib.parse import urlencode
specs={'prate':('precipitationRateKgM2S','Kg/m^2/s',0,0.006553),'lhtfl':('upwardLatentHeatFluxWm2','W/m^2',-2420,2420)}
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
report={'status':'candidate-only','source':'NOAA NCEP-DOE R2 daily reanalysis','periodStart':str(dates[0]),'periodEndExclusive':'2020-07-08','variables':{}}
values={}
for var,(key,units,lo,hi) in specs.items():
    url=base+var+'.sfc.gauss.2020.nc?'+urlencode({'var':var,'north':90,'south':-90,'west':0,'east':358.125,'horizStride':1,'time_start':'2020-07-01T00:00:00Z','time_end':'2020-07-07T00:00:00Z','timeStride':1,'accept':'netcdf'})
    p=out/(var+'.nc')
    req=urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio-F01-research/1.0'})
    with urllib.request.urlopen(req,timeout=90) as r:
        raw=r.read(20_000_001)
    if len(raw)>20_000_000:raise ValueError('response exceeds bounded size')
    p.write_bytes(raw)
    with nc.Dataset(p) as ds:
        v=ds.variables[var]
        assert v.units==units,(var,v.units)
        t=ds.variables['time']
        actual=[x.strftime('%Y-%m-%d %H:%M:%S') for x in nc.num2date(t[:],t.units,getattr(t,'calendar','standard'))]
        assert actual==[str(x)+' 00:00:00' for x in dates],actual
        lat=np.asarray(ds.variables['lat'][:],dtype=float);lon=np.asarray(ds.variables['lon'][:],dtype=float)
        assert lat.shape==(94,) and lon.shape==(192,)
        assert np.allclose(lat,old['grid']['latitudes'],rtol=0,atol=1e-5)
        assert np.array_equal(lon,old['grid']['longitudes'])
        data=np.ma.asarray(v[:]);assert data.shape==(7,94,192),data.shape
        mask=np.ma.getmaskarray(data).ravel()
        flat=np.asarray(data.filled(np.nan),dtype=float).ravel()
        assert np.all(np.isfinite(flat[~mask]))
        assert np.all((flat[~mask]>=lo)&(flat[~mask]<=hi))
        prior=old['fields'][key]['values']
        reference=np.array([np.nan if x is None else x for x in prior])
        prefix=flat[:5*94*192]
        assert np.array_equal(mask[:len(reference)],np.isnan(reference))
        diff=np.abs(prefix[~np.isnan(reference)]-reference[~np.isnan(reference)])
        # Accept only exact float32 equivalence, not an arbitrary numeric tolerance.
        assert np.array_equal(prefix[~np.isnan(reference)].astype(np.float32),reference[~np.isnan(reference)].astype(np.float32)),(var,float(diff.max()))
        values[key]=[None if m else (0.0 if x==0 else float(x)) for x,m in zip(flat,mask)]
        report['variables'][var]={'url':url,'sha256':sha(p),'bytes':p.stat().st_size,'units':units,'shape':list(data.shape),'missing':int(mask.sum()),'min':float(np.min(flat[~mask])),'max':float(np.max(flat[~mask])),'firstFiveFloat32Equal':True,'maxPrefixDifference':float(diff.max())}
candidate={'schema':'f01-noaa-seven-day-research-v1','grid':old['grid'],'intervals':[{'start':str(x)+'T00:00:00Z','end':str(x+dt.timedelta(days=1))+'T00:00:00Z','durationHours':24} for x in dates],'fields':values}
p=out/'seven-day-candidate.json';p.write_text(json.dumps(candidate,separators=(',',':'),allow_nan=False))
report['candidateSha256']=sha(p);report['candidateBytes']=p.stat().st_size
(out/'manifest.json').write_text(json.dumps(report,indent=2));print('F01_NOAA_SEVEN_DAY_PASS',json.dumps(report))
