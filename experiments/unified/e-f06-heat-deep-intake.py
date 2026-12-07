"""GODAS monthly 2023 net heat flux and deeper T/S; original bytes and metadata preserved."""
import urllib.request, urllib.parse, urllib.error, pathlib, json, hashlib, math
import numpy as np
import netCDF4 as nc
out=pathlib.Path('e-f06-mixing-evidence');out.mkdir(exist_ok=True)
base=json.loads(pathlib.Path('experiments/unified/e-f06-godas-aligned-input.json').read_text())
lat=base['records']['pottmp']['lat'];lons=base['records']['pottmp']['lon']
root='https://psl.noaa.gov/thredds/ncss/grid/Datasets/godas/'
meta={};result={}
def save(n,v): (out/n).write_text(json.dumps(v,indent=2,allow_nan=False))
for var,unit,depths in [('thflx','W/m2',None),('pottmp','K',[25,35,45,55]),('salt','kg/kg',[25,35,45,55])]:
    query=dict(var=var,north=0.5,south=-0.5,west=148,east=155,time_start='2023-01-01T00:00:00Z',time_end='2023-08-31T23:59:59Z',accept='netcdf4')
    url=root+var+'.2023.nc?'+urllib.parse.urlencode(query)
    try:
        with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio-research/1.0'}),timeout=60) as f:
            raw=f.read(2000001);assert 0<len(raw)<=2000000
            meta[var]={'url':url,'finalUrl':f.geturl(),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()}
    except urllib.error.HTTPError as e:
        (out/(var+'-http-error.txt')).write_bytes(e.read(16384));meta[var]={'url':url,'httpStatus':e.code};save('sources.json',meta);raise
    (out/(var+'.nc')).write_bytes(raw);save('sources.json',meta)
    with nc.Dataset('subset',memory=raw) as ds:
        v=ds.variables[var];assert v.units==unit,(var,v.units)
        dims=v.dimensions;assert len(dims)==(3 if depths is None else 4) and dims[0]=='time',(var,dims)
        t=ds.variables[dims[0]];la=ds.variables[dims[-2]];lo=ds.variables[dims[-1]]
        iy=int(np.argmin(abs(la[:]-lat)));assert abs(float(la[iy])-lat)<1e-6,(var,la[:],lat)
        xs=[int(np.argmin(abs(lo[:]-x))) for x in lons];assert all(abs(float(lo[i])-x)<1e-6 for i,x in zip(xs,lons))
        if depths is not None:
            z=ds.variables[dims[1]];iz=[int(np.argmin(abs(z[:]-d))) for d in depths]
            assert all(abs(float(z[i])-d)<1e-6 for i,d in zip(iz,depths)),(var,z[:])
        dates=nc.num2date(t[:],t.units,calendar=getattr(t,'calendar','standard'))
        values={}
        for k,day in enumerate(dates):
            assert day.year==2023
            if day.month not in (1,2,7,8):continue
            assert str(day.month) not in values
            ar=v[k,iy,xs] if depths is None else np.ma.stack([v[k,i,iy,xs] for i in iz])
            assert not np.ma.getmaskarray(ar).any(),(var,day)
            ar=np.asarray(ar,dtype=float);assert np.isfinite(ar).all()
            assert np.all((ar>=-1400)&(ar<=1400)) if var=='thflx' else np.all((ar>=260)&(ar<=310)) if var=='pottmp' else np.all((ar>=0)&(ar<.075)),var
            values[str(day.month)]=ar.tolist()
        assert set(values)=={'1','2','7','8'},(var,values.keys())
        result[var]={'unit':unit,'lat':float(la[iy]),'lon':[float(lo[i]) for i in xs],'depthsM':depths,'months':values,'attributes':{k:str(v.getncattr(k)) for k in v.ncattrs()},'globalHeatNote':str(getattr(ds,'sfcHeatFlux',''))}
        save('parsed-partial.json',result)
save('input.json',{'schema':'godas-heat-deep-v1','source':'NOAA PSL GODAS monthly, total heat flux includes relaxation; not independent observed forcing','year':2023,'records':result,'sources':meta})
print('GODAS_HEAT_DEEP_PASS',json.dumps(result),flush=True)
