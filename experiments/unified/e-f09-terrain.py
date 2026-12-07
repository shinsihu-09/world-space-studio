"""F09 independent terrain drainage diagnostic. USGS 3DEP and NLDI, fixed CAMELS forcing.
No fitting, no hydraulic flood depth prediction. Existing F09 remains unchanged."""
import csv,datetime,hashlib,heapq,io,json,math,pathlib,urllib.request,urllib.parse,zipfile
import numpy as np
import rasterio
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from rasterio.warp import transform_geom
from pyproj import Transformer
from shapely.geometry import shape,mapping
OUT=pathlib.Path('e-f09-terrain-evidence');OUT.mkdir(exist_ok=True)
meta={}
def save(n,x): (OUT/n).write_text(json.dumps(x,indent=2,allow_nan=False))
def get(url,name):
    try:
        with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio-research/1.0'}),timeout=60) as r:
            b=r.read(15000001);assert 0<len(b)<=15000000
            meta[name]={'url':url,'final':r.geturl(),'bytes':len(b),'sha256':hashlib.sha256(b).hexdigest()}
    except Exception as e:
        meta[name]={'url':url,'error':str(e)};save('sources.json',meta);raise
    (OUT/name).write_bytes(b);save('sources.json',meta);return b
site='02128000';area_ref=106*2589988.110336
raw=get('https://api.water.usgs.gov/nldi/linked-data/nwissite/USGS-'+site+'/basin?splitCatchment=false','basin.json')
g=json.loads(raw)
geom=shape(g['features'][0]['geometry'] if g['type']=='FeatureCollection' else g['geometry'] if g['type']=='Feature' else g)
assert geom.is_valid and geom.geom_type in ('Polygon','MultiPolygon')
proj=shape(transform_geom('EPSG:4326','EPSG:32617',mapping(geom)))
assert proj.area>0
resolution=200;pad=2000
x0,y0,x1,y1=proj.bounds
xmin=math.floor((x0-pad)/resolution)*resolution;ymin=math.floor((y0-pad)/resolution)*resolution
xmax=math.ceil((x1+pad)/resolution)*resolution;ymax=math.ceil((y1+pad)/resolution)*resolution
w,h=int((xmax-xmin)/resolution),int((ymax-ymin)/resolution);assert 10<=w<=500 and 10<=h<=500
url='https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?'+urllib.parse.urlencode(dict(bbox=f'{xmin},{ymin},{xmax},{ymax}',bboxSR=32617,imageSR=32617,size=f'{w},{h}',format='tiff',pixelType='F32',interpolation='RSP_BilinearInterpolation',f='image'))
get(url,'dem.tif')
with rasterio.open(OUT/'dem.tif') as ds:
    assert ds.crs.to_epsg()==32617 and ds.width==w and ds.height==h
    assert max(abs(a-b) for a,b in zip(ds.bounds,(xmin,ymin,xmax,ymax)))<.01
    assert abs(ds.res[0]-resolution)<.001 and abs(ds.res[1]-resolution)<.001
    z=ds.read(1,masked=True);assert not np.ma.getmaskarray(z).any() and np.isfinite(z).all()
    dem=np.array(z,dtype=float);aff=ds.transform
mask=geometry_mask([mapping(proj)],out_shape=(h,w),transform=aff,invert=True)
# Open boundary priority flood. Parent is a strictly earlier popped neighbor, so no cycles.
def route(z):
    hh,ww=z.shape;n=hh*ww;flat=z.ravel();visited=np.zeros(n,dtype=bool);parent=np.full(n,-1,dtype=np.int32);filled=flat.copy();order=[];heap=[]
    for i in range(n):
        y,x=divmod(i,ww)
        if x in (0,ww-1) or y in (0,hh-1):
            visited[i]=True;heapq.heappush(heap,(flat[i],i))
    while heap:
        level,i=heapq.heappop(heap);order.append(i);y,x=divmod(i,ww)
        for dy,dx in ((-1,-1),(-1,0),(-1,1),(0,-1),(0,1),(1,-1),(1,0),(1,1)):
            yy,xx=y+dy,x+dx
            if not(0<=yy<hh and 0<=xx<ww):continue
            j=yy*ww+xx
            if visited[j]:continue
            visited[j]=True;filled[j]=max(flat[j],level);parent[j]=i;heapq.heappush(heap,(filled[j],j))
    assert len(order)==n
    # Select steepest downslope receiver on filled elevation; flats retain earlier priority-flood parent.
    rank=np.empty(n,dtype=int);rank[order]=np.arange(n)
    for i in order:
        if parent[i]<0:continue
        y,x=divmod(i,ww);best=0
        for dy,dx in ((-1,-1),(-1,0),(-1,1),(0,-1),(0,1),(1,-1),(1,0),(1,1)):
            yy,xx=y+dy,x+dx
            if not(0<=yy<hh and 0<=xx<ww):continue
            j=yy*ww+xx;slope=(filled[i]-filled[j])/math.hypot(dx,dy)
            if rank[j]<rank[i] and slope>best:best=slope;parent[i]=j
    acc=np.ones(n,dtype=np.int64)
    for i in reversed(order):
        j=parent[i]
        if j>=0:assert rank[j]<rank[i];acc[j]+=acc[i]
    assert acc[parent<0].sum()==n
    return parent,np.array(order),filled,acc
