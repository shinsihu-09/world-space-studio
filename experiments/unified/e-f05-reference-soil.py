"""F05 independent point-scale diagnostic; no change to native world or shared state."""
import argparse, datetime as dt, hashlib, json, math, pathlib, statistics, zipfile
P=argparse.ArgumentParser();P.add_argument('source_zip');P.add_argument('output');a=P.parse_args()
source=pathlib.Path(a.source_zip).read_bytes();assert hashlib.sha256(source).hexdigest()=='e59526ef626032dda36321ee010877d1d9969d8bafb9fd35ff31436974218916'
with zipfile.ZipFile(a.source_zip) as z:
    raw=z.read('crn-hourly.txt');meta=json.loads(z.read('source-metadata.json'))
assert hashlib.sha256(raw).hexdigest()==meta['crn-hourly.txt']['sha256']
start=dt.datetime(2020,7,1,1);end=dt.datetime(2020,7,8)
rows=[]
for line in raw.decode().splitlines():
    x=line.split();assert len(x)==38
    t=dt.datetime.strptime(x[1]+x[2],'%Y%m%d%H%M')
    if start<=t<=end:
        assert x[0]=='03758' and x[14]=='0'
        rain,solar=float(x[12]),float(x[13]);vwc=list(map(float,x[28:33]))
        assert 0<=rain<=1000 and 0<=solar<=1500 and all(0<=v<=1 for v in vwc)
        rows.append((t,rain,solar,vwc))
assert len(rows)==168 and all(r[0]==start+dt.timedelta(hours=i) for i,r in enumerate(rows))
# Sensor depths inside assumed layers; not a measured soil profile.
depths=[5,10,20,50,100];edges=[0,.075,.15,.35,.75,1.25]
thickness=[1000*(b-a) for a,b in zip(edges,edges[1:])];porosity=.45
cap=[porosity*d for d in thickness];initial=rows[0][3]
w=[v*d for v,d in zip(initial,thickness)];assert all(0<=v<=c for v,c in zip(w,cap))
surface=ground=0.;initial_stock=math.fsum(w);ledger=dict(rain=0.,evap=0.,transpiration=0.,runoff=0.,baseflow=0.)
root=[.45,.25,.15,.1,.05];cover=.65;max_residual=0.;pairs=[]
for t,rain,solar,obs in rows[1:]:
    means=[[] for _ in depths];demand=.35*solar*3600/2.45e6/60
    for k in range(60):
        before=math.fsum([surface,ground,*w]);r=rain/60;surface+=r
        inf=min(surface,max(0,cap[0]-w[0]),4*(1+.8*cover)*(1-.8*w[0]/cap[0])/60);surface-=inf;w[0]+=inf
        for j,rate in enumerate([2,1,.5,.4]):
            q=min(w[j],max(0,cap[j+1]-w[j+1]),rate*w[j]/cap[j]/60);w[j]-=q;w[j+1]+=q
        q=min(w[-1],.4*w[-1]/cap[-1]/60);w[-1]-=q;ground+=q
        e=min(surface,demand*(1-cover));surface-=e;top=min(w[0],demand*(1-cover)-e);w[0]-=top;e+=top
        tr=0.
        for j,f in enumerate(root):
            q=min(w[j],demand*cover*f);w[j]-=q;tr+=q
        runoff=max(0,surface-1);surface-=runoff
        base=ground*(-math.expm1(-.05/60));ground-=base
        after=math.fsum([surface,ground,*w]);res=after-math.fsum([before,r,-e,-tr,-runoff,-base]);max_residual=max(max_residual,abs(res))
        assert abs(res)<1e-9 and all(0<=v<=c+1e-10 for v,c in zip(w,cap)) and min(surface,ground)>=0 and e+tr<=demand+1e-10
        for key,val in zip(ledger,[r,e,tr,runoff,base]):ledger[key]+=val
        for j in range(5):means[j].append(w[j]/thickness[j])
    pairs.append(dict(endUtc=t.isoformat()+'Z',observed=obs,model=[statistics.mean(x) for x in means],persistence=initial))
final=math.fsum([surface,ground,*w]);res=final-math.fsum([initial_stock,ledger['rain'],-ledger['evap'],-ledger['transpiration'],-ledger['runoff'],-ledger['baseflow']]);assert abs(res)<1e-8
metrics=[]
for j,d in enumerate(depths):
    errs=[p['model'][j]-p['observed'][j] for p in pairs];baseline=[p['persistence'][j]-p['observed'][j] for p in pairs]
    metrics.append(dict(depthCm=d,n=len(errs),mae=statistics.mean(map(abs,errs)),bias=statistics.mean(errs),persistenceMae=statistics.mean(map(abs,baseline))))
report=dict(schema='e-f05-point-reference-v1',station='03758',sourceHash=meta['crn-hourly.txt']['sha256'],initialHour=start.isoformat()+'Z',steps=167*60,layerEdgesM=edges,porosityAssumed=porosity,coverAssumed=cover,solarDemandFractionAssumed=.35,initialVwc=initial,metrics=metrics,ledgerMm=ledger,initialStockMm=initial_stock,finalStockMm=final,residualMm=res,maxStepResidualMm=max_residual,pairs=pairs,scope='first hourly mean used as initial state; subsequent hourly rain and QC solar are measured, demand is assumed; layer means vs point sensor means, no fitting or full native validation; no discharge prediction')
pathlib.Path(a.output).write_text(json.dumps(report,indent=2));print('E_F05_POINT_REFERENCE_PASS',json.dumps({k:v for k,v in report.items() if k!='pairs'}))
