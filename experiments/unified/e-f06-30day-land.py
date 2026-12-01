import csv,datetime as dt,hashlib,io,json,math,pathlib,urllib.parse,urllib.request
out=pathlib.Path('e-f06-30day-input');out.mkdir(exist_ok=True)
dates=[str(dt.date(2020,7,1)+dt.timedelta(days=i)) for i in range(31)]
sites=[('NZ/7/51/111',36.07049118451783,-78.94854297333455),('NZ/7/50/111',35.98742172797512,-78.0887845680284),('NZ/7/49/111',35.89861176578804,-77.23443421894137),('NZ/7/48/111',35.804196128682676,-76.38581725517065)]
meta={};result=[]
for i,(cell,lat,lon) in enumerate(sites):
    fields={}
    for v in ['prate','lhtfl']:
        args={'var':v,'latitude':lat,'longitude':lon%360,'time_start':'2020-07-01T00:00:00Z','time_end':'2020-07-31T23:59:59Z','accept':'csv'}
        url=f'https://psl.noaa.gov/thredds/ncss/grid/Datasets/ncep.reanalysis2/Dailies/gaussian_grid/{v}.sfc.gauss.2020.nc?'+urllib.parse.urlencode(args)
        name=f'{i}-{v}.csv'
        with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio-research/1.0'}),timeout=90) as r:
            raw=r.read(1024*1024+1);assert 0<len(raw)<=1024*1024
            meta[name]={'url':url,'finalUrl':r.geturl(),'retrievedUtc':dt.datetime.now(dt.timezone.utc).isoformat(),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()}
        (out/name).write_bytes(raw)
        rows=list(csv.reader(io.StringIO(raw.decode())));head=[x.lower().strip() for x in rows[0]]
        ti,la,lo,vi=[next(k for k,x in enumerate(head) if x.startswith(a)) for a in ['time','lat','lon',v]]
        unit=head[vi];assert (v=='prate' and 'kg' in unit and 'm' in unit and 's' in unit) or (v=='lhtfl' and ('w/m' in unit or 'w m' in unit)),head
        data=[{'date':r[ti][:10],'lat':float(r[la]),'lon':float(r[lo]),'value':float(r[vi])} for r in rows[1:] if r and r[ti][:4].isdigit()]
        extra=[r['date'] for r in data if r['date'] not in dates];assert not extra or extra==['2020-08-01']
        data=[r for r in data if r['date'] in dates];assert [r['date'] for r in data]==dates
        assert all(math.isfinite(r['value']) and (0<=r['value']<.1 if v=='prate' else abs(r['value'])<1e4) for r in data)
        assert len({(r['lat'],r['lon']) for r in data})==1
        meta[name]['excludedDates']=extra;fields[v]=data
        (out/'source-metadata.json').write_text(json.dumps(meta,indent=2))
    assert (fields['prate'][0]['lat'],fields['prate'][0]['lon'])==(fields['lhtfl'][0]['lat'],fields['lhtfl'][0]['lon'])
    result.append({'id':cell,'lat':lat,'lon':lon,'grid':[fields['prate'][0]['lat'],fields['prate'][0]['lon']],'daily':[{'date':d,'rainKgM2S':fields['prate'][k]['value'],'upLatentWm2':fields['lhtfl'][k]['value']} for k,d in enumerate(dates)]})
(out/'land.json').write_text(json.dumps({'dates':dates,'sites':result,'sources':meta,'scope':'R2 nearest grid point, daily means; not basin area-average or measured precipitation'},indent=2))
print('E_F06_30DAY_LAND_INPUT_PASS',json.dumps({'days':len(dates),'sites':[{k:s[k] for k in ['id','grid']} for s in result],'rawFiles':len(meta)}))
