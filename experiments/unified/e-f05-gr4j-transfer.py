"""Independent CAMELS-US daily reference: preselected geography, frozen holdout.
NCAR CAMELS v1.2 DOI 10.5065/D6MW2F4D, attributes 10.5065/D6G73C3Q.
CC BY 4.0; Daymet basin estimates, USGS measured discharge.
"""
import csv,datetime as dt,hashlib,io,itertools,json,math,pathlib,re,urllib.request,zipfile
import numpy as np
import importlib.util
from collections import Counter
OUT=pathlib.Path("e-f05-gr4j-transfer");OUT.mkdir(exist_ok=True)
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
assert eligible[0]["gauge"]=="02077200"
chosen=eligible[1];gauge=chosen["gauge"];assert gauge!="02077200"
save("selection.json",{"rule":"second nearest to 35.97,-79.09 (exclude Hyco), 100–300 km2, frac_snow<=0.05; no flow inspected","eligibleCount":len(eligible),"selected":chosen,"eligible":eligible})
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
    f=[n for n in namesz if "/basin_mean_forcing/daymet/" in n.lower() and n.split("/")[-1]==gauge+"_lump_cida_forcing_leap.txt"]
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
dates=[dt.date(2000,1,1)+dt.timedelta(days=i) for i in range((dt.date(2014,1,1)-dt.date(2000,1,1)).days)]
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

# No calibration on target basin, all parameter choices frozen before source retrieval.
spec=importlib.util.spec_from_file_location("gr4j",pathlib.Path(__file__).with_name("e-f05-gr4j-benchmark.py"))
gr=importlib.util.module_from_spec(spec);spec.loader.exec_module(gr)
par=(100.,0.,20.,1.1)
p=np.array([x["p"] for x in rows]);pet=np.array([x["et0"] for x in rows]);obs=np.array([x["obs"] for x in rows])
out,state=gr.simulate(p,pet,par)
factor=chosen["areaKm2"]*1e6/1000/86400
pred=out[:,0]*factor
assert np.isfinite(out).all() and np.min(out[:,:5])>=-1e-10
assert np.max(np.abs(out[:,7]))<1e-8 and np.max(np.abs(np.cumsum(out[:,7])))<1e-7
a,mid=gr.simulate(p[:2560],pet[:2560],par);b,_=gr.simulate(p[2560:],pet[2560:],par,mid)
assert np.array_equal(out,np.vstack([a,b]))
# Compare with two previously frozen bucket models, no parameter selection.
def bucket(cap,quick,perc,k,threshold):
    soil=.5*cap;ground=10.;snow=0.;out=[]
    for x in rows:
        pp,t,et=x["p"],x["tmean"],x["et0"]
        solid=pp if t<=0 else 0.;snow+=solid;melt=min(snow,max(0.,3.*t));snow-=melt
        liquid=pp-solid+melt;direct=liquid*quick*(soil/cap)**2;soil+=liquid-direct
        overflow=max(0.,soil-cap);soil-=overflow
        evap=min(soil,et*min(1.,soil/(cap*threshold)));soil-=evap
        recharge=soil*perc*(soil/cap);soil-=recharge;ground+=recharge
        base=ground*k*ground/(ground+50.);ground-=base
        out.append((direct+overflow+base)*factor)
    return np.array(out)
# Frozen original state-dependent reference; do not claim exact selected-ET replay.
old=bucket(200.,.3,.01,.02,1.)
periods={"2001_04":(366,1827),"2005_08":(1827,3288),"2009_13":(3288,5114),"all2001_13":(366,5114)}
report={"schema":"e-f05-gr4j-spatial-transfer-v1","selected":chosen,"forcingAreaM2":area,"areaKm2":chosen["areaKm2"],"params":par,"days":len(rows),"flags":flags,"scope":"second eligible CAMELS basin, 2000 warmup; no target parameter calibration; retrospective spatial transfer; no independent soil or native acceptance","models":{},"maxDailyResidualMm":float(np.max(np.abs(out[:,7]))),"maxCumulativeResidualMm":float(np.max(np.abs(np.cumsum(out[:,7])))),"restartExact":True}
for name,q in [("GR4J",pred),("frozenBucket",old)]:
    report["models"][name]={k:gr.metrics(obs[a:b],q[a:b]) for k,(a,b) in periods.items()}
report["screen"]={k:{"positiveNSE":v["nse"]>0,"positiveKGE":v["kge"]>0,"absoluteBiasBelow20Percent":abs(v["biasPercent"])<20} for k,v in report["models"]["GR4J"].items()}
save("report.json",report)
with (OUT/"daily.csv").open("w",newline="") as f:
    w=csv.writer(f);w.writerow(["date","precipMm","PETMm","observedM3S","GR4JM3S","bucketM3S","soilMm","routingMm","residualMm"])
    for i,x in enumerate(rows):w.writerow([x["date"],p[i],pet[i],obs[i],pred[i],old[i],out[i,2],out[i,3],out[i,7]])
print(json.dumps(report,allow_nan=False),flush=True)
