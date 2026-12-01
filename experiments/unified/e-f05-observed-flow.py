"""F05 isolated observed-basin daily reference, not a native world simulation.
NOAA station-interpolated grid; USGS measured gauge discharge. Dates matched by
published calendar labels, not an asserted common 24-hour clock.
"""
import csv,datetime as dt,hashlib,itertools,json,math,pathlib,urllib.request,tempfile
import numpy as np
import xarray as xr
from shapely.geometry import shape,box
from shapely.ops import transform
from pyproj import Transformer
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
OUT=pathlib.Path("e-f05-observed-flow");OUT.mkdir(exist_ok=True)
SITE="02085000"
AREA=66*1609.344**2
START=dt.date(2020,5,1); END=dt.date(2020,7,31)
DATES=[START+dt.timedelta(days=i) for i in range((END-START).days+1)]
N=61; W=31
META={}
def save_json(path,data):
    path.write_text(json.dumps(data,indent=2,allow_nan=False))
def acquire(url,path,limit):
    req=urllib.request.Request(url,headers={"User-Agent":"WorldSpaceStudio-research/1.0 (public historical data)"})
    h=hashlib.sha256();size=0
    with urllib.request.urlopen(req,timeout=120) as r,path.open("wb") as f:
        info={"url":url,"finalUrl":r.geturl(),"retrievedUtc":dt.datetime.now(dt.timezone.utc).isoformat(),"lastModified":r.headers.get("Last-Modified"),"etag":r.headers.get("ETag")}
        while True:
            b=r.read(1024*1024)
            if not b: break
            size+=len(b);assert size<=limit,"source exceeds fixed size cap"
            h.update(b);f.write(b)
    assert size>0
    info.update(bytes=size,sha256=h.hexdigest());META[path.name]=info
    save_json(OUT/"source-metadata.json",META)
    print("E_F05_SOURCE",path.name,size,h.hexdigest(),flush=True)
def axis_bounds(values):
    values=np.asarray(values,dtype=float)
    assert len(values)>2 and np.all(np.diff(values)>0)
    mids=(values[1:]+values[:-1])/2
    return np.r_[values[0]-(mids[0]-values[0]),mids,values[-1]+(values[-1]-mids[-1])]
def weighted_grid(ds,polygon):
    lat=ds.lat.values.astype(float);lon=ds.lon.values.astype(float)
    if np.any(lon>180): ds=ds.assign_coords(lon=((ds.lon+180)%360)-180)
    ds=ds.sortby("lat").sortby("lon")
    lat=ds.lat.values.astype(float);lon=ds.lon.values.astype(float)
    yb=axis_bounds(lat);xb=axis_bounds(lon)
    lo,la,hi,ha=polygon.bounds
    xs=np.flatnonzero((xb[:-1]<hi)&(xb[1:]>lo))
    ys=np.flatnonzero((yb[:-1]<ha)&(yb[1:]>la))
    project=Transformer.from_crs(4326,32617,always_xy=True).transform
    projected=transform(project,polygon)
    cells=[]
    for y in ys:
        for x in xs:
            tile=transform(project,box(xb[x],yb[y],xb[x+1],yb[y+1]))
            a=tile.intersection(projected).area
            if a>0: cells.append((int(y),int(x),a))
    total=math.fsum(c[2] for c in cells)
    assert cells and abs(total-projected.area)<=max(1.,1e-6*projected.area),"incomplete basin coverage"
    values={}
    for name,valid_units in [("prcp",{"mm","millimeter","mm/day","mm d-1","mm day-1"}),("tmin",{"degc","degree_celsius","degrees_celsius","celsius","c","degrees celsius"}),("tmax",{"degc","degree_celsius","degrees_celsius","celsius","c","degrees celsius"})]:
        da=ds[name];unit=str(da.attrs.get("units","")).strip().lower()
        assert unit in valid_units,(name,unit)
        assert set(da.dims)=={"time","lat","lon"},da.dims
        matrix=np.stack([da.isel(lat=y,lon=x).values.astype(float) for y,x,a in cells],axis=1)
        assert np.isfinite(matrix).all(),(name,"missing grid values")
        if name=="prcp": assert np.all(matrix>=0)
        values[name]=matrix
    assert np.all(values["tmax"]>=values["tmin"])
    weights=np.array([a/total for y,x,a in cells])
    dates=[str(np.datetime_as_string(t,unit="D")) for t in ds.time.values]
    result=[{"date":date,"precipMm":float(values["prcp"][i]@weights),"tminC":float(values["tmin"][i]@weights),"tmaxC":float(values["tmax"][i]@weights)} for i,date in enumerate(dates)]
    detail={"cells":[{"lat":float(lat[y]),"lon":float(lon[x]),"intersectionM2":a,"weight":float(w)} for (y,x,a),w in zip(cells,weights)],"polygonM2":projected.area,"coveredM2":total,"dates":dates,"variables":{k:{"units":ds[k].attrs.get("units"),"values":v.tolist()} for k,v in values.items()},"globalAttributes":{k:str(v) for k,v in ds.attrs.items()},"timeAttributes":{k:str(v) for k,v in ds.time.attrs.items()}}
    return result,detail
