"""Conservative SSPRK3 for the simultaneous limit of the frozen food-web rates."""
import hashlib,json,pathlib,math,importlib.util
import numpy as np
from scipy.integrate import solve_ivp
OUT=pathlib.Path('f08-convergence-evidence')
SHA='034cf0925e35ee05ddcf5317a71142d7d36de36111683cd055011e7a6710ada2'
ATOL=1e-10;RTOL=.01;BAL=1e-12
spec=importlib.util.spec_from_file_location('old',pathlib.Path(__file__).resolve().parent.parent/'e-f08-mixed-foodweb'/'model.py')
old=importlib.util.module_from_spec(spec);spec.loader.exec_module(old)
P=old.P;W=old.W;POOLS=old.POOLS
NAMES=['incorporation_producerA','incorporation_producerB']+[g+'_'+k for g in ('herbivore','predator','microbe') for k in ('ingestion','retained','waste','mineral')]+[g+'_'+k for g in POOLS[:5] for k in ('maintenance_return','turnover')]
def check(ok,msg):
    if not ok:raise ValueError(msg)
def rates(s,q):
    """s: (cases,7,3); q: (cases,2,3); outputs gross outgoing, incoming, named rates."""
    o=np.zeros_like(s);a=np.zeros_like(s);f=np.zeros((len(s),24,3))
    n=s[:,6,1]*1e6/W[1];p=s[:,6,2]*1e6/W[2]
    lim=np.minimum(np.minimum(n/(n+P['K_N']),p/(p+P['K_P'])),P['light']/(P['light']+P['K_light']))
    growth=s[:,:2,:1]*P['growth']*lim[:,None,None]*q
    a[:,:2]+=growth;o[:,6]+=growth.sum(axis=1);f[:,:2]=growth
    for j,(consumer,prey,r,k,cq) in enumerate(((2,(0,1),P['herb_ingestion'],P['herb_K'],P['herb_quota']),(3,(2,),P['pred_ingestion'],P['pred_K'],P['pred_quota']),(4,(5,),P['microbe_ingestion'],P['microbe_K'],P['microbe_quota']))):
        avail=s[:,prey,0].sum(axis=1)
        # requested C / available = consumer C * rate / (available+K), also defined at zero.
        remov=s[:,prey,:]*(s[:,consumer,0]*r/(avail+k))[:,None,None]
        o[:,prey,:]+=remov;food=remov.sum(axis=1);digest=food*P['assimilation']
        quota=np.array(cq);gain=np.min(digest/quota,axis=1)
        retained=np.minimum(digest,gain[:,None]*quota);waste=food-digest;mineral=digest-retained
        a[:,consumer]+=retained;a[:,5]+=waste;a[:,6]+=mineral
        f[:,2+4*j:6+4*j]=np.stack((food,retained,waste,mineral),axis=1)
    maint=s[:,:5]*P['maintenance'];turn=s[:,:5]*P['turnover']
    o[:,:5]+=maint+turn;a[:,6]+=maint.sum(axis=1);a[:,5]+=turn.sum(axis=1)
    f[:,14::2]=maint;f[:,15::2]=turn
    return o,a,f
class Retry(Exception):pass
def euler(s,q,h):
    o,a,f=rates(s,q)
    if np.any(h*o[:,:6]>s[:,:6]):raise Retry()
    # Dissolved stock may use independently computed simultaneous mineral returns.
    # Returns depend only on stage input, never on newly assimilated biomass.
    available=s[:,6]+h*a[:,6]
    requested=h*f[:,:2]
    demand=requested.sum(axis=1)
    scale=np.minimum(1.,np.min(np.divide(available,demand,out=np.full_like(demand,np.inf),where=demand>0),axis=1))
    moved=requested*scale[:,None,None]
    over=np.any(moved.sum(axis=1)>available,axis=1)
    if np.any(over):
        scale[over]=np.nextafter(scale[over],0.);moved=requested*scale[:,None,None]
    used=moved.sum(axis=1);check(np.all(used<=available),'DISSOLVED_DONOR')
    z=(s-h*o)+h*a
    z[:,:2]=(s[:,:2]-h*o[:,:2])+moved
    z[:,6]=available-used
    hf=h*f;hf[:,:2]=moved
    check(np.all(np.isfinite(z)) and np.all(z>=0),'STAGE_STATE')
    return z,hf
