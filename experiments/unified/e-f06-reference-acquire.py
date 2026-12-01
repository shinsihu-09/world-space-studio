"""E-F06 reference-only bounded data acquisition; raw sources retained."""
import csv,datetime as dt,hashlib,io,json,math,pathlib,urllib.parse,urllib.request
out=pathlib.Path('e-f06-reference-input');out.mkdir(exist_ok=True)
meta={}
def acquire(name,url):
    req=urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio-research/1.0'})
    with urllib.request.urlopen(req,timeout=90) as r:
        raw=r.read(4*1024*1024+1)
        assert 0<len(raw)<=4*1024*1024
        meta[name]={'url':url,'finalUrl':r.geturl(),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),'retrievedUtc':dt.datetime.now(dt.timezone.utc).isoformat(),'lastModified':r.headers.get('Last-Modified')}
    (out/name).write_bytes(raw)
    (out/'source-metadata.json').write_text(json.dumps(meta,indent=2))
    return raw.decode()
start=dt.date(2020,7,1);dates=[str(start+dt.timedelta(days=i)) for i in range(31)]
sites=[{'id':'NZ/6/23/55','lat':35.36570430138219,'lon':-75.1243179983612,'areaM2':19405653340.937057,'oisstLat':35.375,'oisstLon':-75.125},
       {'id':'NZ/6/23/54','lat':34.19845403350222,'lon':-75.1243179983612,'areaM2':20247038962.50463,'oisstLat':34.125,'oisstLon':-75.125}]
for n,c in enumerate(sites):
    dims=f'[(2020-07-01T12:00:00Z):1:(2020-07-31T12:00:00Z)][(0)][({c["oisstLat"]})][({c["oisstLon"]})]'
    query=','.join(x+dims for x in ['sst','err','ice'])
    url='https://upwell.pfeg.noaa.gov/erddap/griddap/ncdcOisst21Agg_LonPM180.csv?'+urllib.parse.quote(query,safe=':,.-')
    raw=acquire(f'oisst-{n}.csv',url);rows=list(csv.reader(io.StringIO(raw)))
    assert len(rows)==33 and rows[0]==['time','zlev','latitude','longitude','sst','err','ice'],rows[:2]
    data=[]
    for row in rows[2:]:
        t,z,lat,lon,T,err,ice=row
        assert float(z)==0 and float(lat)==c['oisstLat'] and float(lon)==c['oisstLon']
        T=float(T);err=float(err);ice=float(ice)
        assert -3<=T<=45 and math.isfinite(err) and err>=0
        data.append({'date':t[:10],'sstC':T,'estimatedErrorC':err,'iceFraction':ice if math.isfinite(ice) and 0<=ice<=1 else None})
    assert [r['date'] for r in data]==dates
    c['oisst']=data
def flux(site,variable,index):
    # NCSS point subset. Keep returned grid coordinates; never imply exact point/area observations.
    args={'var':variable,'latitude':site['lat'],'longitude':site['lon']%360,'time_start':'2020-07-01T00:00:00Z','time_end':'2020-07-31T23:59:59Z','accept':'csv'}
    url=f'https://psl.noaa.gov/thredds/ncss/grid/Datasets/ncep.reanalysis2/Dailies/gaussian_grid/{variable}.sfc.gauss.2020.nc?'+urllib.parse.urlencode(args)
    raw=acquire(f'r2-{index}-{variable}.csv',url)
    rows=list(csv.reader(io.StringIO(raw)));head=[x.lower().strip() for x in rows[0]]
    ti=next(i for i,x in enumerate(head) if x.startswith('time'))
    la=next(i for i,x in enumerate(head) if x.startswith('lat'))
    lo=next(i for i,x in enumerate(head) if x.startswith('lon'))
    vi=next(i for i,x in enumerate(head) if x.startswith(variable.lower()))
    assert ('w/m' in head[vi] or 'w m' in head[vi] or 'watt' in head[vi] or variable=='prate'),head
    data=[]
    for row in rows[1:]:
        if not row or not row[ti][:4].isdigit():continue
        value=float(row[vi]);assert math.isfinite(value) and abs(value)<1e4
        data.append({'date':row[ti][:10],'lat':float(row[la]),'lon':float(row[lo]),'value':value})
    # NCSS may include the next 00:00 sample when the end time is rounded.
    # Retain raw CSV and record excluded timestamps. In-window rows remain strict.
    extra=[r['date'] for r in data if r['date'] not in dates]
    assert not extra or extra==['2020-08-01'],(variable,extra)
    data=[r for r in data if r['date'] in dates]
    assert [r['date'] for r in data]==dates,(variable,len(data),data[:2])
    meta[f'r2-{index}-{variable}.csv']['excludedDates']=extra
    (out/'source-metadata.json').write_text(json.dumps(meta,indent=2))
    assert len({(r['lat'],r['lon']) for r in data})==1
    return data
for n,c in enumerate(sites):
    c['flux']={v:flux(c,v,n) for v in ['dswrf','uswrf','dlwrf','ulwrf','lhtfl','shtfl','prate']}
    coords={(a[0]['lat'],a[0]['lon']) for a in c['flux'].values()};assert len(coords)==1,coords
    c['r2Grid']=list(coords)[0]
    c['daily']=[{'date':d,'netDownWm2':sum(c['flux'][v][i]['value']*sign for v,sign in [('dswrf',1),('uswrf',-1),('dlwrf',1),('ulwrf',-1),('lhtfl',-1),('shtfl',-1)]),'precipKgM2S':c['flux']['prate'][i]['value'],'upLatentWm2':c['flux']['lhtfl'][i]['value']} for i,d in enumerate(dates)]
    assert all(0<=r['precipKgM2S']<.1 for r in c['daily'])
report={'schema':'e-f06-reference-input-v1','dates':dates,'sites':sites,'sources':meta,'scope':'OISST final daily 0.25 degree analysis, nearest grid center; R2 daily Gaussian-grid point subset, heat flux signed down positive = dswrf-uswrf+dlwrf-ulwrf-lhtfl-shtfl. No area-weighted mean, no independently observed mixed layer depth, salinity, runoff, or atmosphere feedback.'}
(out/'input.json').write_text(json.dumps(report,indent=2));print('E_F06_REFERENCE_INPUT_PASS',json.dumps({'sites':[{k:c[k] for k in ['id','oisstLat','oisstLon','r2Grid']} for c in sites],'days':len(dates),'files':len(meta)}))
