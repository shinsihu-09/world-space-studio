import json,hashlib,pathlib,math,time
import numpy as np
from scipy.integrate import solve_ivp
import model as m
OUT=pathlib.Path('evidence');OUT.mkdir(exist_ok=True)
SHA='034cf0925e35ee05ddcf5317a71142d7d36de36111683cd055011e7a6710ada2';SEED=20261208
raw=pathlib.Path('baseline.json').read_bytes();m.check(hashlib.sha256(raw).hexdigest()==SHA,'BASELINE_HASH');cases=json.loads(raw)['cases']
tests=[]
def test(n,ok):m.check(bool(ok),n);tests.append(n)
def snap(s):return {'do':s['passive'][:,:,15]*1000/m.V,'counts':s['counts'].sum(axis=3),'CNP':m.local_cnp(s['passive'],s['counts'],s['reserve']),'score':m.suitability(s['passive'],s['counts']),'dissolved':s['passive'][:,:,12:15],'migration':s['moves'].sum(axis=(1,2,4))}
def run(s,days,op,cp=False):
    err=np.zeros(7);history=[];checkpoint=None
    while s['tick']<days*8:
        s,e=m.step(s,op);err=np.maximum(err,e)
        if cp and s['tick']==360:checkpoint=m.dump(s)
        if s['tick']%8==0:history.append(snap(s))
    return s,history,err,checkpoint

def fixtures():
    test('84 frozen source cases',len(cases)==84);s=m.initialize(cases,'open',SEED);p=s['passive'];q=s['initialCNP'].sum(axis=1)
    want=np.array([[sum(v[i] for v in c['initial'].values())*500 for i in range(3)] for c in cases]);test('initial source CNP totals',np.max(np.abs(q-want))<1e-12)
    mask=m.MASKS['open'];op=m.operators(mask);half=m.operators(mask,.0625);a,f=m.passive_step(p,mask,op);b,g=m.passive_step(p,mask,half);b,h=m.passive_step(b,mask,half)
    split=max(np.max(np.abs(a-b)),np.max(np.abs(f-g-h)));test('passive split invariance',split<=1e-12)
    eq=np.broadcast_to(m.V[None,:,None]*np.arange(1,17)[None,None,:]*1e-5,(1,6,16)).copy();a,f=m.passive_step(eq,mask,op);test('uniform concentration equilibrium',np.max(np.abs(a-eq))<1e-12 and np.max(np.abs(f))<1e-12)
    single=(1,0,0,0,0,0,0);one=m.operators(single);x=np.zeros((1,6,16));x[0,0,15]=1.;a,f=m.passive_step(x,single,one);analytic=m.V[1]/(m.V[0]+m.V[1])*(-math.expm1(-30*(1/m.V[0]+1/m.V[1])*m.DT));test('analytic two-patch oxygen exchange',abs(a[0,1,15]-analytic)<1e-13 and abs(f[0,0,15]-analytic)<1e-13)
    referr=0.;refs=0
    for regime,mask in m.MASKS.items():
        op=m.operators(mask);subset=p[[0,11,31,52,70,83]];a,f=m.passive_step(subset,mask,op)
        for i,initial in enumerate(subset):
            def rhs(t,y):
                x=y[:96].reshape(6,16);flux=np.zeros((7,16))
                for e,(u,v,q) in enumerate(m.EDGES):
                    if mask[e]:flux[e]=q*np.asarray(m.MOB)*(x[u]/m.V[u]-x[v]/m.V[v])
                return np.r_[(m.INC@flux).ravel(),flux.ravel()]
            sol=solve_ivp(rhs,(0,m.DT),np.r_[initial.ravel(),np.zeros(112)],method='DOP853',rtol=1e-12,atol=1e-15);m.check(sol.success,'REFERENCE_SOLVER');referr=max(referr,np.max(np.abs(sol.y[:96,-1].reshape(6,16)-a[i])),np.max(np.abs(sol.y[96:,-1].reshape(7,16)-f[i])));refs+=1
    test('18 independent ODE stock and edge flux references',refs==18 and referr<=1e-10)
    c=np.zeros((1,6,2,2),dtype=np.int64);c[0,0,0,1]=100000;r=np.zeros((1,6,2,3));r[0,0,0]=[1e-4,1.5e-5,2.5e-6];x=np.zeros((1,6,16));x[0,1,0]=.1;x[0,1,15]=.5
    nc,nr,mv,net=m.migration(x,c,r,m.MASKS['open'],SEED,0);test('juvenile stage and attached reserve conserved',nc[0,1,0,1]>0 and nc[:,:,:,0].sum()==0 and np.array_equal(nc.sum(axis=1),c.sum(axis=1)) and np.max(np.abs(nr.sum(axis=1)-r.sum(axis=1)))<1e-14)
    nc,nr,mv,net=m.migration(x,c,r,m.MASKS['closed'],SEED,0);test('closed barrier blocks animal movement',np.array_equal(nc,c) and np.array_equal(nr,r) and not np.any(mv))
    nc,nr,mv,net=m.migration(x,np.zeros_like(c),np.zeros_like(r),m.MASKS['open'],SEED,0);test('empty guild does not spontaneously appear',not np.any(nc) and not np.any(nr))
    nc,nr,mv,net=m.migration(np.zeros_like(x),c,r,m.MASKS['open'],SEED,0);test('no attractive destination no movement',np.array_equal(nc,c) and not np.any(mv))
    bad=json.loads(m.dump(s));bad['counts'][0][0][0][0]=.5
    for n,fn in [('invalid regime',lambda:m.initialize(cases,'bad',SEED)),('negative seed',lambda:m.initialize(cases,'open',-1)),('corrupt noninteger count',lambda:m.load(json.dumps(bad)))]:
        try:fn()
        except ValueError:test(n,True)
        else:raise ValueError(n)
    return {'tests':tests,'referr':float(referr),'refs':refs,'split':float(split)}

