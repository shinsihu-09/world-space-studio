import json,hashlib,urllib.request,datetime,pathlib,math
out=pathlib.Path('e-f05-observation-evidence');out.mkdir(exist_ok=True)
sources={
 'crn-hourly.txt':'https://www.ncei.noaa.gov/pub/data/uscrn/products/hourly02/2020/CRNH0203-2020-NC_Durham_11_W.txt',
 'crn-readme.txt':'https://www.ncei.noaa.gov/pub/data/uscrn/products/hourly02/README.txt',
 'usgs-daily.json':'https://waterservices.usgs.gov/nwis/dv/?format=json&sites=02085000&startDT=2020-07-01&endDT=2020-07-07&parameterCd=00060&statCd=00003'
}
meta={}
for name,url in sources.items():
 req=urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio-research/1.0 (public historical data)'})
 with urllib.request.urlopen(req,timeout=90) as r:
  raw=r.read(8*1024*1024+1);assert len(raw)<=8*1024*1024 and len(raw)>0
  meta[name]={'url':url,'finalUrl':r.geturl(),'retrievedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),'lastModified':r.headers.get('Last-Modified')}
  (out/name).write_bytes(raw)
  (out/'source-metadata.json').write_text(json.dumps(meta,indent=2))
# Hourly rows are 60 minutes ending at the stated UTC timestamp, not starting.
start=datetime.datetime(2020,7,1,tzinfo=datetime.timezone.utc);end=start+datetime.timedelta(days=7)
def valid(v,hi):
 f=float(v);return f if math.isfinite(f) and 0<=f<=hi else None
hours=[]
for line in (out/'crn-hourly.txt').read_text().splitlines():
 if not line.strip():continue
 x=line.split();assert len(x)==38,(len(x),line[:60])
 t=datetime.datetime.strptime(x[1]+x[2],'%Y%m%d%H%M').replace(tzinfo=datetime.timezone.utc)
 if start<t<=end:
  hours.append({'endUtc':t.isoformat(),'station':x[0],'version':x[5],'lon':float(x[6]),'lat':float(x[7]),'precipMm':valid(x[12],1000),'vwc':{str(d):valid(x[28+i],1) for i,d in enumerate([5,10,20,50,100])}})
assert len(hours)==168 and len({x['endUtc'] for x in hours})==168
assert len({(x['station'],x['lat'],x['lon']) for x in hours})==1
daily=[]
for i in range(7):
 a=start+datetime.timedelta(days=i);z=a+datetime.timedelta(days=1)
 group=[x for x in hours if a<datetime.datetime.fromisoformat(x['endUtc'])<=z];assert len(group)==24
 def mean_complete(values):return sum(values)/len(values) if all(x is not None for x in values) else None
 daily.append({'dateUtc':a.date().isoformat(),'rainMm':sum(x['precipMm'] for x in group) if all(x['precipMm'] is not None for x in group) else None,'vwcDailyMean':{str(d):mean_complete([x['vwc'][str(d)] for x in group]) for d in [5,10,20,50,100]},'validHourlyCount':{str(d):sum(x['vwc'][str(d)] is not None for x in group) for d in [5,10,20,50,100]}})
assert any(x['vwcDailyMean']['5'] is not None for x in daily),'no complete observed 5cm day'
ts=json.loads((out/'usgs-daily.json').read_text())['value']['timeSeries'];assert len(ts)==1
s=ts[0];assert s['sourceInfo']['siteCode'][0]['value']=='02085000';assert s['variable']['variableCode'][0]['value']=='00060';assert s['variable']['unit']['unitCode'] in ['ft3/s','ft^3/s','cfs']
g=s['sourceInfo']['geoLocation']['geogLocation']
rows=[]
for obj in s['values']:
 for x in obj['value']:
  q=float(x['value']);assert math.isfinite(q) and q>=0
  rows.append({'dateLocal':x['dateTime'][:10],'dateTimeAsProvided':x['dateTime'],'qualifiers':x['qualifiers'],'dischargeFt3S':q,'dischargeM3S':q*0.028316846592})
assert len(rows)==7 and {x['dateLocal'] for x in rows}=={(start+datetime.timedelta(days=i)).date().isoformat() for i in range(7)}
assert all('A' in x['qualifiers'] for x in rows),'USGS values not approved'
report={'schema':'e-f05-observation-acquisition-v1','crn':{'name':'NC Durham 11 W','station':hours[0]['station'],'latitude':hours[0]['lat'],'longitude':hours[0]['lon'],'hourly':hours,'utcDaily':daily,'depthCm':[5,10,20,50,100],'units':'m3/m3','missing':'invalid or sentinel values -> null; daily only with 24 valid hours'},'usgs':{'site':'02085000','name':s['sourceInfo']['siteName'],'latitude':g['latitude'],'longitude':g['longitude'],'drainageAreaMi2':66,'drainageAreaSource':'https://waterdata.usgs.gov/monitoring-location/USGS-02085000/','daily':rows,'time':'station-local daily statistic; not asserted equal to UTC day'},'sources':meta,'scope':'real measured point and gauge references, not native model validation; requires cell geometry/depth/basin area/time compatibility before numerical comparison'}
(out/'observations.json').write_text(json.dumps(report,indent=2))
print('E_F05_OBSERVATIONS_ACQUIRED',json.dumps({'station':report['crn']['station'],'coordinates':[hours[0]['lat'],hours[0]['lon']],'soilHours':len(hours),'complete5cmDays':sum(x['vwcDailyMean']['5'] is not None for x in daily),'gauge':report['usgs']['site'],'dischargeDays':len(rows),'sources':meta}))
