"""Independent scalar event-aware integration of frozen food-web transfers."""
import hashlib,json,pathlib,importlib.util,math,concurrent.futures
import numpy as np
from scipy.integrate import solve_ivp
OUT=pathlib.Path('f08-event-evidence')
spec=importlib.util.spec_from_file_location('prior',pathlib.Path(__file__).resolve().parent.parent/'e-f08-convergence'/'audit.py')
prior=importlib.util.module_from_spec(spec);spec.loader.exec_module(prior)
P=prior.P;W=prior.W;POOLS=prior.POOLS;NAMES=prior.NAMES
ATOL=prior.ATOL;RTOL=prior.RTOL;BAL=prior.BAL
CI=18
def check(ok,m):
    if not ok:raise ValueError(m)
def scalar(y,q,boundary=False):
    # Trial-state extension only; accepted states checked separately.
    s=np.maximum(y[:21],0.).reshape(7,3).tolist()
    o=[[0.]*3 for _ in range(7)];a=[[0.]*3 for _ in range(7)];f=[[0.]*3 for _ in range(24)]
    def add(target,v):
        for i in range(3):target[i]+=v[i]
    n=s[6][1]*1e6/W[1];p=s[6][2]*1e6/W[2]
    lim=min(n/(n+P['K_N']),p/(p+P['K_P']),P['light']/(P['light']+P['K_light']))
    # Food transfers evaluated at same input state.
    for j,(consumer,prey,r,k,cq) in enumerate(((2,(0,1),P['herb_ingestion'],P['herb_K'],P['herb_quota']),(3,(2,),P['pred_ingestion'],P['pred_K'],P['pred_quota']),(4,(5,),P['microbe_ingestion'],P['microbe_K'],P['microbe_quota']))):
        av=sum(s[k][0] for k in prey);factor=s[consumer][0]*r/(av+k);food=[0.]*3
        for k in prey:
            v=[x*factor for x in s[k]];add(o[k],v);add(food,v)
        dig=[x*P['assimilation'] for x in food];limiting=min(range(3),key=lambda i:dig[i]/cq[i]);g=dig[limiting]/cq[limiting]
        retained=[dig[i] if i==limiting else min(dig[i],g*cq[i]) for i in range(3)];waste=[food[i]-dig[i] for i in range(3)];mineral=[dig[i]-retained[i] for i in range(3)]
        add(a[consumer],retained);add(a[5],waste);add(a[6],mineral);f[2+4*j:6+4*j]=[food,retained,waste,mineral]
    for k in range(5):
        m=[x*P['maintenance'] for x in s[k]];t=[x*P['turnover'] for x in s[k]]
        add(o[k],m);add(o[k],t);add(a[6],m);add(a[5],t);f[14+2*k]=m;f[15+2*k]=t
    growth=[[s[k][0]*P['growth']*lim*x for x in q[k]] for k in (0,1)]
    demand=growth[0][0]+growth[1][0];supply=a[6][0]-demand
    scale=min(1.,a[6][0]/demand) if boundary and demand>0 else 1.
    for k in (0,1):
        v=[x*scale for x in growth[k]];add(a[k],v);add(o[6],v);f[k]=v
    ds=np.array(a)-np.array(o)
    if boundary and supply<=0:ds[6,0]=0. # exact active constraint, rounding only
    return np.concatenate((ds.ravel(),np.array(f).ravel())),supply
def initial_phase(y,q):
    return bool(y[CI]==0 and scalar(y,q)[1]<0)