def reference_et(date,latitude,tmin,tmax):
    # Hargreaves-Samani temperature reference ET: Ra in equivalent mm/day.
    phi=math.radians(latitude);j=date.timetuple().tm_yday
    dr=1+0.033*math.cos(2*math.pi*j/365)
    delta=.409*math.sin(2*math.pi*j/365-1.39)
    ws=math.acos(max(-1.,min(1.,-math.tan(phi)*math.tan(delta))))
    ra=(24*60/math.pi)*.0820*dr*(ws*math.sin(phi)*math.sin(delta)+math.cos(phi)*math.cos(delta)*math.sin(ws))
    return max(0.,.0023*((tmin+tmax)/2+17.8)*math.sqrt(max(0.,tmax-tmin))*.408*ra)
def step(state,p,et,params):
    cap,quick,perc,k=params;soil,ground=state
    if not all(math.isfinite(x) for x in (*state,p,et,*params)) or not (cap>0 and 0<=quick<=1 and 0<=perc<=1 and 0<=k<=1 and 0<=soil<=cap and ground>=0 and p>=0 and et>=0):
        raise ValueError("invalid state or forcing")
    direct=p*quick;soil+=p-direct
    overflow=max(0.,soil-cap);soil-=overflow
    evap=min(soil,et*soil/cap);soil-=evap
    recharge=soil*perc*(soil/cap);soil-=recharge;ground+=recharge
    base=ground*k;ground-=base
    q=direct+overflow+base
    residual=math.fsum([soil,ground,-state[0],-state[1],-p,evap,q])
    scale=max(1.,abs(state[0]+state[1]+p),abs(soil+ground+q+evap))
    assert abs(residual)<=1e-8+1e-12*scale and 0<=soil<=cap and ground>=0 and q>=0
    return (soil,ground),q,evap,residual
def simulate(rows,params):
    state=(params[0]*.5,10.);initial=sum(state);out=[]
    for x in rows:
        state,q,e,res=step(state,x["precipMm"],x["et0Mm"],params)
        out.append({"simMm":q,"soilMm":state[0],"groundMm":state[1],"actualEtMm":e,"dailyResidualMm":res})
    residual=math.fsum([*state,-initial,*(-x["precipMm"] for x in rows),*(x["simMm"]+x["actualEtMm"] for x in out)])
    assert abs(residual)<=1e-8+1e-12*max(1.,initial+math.fsum(x["precipMm"] for x in rows))
    return out,residual
def metrics(obs,sim):
    o=np.asarray(obs,dtype=float);s=np.asarray(sim,dtype=float)
    assert len(o)==len(s) and len(o)>1 and np.isfinite(o).all() and np.isfinite(s).all()
    den=float(np.sum((o-o.mean())**2));assert den>0 and o.mean()>0
    r=float(np.corrcoef(o,s)[0,1]) if s.std()>0 else None
    alpha=float(s.std()/o.std());beta=float(s.mean()/o.mean())
    return {"n":len(o),"nse":float(1-np.sum((s-o)**2)/den),"kge":None if r is None else 1-math.sqrt((r-1)**2+(alpha-1)**2+(beta-1)**2),"correlation":r,"volumeBiasPercent":100*(beta-1),"rmseM3S":float(np.sqrt(np.mean((s-o)**2)))}
# No external input is used for these deterministic checks.
def self_test():
    params=(100.,.1,.05,.1)
    st,q,e,res=step((0.,0.),0.,10.,params);assert st==(0.,0.) and q==0 and e==0 and res==0
    for bad in [-1.,float("nan")]:
        try: step((0.,0.),bad,0.,params)
        except ValueError: pass
        else: raise AssertionError("invalid forcing accepted")
    test=[{"precipMm":500. if i%3==0 else 0.,"et0Mm":4.} for i in range(100)]
    x,r=simulate(test,params);y,s=simulate(test,params)
    assert x==y and r==s and max(v["dailyResidualMm"] for v in x)<1e-8
    print("E_F05_REFERENCE_SELF_TEST_PASS",flush=True)
