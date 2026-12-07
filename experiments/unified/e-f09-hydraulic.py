"""F09 isolated Manning wide-sheet runoff diagnostic, not a full SWMM/HEC-RAS solver.
References: https://nepis.epa.gov/Exe/ZyPURL.cgi?Dockey=P100XBEB.TXT
https://www.hec.usace.army.mil/confluence/hmsdocs/hmstrm/transform/kinematic-wave-transform-model
"""
import argparse,csv,hashlib,io,json,math,pathlib,zipfile
import numpy as np
from numba import njit
TERRAIN_SHA='294b40179245f06cbdb2637517b7a5bfefc7872097f92703d819291caf499f0a'
CAMELS_SHA='3548473744371972d1b855bbaaff048ef25bd5f8edb12bd763ef2823a228bef5'
DX=200.; ROUGHNESS=.15; FLOOR=1e-5; OUTLET=.001

def pinned(path,digest):
    assert hashlib.sha256(path.read_bytes()).hexdigest()==digest
    z=zipfile.ZipFile(path);assert z.testzip() is None;return z

def load(terrain,camels):
    with pinned(terrain,TERRAIN_SHA) as z:
        old=json.loads(z.read('report.json'));assert old['geometryPassResearchScreen']
        for name,v in json.loads(z.read('sources.json')).items():assert hashlib.sha256(z.read(name)).hexdigest()==v['sha256']
        a=np.load(io.BytesIO(z.read('routing.npz')),allow_pickle=False);w=a['filled'].shape[1];elev=a['filled'].ravel();ids=np.flatnonzero(a['gaugeMask'].ravel());par=a['receiver'].ravel();idx=np.full(elev.size,-1,dtype=np.int64);idx[ids]=np.arange(len(ids));rec=np.array([idx[par[i]] if par[i]>=0 else -1 for i in ids],dtype=np.int64)
        assert np.sum(rec<0)==1 and len(ids)==6842
        slope=[];length=[]
        for i,j in zip(ids,rec):
            if j<0:slope.append(OUTLET);length.append(DX);continue
            y,x=divmod(int(i),w);yy,xx=divmod(int(ids[j]),w);dist=DX*math.hypot(x-xx,y-yy);assert DX<=dist<=DX*math.sqrt(2)+1e-9
            s=(elev[i]-elev[ids[j]])/dist;assert s>=-1e-12;slope.append(s);length.append(dist)
        marked=np.zeros(len(ids),dtype=np.int8)
        for i in range(len(ids)):
            j=i;chain=[]
            while j>=0 and marked[j]==0:marked[j]=1;chain.append(j);j=rec[j]
            assert j<0 or marked[j]==2
            for v in chain:marked[v]=2
        prior=list(csv.DictReader(io.StringIO(z.read('terrain-daily.csv').decode())))
    with pinned(camels,CAMELS_SHA) as z:rows=list(csv.DictReader(io.StringIO(z.read('daily.csv').decode())))
    assert len(rows)==len(prior)==5114 and all(x['date']==y['date'] for x,y in zip(rows,prior))
    p,pet,obs=np.array([[float(r[k]) for r in rows] for k in ('precipMm','PETMm','observedM3S')]);assert np.isfinite([p,pet,obs]).all() and np.min([p,pet,obs])>=0
    assert np.array_equal(obs,np.array([float(x['observedM3S']) for x in prior]))
    return old,rec,np.array(slope),np.array(length),rows,p,pet,obs,prior

@njit(cache=True)
def drain(h,k,dt):
    # Exact isolated reservoir solution dh/dt = -k*h^(5/3); stable small-x expression.
    if h==0. or k==0. or dt==0.:return 0.
    x=(2./3.)*k*dt*h**(2./3.);y=math.sqrt(1.+x)
    return h*(x/(y+1.))*((y*y+y+1.)/(y*y*y))

