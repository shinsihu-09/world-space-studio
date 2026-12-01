"""Independent F05 DEM and actual Landlab drainage benchmark.
No native runtime state change. Real topography, synthetic unit runoff.
"""
import pathlib,json,hashlib,urllib.request,datetime,time,math,collections
import numpy as np
import rasterio
from rasterio.warp import reproject,Resampling
from rasterio.merge import merge
from rasterio.transform import from_origin
from shapely.geometry import shape
from shapely.ops import transform
from shapely import contains_xy
from pyproj import Transformer
from landlab import RasterModelGrid
from landlab.components import FlowAccumulator
from importlib.metadata import version
out=pathlib.Path('e-f05-local-terrain');out.mkdir(exist_ok=True)
geo=pathlib.Path('pinned-basin/basin.geojson').read_bytes()
assert hashlib.sha256(geo).hexdigest()=='a954954f84760aaf2799e0ab99cd3afa76279537eb2246d08c3e854dba63c4ec'
g=json.loads(geo);polygon=shape(g['features'][0]['geometry']);assert polygon.is_valid
obs=json.loads(pathlib.Path('pinned-observation/observations.json').read_text())['usgs']
assert obs['site']=='02085000' and obs['drainageAreaMi2']==66
proj=Transformer.from_crs(4326,32617,always_xy=True);p=transform(proj.transform,polygon)
gx,gy=proj.transform(obs['longitude'],obs['latitude'])
meta=json.loads((out/'source-metadata.json').read_text())
for name,x in meta.items():
    assert hashlib.sha256((out/name).read_bytes()).hexdigest()==x['sha256'],name
def acquire(name,url,limit):
    req=urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio-research/1.0'})
    with urllib.request.urlopen(req,timeout=120) as r:
        raw=r.read(limit+1);assert 0<len(raw)<=limit
        meta[name]={'url':url,'finalUrl':r.geturl(),'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),'retrievedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat(),'lastModified':r.headers.get('Last-Modified')}
    (out/name).write_bytes(raw);(out/'source-metadata.json').write_text(json.dumps(meta,indent=2))
    return raw
sha='523aaa5c743f6d1458cc3b4e446fa7d9c7a757dd'
license=(out/'Landlab-LICENSE.md').read_bytes()
assert hashlib.sha1(f'blob {len(license)}\0'.encode()+license).hexdigest()=='c9cdc1232bdb24df5da75ebd53a07fbb571bf9f7'
assert version('landlab')=='2.9.2'
assert set(meta)=={'Landlab-LICENSE.md','USGS_1_n37w080.tif','USGS_1_n36w080.tif'}
with rasterio.open(out/'USGS_1_n37w080.tif') as a,rasterio.open(out/'USGS_1_n36w080.tif') as b:
    # Source pixel metadata differ by 1.58e-17 degrees in y; this is not a physical conservation tolerance.
    assert a.crs==b.crs and a.nodata==b.nodata and np.allclose(a.res,b.res,rtol=0,atol=1e-12)
    mosaic,aff=merge([a,b],res=a.res,nodata=a.nodata)
    src_crs=a.crs;src_nodata=a.nodata
    info={'crs':str(a.crs),'resolution':a.res,'shape':mosaic.shape,'nodata':a.nodata,'tiles':[a.name,b.name],'tags':[a.tags(),b.tags()]}
def graph_accumulate(receiver,weight):
    n=len(receiver);assert receiver.shape==(n,) and np.all((receiver>=0)&(receiver<n))
    donors=np.zeros(n,np.int32);ix=np.arange(n);active=receiver!=ix
    np.add.at(donors,receiver[active],1)
    q=collections.deque(np.flatnonzero(donors==0).tolist());a=weight.astype(np.float64).copy();count=0
    while q:
        i=q.popleft();count+=1;j=int(receiver[i])
        if i!=j:
            a[j]+=a[i];donors[j]-=1
            if donors[j]==0:q.append(j)
    assert count==n,'receiver cycle'
    return a
