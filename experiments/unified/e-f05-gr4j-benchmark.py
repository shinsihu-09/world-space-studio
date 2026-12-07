"""Independent GR4J equation implementation; retrospective CAMELS 02077200 benchmark.
References: INRAE webGR daily GR4J; hydromad GR4J API (Perrin et al. 2003).
No external source code copied. No holdout selection. Explicit external exchange ledger.
"""
import csv, hashlib, io, json, math, sys, zipfile
from pathlib import Path
from itertools import product
import numpy as np
from numba import njit
ARCHIVE='a4b3dbc5ceb58c3dc817f2f6538a5637ea2679a54aad7aec508c11fe5104b76f'
AREA=121.69e6
SCALE=AREA/1000/86400
GRID=((100.,300.,600.,1200.),(-5.,-2.,0.,1.,3.),(20.,60.,120.,300.),(1.1,1.7,2.3,2.9))
@njit
def uh(x4,which):
    n=int(math.ceil(x4*(1 if which==1 else 2)))
    a=np.zeros(n); prev=0.
    for i in range(n):
        t=(i+1)/x4
        if which==1: sh=min(1.,t**2.5)
        elif t<=1.: sh=.5*t**2.5
        elif t<2.: sh=1.-.5*(2.-t)**2.5
        else: sh=1.
        a[i]=sh-prev;prev=sh
    return a
@njit
def simulate(p,e,params,state=None):
    x1,x2,x3,x4=params
    u1,u2=uh(x4,1),uh(x4,2)
    if state is None:
        s=.5*x1;r=0.;a=np.zeros(len(u1));b=np.zeros(len(u2))
    else:
        s,r=state[0],state[1];a=state[2].copy();b=state[3].copy()
    out=np.zeros((len(p),8))
    for t in range(len(p)):
        old=s+r+a.sum()+b.sum()
        pn=max(p[t]-e[t],0.);en=max(e[t]-p[t],0.);et=min(p[t],e[t]);ps=0.
        if pn>0:
            v=math.tanh(pn/x1);z=s/x1;ps=x1*(1-z*z)*v/(1+z*v);s+=ps
        elif en>0:
            v=math.tanh(en/x1);z=s/x1;es=s*(2-z)*v/(1+(1-z)*v);s-=es;et+=es
        perc=s*(1-(1+(4*s/(9*x1))**4)**(-.25));s-=perc
        pr=pn-ps+perc
        a+=.9*pr*u1;b+=.1*pr*u2
        q9=a[0];q1=b[0];a[:-1]=a[1:];a[-1]=0.;b[:-1]=b[1:];b[-1]=0.
        f=x2*(r/x3)**3.5
        fr=max(-r-q9,f);fd=max(-q1,f)
        r+=q9+fr
        qr=r*(1-(1+(r/x3)**4)**(-.25));r-=qr
        qd=q1+fd;q=qr+qd
        stock=s+r+a.sum()+b.sum();exchange=fr+fd
        out[t]=np.array([q,et,s,r,a.sum()+b.sum(),exchange,stock,old+p[t]+exchange-et-q-stock])
    return out,(s,r,a,b)
def metrics(y,q):
    r=np.corrcoef(y,q)[0,1];alpha=q.std()/y.std();beta=q.mean()/y.mean()
    return dict(n=len(y),nse=float(1-np.sum((q-y)**2)/np.sum((y-y.mean())**2)),kge=float(1-np.sqrt((r-1)**2+(alpha-1)**2+(beta-1)**2)),biasPercent=float((beta-1)*100),rmseM3S=float(np.sqrt(np.mean((q-y)**2))))
