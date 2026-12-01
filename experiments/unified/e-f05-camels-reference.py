"""Independent CAMELS-US daily reference: preselected geography, frozen holdout.
NCAR CAMELS v1.2 DOI 10.5065/D6MW2F4D, attributes 10.5065/D6G73C3Q.
CC BY 4.0; Daymet basin estimates, USGS measured discharge.
"""
import csv,datetime as dt,hashlib,io,itertools,json,math,pathlib,re,urllib.request,zipfile
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
OUT=pathlib.Path("e-f05-camels-reference");OUT.mkdir(exist_ok=True)
ROOT="https://zenodo.org/records/15529996/files/"
META={}
def save(name,obj):
    (OUT/name).write_text(json.dumps(obj,indent=2,allow_nan=False))
def fetch(name,md5):
    url=ROOT+name+"?download=1"
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"WorldSpaceStudio-research/1.0"}),timeout=60) as r:
        raw=r.read(2*1024*1024+1);assert 0<len(raw)<=2*1024*1024
        assert hashlib.md5(raw).hexdigest()==md5,name
        META[name]={"url":url,"finalUrl":r.geturl(),"bytes":len(raw),"md5":md5,"sha256":hashlib.sha256(raw).hexdigest(),"retrievedUtc":dt.datetime.now(dt.timezone.utc).isoformat()}
    (OUT/name).write_bytes(raw);save("sources.json",META)
    return {x["gauge_id"]:x for x in csv.DictReader(io.StringIO(raw.decode("utf-8-sig")),delimiter=";")}
topo=fetch("camels_topo.txt","0f6267838c40b1507b64582433bc0b8e")
clim=fetch("camels_clim.txt","67f22592f3fb72c57df81358ce68458b")
names=fetch("camels_name.txt","c96491b32c4df55a31bead7ceca7d64b")
assert len(topo)==len(clim)==len(names)==671
def distance(lat,lon):
    a,b=math.radians(lat),math.radians(35.97)
    v=math.sin((a-b)/2)**2+math.cos(a)*math.cos(b)*math.sin(math.radians(lon+79.09)/2)**2
    return 6371*2*math.asin(math.sqrt(v))
eligible=[]
for g,t in topo.items():
    c=clim[g]
    area=float(t["area_gages2"]);snow=float(c["frac_snow"]);lat=float(t["gauge_lat"]);lon=float(t["gauge_lon"])
    if 100<=area<=300 and 0<=snow<=.05:
        eligible.append({"gauge":g,"areaKm2":area,"fracSnow":snow,"lat":lat,"lon":lon,"distanceKm":distance(lat,lon),"name":names[g].get("gauge_name"),"huc":names[g].get("huc_02")})
eligible.sort(key=lambda x:(x["distanceKm"],x["gauge"]));assert eligible
chosen=eligible[0];gauge=chosen["gauge"]
save("selection.json",{"rule":"nearest to 35.97,-79.09, 100–300 km2, frac_snow<=0.05; no flow inspected","eligibleCount":len(eligible),"selected":chosen,"eligible":eligible})
print("E_F05_CAMELS_SELECTED",json.dumps(chosen),flush=True)
class RemoteZip(io.RawIOBase):
    # Bounded, no implicit full-archive download; archive CRC checked by zipfile.
    def __init__(self,url):
        self.url=url;self.pos=0;self.total_read=0;self.calls=0;self.length=None;self.etag=None
        self._get(0,1)
    def _get(self,start,n):
        assert 0<n<=32*1024*1024
        assert self.total_read+n<=64*1024*1024,"range byte budget"
        req=urllib.request.Request(self.url,headers={"Range":f"bytes={start}-{start+n-1}","Accept-Encoding":"identity","User-Agent":"WorldSpaceStudio-research/1.0"})
        with urllib.request.urlopen(req,timeout=90) as r:
            assert r.status==206,("range unsupported",r.status)
            m=re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)",r.headers.get("Content-Range",""))
            assert m and int(m[1])==start and int(m[2])==start+n-1,("range mismatch",r.headers.get("Content-Range"))
            size=int(m[3]);etag=r.headers.get("ETag")
            if self.length is None:self.length=size;self.etag=etag
            assert size==self.length and etag==self.etag,"archive changed"
            raw=r.read(n+1);assert len(raw)==n
        self.total_read+=n;self.calls+=1
        return raw
    def seekable(self):return True
    def readable(self):return True
    def tell(self):return self.pos
    def seek(self,offset,whence=0):
        pos=offset if whence==0 else self.pos+offset if whence==1 else self.length+offset
        assert pos>=0
        self.pos=pos;return pos
    def read(self,n=-1):
        if n<0:n=self.length-self.pos
        n=min(n,self.length-self.pos)
        if n<=0:return b""
        raw=self._get(self.pos,n);self.pos+=len(raw);return raw
