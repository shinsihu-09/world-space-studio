"""F05 forensic replay of frozen daily reference, no new fit or holdout tuning."""
import csv,json,math,hashlib,pathlib,datetime as dt,urllib.request
import numpy as np
from shapely.geometry import shape,Point
from shapely.ops import transform
from pyproj import Transformer
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
OUT=pathlib.Path("e-f05-flow-diagnostics");OUT.mkdir(exist_ok=True)
def save(name,value):
    (OUT/name).write_text(json.dumps(value,indent=2,allow_nan=False))
def close(a,b):
    return math.isclose(a,b,rel_tol=1e-12,abs_tol=1e-8)
def mean(a):return math.fsum(a)/len(a)
def correlation(a,b):
    a=np.array(a);b=np.array(b)
    return float(np.corrcoef(a,b)[0,1]) if len(a)>2 and a.std()>0 and b.std()>0 else None
prev=json.loads(pathlib.Path("pinned-run/report.json").read_text())
assert prev["schema"]=="e-f05-observed-daily-reference-v1"
assert prev["periods"]=={"warmup":"2020-05","calibration":"2020-06","holdout":"2020-07"}
p=prev["params"];cap,quick,perc,k=[p[x] for x in ["soilCapacityMm","quickFraction","percolationCoefficient","groundwaterDailyFraction"]]
factor=prev["gaugeAreaM2"]/1000/86400
assert close(prev["gaugeAreaM2"],66*1609.344**2)
rows=list(csv.DictReader(pathlib.Path("pinned-run/daily.csv").open()))
assert len(rows)==92
soil,ground=cap*.5,10.
daily=[];max_replay=0.;max_balance=0.
for i,x in enumerate(rows):
    assert x["date"]==str(dt.date(2020,5,1)+dt.timedelta(days=i))
    rain,et,obs,old=[float(x[n]) for n in ["precipMm","et0Mm","observedM3S","simM3S"]]
    s0,g0=soil,ground
    direct=rain*quick;soil+=rain-direct
    overflow=max(0.,soil-cap);soil-=overflow
    evap=min(soil,et*soil/cap);soil-=evap
    recharge=soil*perc*(soil/cap);soil-=recharge;ground+=recharge
    base=ground*k;ground-=base
    q=direct+overflow+base
    residual=math.fsum([soil,ground,-s0,-g0,-rain,evap,q])
    errors=[abs(q*factor-old),abs(soil-float(x["soilMm"])),abs(ground-float(x["groundMm"])),abs(evap-float(x["actualEtMm"]))]
    assert all(e<=1e-10 for e in errors),"frozen replay differs"
    assert close(residual,0.) and min(soil,ground,q,evap)>=0
    max_replay=max(max_replay,*errors);max_balance=max(max_balance,abs(residual))
    daily.append({"date":x["date"],"period":x["period"],"rainMm":rain,"observedM3S":obs,"simM3S":q*factor,"directM3S":direct*factor,"overflowM3S":overflow*factor,"baseM3S":base*factor,"soilStartMm":s0,"soilEndMm":soil,"groundStartMm":g0,"groundEndMm":ground,"actualEtMm":evap,"rechargeMm":recharge,"residualMm":residual})
def summarize(rr):
    obs=mean([x["observedM3S"] for x in rr]);sim=mean([x["simM3S"] for x in rr])
    return {"days":len(rr),"observedMeanM3S":obs,"simMeanM3S":sim,"biasM3S":sim-obs,"meanDirectM3S":mean([x["directM3S"] for x in rr]),"meanOverflowM3S":mean([x["overflowM3S"] for x in rr]),"meanBaseM3S":mean([x["baseM3S"] for x in rr]),"excessM3":math.fsum((x["simM3S"]-x["observedM3S"])*86400 for x in rr),"precipMm":math.fsum(x["rainMm"] for x in rr),"actualEtMm":math.fsum(x["actualEtMm"] for x in rr)}
july=[x for x in daily if x["period"]=="holdout"]
dry=[x for x in july if x["rainMm"]==0];wet=[x for x in july if x["rainMm"]>0]
assert len(dry)+len(wet)==31 and dry and wet
lag=[]
for n in range(-3,4):
    pairs=[(july[i]["observedM3S"],july[i+n]["simM3S"]) for i in range(31) if 0<=i+n<31]
    lag.append({"simIndexMinusObservedIndexDays":n,"n":len(pairs),"correlation":correlation(*zip(*pairs)),"rmseM3S":math.sqrt(mean([(a-b)**2 for a,b in pairs]))})
