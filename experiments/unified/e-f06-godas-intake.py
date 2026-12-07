"""NOAA PSL GODAS 2023 monthly analysis, bounded NCSS subset. Not direct in situ data."""
import urllib.request,urllib.parse,urllib.error,pathlib,json,hashlib,math
import netCDF4 as nc
import numpy as np
out=pathlib.Path('e-f06-godas-evidence');out.mkdir(exist_ok=True)
root='https://psl.noaa.gov/thredds/ncss/grid/Datasets/godas/'
meta={};records={}
def save(name,v): (out/name).write_text(json.dumps(v,indent=2,allow_nan=False))
for var,unit in [('ucur','m/s'),('vcur','m/s'),('pottmp','K'),('salt','kg/kg')]:
    url=root+var+'.2023.nc?'+urllib.parse.urlencode(dict(var=var,north=0.5,south=-0.5,west=148,east=155,vertCoord=5,time_start='2023-01-01T00:00:00Z',time_end='2023-08-31T23:59:59Z',accept='netcdf4'))
    try:
        with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio-research/1.0'}),timeout=55) as f:
            raw=f.read(2000001);assert 0<len(raw)<=2000000
            meta[var]={'url':url,'finalUrl':f.geturl(),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),'type':f.headers.get('Content-Type')}
    except urllib.error.HTTPError as e:
        raw=e.read(16384);(out/(var+'-http-error.txt')).write_bytes(raw)
        meta[var]={'url':url,'httpStatus':e.code,'errorBodySHA256':hashlib.sha256(raw).hexdigest()};save('sources.json',meta);raise
    (out/(var+'.nc')).write_bytes(raw);save('sources.json',meta)
    with nc.Dataset('subset',memory=raw) as ds:
        v=ds.variables[var];assert v.units==unit,(var,v.units)
        dims=v.dimensions;assert len(dims)==4 and dims[0]=='time',(var,dims)
        t,z,la,lo=[ds.variables[k] for k in dims]
        assert len(z)==1 and abs(float(z[0])-5)<1e-6,(var,z[:])
        dates=nc.num2date(t[:],t.units,calendar=getattr(t,'calendar','standard'))
        iy=int(np.argmin(abs(la[:])));assert abs(float(la[iy]))<=.2
        ix=sorted(range(len(lo)),key=lambda i:float(lo[i]))
        # Choose five consecutive grid points nearest 152E, without selecting by measured values.
        middle=min(ix,key=lambda i:abs(float(lo[i])-152))
        j=ix.index(middle);assert 2<=j<len(ix)-2
        xs=ix[j-2:j+3];lons=[float(lo[i]) for i in xs]
        assert all(abs(lons[k+1]-lons[k]-1)<1e-6 for k in range(4)),lons
        vals={}
        for k,day in enumerate(dates):
            assert day.year==2023
            if day.month not in (1,2,7,8):continue
            assert str(day.month) not in vals
            a=v[k,0,iy,xs];assert not np.ma.getmaskarray(a).any()
            a=np.asarray(a,dtype=float);assert np.isfinite(a).all()
            vals[str(day.month)]=a.tolist()
        assert set(vals)=={'1','2','7','8'},(var,vals.keys())
        records[var]={'unit':unit,'lat':float(la[iy]),'lon':lons,'depth':float(z[0]),'months':vals,'dims':list(dims)}
ref=records['ucur']
assert all(x['lat']==ref['lat'] and x['lon']==ref['lon'] and x['depth']==ref['depth'] for x in records.values()),'staggered or incompatible grids'
for month in ('1','2','7','8'):
    assert all(abs(x)<=2 for k in ('ucur','vcur') for x in records[k]['months'][month])
    assert all(260<=x<=310 for x in records['pottmp']['months'][month])
    assert all(0<=x<.075 for x in records['salt']['months'][month])
save('input.json',{'schema':'godas-monthly-input-v1','year':2023,'source':'NOAA PSL GODAS, https://psl.noaa.gov/data/gridded/data.godas.html','records':records,'sources':meta})
print('GODAS_INPUT_PASS',json.dumps(records),flush=True)