archive=ROOT+"basin_timeseries_v1p2_metForcing_obsFlow.zip?download=1"
r=RemoteZip(archive)
with zipfile.ZipFile(r) as z:
    namesz=z.namelist()
    f=[n for n in namesz if "/daymet/" in n.lower() and n.split("/")[-1].startswith(gauge+"_") and n.endswith("_forcing_leap.txt")]
    q=[n for n in namesz if n.split("/")[-1]==gauge+"_streamflow_qc.txt"]
    assert len(f)==len(q)==1,(f,q)
    for kind,n in [("forcing",f[0]),("flow",q[0])]:
        info=z.getinfo(n);assert info.file_size<=8*1024*1024
        raw=z.read(info)
        (OUT/(kind+".txt")).write_bytes(raw)
        META[kind]={"archive":archive,"archivePublishedMD5":"8e9a466710e8270b58f01d332a87184f","archiveFullMD5Verified":False,"entry":n,"entryCRC32":format(info.CRC,"08x"),"entryCRCChecked":True,"bytes":len(raw),"sha256":hashlib.sha256(raw).hexdigest()}
META["range"]={"archiveBytes":r.length,"transferredBytes":r.total_read,"requests":r.calls,"etag":r.etag}
save("sources.json",META)
print("E_F05_CAMELS_SOURCE",json.dumps(META["range"]),flush=True)
lines=(OUT/"forcing.txt").read_text().splitlines()
latitude=float(lines[0]);elevation=float(lines[1]);area=float(lines[2])
assert area>0 and abs(latitude-chosen["lat"])<2
header=lines[3].split()
for name in ["Year","Mnth","Day","prcp(mm/day)","tmax(C)","tmin(C)"]:assert name in header,(name,header)
forcing={}
for line in lines[4:]:
    a=dict(zip(header,line.split()));date=dt.date(int(a["Year"]),int(a["Mnth"]),int(a["Day"]))
    assert date not in forcing
    forcing[date]=[float(a[x]) for x in ["prcp(mm/day)","tmin(C)","tmax(C)"]]
flow={}
for line in (OUT/"flow.txt").read_text().splitlines():
    a=line.split();assert len(a)==6 and a[0]==gauge
    date=dt.date(*map(int,a[1:4]));assert date not in flow
    flow[date]=(float(a[4]),a[5])
dates=[dt.date(2000,1,1)+dt.timedelta(days=i) for i in range((dt.date(2009,1,1)-dt.date(2000,1,1)).days)]
assert all(d in forcing and d in flow for d in dates),"date coverage"
def et0(d,lo,hi):
    j=d.timetuple().tm_yday;phi=math.radians(latitude)
    dr=1+.033*math.cos(2*math.pi*j/365);delta=.409*math.sin(2*math.pi*j/365-1.39)
    ws=math.acos(max(-1,min(1,-math.tan(phi)*math.tan(delta))))
    ra=24*60/math.pi*.0820*dr*(ws*math.sin(phi)*math.sin(delta)+math.cos(phi)*math.cos(delta)*math.sin(ws))
    return max(0,.0023*((hi+lo)/2+17.8)*math.sqrt(hi-lo)*.408*ra)
rows=[];flags={}
for d in dates:
    p,lo,hi=forcing[d];q,flag=flow[d]
    assert all(math.isfinite(v) for v in [p,lo,hi,q]) and p>=0 and -70<=lo<=hi<=65 and q>=0,(d,p,lo,hi,q,flag)
    assert flag.upper().startswith("A"),(d,flag)
    flags[flag]=flags.get(flag,0)+1
    rows.append({"date":str(d),"p":p,"tmean":(lo+hi)/2,"et0":et0(d,lo,hi),"obs":q*.028316846592})
# Use gauge-area for flow conversion; forcing area recorded separately.
factor=chosen["areaKm2"]*1e6/1000/86400
obs=np.array([x["obs"] for x in rows]);cal=np.array([2001<=d.year<=2004 for d in dates]);hold=np.array([2005<=d.year<=2008 for d in dates]);ncal=int(np.count_nonzero(cal));endcal=int(np.flatnonzero(cal)[-1])+1
grid=np.array(list(itertools.product([50.,100.,200.,400.],[0.,.05,.15,.3],[.01,.04,.1,.2],[.02,.05,.15,.4])))
def simulate(rr,params,variant):
    params=np.atleast_2d(params);cap,quick,perc,k=params.T
    soil=.5*cap;ground=np.full(len(cap),10.);snow=np.zeros(len(cap));initial=soil+ground+snow
    cum_p=0.;cum_out=np.zeros(len(cap));maxres=0.;out=[]
    for x in rr:
        p,t,et=x["p"],x["tmean"],x["et0"]
        before=soil+ground+snow
        solid=p if t<=0 else 0.
        snow+=solid;melt=np.minimum(snow,max(0.,3.*t));snow-=melt
        liquid=p-solid+melt
        frac=quick if variant=="fixed" else quick*(soil/cap)**2
        direct=liquid*frac;soil+=liquid-direct
        overflow=np.maximum(0.,soil-cap);soil-=overflow
        evap=np.minimum(soil,et*soil/cap);soil-=evap
        recharge=soil*perc*(soil/cap);soil-=recharge;ground+=recharge
        base=ground*k
        if variant=="state-dependent":base=ground*k*ground/(ground+50.)
        ground-=base;q=direct+overflow+base
        residual=soil+ground+snow-before-p+evap+q
        assert np.all(np.abs(residual)<=1e-8+1e-12*np.maximum(1.,before+p))
        assert np.all(np.isfinite(soil+ground+snow+q)) and np.all(soil>=0) and np.all(soil<=cap) and np.all(ground>=0) and np.all(snow>=0) and np.all(q>=0)
        maxres=max(maxres,float(np.max(np.abs(residual))))
        cum_p+=p;cum_out+=evap+q;out.append(q.copy())
    residual=soil+ground+snow-initial-cum_p+cum_out
    assert np.all(np.abs(residual)<=1e-8+1e-12*np.maximum(1.,initial+cum_p))
    return np.array(out),maxres,float(np.max(np.abs(residual)))
