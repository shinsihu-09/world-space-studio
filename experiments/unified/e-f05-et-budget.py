"""F05: frozen replay and predeclared ET structure comparison; no old/new holdout tuning."""
import csv,datetime as dt,hashlib,itertools,json,math,pathlib
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
OUT=pathlib.Path("e-f05-et-budget");OUT.mkdir(exist_ok=True)
P=pathlib.Path("pinned-camels")
old=json.loads((P/"report.json").read_text());assert old["selectedBasin"]["gauge"]=="02077200"
def save(name,v):(OUT/name).write_text(json.dumps(v,indent=2,allow_nan=False))
for name,sha in [("forcing.txt","e9e1f32646db6ef21669e2b5f67eddaf4b91d3956f62078f5d715c42e8357416"),("flow.txt","38f17b4fe254b72e0b76f35b7572e7c70465635419c46642850a94a5d824d9a9")]:
    assert hashlib.sha256((P/name).read_bytes()).hexdigest()==sha
lines=(P/"forcing.txt").read_text().splitlines();lat,elev,forcing_area=map(float,lines[:3]);header=lines[3].split()
f={}
for line in lines[4:]:
    v=dict(zip(header,line.split()));d=dt.date(int(v["Year"]),int(v["Mnth"]),int(v["Day"]));assert d not in f
    f[d]=[float(v[x]) for x in ["prcp(mm/day)","tmin(C)","tmax(C)","srad(W/m2)","dayl(s)"]]
q={}
for line in (P/"flow.txt").read_text().splitlines():
    g,y,m,d,v,flag=line.split();assert g=="02077200";date=dt.date(int(y),int(m),int(d));assert date not in q;q[date]=(float(v),flag)
dates=[dt.date(2000,1,1)+dt.timedelta(days=i) for i in range((dt.date(2014,1,1)-dt.date(2000,1,1)).days)]
factor=old["flowAreaKm2"]*1e6/1000/86400
def pet(d,lo,hi,srad,dayl):
    t=(lo+hi)/2;phi=math.radians(lat);j=d.timetuple().tm_yday
    dr=1+.033*math.cos(2*math.pi*j/365);delta=.409*math.sin(2*math.pi*j/365-1.39)
    ws=math.acos(max(-1,min(1,-math.tan(phi)*math.tan(delta))))
    ra=24*60/math.pi*.0820*dr*(ws*math.sin(phi)*math.sin(delta)+math.cos(phi)*math.cos(delta)*math.sin(ws))
    hs=max(0,.0023*(t+17.8)*math.sqrt(hi-lo)*.408*ra)
    # Daymet daytime mean shortwave W/m2 * daylight seconds -> MJ/m2/day.
    rs=srad*dayl/1e6
    slope=4098*(.6108*math.exp(17.27*t/(t+237.3)))/(t+237.3)**2
    gamma=.000665*101.3*((293-.0065*elev)/293)**5.26
    mak=max(0,.61*slope/(slope+gamma)*rs/2.45-.12)
    return hs,mak
rows=[];flags={}
for d in dates:
    rain,lo,hi,srad,dayl=f[d];flow,flag=q[d]
    assert all(math.isfinite(x) for x in [rain,lo,hi,srad,dayl,flow]) and rain>=0 and -70<=lo<=hi<=65 and 0<=srad<=1500 and 0<dayl<=86400 and flow>=0 and flag in ["A","A:e"],(d,flag)
    flags[flag]=flags.get(flag,0)+1
    hs,mak=pet(d,lo,hi,srad,dayl)
    rows.append((rain,(lo+hi)/2,hs,mak,flow*.028316846592))