def regime_run(regime):
    start=time.monotonic();mask=m.MASKS[regime];op=m.operators(mask);s=m.initialize(cases,regime,SEED);before=m.dump(s);end,h,e,cp=run(s,90,op,True);m.check(before==m.dump(s),'INPUT_MUTATION');restored,tail,er,_=run(m.load(cp),90,op);m.check(m.dump(restored)==m.dump(end) and len(tail)==45 and all(np.array_equal(x[k],y[k]) for x,y in zip(tail,h[45:]) for k in x),'REPLAY')
    err=np.maximum(e,er);init=snap(s);fin=snap(end);data={k:np.stack([init[k]]+[z[k] for z in h],axis=1) for k in h[0]};results=[];seedrows=[]
    for i,c in enumerate(cases):
        results.append({'case':i,'regime':regime,**{k:c[k] for k in ('composition','web','density','decomposer')},'nutrientRegime':c['regime'],'initialDO':init['do'][i].tolist(),'finalDO':fin['do'][i].tolist(),'initialCounts':init['counts'][i].tolist(),'finalCounts':fin['counts'][i].tolist(),'initialCNP':init['CNP'][i].tolist(),'finalCNP':fin['CNP'][i].tolist(),'finalDissolved':fin['dissolved'][i].tolist(),'finalScore':fin['score'][i].tolist(),'movesByEdge':end['moves'][i].sum(axis=3).tolist(),'movesTotal':fin['migration'][i].tolist(),'passiveNetKg':end['passiveNet'][i].tolist(),'animalNetKg':end['animalNet'][i].tolist()})
    print(regime,'90-day and 45-day replay PASS',round(time.monotonic()-start,2),flush=True)
    if regime=='closed':test('closed graph exact stock and population persistence',all(np.array_equal(end[k],s[k]) for k in ('counts','reserve','passive')) and not np.any(end['moves']))
    else:
        ids=[11,67,83] if regime=='open' else [10,66,82]
        # Full batch rerun preserves RNG case order when seed changes.
        alt,_,ee,_=run(m.initialize(cases,regime,SEED+1),90,op);err=np.maximum(err,ee)
        for i in ids:seedrows.append({'case':i,'regime':regime,'base':end['counts'][i].sum(axis=2).tolist(),'alternative':alt['counts'][i].sum(axis=2).tolist(),'baseMoves':end['moves'][i].sum(axis=(0,1,3)).tolist(),'alternativeMoves':alt['moves'][i].sum(axis=(0,1,3)).tolist()})
    np.savez_compressed(OUT/(regime+'.npz'),**data);(OUT/(regime+'.json')).write_text(json.dumps({'cases':results,'residual':err.tolist(),'seedDiagnostics':seedrows,'tests':tests,'elapsed':time.monotonic()-start},allow_nan=False));print(regime,'saved',flush=True)