def one_day(y,phase,q,h):
    t=0.;events=[];nfev=0;correction=0.
    for _ in range(24):
        def rhs(ti,yi):return scalar(yi,q,phase)[0]
        def event(ti,yi):return scalar(yi,q)[1] if phase else yi[CI]
        event.terminal=True;event.direction=1 if phase else -1
        sol=solve_ivp(rhs,(t,1.),y,method='RK45',rtol=1e-9,atol=1e-14,max_step=h,events=event,dense_output=True)
        check(sol.success,'RK45');nfev+=sol.nfev
        prev=y[21:].copy();y=sol.y[:,-1].copy()
        # Three-point Gauss-Legendre positive quadrature over accepted intervals.
        acc=np.zeros(72)
        for left,right in zip(sol.t[:-1],sol.t[1:]):
            center=(left+right)/2;half=(right-left)/2
            for node,weight in ((-math.sqrt(3/5),5/9),(0.,8/9),(math.sqrt(3/5),5/9)):
                rate=scalar(sol.sol(center+half*node),q,phase)[0][21:]
                check(np.all(rate>=0),'NEGATIVE_FLUX_RATE');acc+=half*weight*rate
        candidate=prev+acc
        check(np.all(np.abs(candidate-y[21:])<=1e-12+1e-5*np.maximum(np.abs(candidate),np.abs(y[21:]))),'QUADRATURE_AGREEMENT')
        y[21:]=candidate
        if len(sol.t_events[0])==0:
            check(sol.t[-1]==1.,'DAY_INCOMPLETE');break
        te=float(sol.t_events[0][0]);check(te>t+1e-12,'EVENT_STALL')
        check(abs(y[CI])<=1e-14,'ROOT_ROUNDOFF');correction+=abs(y[CI]);y[CI]=0.
        events.append({'time':te,'type':'release' if phase else 'entry'});phase=not phase;t=te
        if t>=1.-1e-14:break
    else:raise ValueError('EVENT_LIMIT')
    check(np.all(np.isfinite(y)) and np.min(y[:21])>=0 and np.min(y[21:])>=0,'ACCEPTED_STATE')
    return y,phase,events,nfev,correction
def run(s,q,h,days=90,checkpoint=None):
    y=np.concatenate((s.ravel(),np.zeros(72))) if checkpoint is None else np.array(checkpoint['y'])
    phase=initial_phase(y,q) if checkpoint is None else checkpoint['phase']
    initial=s.sum(axis=0);stocks=[];flux=[];phases=[];events=[];nfev=0;projection=0.;maxerr=np.zeros(3)
    for day in range(days):
        old=y[21:].copy()
        y,phase,ev,n,c=one_day(y,phase,q,h);nfev+=n;projection+=c
        check(np.all(y[21:]>=old-1e-16),'MONOTONIC_FLUX')
        stock=y[:21].reshape(7,3).copy();maxerr=np.maximum(maxerr,np.abs(stock.sum(axis=0)-initial))
        check(np.all(maxerr<BAL),'BALANCE')
        stocks.append(stock);flux.append(y[21:].reshape(24,3).copy());phases.append(phase)
        events.extend({'day':day+1,**e} for e in ev)
    return {'stocks':np.array(stocks),'flux':np.array(flux),'phases':phases,'events':events,'nfev':nfev,'projection':projection,'maxResidual':maxerr,'checkpoint':{'y':y.tolist(),'phase':phase}}
def task(args):
    i,s,q=args
    coarse=run(s,q,.125);fine=run(s,q,.0625)
    # Exact replay from a JSON checkpoint, including active-boundary phase and flux.
    y=np.concatenate((fine['stocks'][44].ravel(),fine['flux'][44].ravel()))
    cp=json.loads(json.dumps({'y':y.tolist(),'phase':fine['phases'][44]}))
    replay=run(s,q,.0625,45,cp)
    check(np.array_equal(replay['stocks'],fine['stocks'][45:]) and np.array_equal(replay['flux'],fine['flux'][45:]) and replay['phases']==fine['phases'][45:],'REPLAY')
    return i,coarse,fine,replay['nfev']