self_test()
geo=pathlib.Path("pinned-basin/basin.geojson").read_bytes()
assert hashlib.sha256(geo).hexdigest()=="a954954f84760aaf2799e0ab99cd3afa76279537eb2246d08c3e854dba63c4ec"
polygon=shape(json.loads(geo)["features"][0]["geometry"]);assert polygon.is_valid
def read_pinned_inputs():
    import shutil
    directory=pathlib.Path("pinned-input")
    source_meta=json.loads((directory/"source-metadata.json").read_text())
    assert set(source_meta)=={"ncdd-202005-grd-scaled.nc","ncdd-202006-grd-scaled.nc","ncdd-202007-grd-scaled.nc","usgs-daily.json"}
    records=[]
    for month in [5,6,7]:
        file=f"noaa-native-subset-2020{month:02d}.json"
        detail=json.loads((directory/file).read_text())
        w=np.array([x["weight"] for x in detail["cells"]],dtype=float)
        assert len(w)>0 and np.isfinite(w).all() and np.all(w>0) and math.isclose(float(w.sum()),1.,abs_tol=1e-12)
        assert math.isclose(detail["coveredM2"],detail["polygonM2"],rel_tol=1e-6,abs_tol=1.)
        expected=[str(d) for d in DATES if d.month==month]
        assert detail["dates"]==expected
        v={k:np.array(detail["variables"][k]["values"],dtype=float) for k in ["prcp","tmin","tmax"]}
        assert all(x.shape==(len(expected),len(w)) and np.isfinite(x).all() for x in v.values())
        assert np.all(v["prcp"]>=0) and np.all(v["tmax"]>=v["tmin"])
        records.extend({"date":date,"precipMm":float(v["prcp"][i]@w),"tminC":float(v["tmin"][i]@w),"tmaxC":float(v["tmax"][i]@w)} for i,date in enumerate(expected))
        shutil.copyfile(directory/file,OUT/file)
    raw=(directory/"usgs-daily.json").read_bytes()
    assert hashlib.sha256(raw).hexdigest()==source_meta["usgs-daily.json"]["sha256"]
    shutil.copyfile(directory/"usgs-daily.json",OUT/"usgs-daily.json")
    shutil.copyfile(directory/"source-metadata.json",OUT/"source-metadata.json")
    print("E_F05_PINNED_INPUT_PASS",len(records),flush=True)
    return records
if pathlib.Path("pinned-input").is_dir():
    rows=read_pinned_inputs()
else:
    rows=[]
    with tempfile.TemporaryDirectory() as tmp:
        for month in [5,6,7]:
            name=f"ncdd-2020{month:02d}-grd-scaled.nc"
            path=pathlib.Path(tmp)/name
            url=f"https://noaa-nclimgrid-daily-pds.s3.amazonaws.com/access/grids/2020/{name}"
            acquire(url,path,512*1024*1024)
            with xr.open_dataset(path,decode_times=True) as ds:
                print("E_F05_NOAA_SCHEMA",dict(ds.sizes),{k:str(ds[k].attrs.get("units")) for k in ["prcp","tmin","tmax"]},flush=True)
                monthrows,detail=weighted_grid(ds,polygon)
            expected=[str(d) for d in DATES if d.month==month];assert [x["date"] for x in monthrows]==expected
            save_json(OUT/f"noaa-native-subset-2020{month:02d}.json",detail);rows+=monthrows
            path.unlink()
    assert [x["date"] for x in rows]==[str(d) for d in DATES]
    url="https://waterservices.usgs.gov/nwis/dv/?format=json&sites=02085000&startDT=2020-05-01&endDT=2020-07-31&parameterCd=00060&statCd=00003"
    acquire(url,OUT/"usgs-daily.json",8*1024*1024)

# Reject any precipitation in an intersecting grid cell with Tmin <= 0 C.
# Dry frost does not add snow mass; frozen-soil effects remain outside this benchmark.
wet_freezing=0;dry_freezing=0
for month in [5,6,7]:
    detail=json.loads((OUT/f"noaa-native-subset-2020{month:02d}.json").read_text())
    p=np.array(detail["variables"]["prcp"]["values"]);lo=np.array(detail["variables"]["tmin"]["values"])
    wet_freezing+=int(np.count_nonzero((p>0)&(lo<=0)))
    dry_freezing+=int(np.count_nonzero((p==0)&(lo<=0)))