@njit(cache=True)
def route_day(stock,rec,k,dt,steps):
    n=len(stock);incoming=np.zeros(n);out=0.;max_res=0.;max_courant=0.
    for s in range(steps):
        before=stock.sum();incoming[:]=0.;export=0.
        for i in range(n):
            h=stock[i];m=drain(h,k[i],dt)
            if not(0.<=m<=h):raise ValueError('invalid flux')
            max_courant=max(max_courant,(5./3.)*k[i]*h**(2./3.)*dt)
            stock[i]-=m
            if rec[i]<0:export+=m
            else:incoming[rec[i]]+=m
        stock+=incoming;out+=export
        max_res=max(max_res,abs(stock.sum()+export-before)/n*1000.)
    return out/n*1000.,max_res,max_courant

@njit(cache=True)
def simulate(p,pet,rec,k,dt,soil,stock,cum_p,cum_e,cum_q,initial):
    steps=int(round(86400./dt));n=len(rec);flow=np.zeros(len(p));pond=np.zeros(len(p));res=np.zeros(len(p));cfl=np.zeros(len(p));local=np.zeros(len(p))
    for t in range(len(p)):
        # Preserve previous daily infiltration/ET sequence, 80 mm storage and uniform forcing.
        available=soil+stock*1000.+p[t];retained=np.minimum(80.,available);evap=np.minimum(retained,pet[t]);soil=retained-evap;stock=np.maximum(0.,available-80.)/1000.
        q,err,cr=route_day(stock,rec,k,dt,steps);cum_p+=p[t];cum_e+=evap.mean();cum_q+=q
        residual=soil.mean()+stock.mean()*1000.-initial-cum_p+cum_e+cum_q
        if abs(residual)>1e-8 or err>1e-8:raise ValueError('water ledger')
        flow[t]=q;pond[t]=stock.mean()*1000.;res[t]=residual;local[t]=err;cfl[t]=cr
    return soil,stock,cum_p,cum_e,cum_q,flow,pond,res,local,cfl

def fresh(p,pet,rec,k,dt):return simulate(p,pet,rec,k,dt,np.full(len(rec),52.5),np.zeros(len(rec)),0.,0.,0.,52.5)
def tests():
    h=.01;k=.002;dt=600.;m=drain(h,k,dt);assert 0<m<h
    assert abs((h-m)**(-2/3)-h**(-2/3)-(2/3)*k*dt)<1e-12
    assert drain(h,0.,dt)==drain(0.,k,dt)==drain(h,k,0.)==0.
    assert drain(h,k*2,dt)>m and drain(h,k,2*dt)>m
    assert abs(drain(h,k,dt)+drain(h-m,k,dt)-drain(h,k,2*dt))<1e-15
    a=np.array([.01,0.,0.]);r=np.array([1,2,-1]);kk=np.full(3,k);q,err,_=route_day(a,r,kk,dt,1)
    assert q==0. and a[2]==0. and a[1]>0 and abs(a.sum()-.01)<1e-15 and err<1e-10
    a=np.zeros(3);q,err,_=route_day(a,r,kk,dt,1);assert q==err==a.sum()==0.
    a=np.array([0.,0.,.01]);q,err,_=route_day(a,r,kk,dt,1);assert q>0 and abs(a.sum()+q*3/1000-.01)<1e-15
    return 8