def main():
    b=pathlib.Path('previous/f08-foodweb-evidence/report.json').read_bytes();check(hashlib.sha256(b).hexdigest()==prior.SHA,'HASH')
    old=json.loads(b);cases=old['cases'];check(len(cases)==84 and json.loads(json.dumps(P))==old['parameters'],'FROZEN')
    q=np.array([([prior.old.FIX,prior.old.FIX] if c['composition']=='fixed' else [x['quota'] for x in old['selected']]) for c in cases])
    s=np.array([[c['initial'][k] for k in POOLS] for c in cases])
    tests=[]
    def test(n,ok):check(ok,n);tests.append(n)
    o,a,f=prior.rates(s,q)
    maxpar=0.
    for i in range(84):
        z=np.concatenate((s[i].ravel(),np.zeros(72)));v,_=scalar(z,q[i]);expected=np.concatenate(((a[i]-o[i]).ravel(),f[i].ravel()));maxpar=max(maxpar,float(np.max(np.abs(v-expected))))
    test('independent scalar initial rate parity',maxpar<1e-14)
    # Synthetic active and released boundary fixtures; no coefficients changed.
    z=s[0].copy();z[6,0]=0.;z[6,1:]=[.001,.001]
    y=np.concatenate((z.ravel(),np.zeros(72)));v,supply=scalar(y,q[0],True)
    test('active C boundary no net draw',supply<0 and v[CI]==0 and np.max(np.abs(v[:21].reshape(7,3).sum(axis=0)))<1e-14)
    z[:2]=0.;z[2]=[1e-5,1.5e-6,2.5e-7];y=np.concatenate((z.ravel(),np.zeros(72)))
    test('positive return releases boundary',not initial_phase(y,q[0]) and scalar(y,q[0])[0][CI]>0)
    zero=s[0].copy();zero[2:5]=0.;z=run(zero,q[0],.125,1)
    test('unseeded guild remains zero',np.all(z['stocks'][:,2:5]==0))
    jobs=[(i,s[i],q[i]) for i in range(84)]
    with concurrent.futures.ProcessPoolExecutor(max_workers=4) as pool:results=list(pool.map(task,jobs))
    coarse={k:np.stack([r[1][k] for r in results],axis=1) for k in ('stocks','flux')};fine={k:np.stack([r[2][k] for r in results],axis=1) for k in ('stocks','flux')}
    comparison=prior.metrics(coarse,fine)
    # Independently compare scalar RHS on final stocks, not only initial stocks.
    o,a,f=prior.rates(fine['stocks'][-1],q)
    for i in range(84):
        z=np.concatenate((fine['stocks'][-1,i].ravel(),np.zeros(72)));v,_=scalar(z,q[i]);expected=np.concatenate(((a[i]-o[i]).ravel(),f[i].ravel()));maxpar=max(maxpar,float(np.max(np.abs(v-expected))))
    test('scalar final rate parity',maxpar<1e-14)
    ids=sorted(set([i for i,c in enumerate(cases) if c['density']=='median-observed-scale' and c['decomposer'] and c['web']=='predator']+[70,71,78,79]))
    test('all ten reference cases',len(ids)==10)
    ref=prior.reference(s[ids],q[ids]);rm=prior.metrics({k:v[:,ids] for k,v in fine.items()},ref)
    residual=np.max([r[j]['maxResidual'] for r in results for j in (1,2)],axis=0)
    test('all CNP conservation',np.all(residual<BAL))
    test('exact 45-day restart every case',len(results)==84)
    events=[{'index':i,'coarse':a['events'],'fine':b['events']} for i,a,b,_ in results if a['events'] or b['events']]
    test('carbon boundary actually exercised',len(events)>0 and all(any(e['type']=='entry' for e in x['fine']) for x in events))
    summary=[{**{k:c[k] for k in ('regime','composition','web','density','decomposer')},'stockScore':comparison['stockScore'][i],'fluxScore':comparison['fluxScore'][i],'passed':comparison['stockScore'][i]<=1 and comparison['fluxScore'][i]<=1} for i,c in enumerate(cases)]
    r={'scope':'synthetic food-web numerical acceptance only; no biological calibration','numericalAcceptance':comparison['passCases']==84 and rm['passCases']==10,'tolerance':{'absoluteKgM3':ATOL,'relative':RTOL,'conservation':BAL},'maxStepsDays':[.125,.0625],'comparison':comparison,'reference':{'indices':ids,'events':ref['events'],'nfev':ref['nfev'],**rm},'scalarMaxRateDifference':maxpar,'maxResidualKgM3':residual.tolist(),'rootProjectionMaxKgM3':max(r[j]['projection'] for r in results for j in (1,2)),'rhsEvaluations':{'coarse':sum(r[1]['nfev'] for r in results),'fine':sum(r[2]['nfev'] for r in results),'replay':sum(r[3] for r in results)},'events':events,'cases':summary,'tests':tests,'oxygen':None,'grossPhotosynthesis':None,'examples':[{'index':i,'coarseC':coarse['stocks'][:,i,6,0].tolist(),'fineC':fine['stocks'][:,i,6,0].tolist(),'referenceC':ref['stocks'][:,ids.index(i),6,0].tolist()} for i in (70,71,78,79)]}
    OUT.mkdir(exist_ok=True);(OUT/'report.json').write_text(json.dumps(r,allow_nan=False))
    np.savez_compressed(OUT/'trajectories.npz',coarseStocks=coarse['stocks'],coarseFlux=coarse['flux'],fineStocks=fine['stocks'],fineFlux=fine['flux'],referenceStocks=ref['stocks'],referenceFlux=ref['flux'],initial=s,quotas=q)
    print(json.dumps({k:v for k,v in r.items() if k not in ('cases','examples')},allow_nan=False))
if __name__=='__main__':main()