# First seven days had zero modeled basin precipitation; no parameter is changed.
dry7=july[:7];assert all(x["rainMm"]==0 for x in dry7)
# Applicability screen: local CRN VWC is independent but outside basin and not same depth as bucket.
o=json.loads(pathlib.Path("pinned-observation/observations.json").read_text())
braw=pathlib.Path("pinned-basin/basin.geojson").read_bytes()
assert hashlib.sha256(braw).hexdigest()=="a954954f84760aaf2799e0ab99cd3afa76279537eb2246d08c3e854dba63c4ec"
poly=shape(json.loads(braw)["features"][0]["geometry"])
point=Point(o["crn"]["longitude"],o["crn"]["latitude"])
project=Transformer.from_crs(4326,32617,always_xy=True).transform
distance=transform(project,poly).distance(transform(project,point))
vwc=o["crn"]["utcDaily"];assert len(vwc)==7 and [x["dateUtc"] for x in vwc]==[x["date"] for x in dry7]
depths={}
for depth in ["5","10","20","50","100"]:
    vals=[x["vwcDailyMean"][depth] for x in vwc]
    assert all(x is not None and 0<=x<=1 for x in vals)
    depths[depth]={"startVwc":vals[0],"endVwc":vals[-1],"changeVwc":vals[-1]-vals[0],"validHours":sum(x["validHourlyCount"][depth] for x in vwc)}
soil_screen={"station":o["crn"]["name"],"longitude":point.x,"latitude":point.y,"insideOfficialBasin":poly.covers(point),"distanceToBasinM":distance,"depthCm":depths,"bucketSoilChangeMm":dry7[-1]["soilEndMm"]-dry7[0]["soilEndMm"],"qualification":"regional drying comparison only; outside basin, point VWC not comparable in magnitude to unknown effective bucket depth, UTC daily versus label-only alignment"}
# Explicit managed boundary adapter, all inputs m3/interval. No hidden correction.
def managed_step(storage,capacity,natural,divert_to_reservoir,release,withdraw_reservoir,withdraw_channel,external_return):
    v=(storage,capacity,natural,divert_to_reservoir,release,withdraw_reservoir,withdraw_channel,external_return)
    if not all(isinstance(x,(int,float)) and math.isfinite(x) and x>=0 for x in v):raise ValueError("missing/invalid managed boundary")
    if storage>capacity or divert_to_reservoir>natural:raise ValueError("invalid storage/diversion")
    available=math.fsum([storage,divert_to_reservoir])
    if release+withdraw_reservoir>available:raise ValueError("infeasible measured reservoir release/withdrawal")
    after=available-release-withdraw_reservoir
    spill=max(0.,after-capacity);after-=spill
    channel=math.fsum([natural,-divert_to_reservoir,release,spill,external_return])
    if withdraw_channel>channel:raise ValueError("infeasible measured channel withdrawal")
    outlet=channel-withdraw_channel
    residual=math.fsum([after,outlet,withdraw_channel,withdraw_reservoir,-storage,-natural,-external_return])
    assert close(residual,0.) and 0<=after<=capacity and outlet>=0
    return {"storageM3":after,"outletM3":outlet,"spillM3":spill,"withdrawalM3":withdraw_reservoir+withdraw_channel,"residualM3":residual}
assert managed_step(0,10,8,0,0,0,0,0)["outletM3"]==8
a=managed_step(6,10,9,6,1,0,1,2);assert a["storageM3"]==10 and a["spillM3"]==1 and a["outletM3"]==6
b=managed_step(8,10,4,4,3,2,1,0);assert b["storageM3"]==7 and b["outletM3"]==2
for args in [(0,10,4,5,0,0,0,0),(0,10,4,0,1,0,0,0),(0,10,4,0,0,0,5,0),(0,10,4,None,0,0,0,0),(0,10,4,0,0,0,0,float("nan"))]:
    try: managed_step(*args)
    except ValueError: pass
    else:raise AssertionError("bad managed input accepted")