def rk(s,q,h,depth=0):
    try:
        x,f0=euler(s,q,h);y,f1=euler(x,q,h);z=.75*s+.25*y
        w,f2=euler(z,q,h);res=s/3+2*w/3
        flux=(f0+f1)/6+2*f2/3
        return res,flux,1,0
    except Retry:
        check(depth<16,'SUBDIVISION_LIMIT')
        x,f,n,k=rk(s,q,h/2,depth+1);y,g,m,l=rk(x,q,h/2,depth+1)
        return y,f+g,n+m,k+l+1
def integrate(s,q,h,days=90,cum=None):
    s=s.copy();cum=np.zeros((len(s),24,3)) if cum is None else cum.copy()
    check(np.all(np.isfinite(s)) and np.all(s>=0) and np.all(np.isfinite(q)) and np.all(q>0) and np.all(q[:,:,0]==1),'INPUT')
    baseline=s.sum(axis=1);maxerr=np.zeros(3);stocks=[];flux=[];steps=0;split=0
    per=round(1/h);check(per*h==1,'DT')
    for day in range(days):
        for i in range(per):
            s,f,n,k=rk(s,q,h);cum+=f;steps+=n;split+=k
            maxerr=np.maximum(maxerr,np.max(np.abs(s.sum(axis=1)-baseline),axis=0))
        stocks.append(s.copy());flux.append(cum.copy())
    check(np.all(s>=0) and np.all(cum>=0) and np.all(maxerr<BAL),'CONSERVATION')
    return {'stocks':np.array(stocks),'flux':np.array(flux),'steps':steps,'subdivisions':split,'maxResidual':maxerr}
def compare(a,b):
    d=np.abs(a-b);score=d/(ATOL+RTOL*np.maximum(np.abs(a),np.abs(b)))
    return np.max(score,axis=(0,2,3)),np.max(d,axis=(0,1,2)),np.unravel_index(np.argmax(score),score.shape)
def metrics(a,b):
    x,ax,ix=compare(a['stocks'],b['stocks']);y,ay,iy=compare(a['flux'],b['flux'])
    return {'stockScore':x.tolist(),'fluxScore':y.tolist(),'stockMaxAbs':ax.tolist(),'fluxMaxAbs':ay.tolist(),'stockWorstIndex':[int(i) for i in ix],'fluxWorstIndex':[int(i) for i in iy],'passCases':int(np.sum((x<=1)&(y<=1)))}
