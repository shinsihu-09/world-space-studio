"""Strict replay of the pinned NOAA PSL GODAS subset, remapping velocity to tracer centers.
Source: NOAA PSL GODAS (https://psl.noaa.gov/data/gridded/data.godas.html).
Native velocity and tracer coordinates differ by half a cell; bilinear interpolation
is explicit, not a claim of a conservative face-flux remap. No extrapolation.
"""
import datetime as dt,hashlib,io,json,pathlib,sys,zipfile
import h5py
import numpy as np
PIN='afa4af14533ae1744817dca64ed5e55594f4b659572f1e45be9241a82fdd623e'
def digest(b):return hashlib.sha256(b).hexdigest()
def interp(x,y,z,tx,ty):
    assert np.all(np.diff(x)>0) and np.all(np.diff(y)>0)
    assert x[0]<=tx<=x[-1] and y[0]<=ty<=y[-1], 'EXTRAPOLATION'
    j=min(np.searchsorted(x,tx,side='right')-1,len(x)-2)
    i=min(np.searchsorted(y,ty,side='right')-1,len(y)-2)
    a=(tx-x[j])/(x[j+1]-x[j]);b=(ty-y[i])/(y[i+1]-y[i])
    weights=np.array([(1-a)*(1-b),a*(1-b),(1-a)*b,a*b]);points=np.array([z[i,j],z[i,j+1],z[i+1,j],z[i+1,j+1]])
    assert np.isfinite(points).all() and np.all(weights>=0) and abs(weights.sum()-1)<1e-12
    return float(weights@points),{'lon':[float(x[j]),float(x[j+1])],'lat':[float(y[i]),float(y[i+1])],'weights':weights.tolist(),'raw':points.tolist()}
def main(src,dest):
    raw=src.read_bytes();assert digest(raw)==PIN
    grids={};metadata={};values={};months=(1,2,7,8)
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        assert z.testzip() is None
        meta=json.loads(z.read('sources.json'))
        for k,unit,low,high in [('ucur','m/s',-2,2),('vcur','m/s',-2,2),('pottmp','K',260,310),('salt','kg/kg',0,.075)]:
            content=z.read(k+'.nc');assert digest(content)==meta[k]['sha256'] and len(content)==meta[k]['bytes']
            with h5py.File(io.BytesIO(content),'r') as f:
                a=f[k];assert a.attrs['units'][0]==unit and a.attrs['statistic'][0]=='Monthly Mean'
                assert list(f['level'][:])==[5] and f['level'].attrs['units'][0]=='m'
                assert f['time'].attrs['units'][0].startswith('days since 1800-01-01')
                assert f['time'].attrs['calendar'][0]=='gregorian'
                dates=[dt.date(1800,1,1)+dt.timedelta(days=float(t)) for t in f['time'][:]]
                assert all(t.year==2023 and t.day==1 for t in dates) and len(set(dates))==len(dates)
                x=np.asarray(f['lon'][:],float);y=np.asarray(f['lat'][:],float)
                assert a.shape==(len(dates),1,len(y),len(x)) and np.all(np.diff(x)>0) and np.all(np.diff(y)>0)
                assert np.allclose(np.diff(x),1,atol=1e-6) and np.allclose(np.diff(y),1/3,atol=2e-6)
                grids[k]=(x,y);metadata[k]={'unit':unit,'sourceLon':x.tolist(),'sourceLat':y.tolist(),'depth':5,'dates':[str(t) for t in dates]}
                values[k]={}
                for m in months:
                    idx=dates.index(dt.date(2023,m,1));b=np.asarray(a[idx,0,:,:],float)
                    assert np.isfinite(b).all() and np.all(b>=low) and np.all(b<=high) and np.all(b!=float(a.attrs['missing_value'][0]))
                    values[k][str(m)]=b
    x,y=grids['pottmp'];assert all(np.array_equal(a,b) for a,b in zip(grids['pottmp'],grids['salt']))
    assert all(np.array_equal(a,b) for a,b in zip(grids['ucur'],grids['vcur']))
    # Geometric choice, not based on flow or model performance: nearest to 152E, lower on tie.
    i=int(np.argmin(abs(y)));j=int(np.argmin(abs(x-152)));assert 2<=j<len(x)-2
    xx=x[j-2:j+3];yy=float(y[i]);assert abs(yy)<=.2
    # Test exact recovery of a bilinear function and forbidden extrapolation.
    X,Y=np.meshgrid(np.array([0.,1.]),np.array([0.,2.]));Z=1+2*X+3*Y+4*X*Y
    assert abs(interp(X[0],Y[:,0],Z,.25,.5)[0]-(1+2*.25+3*.5+4*.25*.5))<1e-12
    try:interp(X[0],Y[:,0],Z,-.1,.5)
    except AssertionError as e:assert str(e)=='EXTRAPOLATION'
    else:raise AssertionError('extrapolation accepted')
    records={};audit={}
    for k in grids:
        records[k]={'unit':metadata[k]['unit'],'lat':yy,'lon':xx.tolist(),'depth':5,'months':{}}
        audit[k]={}
        for m,b in values[k].items():
            if k in ('pottmp','salt'):
                records[k]['months'][m]=b[i,j-2:j+3].tolist()
            else:
                res=[interp(*grids[k],b,tx,yy) for tx in xx]
                records[k]['months'][m]=[t[0] for t in res];audit[k][m]=[t[1] for t in res]
    dest.mkdir(exist_ok=True,parents=True)
    result={'schema':'godas-monthly-input-v1','year':2023,'source':'NOAA PSL GODAS; monthly reanalysis, not direct in situ observation','records':records,'sources':meta,'alignment':{'archiveSHA256':PIN,'method':'bilinear current interpolation onto native tracer coordinates, no extrapolation; tracer unchanged','nativeGrid':metadata,'weights':audit,'tests':{'archiveHashCRC':True,'sourceHashUnitsDates':True,'bilinearExact':True,'extrapolationRejected':True}}}
    (dest/'input.json').write_text(json.dumps(result,indent=2,allow_nan=False))
    print(json.dumps({'targetLat':yy,'targetLon':xx.tolist(),'centerU':{m:records['ucur']['months'][m][2] for m in ('1','7')},'centerV':{m:records['vcur']['months'][m][2] for m in ('1','7')}}))
if __name__=='__main__':main(pathlib.Path(sys.argv[1]),pathlib.Path(sys.argv[2]))
