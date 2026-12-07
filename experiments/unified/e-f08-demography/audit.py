import pathlib,json,hashlib,math,copy,statistics
from model import *
OUT=pathlib.Path('f08-demography-evidence')
SHA='034cf0925e35ee05ddcf5317a71142d7d36de36111683cd055011e7a6710ada2'
def run(s,q,dt,days):
    series=[];res=[0.,0.,0.];er=0.
    for i in range(round(days/dt)):
        s=step(s,q,dt)
        res=[max(a,abs(b-c)) for a,b,c in zip(res,totals(s),s['initial'])]
        er=max(er,abs(energy(s)-(s['initialEnergy']+s['ledger']['energyIn']-s['ledger']['heat'])))
        if (i+1)%round(1/dt)==0:
            series.append({'day':s['day'],'adult':[s['guilds'][k]['adult'] for k in G],'juvenile':[sum(n for _,n in s['guilds'][k]['juveniles']) for k in G],'counts':[count(s['guilds'][k]) for k in G],'reserveC':[s['guilds'][k]['reserve'][0] for k in G],'producerC':sum(s['pools'][k][0] for k in ('producerA','producerB'))/V,'microbeC':s['pools']['microbe'][0]/V,'energyMJ':energy(s),'ledger':copy.deepcopy(s['ledger'])})
    return s,series,res,er
def main():
    b=pathlib.Path('previous/f08-foodweb-evidence/report.json').read_bytes();check(hashlib.sha256(b).hexdigest()==SHA,'HASH')
    raw=json.loads(b);cases=raw['cases'];check(len(cases)==84,'CASES')
    fixed=(1.,16*W[1]/(106*W[0]),W[2]/(106*W[0]));observed=tuple(x['quota'] for x in raw['selected'])
    tests=[]
    def test(n,x):check(x,n);tests.append(n)
    s=initialize(cases[-1]);before=json.dumps(s);z=step(s,observed,.25);test('input immutable',json.dumps(s)==before)
    test('initial exact CNP conservation',max(abs(a-b) for a,b in zip(totals(s),s['initial']))<1e-10)
    test('integer count and energy',all(type(count(g)) is int for g in z['guilds'].values()))
    empty=initialize(cases[0]);a=step(empty,(fixed,fixed),.25);test('no spontaneous consumers',all(count(g)==0 for g in a['guilds'].values()))
    # Isolate reserve-funded purchase/maturation and blocked nutrient test from full model.
    g=s['guilds']['herb'];c=G['herb']['body']*.25
    g['reserve']=[10*c,10*c*G['herb']['q'][1],0.]
    test('zero P blocks birth',capacity(g,G['herb']['q'],c,.1)==0)
    g['reserve']=[100*c,100*c*G['herb']['q'][1],100*c*G['herb']['q'][2]]
    old=g['reserve'].copy();purchase(s,'herb',2,c)
    test('birth stock and overhead paid',abs(old[0]-g['reserve'][0]-2*c*1.1)<1e-18 and abs(old[2]-g['reserve'][2]-2*c*G['herb']['q'][2])<1e-18)
    # Full-step starvation fixture: move initial producer and reserves into detritus.
    starve=initialize(cases[-1])
    for k in ('producerA','producerB'):add(starve['pools']['detritus'],starve['pools'][k]);starve['pools'][k]=zero()
    for k,g in starve['guilds'].items():add(starve['pools']['detritus'],g['reserve']);g['reserve']=zero()
    z=step(starve,observed,.25)
    test('starvation without producer food',z['ledger']['herb']['starved']>0 and count(z['guilds']['herb'])==0)
    bad=initialize(cases[-1]);bad['pools']['detritus'][1]=-1
    try:step(bad,observed,.25)
    except ValueError as e:test('negative stock rejected',str(e)=='STOCK')
    else:raise ValueError('bad stock accepted')
    results=[];maxerr=[0.,0.,0.];emax=0.;replay=0;fineSteps=0
    for i,c in enumerate(cases):
        q=(fixed,fixed) if c['composition']=='fixed' else observed
        s=initialize(c);end,series,res,er=run(s,q,.25,90);mid,_,_,_=run(s,q,.25,45)
        tail,seq,_,_=run(json.loads(json.dumps(mid)),q,.25,45)
        check(tail==end and seq==series[45:],'REPLAY');replay+=180
        maxerr=[max(a,b) for a,b in zip(maxerr,res)];emax=max(emax,er)
        finer=None
        if c['density']=='median-observed-scale' and c['decomposer'] and c['web']=='predator':
            f,_,_,_=run(s,q,.125,90);fineSteps+=720
            finer={'counts':[count(f['guilds'][k]) for k in G],'coarseCounts':[count(end['guilds'][k]) for k in G]}
        results.append({'index':i,**{k:c[k] for k in ('regime','composition','web','density','decomposer')},'initialCounts':[count(s['guilds'][k]) for k in G],'finalCounts':[count(end['guilds'][k]) for k in G],'ledger':end['ledger'],'series':series,'halfStepDiagnostic':finer})
    test('all 84 cases and checkpoint replay',len(results)==84 and replay==15120)
    test('CNP and energy conservation',max(maxerr)<1e-10 and emax<1e-8)
    test('birth and maturation actually exercised',all(any(r['ledger'][k][m]>0 for r in results) for k,m in [('herb','birth'),('herb','mature')]))
    test('starvation and predation exercised',any(r['ledger']['herb']['starved']>0 for r in results) and any(r['ledger']['herb']['predated']>0 for r in results))
    test('structural predation demand ledger closes',all(abs(r['ledger']['predationRequestedC']-r['ledger']['predationStructuralC']-r['ledger']['unmetPredationC'])<1e-10 and r['ledger']['predationC']+1e-14>=r['ledger']['predationStructuralC'] for r in results))
    counts={k:{'seeded':sum(r['initialCounts'][j]>0 for r in results),'remaining':sum(r['initialCounts'][j]>0 and r['finalCounts'][j]>0 for r in results),'births':sum(r['ledger'][k]['birth'] for r in results),'matured':sum(r['ledger'][k]['mature'] for r in results),'naturalDeaths':sum(r['ledger'][k]['death'] for r in results),'starved':sum(r['ledger'][k]['starved'] for r in results),'predated':sum(r['ledger'][k]['predated'] for r in results)} for j,k in enumerate(G)}
    report={'scope':'integer synthetic cohort research; not empirical demographic or oxygen validation','volumeM3':V,'energyProxyMJPerKgC':MJ,'parameters':P,'guildParameters':G,'cases':results,'summary':counts,'steps':84*360,'replaySteps':replay,'fineSteps':fineSteps,'maxResidualKg':maxerr,'maxEnergyResidualMJ':emax,'tests':tests,'oxygen':None,'grossPhotosynthesis':None}
    OUT.mkdir(exist_ok=True);(OUT/'report.json').write_text(json.dumps(report,allow_nan=False));print(json.dumps({k:v for k,v in report.items() if k!='cases'},allow_nan=False))
if __name__=='__main__':main()