def reference(s,q):
    # Independent event-driven DOP853 integration of the continuous stock constraint.
    # At zero dissolved C, growth can use at most actual concurrent mineral returns.
    allstocks=[];allflux=[];evaluations=0;events=0
    for j in range(len(s)):
        z0=s[j:j+1];qq=q[j:j+1];size=21;ci=18
        def evaluate(y):
            z=np.maximum(y[:size].reshape(1,7,3),0.)
            return rates(z,qq)
        def supply(y):
            o,a,f=evaluate(y);return float(a[0,6,0]-o[0,6,0])
        def rhs(boundary):
            def call(t,y):
                o,a,f=evaluate(y)
                if boundary and o[0,6,0]>a[0,6,0]:
                    scale=a[0,6,0]/o[0,6,0];g=f[:,:2].copy();f[:,:2]*=scale
                    a[:,:2]-=g-f[:,:2];o[:,6]=f[:,:2].sum(axis=1)
                return np.concatenate(((a-o).ravel(),f.ravel()))
            return call
        y=np.concatenate((z0.ravel(),np.zeros(72)));t=0.;boundary=False;pieces=[]
        for _ in range(30):
            def event(ti,yi):return supply(yi) if boundary else yi[ci]
            event.terminal=True;event.direction=1 if boundary else -1
            sol=solve_ivp(rhs(boundary),(t,90),y,method='DOP853',rtol=1e-10,atol=1e-14,dense_output=True,events=event,max_step=.125)
            check(sol.success,'REFERENCE');evaluations+=sol.nfev;pieces.append((t,sol.t[-1],sol.sol))
            if sol.t[-1]>=90:break
            check(sol.t[-1]>t+1e-10,'REFERENCE_EVENT_STALL')
            t=sol.t[-1];y=sol.y[:,-1].copy();check(abs(y[ci])<1e-12,'REFERENCE_EVENT_C');y[ci]=0.;boundary=not boundary;events+=1
        check(pieces[-1][1]>=90,'REFERENCE_EVENT_LIMIT')
        ys=[]
        for day in range(1,91):
            piece=next(p for p in pieces if p[0]<=day<=p[1]+1e-12);ys.append(piece[2](day))
        ys=np.array(ys);allstocks.append(ys[:,:size].reshape(90,7,3));allflux.append(ys[:,size:].reshape(90,24,3))
    stocks=np.stack(allstocks,axis=1);flux=np.stack(allflux,axis=1)
    check(np.min(stocks)>=-1e-13 and np.max(np.abs(stocks.sum(axis=2)-s.sum(axis=1)))<BAL,'REFERENCE_BALANCE')
    return {'stocks':stocks,'flux':flux,'nfev':evaluations,'events':events}