print("E_F05_PHASE_SCREEN",{"wetFreezingCellDays":wet_freezing,"dryFreezingCellDays":dry_freezing},flush=True)
assert wet_freezing==0,"wet freezing requires snow process"
assert [x["date"] for x in rows]==[str(d) for d in DATES]
ts=json.loads((OUT/"usgs-daily.json").read_text())["value"]["timeSeries"];assert len(ts)==1
s=ts[0];assert s["sourceInfo"]["siteCode"][0]["value"]==SITE
assert s["variable"]["variableCode"][0]["value"]=="00060" and s["variable"]["unit"]["unitCode"] in ["ft3/s","ft^3/s","cfs"]
obs={}
for v in s["values"]:
    for x in v["value"]:
        date=x["dateTime"][:10];q=float(x["value"])
        assert date not in obs and math.isfinite(q) and q>=0 and "A" in x["qualifiers"]
        obs[date]={"observedM3S":q*.028316846592,"dateTimeAsProvided":x["dateTime"],"qualifiers":x["qualifiers"]}
assert sorted(obs)==[str(d) for d in DATES]
for x in rows:
    x.update(obs[x["date"]])
    x["et0Mm"]=reference_et(dt.date.fromisoformat(x["date"]),polygon.centroid.y,x["tminC"],x["tmaxC"])
factor=AREA/1000/86400
# Freeze the model after calibration only; July never enters ranking.
params_list=list(itertools.product([50.,100.,200.,400.],[0.,.05,.15,.3],[.01,.04,.1,.2],[.02,.05,.15,.4]))
cal_ob=[x["observedM3S"] for x in rows[W:N]]
best=None
for params in params_list:
    pred,res=simulate(rows[:N],params)
    m=metrics(cal_ob,[x["simMm"]*factor for x in pred[W:N]])
    key=(m["nse"],tuple(-p for p in params))
    if best is None or key>best[0]: best=(key,params,m)
params=best[1];pred,residual=simulate(rows,params)
assert pred[:N]==simulate(rows[:N],params)[0],"holdout leakage"
for x,y in zip(rows,pred): x.update(y,simM3S=y["simMm"]*factor,period="warmup" if x["date"]<"2020-06-01" else "calibration" if x["date"]<"2020-07-01" else "holdout")
base=float(np.mean(cal_ob))
out=metrics([x["observedM3S"] for x in rows[N:]],[x["simM3S"] for x in rows[N:]])
baseline=metrics([x["observedM3S"] for x in rows[N:]],[base]*len(rows[N:]))
report={"schema":"e-f05-observed-daily-reference-v1","site":SITE,"gaugeAreaM2":AREA,"precipSource":"NOAA nClimGrid-Daily scaled gridded station-interpolated estimates, fractional overlap on NLDI polygon","periods":{"warmup":"2020-05","calibration":"2020-06","holdout":"2020-07"},"candidateCount":len(params_list),"params":{"soilCapacityMm":params[0],"quickFraction":params[1],"percolationCoefficient":params[2],"groundwaterDailyFraction":params[3]},"calibration":best[2],"holdout":out,"calibrationMeanBaselineHoldout":baseline,"maxDailyResidualMm":max(abs(x["dailyResidualMm"]) for x in rows),"cumulativeResidualMm":residual,"dateCaveat":"date-label matching only; source precipitation observation day and station-local discharge averaging window not asserted identical","phaseScreen":{"wetFreezingCellDays":wet_freezing,"dryFreezingCellDays":dry_freezing,"initialSnowAssumption":"zero; frozen-ground effects unmodeled"},"scope":"isolated exploratory warm-season bucket reference, not native solver or scientific acceptance; ET0 estimated, no measured soil/groundwater fit, no managed withdrawals, no spatial routing, short holdout; NOAA gridded values not directly measured basin precipitation; original monthly sources identified by SHA, selected native cell values retained"}
save_json(OUT/"report.json",report)
with (OUT/"daily.csv").open("w",newline="") as f:
    w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
fig,ax=plt.subplots(figsize=(11,4));ax.plot([x["observedM3S"] for x in rows],label="USGS observed");ax.plot([x["simM3S"] for x in rows],label="isolated simulated");ax.axvspan(N-0.5,len(rows)-.5,alpha=.12,label="July holdout");ax.axvline(W-.5,ls="--");ax.set_ylabel("Daily mean discharge (m³/s)");ax.set_xlabel("Days from May 1, 2020");ax.legend();fig.tight_layout();fig.savefig(OUT/"hydrograph.png",dpi=150);plt.close(fig)
print("E_F05_OBSERVED_REFERENCE_RESULT",json.dumps(report,allow_nan=False),flush=True)