rng=np.random.default_rng(20261201);state=20.;cumulative=0.;inflow=0.;outflow=0.;withdraw=0.;ret=0.;mx=0.
for i in range(1000):
    natural=float(rng.uniform(0,100));divert=natural*float(rng.uniform());available=state+divert
    release=available*float(rng.uniform(0,.4));take=(available-release)*float(rng.uniform(0,.3));return_flow=float(rng.uniform(0,2));bypass=natural-divert+release+max(0,available-release-take-100)+return_flow
    ch=bypass*float(rng.uniform(0,.5))
    z=managed_step(state,100,natural,divert,release,take,ch,return_flow);state=z["storageM3"];inflow+=natural;outflow+=z["outletM3"];withdraw+=z["withdrawalM3"];ret+=return_flow;mx=max(mx,abs(z["residualM3"]))
cumulative=math.fsum([state,outflow,withdraw,-20.,-inflow,-ret]);assert abs(cumulative)<=1e-8+1e-12*inflow
# Acquisition is bounded, separate from model test, explicit failure not replaced by guessed values.
sources={
    "ncdeq-2020-meeting.pdf":"https://www.ncwater.org/Eno_River_Management/docs/2020_eno_annual_meeting_report.pdf",
    "sciencebase-nldas-metadata.json":"https://www.sciencebase.gov/catalog/item/62fa7a89d34e25bd092879cc?format=json",
    "hillsborough-2020-plan.html":"https://www.ncwater.org/wudc/app/lwsp/report.php?pwsid=03-68-015&year=2020",
    "orange-alamance-2020-plan.html":"https://www.ncwater.org/wudc/app/lwsp/report.php?pwsid=03-68-020&year=2020"}
acquisition={}
for name,url in sources.items():
    try:
        with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"WorldSpaceStudio-research/1.0"}),timeout=15) as r:
            raw=r.read(8*1024*1024+1);assert 0<len(raw)<=8*1024*1024
            if name.endswith(".pdf"):assert raw.startswith(b"%PDF")
            elif name.endswith(".json"):assert isinstance(json.loads(raw),dict)
            (OUT/name).write_bytes(raw)
            acquisition[name]={"status":"retrieved_unreviewed","url":url,"finalUrl":r.geturl(),"bytes":len(raw),"sha256":hashlib.sha256(raw).hexdigest(),"retrievedUtc":dt.datetime.now(dt.timezone.utc).isoformat()}
    except Exception as e: acquisition[name]={"status":"unavailable","url":url,"error":type(e).__name__+": "+str(e)[:400]}
    print("E_F05_EXTERNAL_SOURCE",name,acquisition[name],flush=True)
save("acquisition.json",acquisition)
report={"schema":"e-f05-frozen-forensic-v1","frozenParams":p,"noRecalibration":True,"replayRows":len(daily),"maxReplayResidual":max_replay,"maxDailyWaterResidualMm":max_balance,"monthSummary":{s:summarize([x for x in daily if x["period"]==s]) for s in ["warmup","calibration","holdout"]},"julyDry":summarize(dry),"julyWet":summarize(wet),"julyDryFirst7":{"summary":summarize(dry7),"observedFirstLastM3S":[dry7[0]["observedM3S"],dry7[-1]["observedM3S"]],"simFirstLastM3S":[dry7[0]["simM3S"],dry7[-1]["simM3S"]]},"lagDiagnosticOnly":lag,"soilApplicability":soil_screen,"managedAdapter":{"syntheticIntervals":1000,"maxIntervalResidualM3":mx,"cumulativeResidualM3":cumulative,"actualManagedReplay":"BLOCKED: dated upstream releases, reservoir storage/diversion, withdrawals and returns not verified; no inferred residual used as flux"},"scientificStatus":"FAIL remains; managed basin confounder and structural diagnostics, not a repaired hydrological prediction","sourceAcquisition":acquisition}
save("report.json",report)
with (OUT/"frozen-components.csv").open("w",newline="") as f:
    w=csv.DictWriter(f,fieldnames=list(daily[0]));w.writeheader();w.writerows(daily)
fig,ax=plt.subplots(figsize=(11,4));x=np.arange(len(july));ax.stackplot(x,[v["baseM3S"] for v in july],[v["directM3S"] for v in july],[v["overflowM3S"] for v in july],labels=["Simulated baseflow","Simulated direct","Simulated overflow"],alpha=.55);ax.plot(x,[v["observedM3S"] for v in july],color="black",label="Observed USGS");ax.set_ylabel("Daily mean discharge m³/s");ax.set_xlabel("July 2020, day index starting 0");ax.legend();fig.tight_layout();fig.savefig(OUT/"july-flow-components.png",dpi=150);plt.close(fig)
print("E_F05_FORENSIC_RESULT",json.dumps(report,allow_nan=False),flush=True)