def main(src,dest):
    dest.mkdir(exist_ok=True,parents=True)
    assert hashlib.sha256(src.read_bytes()).hexdigest()==ARCHIVE
    with zipfile.ZipFile(src) as z:
        assert z.testzip() is None
        data=list(csv.DictReader(io.StringIO(z.read('daily-budget.csv').decode())))
    dates=np.array([np.datetime64(d['date']) for d in data]);assert len(data)==5114 and np.all(np.diff(dates)==np.timedelta64(1,'D'))
    y=np.array([float(d['observedM3S']) for d in data]);p=np.array([float(d['precipMm']) for d in data]);e=np.array([float(d['HS_PETMm']) for d in data]);assert np.isfinite(np.stack([y,p,e])).all() and min(y.min(),p.min(),e.min())>=0
    periods={'calibration':(366,1827),'exposed2005_08':(1827,3288),'exposed2009_13':(3288,5114)}
    report={'sourceSHA256':ARCHIVE,'site':'02077200','areaM2':AREA,'sourceFlags':'4919 A / 195 A:e per archived report','scope':'Retrospective; both evaluation periods already exposed. Only 2001-2004 calibration scores used for selection. No new independent field acceptance. HS PET derived, no observed soil or ET fit.','grid':GRID,'models':{}}
    scores=[]
    for par in product(*GRID):
        out,_=simulate(p[:1827],e[:1827],par);score=metrics(y[366:1827],out[366:,0]*SCALE)['kge'];scores.append((score,par))
    selected={'GR4J_closed':max(t for t in scores if t[1][1]==0)[1],'GR4J_exchange':max(scores)[1]}
    output={'date':dates,'observed':y}
    for name,col in [('frozen_old','frozenQm3s'),('selected_old','selectedQm3s')]:
        q=np.array([float(d[col]) for d in data]);report['models'][name]={k:metrics(y[a:b],q[a:b]) for k,(a,b) in periods.items()};output[name]=q
    for name,par in selected.items():
        out,st=simulate(p,e,par);split=2560;part,state=simulate(p[:split],e[:split],par);tail,_=simulate(p[split:],e[split:],par,state)
        assert np.array_equal(out,np.vstack([part,tail]));assert np.all(out[:,:5]>=-1e-10);assert np.max(np.abs(out[:,7]))<1e-8;assert np.max(np.abs(np.cumsum(out[:,7])))<1e-7
        if par[1]==0:assert np.all(out[:,5]==0)
        q=out[:,0]*SCALE;entry={'params':par,'maxDailyResidualMm':float(np.max(np.abs(out[:,7]))),'maxCumulativeResidualMm':float(np.max(np.abs(np.cumsum(out[:,7])))),'exchangeMm2009_13':float(out[3288:,5].sum()),'restoreExact':True}
        entry.update({k:metrics(y[a:b],q[a:b]) for k,(a,b) in periods.items()});report['models'][name]=entry
        output[name]=q;output[name+'_soilMm']=out[:,2];output[name+'_routingMm']=out[:,3];output[name+'_exchangeMm']=out[:,5];output[name+'_residualMm']=out[:,7]
    for x4 in GRID[3]:
        for w in (1,2): assert abs(uh(x4,w).sum()-1)<1e-12 and min(uh(x4,w))>=0
    z,_=simulate(np.zeros(90),np.zeros(90),(300.,0.,60.,1.7),(0.,0.,np.zeros(2),np.zeros(4)));assert np.all(z==0)
    # Signed exchange must be exercised even if the grid winner has x2=0.
    exchange_checks={}
    rain=np.zeros(120);rain[0:10]=20.;pet=np.ones(120)
    for x2 in (-5.,0.,3.):
        t,_=simulate(rain,pet,(300.,x2,60.,1.7));assert np.min(t[:,:5])>=-1e-10
        assert np.max(np.abs(t[:,7]))<1e-8
        assert np.max(np.abs(np.cumsum(t[:,7])))<1e-7
        assert (t[:,5].sum()<0 if x2<0 else t[:,5].sum()>0 if x2>0 else t[:,5].sum()==0)
        exchange_checks[str(x2)]={'totalExchangeMm':float(t[:,5].sum()),'maxResidualMm':float(np.max(np.abs(t[:,7])))}
    report['candidateCount']=len(scores);report['tests']={'archiveCRCAndSHA':True,'zeroInputZeroStock':True,'unitHydrographNormalized':True,'restartExact':True,'conservation':True,'signedExchange':exchange_checks}
    report['calibrationEvaluationsDays']=len(scores)*1827
    report['selectionNote']='Exchange-enabled and closed winners are identical; not independent model wins. Multiple parameters at grid lower boundaries; no tuning on previously exposed periods.'
    with (dest/'daily.csv').open('w') as f:
        w=csv.writer(f);w.writerow(output);w.writerows(zip(*output.values()))
    (dest/'report.json').write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n');print(json.dumps(report,indent=2))
if __name__=='__main__':main(Path(sys.argv[1]),Path(sys.argv[2]))