# Analytic bowl and monotone slope tests.
for z in [np.array([[9,8,7],[8,0,6],[7,6,5]],float),np.arange(25,dtype=float).reshape(5,5)]:
    pp,oo,ff,aa=route(z);assert np.all(ff>=z.ravel()) and aa[pp<0].sum()==z.size
parent,order,filled,acc=route(dem)
# Predeclared snap: maximum upstream area within 600m of published gauge, no observed flow consulted.
gx,gy=Transformer.from_crs(4326,32617,always_xy=True).transform(-79.83138889,35.3872222)
yy,xx=np.indices((h,w));dist=np.hypot(xmin+(xx+.5)*resolution-gx,ymax-(yy+.5)*resolution-gy).ravel()
candidate=np.flatnonzero(dist<=600);assert len(candidate)>0
outlet=int(max(candidate,key=lambda i:(int(acc[i]),-dist[i],-i)))
up=np.zeros(w*h,dtype=bool);up[outlet]=True
for i in order:
    if i!=outlet and parent[i]>=0:up[i]=up[parent[i]]
assert up.sum()==acc[outlet]
area=float(up.sum()*resolution**2);pa=float(mask.sum()*resolution**2)
jacc=float(np.sum(up&mask.ravel())/np.sum(up|mask.ravel()))
geometry={'site':site,'resolutionM':resolution,'width':w,'height':h,'polygonAreaM2':proj.area,'rasterPolygonAreaM2':pa,'gaugeAreaM2':area_ref,'demAreaM2':area,'areaRelativeError':(area-area_ref)/area_ref,'polygonJaccard':jacc,'snapDistanceM':float(dist[outlet]),'demMinM':float(dem.min()),'demMaxM':float(dem.max()),'filledCells':int(np.sum(filled>dem.ravel())),'maxFillM':float(np.max(filled-dem.ravel()))}
save('geometry.json',geometry)
# No forced watershed match: even if geometry fails, preserve the numerical pulse test.
ids=np.flatnonzero(up);n=len(ids);index=np.full(w*h,-1,dtype=int);index[ids]=np.arange(n)
receiver=np.array([index[parent[i]] if i!=outlet and parent[i]>=0 else -1 for i in ids]);assert np.sum(receiver<0)==1
south=np.array([index[i+w] if i+w<w*h else -1 for i in ids])
def pulse(recv):
    water=np.full(n,10.);initial=float(water.sum());ext=0.;series=[]
    for day in range(1,366):
        move=water*.5;incoming=np.bincount(recv[recv>=0],weights=move[recv>=0],minlength=n);ext+=float(move[recv<0].sum());water=water-move+incoming
        err=(float(water.sum())+ext-initial)/n;assert abs(err)<=1e-8
        if day in (1,7,30,90,365):series.append({'day':day,'retainedMm':float(water.mean()),'outletCumulativeMm':ext/n,'residualMm':err})
    return series
pulse_results={'terrain':pulse(receiver),'south':pulse(south)}
# Prior CAMELS daily archive is already exposed. Diagnostic, not independent forecast.
archive=pathlib.Path('camels.zip');assert hashlib.sha256(archive.read_bytes()).hexdigest()=='3548473744371972d1b855bbaaff048ef25bd5f8edb12bd763ef2823a228bef5'
with zipfile.ZipFile(archive) as zz:
    assert zz.testzip() is None;rows=list(csv.DictReader(io.StringIO(zz.read('daily.csv').decode())))