def aggregate():
    fx=json.loads((OUT/'fixtures.json').read_text());rs=[json.loads((OUT/(r+'.json')).read_text()) for r in m.MASKS];rows=sum((r['cases'] for r in rs),[]);seeds=sum((r['seedDiagnostics'] for r in rs),[]);err=np.max([r['residual'] for r in rs],axis=0)
    tests.extend(fx['tests']);tests.extend(sum((r['tests'] for r in rs),[]));test('252 exact 45-day checkpoint replays',len(rows)==252);test('open and fragmented movement exercised',all(any(sum(x['movesTotal'])>0 for x in rows if x['regime']==r) for r in ('open','fragmented')));test('six alternative seed diagnostics',len(seeds)==6);test('all material ledgers within predeclared limits',np.max(err[:6])<=1e-10 and err[6]<=1e-8)
    summaries=[]
    for regime in m.MASKS:
        xs=[x for x in rows if x['regime']==regime];summaries.append({'regime':regime,'cases':len(xs),'totalMoves':[sum(x['movesTotal'][j] for x in xs) for j in range(2)],'movedCases':sum(sum(x['movesTotal'])>0 for x in xs),'medianFinalDOSpread':float(np.median([max(x['finalDO'])-min(x['finalDO']) for x in xs])),'herbOccupiedPatchesMedian':float(np.median([sum(y[0]>0 for y in x['finalCounts']) for x in xs if sum(y[0] for y in x['initialCounts'])>0])),'predOccupiedPatchesMedian':float(np.median([sum(y[1]>0 for y in x['finalCounts']) for x in xs if sum(y[1] for y in x['initialCounts'])>0]))})
    report={'scope':'closed freshwater transport only; no local reactions or life cycle; all habitat/transport coefficients synthetic','seed':SEED,'volumesM3':m.V.tolist(),'edges':m.EDGES,'masks':m.MASKS,'quality':m.QUALITY.tolist(),'fieldNames':m.FIELDS,'dtDays':m.DT,'cases':rows,'summaries':summaries,'tests':tests,'mainSteps':252*720,'replaySteps':252*360,'alternativeSeedSteps':168*720,'referenceCases':fx['refs'],'referenceMaxKg':fx['referr'],'passiveSplitMaxKg':fx['split'],'maxResidual':err.tolist(),'seedDiagnostics':seeds,'elapsedSeconds':sum(r['elapsed'] for r in rs)}
    (OUT/'report.json').write_text(json.dumps(report,allow_nan=False,ensure_ascii=False));print(json.dumps({k:v for k,v in report.items() if k not in ('cases','seedDiagnostics')},ensure_ascii=False),flush=True)
if __name__=='__main__':
    import sys
    mode=sys.argv[1]
    if mode=='fixtures':(OUT/'fixtures.json').write_text(json.dumps(fixtures(),allow_nan=False));print(tests)
    elif mode=='aggregate':aggregate()
    else:regime_run(mode)