def main():
    b=pathlib.Path('previous/f08-foodweb-evidence/report.json').read_bytes();check(hashlib.sha256(b).hexdigest()==SHA,'BASELINE_HASH')
    prev=json.loads(b);cases=prev['cases'];check(len(cases)==84 and json.loads(json.dumps(P))==prev['parameters'],'BASELINE')
    q=np.array([([old.FIX,old.FIX] if c['composition']=='fixed' else [x['quota'] for x in prev['selected']]) for c in cases])
    s=np.array([[c['initial'][k] for k in POOLS] for c in cases])
    tests=[]
    def test(name,ok):check(ok,name);tests.append(name)
    o,a,f=rates(s,q)
    test('frozen input and parameters',len(s)==84)
    test('instantaneous CNP conservation',np.max(np.abs((a-o).sum(axis=1)))<1e-12)
    test('feeding flux closure',all(np.max(np.abs(f[:,j]-f[:,j+1:j+4].sum(axis=1)))<1e-12 for j in (2,6,10)))
    # For the same coefficients, the old sequential map approaches the continuous RHS as dt -> 0.
    tiny=1e-7;oldnext,oldflux=old.step(cases[-1]['initial'],q[-1].tolist(),tiny)
    actual=np.array([oldnext[k] for k in POOLS])
    test('old infinitesimal stock limit',np.max(np.abs((actual-s[-1])/tiny-(a-o)[-1]))<1e-9)
    test('old infinitesimal flux limit',np.max(np.abs(np.array([oldflux[k] for k in NAMES])/tiny-f[-1]))<1e-9)
    before=s.copy();test('zero-guild invariant',np.all(rk(s,q,.125)[0][s==0]>=0))
    zero=s[:1].copy();zero[:,2:5]=0;z,ff,_,_=rk(zero,q[:1],.125)
    test('unseeded consumer/decomposer remains zero',np.all(z[:,2:5]==0) and np.all(ff[:,2:14]==0))
    # Adversarial high consumer stock forces donor-stage subdivision; no hidden clipping.
    hard=s[:1].copy();hard[:,2]=np.array([.01,.0015,.00025]);z,ff,n,k=rk(hard,q[:1],.125)
    test('donor bound subdivision exercised',k>0 and np.all(z>=0) and np.max(np.abs(z.sum(axis=1)-hard.sum(axis=1)))<BAL)
    levels=[];comparisons=[];last=None;chosen=None;maxerr=np.zeros(3)
    for h in (.125,.0625,.03125,.015625):
        result=integrate(s,q,h);maxerr=np.maximum(maxerr,result['maxResidual'])
        levels.append({'dt':h,'batchSteps':result['steps'],'caseSteps':result['steps']*len(s),'subdivisions':result['subdivisions'],'maxResidual':result['maxResidual'].tolist()})
        if last is not None:
            m=metrics(last,result);m['coarseDt']=h*2;m['fineDt']=h;comparisons.append(m)
            if m['passCases']==84:chosen=h;break
        last=result
    test('input state unchanged',np.array_equal(s,before))
    test('all levels CNP conservation',np.all(maxerr<BAL))
    # Test replay even if convergence remains blocked; preserve result at finest attempted resolution.
    h=levels[-1]['dt'];first=integrate(s,q,h,45)
    mid=np.array(json.loads(json.dumps(first['stocks'][-1].tolist())))
    fc=np.array(json.loads(json.dumps(first['flux'][-1].tolist())))
    second=integrate(mid,q,h,45,fc)
    test('exact checkpoint stocks and cumulative flux',np.array_equal(second['stocks'],result['stocks'][45:]) and np.array_equal(second['flux'],result['flux'][45:]))
    ids=[i for i,c in enumerate(cases) if c['density']=='median-observed-scale' and c['decomposer'] and c['web']=='predator']
    ref=reference(s[ids],q[ids]);rm=metrics({'stocks':result['stocks'][:,ids],'flux':result['flux'][:,ids]},ref)
    numerical=chosen is not None and rm['passCases']==len(ids)
    oldstocks=np.array([[[x['stocks'][k] for k in POOLS] for x in c['series']] for c in cases]).transpose(1,0,2,3)
    oldflux=np.array([[c['flux'][k] for k in NAMES] for c in cases])[None]
    om=metrics({'stocks':oldstocks,'flux':oldflux},{'stocks':result['stocks'],'flux':result['flux'][-1:]})
    summary=[{k:c[k] for k in ('regime','composition','web','density','decomposer')} for c in cases]
    for i,c in enumerate(summary):
        c.update(stockScore=comparisons[-1]['stockScore'][i],fluxScore=comparisons[-1]['fluxScore'][i],passed=comparisons[-1]['stockScore'][i]<=1 and comparisons[-1]['fluxScore'][i]<=1,initial=s[i].tolist(),final=result['stocks'][-1,i].tolist())
    r={'scope':'numerical convergence of synthetic simultaneous food-web rates; no biological acceptance','tolerance':{'absoluteKgM3':ATOL,'relative':RTOL,'conservation':BAL},'baselineSHA':SHA,'levels':levels,'comparisons':comparisons,'selectedDt':chosen,'finestDt':h,'numericalAcceptance':numerical,'reference':{'caseIndices':ids,'nfev':ref['nfev'],'events':ref['events'],**rm},'oldSequentialDiagnostic':om,'maxResidualKgM3':maxerr.tolist(),'replayCaseSteps':(first['steps']+second['steps'])*len(s),'tests':tests,'cases':summary,'poolNames':POOLS,'fluxNames':NAMES,'dailyExamples':[{'caseIndex':i,'old':oldstocks[:,i,:,0].tolist(),'new':result['stocks'][:,i,:,0].tolist()} for i in ids],'oxygen':None,'grossPhotosynthesis':None}
    OUT.mkdir(exist_ok=True);(OUT/'report.json').write_text(json.dumps(r,allow_nan=False))
    np.savez_compressed(OUT/'trajectories.npz',stocks=result['stocks'],cumulativeFlux=result['flux'],initial=s,quotas=q,referenceStocks=ref['stocks'],referenceFlux=ref['flux'])
    print(json.dumps({k:v for k,v in r.items() if k not in ('cases','dailyExamples')},allow_nan=False))
if __name__=='__main__':main()