arr=np.array(rows);obs=arr[:,4];yr=np.array([d.year for d in dates]);cal=(yr>=2001)&(yr<=2004);oldhold=(yr>=2005)&(yr<=2008);hold=yr>=2009;endcal=int(np.flatnonzero(cal)[-1])+1
grid=np.array(list(itertools.product([50.,100.,200.,400.],[0.,.05,.15,.3],[.01,.04,.1,.2],[.02,.05,.15,.4])))
def simulate(rr,params,method,threshold):
    cap,quick,perc,k=np.atleast_2d(params).T
    soil=.5*cap;ground=np.full(len(cap),10.);snow=np.zeros(len(cap));initial=soil+ground+snow
    cum_p=0.;cum_out=np.zeros(len(cap));mx=0.;out=[]
    for p,t,hs,mk,_ in rr:
        before=soil+ground+snow
        solid=p if t<=0 else 0.;snow+=solid;melt=np.minimum(snow,max(0.,3.*t));snow-=melt
        liquid=p-solid+melt;direct=liquid*quick*(soil/cap)**2;soil+=liquid-direct
        overflow=np.maximum(0.,soil-cap);soil-=overflow
        demand=hs if method=="HS" else mk
        stress=soil/cap if threshold==1 else np.minimum(1.,soil/(cap*threshold))
        evap=np.minimum(soil,demand*stress);soil-=evap
        recharge=soil*perc*(soil/cap);soil-=recharge;ground+=recharge
        base=ground*k;base=base*ground/(ground+50.);ground-=base
        qq=direct+overflow+base;storage=soil+ground+snow
        residual=storage-before-p+evap+qq
        assert np.all(np.abs(residual)<=1e-8+1e-12*np.maximum(1.,before+p))
        assert np.all(np.isfinite(storage+qq)) and np.all(soil>=0) and np.all(soil<=cap) and np.all(ground>=0) and np.all(snow>=0) and np.all(qq>=0) and np.all(evap<=demand+1e-12)
        cum_p+=p;cum_out+=evap+qq;mx=max(mx,float(np.max(np.abs(residual))))
        out.append(np.stack([qq,evap,soil,ground,snow,storage,direct,base,overflow],axis=-1))
    cum=soil+ground+snow-initial-cum_p+cum_out
    assert np.all(np.abs(cum)<=1e-8+1e-12*np.maximum(1.,initial+cum_p))
    return np.array(out),mx,float(np.max(np.abs(cum)))
def metric(o,s):
    r=float(np.corrcoef(o,s)[0,1]) if s.std()>0 else None;beta=float(s.mean()/o.mean());alpha=float(s.std()/o.std())
    return {"n":len(o),"nse":float(1-np.sum((s-o)**2)/np.sum((o-o.mean())**2)),"kge":None if r is None else 1-math.sqrt((r-1)**2+(alpha-1)**2+(beta-1)**2),"biasPercent":100*(beta-1),"rmseM3S":float(np.sqrt(np.mean((s-o)**2)))}
params=np.array(old["variants"]["state-dependent"]["parameters"])
frozen,mx,cum=simulate(arr,params,"HS",1.)
prior=list(csv.DictReader((P/"daily.csv").open()));assert len(prior)==3288
assert all(x["date"]==str(dates[i]) for i,x in enumerate(prior))
replay=float(np.max(np.abs(frozen[:len(prior),0,0]*factor-np.array([float(x["stateDependentM3S"]) for x in prior]))))
assert replay<=1e-10,replay
print("E_F05_ET_REPLAY",replay,flush=True)
# Exercise snow/thaw, overflow, dry evaporation, and conservation for each ET form.
toy=np.array([[10.,-5.,0.,0.,0.],[0.,10.,0.,0.,0.],[500.,20.,0.,0.,0.],[0.,20.,30.,30.,0.]])
for method in ["HS","Makkink"]:
    for th in [.35,.6,1.]:
        out,_,_=simulate(toy,grid[:2],method,th);assert np.all(out[0,:,4]==10) and np.all(out[1,:,4]==0) and np.all(out[2,:,8]>0)
def score(p):
    ss=p*factor;o=obs[cal];beta=ss.mean(axis=0)/o.mean();alpha=ss.std(axis=0)/o.std()
    centered=ss-ss.mean(axis=0);den=np.sqrt((centered**2).sum(axis=0)*np.sum((o-o.mean())**2))
    r=np.divide(((o-o.mean())[:,None]*centered).sum(axis=0),den,out=np.full(len(beta),-1.),where=den>0)
    return 1-np.sqrt((r-1)**2+(alpha-1)**2+(beta-1)**2)
specs=[]
for method in ["HS","Makkink"]:
    for th in [1.,.6,.35]:
        p,_,_=simulate(arr[:endcal],grid,method,th)
        kge=score(p[cal[:endcal],:,0]);idx=int(np.argmax(kge))
        specs.append((float(kge[idx]),method,th,grid[idx].tolist()))