# Deterministic analytic check with two donors and a second terminal.
assert np.array_equal(graph_accumulate(np.array([2,2,2,3]),np.array([1.,2.,3.,4.])),[1.,2.,6.,4.])
cases=[]
for dx in [200,100]:
    started=time.perf_counter()
    w,s,e,n=p.bounds
    w=math.floor((min(w,gx)-3000)/dx)*dx;s=math.floor((min(s,gy)-3000)/dx)*dx
    e=math.ceil((max(e,gx)+3000)/dx)*dx;n=math.ceil((max(n,gy)+3000)/dx)*dx
    nx=round((e-w)/dx);ny=round((n-s)/dx);assert nx*ny<200000
    z=np.full((ny,nx),np.nan,dtype=np.float64)
    reproject(source=mosaic[0],destination=z,src_transform=aff,src_crs=src_crs,src_nodata=src_nodata,dst_transform=from_origin(w,n,dx,dx),dst_crs='EPSG:32617',dst_nodata=np.nan,resampling=Resampling.average)
    assert np.isfinite(z).all(),'DEM coverage missing'
    mg=RasterModelGrid((ny,nx),xy_spacing=dx,xy_of_lower_left=(w+dx/2,s+dx/2))
    elev=z[::-1].ravel().copy();mg.add_field('topographic__elevation',elev,at='node')
    # All perimeter nodes open. Polygon is used only for evaluation, never as imposed drainage boundary.
    rate=.001/3600
    fa=FlowAccumulator(mg,flow_director='D8',depression_finder='DepressionFinderAndRouter',runoff_rate=rate)
    t=time.perf_counter();fa.run_one_step();routing_s=time.perf_counter()-t
    rec=mg.at_node['flow__receiver_node'].copy();area=mg.at_node['drainage_area'].copy();discharge=mg.at_node['surface_water__discharge'].copy()
    weight=mg.cell_area_at_node.copy();independent=graph_accumulate(rec,weight)
    assert np.allclose(area,independent,rtol=1e-12,atol=1e-6),'independent area mismatch'
    assert np.allclose(discharge,area*rate,rtol=1e-12,atol=1e-8),'unit runoff mismatch'
    distance=np.hypot(mg.x_of_node-gx,mg.y_of_node-gy);nearest=int(np.argmin(distance))
    candidates=np.flatnonzero((distance<=300)&(weight>0));assert len(candidates)>0
    outlet=int(sorted(candidates,key=lambda i:(-area[i],distance[i],i))[0])
    # Upstream membership via donor adjacency, independent of official basin polygon.
    donors=[[] for _ in rec]
    for i,j in enumerate(rec):
        if i!=j:donors[int(j)].append(i)
    mask=np.zeros(len(rec),bool);todo=[outlet]
    while todo:
        i=todo.pop();assert not mask[i];mask[i]=True;todo.extend(donors[i])
    assert abs(weight[mask].sum()-area[outlet])<=1e-6
    reference=contains_xy(p,mg.x_of_node,mg.y_of_node)&(weight>0)
    overlap=int(np.count_nonzero(mask&reference&(weight>0)));union=int(np.count_nonzero((mask|reference)&(weight>0)))
    reported=obs['drainageAreaMi2']*1609.344**2
    c={'resolutionM':dx,'nodes':int(nx*ny),'shape':[ny,nx],'boundsUTM':[w,s,e,n],'outletNode':outlet,'outletXY':[float(mg.x_of_node[outlet]),float(mg.y_of_node[outlet])],'snapDistanceM':float(distance[outlet]),'nearestNodeAreaM2':float(area[nearest]),'delineatedM2':float(area[outlet]),'reportedM2':reported,'polygonM2':p.area,'relativeAreaDifference':float(area[outlet]/reported-1),'referenceRasterM2':float(weight[reference].sum()),'jaccard':overlap/union,'upstreamTouchesPerimeter':bool(np.any(mask&(weight==0))),'maxAreaResidualM2':float(np.max(np.abs(area-independent))),'maxUnitRunoffResidualM3S':float(np.max(np.abs(discharge-area*rate))),'unitRunoffOutletM3S':float(discharge[outlet]),'routingSeconds':routing_s,'totalSeconds':time.perf_counter()-started}
    cases.append(c)
    np.savez_compressed(out/f'grid-{dx}m.npz',elevationM=elev.reshape(ny,nx),receiver=rec.reshape(ny,nx),drainageAreaM2=area.reshape(ny,nx),upstream=mask.reshape(ny,nx),reference=reference.reshape(ny,nx))
    # Evidence plot, not native runtime UI.
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    fig,ax=plt.subplots(figsize=(7,7));ax.imshow(z,extent=(w,e,s,n),cmap='terrain',origin='upper')
    ax.contour(mg.x_of_node.reshape(ny,nx),mg.y_of_node.reshape(ny,nx),mask.reshape(ny,nx),levels=[.5],colors=['cyan'],linewidths=.9)
    ax.contour(mg.x_of_node.reshape(ny,nx),mg.y_of_node.reshape(ny,nx),reference.reshape(ny,nx),levels=[.5],colors=['magenta'],linewidths=.9)
    ax.scatter([gx,mg.x_of_node[outlet]],[gy,mg.y_of_node[outlet]],c=['black','white'],s=16)
    ax.set_title(f'{dx} m | cyan: DEM upstream, magenta: NLDI');ax.set_xlabel('UTM easting (m)');ax.set_ylabel('UTM northing (m)');fig.tight_layout();fig.savefig(out/f'drainage-{dx}m.png',dpi=140);plt.close(fig)
    print('E_F05_LOCAL_TERRAIN_CASE',json.dumps(c))
report={'schema':'e-f05-local-drainage-v1','source':meta,'dem':info,'landlab':{'version':version('landlab'),'releaseCommit':sha,'license':'MIT'},'rasterioVersion':rasterio.__version__,'gdalVersion':rasterio.__gdal_version__,'gauge':{'id':obs['site'],'lat':obs['latitude'],'lon':obs['longitude']},'cases':cases,'scope':'DEM-derived drainage area and synthetic uniform 1mm/h instantaneous runoff only; no observed flow hydrograph, no infiltration/groundwater, approximate polygon reference, open domain edge, fixed outlet snap radius not tuned to gauge area.'}
(out/'report.json').write_text(json.dumps(report,indent=2))
print('E_F05_LOCAL_TERRAIN_PASS',len(cases))