# Dry, snow, thaw, overflow, and water-balance controls.
test=[{"p":10.,"tmean":-5.,"et0":0.},{"p":0.,"tmean":10.,"et0":0.},{"p":500.,"tmean":20.,"et0":0.},{"p":0.,"tmean":20.,"et0":20.}]
for v in ["fixed","state-dependent"]:
    testq,_,_=simulate(test,grid[:2],v);assert np.all(testq>=0) and np.all(testq[2]>0)
def metric(o,s):
    m=float(o.mean());den=float(np.sum((o-m)**2))
    assert m>0 and den>0
    r=float(np.corrcoef(o,s)[0,1]) if s.std()>0 else None
    beta=float(s.mean()/m);alpha=float(s.std()/o.std())
    return {"n":len(o),"nse":float(1-np.sum((s-o)**2)/den),"kge":None if r is None else 1-math.sqrt((r-1)**2+(alpha-1)**2+(beta-1)**2),"biasPercent":100*(beta-1),"rmseM3S":float(np.sqrt(np.mean((s-o)**2)))}
models={};predictions={}
for v in ["fixed","state-dependent"]:
    pred,_,_=simulate(rows[:endcal],grid,v)
    pred=pred[cal[:endcal],:]*factor;o=obs[cal]
    scores=1-((pred-o[:,None])**2).sum(axis=0)/np.sum((o-o.mean())**2)
    idx=int(np.argmax(scores));params=grid[idx]
    q,day,cum=simulate(rows,params,v);s=q[:,0]*factor
    assert np.array_equal(q[:endcal],simulate(rows[:endcal],params,v)[0]),"holdout altered calibration"
    models[v]={"parameters":params.tolist(),"calibration":metric(obs[cal],s[cal]),"holdout":metric(obs[hold],s[hold]),"maxDailyResidualMm":day,"maxCumulativeResidualMm":cum}
    predictions[v]=s
# Selection frozen on calibration only. Both holdout outcomes reported.
selected=max(models,key=lambda x:models[x]["calibration"]["nse"])
baseline=metric(obs[hold],np.full(int(hold.sum()),obs[cal].mean()))
report={"schema":"e-f05-camels-reference-v1","selectedBasin":chosen,"forcingHeader":{"latitude":latitude,"elevationM":elevation,"areaAsProvidedM2":area},"flowAreaKm2":chosen["areaKm2"],"flowQualityFlags":flags,"days":len(rows),"warmup":"2000","calibration":"2001–2004","holdout":"2005–2008","parameterCandidatesPerVariant":len(grid),"variants":models,"selectedByCalibrationOnly":selected,"constantMeanBaseline":baseline,"scope":"Independent conceptual reference, not native world engine; simple degree-day snow, assumed initial stores, no measured soil moisture, no explicit reservoir operations; HCDN selection not proof of zero human impact. No F05 formal acceptance."}
save("report.json",report)
with (OUT/"daily.csv").open("w",newline="") as f:
    w=csv.writer(f);w.writerow(["date","precipMm","observedM3S","fixedM3S","stateDependentM3S","period"])
    for i,x in enumerate(rows):w.writerow([x["date"],x["p"],x["obs"],predictions["fixed"][i],predictions["state-dependent"][i],"holdout" if hold[i] else "calibration" if cal[i] else "warmup"])
fig,ax=plt.subplots(figsize=(12,4));ax.plot(np.array(dates)[hold],obs[hold],label="USGS observed",lw=.8);ax.plot(np.array(dates)[hold],predictions[selected][hold],label="Selected on calibration",lw=.8);ax.set_ylabel("Daily mean discharge (m³/s)");ax.legend();fig.tight_layout();fig.savefig(OUT/"holdout.png",dpi=140);plt.close(fig)
print("E_F05_CAMELS_RESULT",json.dumps(report,allow_nan=False),flush=True)