assert len(rows)==5114 and rows[0]['date']=='2000-01-01' and rows[-1]['date']=='2013-12-31'
dates=[datetime.date.fromisoformat(x['date']) for x in rows];assert all((b-a).days==1 for a,b in zip(dates,dates[1:]))
p=np.array([float(r['precipMm']) for r in rows]);pet=np.array([float(r['PETMm']) for r in rows]);obs=np.array([float(r['observedM3S']) for r in rows]);assert np.isfinite([p,pet,obs]).all() and np.min([p,pet,obs])>=0
geometryPass=abs(geometry['areaRelativeError'])<=.10 and jacc>=.8
def simulation(recv,restore=False):
    soil=52.5;stock=np.zeros(n);cumP=cumE=cumQ=0.;maximum=0.;flows=[];pond=[]
    for t in range(len(p)):
        if restore and t==2557:
            z=json.loads(json.dumps({'soil':soil.tolist(),'stock':stock.tolist(),'cumP':cumP,'cumE':cumE,'cumQ':cumQ,'maximum':maximum,'flows':flows,'pond':pond}));soil=np.array(z['soil']);stock=np.array(z['stock']);cumP=z['cumP'];cumE=z['cumE'];cumQ=z['cumQ'];maximum=z['maximum'];flows=z['flows'];pond=z['pond']
        # Fixed F09 80mm soil, uniform basin daily forcing. Surface storage re-infiltrates on next day as in original.
        available=stock+soil+p[t]
        # soil varies spatially after runon; track cell stocks, not global averaged reservoir.
        retained=np.minimum(80.,available);excess=np.maximum(0.,available-80.);evap=np.minimum(retained,pet[t]);soil=retained-evap
        move=excess*.5;incoming=np.bincount(recv[recv>=0],weights=move[recv>=0],minlength=n)
        stock=excess-move+incoming;out=float(move[recv<0].sum())/n
        cumP+=p[t];cumE+=float(np.mean(evap));cumQ+=out
        err=float(np.mean(soil+stock))-52.5-cumP+cumE+cumQ;maximum=max(maximum,abs(err));assert abs(err)<=1e-8
        flows.append(out*area/1000/86400);pond.append(float(stock.mean()))
    return {'flows':flows,'pond':pond,'maxResidualMm':maximum,'finalSoilMm':float(np.mean(soil)),'cumP':cumP,'cumE':cumE,'cumQ':cumQ}
def scores(x):
    pred=np.array(x['flows'])[366:];y=obs[366:];return {'NSE':float(1-((pred-y)**2).sum()/((y-y.mean())**2).sum()),'RMSEm3s':float(np.sqrt(np.mean((pred-y)**2))),'biasPercent':float(100*(pred.sum()/y.sum()-1))}
results={}
if geometryPass:
    for name,recv in [('terrain',receiver),('south',south)]:
        x=simulation(recv);results[name]={'metrics':scores(x),'maxResidualMm':x['maxResidualMm'],'meanPondMm':float(np.mean(x['pond'])),'maxPondMm':max(x['pond']),'finalPondMm':x['pond'][-1],'cumP':x['cumP'],'cumE':x['cumE'],'cumQ':x['cumQ']}
        if name=='terrain':
            assert x==simulation(recv,True)
        with (OUT/(name+'-daily.csv')).open('w') as f:
            wr=csv.writer(f);wr.writerow(['date','precipMm','PETMm','observedM3S','modelM3S','pondMm']);wr.writerows(zip(map(str,dates),p,pet,obs,x['flows'],x['pond']))
np.savez_compressed(OUT/'routing.npz',elevation=dem,filled=filled.reshape(h,w),receiver=parent.reshape(h,w),accumulation=acc.reshape(h,w),gaugeMask=up.reshape(h,w),polygonMask=mask)
report={'geometry':geometry,'geometryPassResearchScreen':geometryPass,'pulse':pulse_results,'observedDiagnostic':results,'source':meta,'scope':'200m resampled DEM, priority-flood D8 routing; 600m gauge snap fixed; NLDI approximate polygon, not hydraulic flood depth. Prior exposed 2000-13 CAMELS uniform rainfall/PET, no baseflow or snow, 2000 warmup, only evaluated if area and overlap screen passes. South baseline on same terrain mask drains any southern boundary, not actual measured river. No tuning or formal acceptance.'}
save('report.json',report)
print('F09_TERRAIN_PASS',json.dumps(report),flush=True)