# Final selection is made before simulating any candidate on holdout.
selected=max(specs,key=lambda x:x[0]);print("E_F05_ET_SELECTED",json.dumps(selected),flush=True)
models={};preds={}
def record(name,p,m,th):
    full,mx,cum=simulate(arr,np.array(p),m,th);z=full[:,0,:]
    assert np.array_equal(full[:endcal],simulate(arr[:endcal],np.array(p),m,th)[0])
    s=z[:,0]*factor
    budgets=[]
    for y in range(2000,2014):
        i=np.flatnonzero(yr==y);start=(p[0]*.5+10) if i[0]==0 else z[i[0]-1,5];delta=float(z[i[-1],5]-start)
        pp=float(arr[i,0].sum());qq=float(z[i,0].sum());et=float(z[i,1].sum());oq=float(obs[i].sum()/factor)
        assert abs(pp-qq-et-delta)<=1e-8+1e-12*pp
        budgets.append({"year":y,"precipMm":pp,"simRunoffMm":qq,"observedRunoffMm":oq,"simETMm":et,"storageChangeMm":delta,"observedPminusQMm":pp-oq,"HS_PETMm":float(arr[i,2].sum()),"Makkink_PETMm":float(arr[i,3].sum())})
    models[name]={"params":p,"petMethod":m,"stressThreshold":th,"calibration":metric(obs[cal],s[cal]),"exposed2005_08":metric(obs[oldhold],s[oldhold]),"holdout2009_13":metric(obs[hold],s[hold]),"maxDailyResidualMm":mx,"maxCumulativeResidualMm":cum,"annualBudget":budgets}
    preds[name]=z
record("frozen_old",params.tolist(),"HS",1.)
for _,m,th,p in specs:record(f"{m}_{th}",p,m,th)
key=f"{selected[1]}_{selected[2]}"
report={"schema":"e-f05-et-budget-v1","site":"02077200","days":len(rows),"flowFlags":flags,"oldReplayMaxM3S":replay,"periods":{"warmup":"2000","calibration":"2001–2004","exposed":"2005–2008","newHoldout":"2009–2013","excluded2014":"92 missing flow days"},"selection":"max calibration KGE, no holdout used","selected":key,"candidateCount":len(grid)*6,"models":models,"baseline":metric(obs[hold],np.full(int(hold.sum()),obs[cal].mean())),"scope":"Conceptual ET stress, Hargreaves or Makkink 1957 potential ET (USDA Gao et al. 2017), actual ET capped by available soil water. P-Q includes storage changes and other fluxes, not measured actual ET. No native model acceptance; independent NLDAS acquisition separate."}
save("report.json",report)
with (OUT/"daily-budget.csv").open("w",newline="") as f:
    w=csv.writer(f);w.writerow(["date","precipMm","HS_PETMm","Makkink_PETMm","observedM3S","frozenQm3s","frozenETmm","frozenSoilMm","selectedQm3s","selectedETmm","selectedSoilMm"])
    for i,d in enumerate(dates):w.writerow([str(d),arr[i,0],arr[i,2],arr[i,3],obs[i],preds["frozen_old"][i,0]*factor,preds["frozen_old"][i,1],preds["frozen_old"][i,2],preds[key][i,0]*factor,preds[key][i,1],preds[key][i,2]])
fig,ax=plt.subplots(figsize=(11,4));x=np.array(dates)[hold];ax.plot(x,obs[hold],label="USGS observed",lw=.8);ax.plot(x,preds["frozen_old"][hold,0]*factor,label="Frozen old",lw=.8);ax.plot(x,preds[key][hold,0]*factor,label=key,lw=.8);ax.set_ylabel("Daily mean m3/s");ax.legend();fig.tight_layout();fig.savefig(OUT/"new-holdout.png",dpi=140);plt.close(fig)
print("E_F05_ET_RESULT",json.dumps({"days":len(rows),"selected":key,"models":{k:{x:v[x] for x in ["calibration","holdout2009_13","maxDailyResidualMm","maxCumulativeResidualMm"]} for k,v in models.items()},"oldReplayMaxM3S":replay}),flush=True)