def score(pred,obs):return {'NSE':float(1-np.sum((pred-obs)**2)/np.sum((obs-obs.mean())**2)),'RMSEm3s':float(np.sqrt(np.mean((pred-obs)**2))),'biasPercent':float(100*(pred.sum()/obs.sum()-1))}
def main():
    ap=argparse.ArgumentParser();ap.add_argument('terrain',type=pathlib.Path);ap.add_argument('camels',type=pathlib.Path);ap.add_argument('out',type=pathlib.Path);args=ap.parse_args();args.out.mkdir(exist_ok=True,parents=True)
    count=tests();old,rec,slope,length,rows,p,pet,obs,prior=load(args.terrain,args.camels);n=len(rec);area=n*DX**2;k=np.sqrt(np.maximum(slope,FLOOR))/(ROUGHNESS*length)
    pulse={}
    for dt in (3600.,1800.):
        stock=np.full(n,.01);out=0.;series=[]
        for day in range(1,366):
            q,e,c=route_day(stock,rec,k,dt,int(86400/dt));out+=q;err=stock.mean()*1000.+out-10.;assert abs(err)<=1e-8 and e<=1e-8
            if day in (1,7,30,90,365):series.append({'day':day,'retainedMm':float(stock.mean()*1000),'outletCumulativeMm':out,'residualMm':err})
        pulse[str(int(dt))]=series
    print('PULSE_PASS',pulse,flush=True)
    short=731;one=fresh(p[:short],pet[:short],rec,k,3600.);half=fresh(p[:short],pet[:short],rec,k,1800.)
    first=fresh(p[:30],pet[:30],rec,k,3600.);cp=json.loads(json.dumps([first[0].tolist(),first[1].tolist(),*first[2:5]]))
    rest=simulate(p[30:short],pet[30:short],rec,k,3600.,np.array(cp[0]),np.array(cp[1]),*cp[2:],52.5)
    for j in (0,1):assert np.array_equal(one[j],rest[j])
    assert one[2:5]==rest[2:5]
    for j in range(5,10):assert np.array_equal(one[j],np.concatenate([first[j],rest[j]]))
    f=area/1000./86400.;a=one[5][366:]*f;b=half[5][366:]*f
    dtcompare={'days':short,'comparisonDays':365,'hourly':score(a,obs[366:short]),'halfHourly':score(b,obs[366:short]),'flowDifferenceRMSEm3s':float(np.sqrt(np.mean((a-b)**2))),'annualVolumeDifferencePercent':float(100*(a.sum()/b.sum()-1)),'hourlyMeanPondMm':float(one[6][366:].mean()),'halfHourlyMeanPondMm':float(half[6][366:].mean()),'maxNominalCFLHourly':float(one[9].max()),'maxNominalCFLHalfHourly':float(half[9].max())}
    print('TIMESTEP_PASS',dtcompare,flush=True)
    full=fresh(p,pet,rec,k,3600.);assert np.array_equal(full[5][:short],one[5]);pred=full[5]*f;pond=full[6];metrics=score(pred[366:],obs[366:])
    result={'schema':'e-f09-manning-reservoir-v1','geometry':old['geometry'],'assumptions':{'manningN':ROUGHNESS,'slopeFloor':FLOOR,'outletSlope':OUTLET,'stepSeconds':3600,'comparisonStepSeconds':1800,'floorCells':int(np.sum(slope<FLOOR)),'slopeMin':float(slope.min()),'slopeMax':float(slope.max()),'slopeMedian':float(np.median(slope))},'unitTests':count,'checkpointExact':True,'pulse':pulse,'previousPulse':old['pulse'],'timeStepSensitivity':dtcompare,'previous':old['observedDiagnostic']['terrain'],'candidate':{'metrics':metrics,'meanPondMm':float(pond.mean()),'maxPondMm':float(pond.max()),'finalPondMm':float(pond[-1]),'cumP':full[2],'cumE':full[3],'cumQ':full[4],'maxResidualMm':float(np.max(np.abs(full[7]))),'maxSubstepResidualMm':float(full[8].max()),'maxNominalCFL':float(full[9].max())},'simulationDays':len(p),'evaluationDays':len(p)-366,'candidateCellSubsteps':len(p)*24*n,'scope':'Previously exposed 2000-13 uniform CAMELS forcing. Manning wide-sheet normal flow, filled DEM slope, assumed roughness and flat/outlet slopes; no channel geometry, groundwater, bidirectional flow or momentum; hourly splitting not proven time converged, storage is not measured flood depth. No fitting or formal acceptance.'}
    (args.out/'report.json').write_text(json.dumps(result,indent=2,allow_nan=False))
    with (args.out/'daily.csv').open('w') as ff:
        wr=csv.writer(ff);wr.writerow(['date','precipMm','petMm','observedM3S','priorM3S','candidateM3S','priorPondMm','candidatePondMm']);wr.writerows((r['date'],p[i],pet[i],obs[i],prior[i]['modelM3S'],pred[i],prior[i]['pondMm'],pond[i]) for i,r in enumerate(rows))
    print('F09_HYDRAULIC_PASS',json.dumps(result),flush=True)
if __name__=='__main__':main()
