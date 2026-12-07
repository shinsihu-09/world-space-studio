import csv, pathlib, sys, json, math, statistics
from model import *
import importlib.util
spec=importlib.util.spec_from_file_location('quota_source',pathlib.Path(__file__).resolve().parent.parent/'e-f08-paired-quota'/'audit.py')
quota_source=importlib.util.module_from_spec(spec);spec.loader.exec_module(quota_source)
read_observations=quota_source.read
OUT=pathlib.Path('f08-foodweb-evidence')
REG={'N-low':(1.,5.),'P-low':(30.,.05),'balanced':(30.,2.)}
DENS={'low-assumed':1e-6,'median-observed-scale':9.144397961e-6,'max-observed-scale':.000197692613}
def run(s,q,dt,days,record=True):
    start=total(s);err=[0.,0.,0.];series=[];cumulative={}
    for i in range(round(days/dt)):
        s,f=step(s,q,dt)
        for k,v in f.items():
            dest=cumulative.setdefault(k,[0.,0.,0.])
            for j,x in enumerate(v):dest[j]+=x
        for j,x in enumerate(total(s)):err[j]=max(err[j],abs(x-start[j]))
        if record and (i+1)%round(1/dt)==0:series.append({'day':round((i+1)*dt),'stocks':s})
    check(max(err)<1e-12,'LONG_BALANCE')
    return s,series,cumulative,err
def main():
    rows,counts=read_observations(pathlib.Path('intake/f08-intake-evidence/zenodo/R_EE.zip'))
    selected=[]
    for species in counts:
        sub=[(i,q) for s,i,q in rows if s==species];med=statistics.median(q[1] for i,q in sub)
        i,q=min(sub,key=lambda x:(abs(x[1][1]-med),x[0]));selected.append({'species':species,'id':i,'quota':q})
    observed=tuple(x['quota'] for x in selected)
    tests=[]
    def test(n,fn):fn();tests.append(n)
    def reject(fn,code):
        try:fn()
        except ValueError as e:check(str(e)==code,'WRONG_ERROR');return
        raise AssertionError('invalid accepted')
    test('paired observations pinned',lambda:check(len(rows)==1002 and len(selected)==2,'ROWS'))
    s=initial(30,2,1e-5,1e-6,1e-6);before=json.dumps(s);a,f=step(s,observed,.25)
    test('atomic state',lambda:check(json.dumps(s)==before,'MUTATION'))
    test('per-step CNP conservation',lambda:check(max(abs(x-y) for x,y in zip(total(s),total(a)))<1e-12,'BALANCE'))
    def feeding_identity():
        for k in ('herbivore','predator','microbe'):
            for i in range(3):check(abs(f[k+'_ingestion'][i]-sum(f[k+'_'+x][i] for x in ('retained','waste','mineral')))<1e-15,'FEED_BALANCE')
    test('mixed composition feeding ledger',feeding_identity)
    def zero_guild():
        a,f=step(initial(30,2),observed,.25)
        for k in ('herbivore','predator','microbe'):check(a[k]==[0.,0.,0.] and f[k+'_ingestion']==[0.,0.,0.],'ZERO_GUILD')
    test('no spontaneous guild growth',zero_guild)
    def no_prey():
        s=initial(30,2,1e-5,0.,1e-6)
        for k in ('producerA','producerB','detritus'):s[k]=[0.,0.,0.]
        a,f=step(s,observed,.25);check(f['herbivore_ingestion']==[0.,0.,0.] and f['microbe_ingestion']==[0.,0.,0.],'NO_PREY')
        s['predator']=[1e-6*x for x in P['pred_quota']]
        a,f=step(s,observed,.25)
        check(f['predator_waste'][0]>0 and f['microbe_ingestion'][0]>0 and f['microbe_ingestion'][0]<=f['predator_waste'][0],'SAME_STEP_WASTE')
        s['herbivore']=[0.,0.,0.];a,f=step(s,observed,.25);check(f['predator_ingestion']==[0.,0.,0.] and f['microbe_ingestion']==[0.,0.,0.],'NO_HERB')
    test('zero prey',no_prey)
    def no_nutrient():
        for n,p in [(0,2),(30,0)]:
            a,f=step(initial(n,p),observed,.25)
            check(f['incorporation_producerA']==f['incorporation_producerB']==[0.,0.,0.],'NUTRIENT')
    test('zero nutrient',no_nutrient)
    test('invalid dt and quotas',lambda:[reject(lambda:step(s,q,dt),code) for q,dt,code in [(observed,0,'DT'),(observed,.5,'DT'),(((1,0,1),observed[1]),.25,'QUOTA')]])
    bad={k:list(v) for k,v in s.items()};bad['detritus'][1]=-1
    test('invalid stock rejected',lambda:reject(lambda:step(bad,observed,.25),'STOCK'))
    cases=[];maxerr=[0.,0.,0.];replay=0;steps=0;refined=0
    for regime,(n,p) in REG.items():
        for mode,q in [('fixed',(FIX,FIX)),('observed-pair',observed)]:
            for web,density,z in [('producers-only','none',0.)]+[(w,d,z) for w in ('herbivore','predator') for d,z in DENS.items()]:
                for decomposer in (False,True):
                    s0=initial(n,p,z,z*.1 if web=='predator' else 0.,1e-6 if decomposer else 0.)
                    final,series,flux,err=run(s0,q,.25,90);steps+=360
                    mid,_,_,_=run(s0,q,.25,45,False)
                    restored=json.loads(json.dumps(mid));end,tail,_,_=run(restored,q,.25,45)
                    check(end==final and [x['stocks'] for x in tail]==[x['stocks'] for x in series[45:]],'REPLAY');replay+=180
                    refinement=None
                    if density=='median-observed-scale' and decomposer and web=='predator':
                        fine,_,_,_=run(s0,q,.125,90,False);refined+=720
                        refinement={k:abs(fine[k][0]-final[k][0]) for k in POOLS}
                    for i,x in enumerate(err):maxerr[i]=max(maxerr[i],x)
                    cases.append({'regime':regime,'composition':mode,'web':web,'density':density,'decomposer':decomposer,'initial':s0,'final':final,'series':series,'flux':flux,'refinementAbsoluteC':refinement})
    test('all 84 cases 90d',lambda:check(len(cases)==84 and steps==30240,'CASES'))
    test('exact checkpoint replay',lambda:check(replay==15120,'REPLAY'))
    test('trophic transfers exercised',lambda:check(all(any(c['flux'][k+'_ingestion'][0]>0 for c in cases) for k in ('herbivore','predator','microbe')),'TRANSFER'))
    test('all long conservation',lambda:check(max(maxerr)<1e-12,'RESIDUAL'))
    r={'scope':'synthetic guild biomass, observed composition and initial zoo scale only; no demographic or oxygen calibration','oxygen':None,'grossPhotosynthesis':None,'selected':selected,'parameters':P,'densitiesKgC_M3':DENS,'regimesUMolL':REG,'steps':steps,'simulatedDays':len(cases)*90,'replaySteps':replay,'refinementSteps':refined,'maxResidualKgM3':maxerr,'tests':tests,'cases':cases}
    OUT.mkdir(exist_ok=True);(OUT/'report.json').write_text(json.dumps(r,allow_nan=False,ensure_ascii=False))
    print(json.dumps({**r,'cases':len(cases)},ensure_ascii=False))
if __name__=='__main__':main()
