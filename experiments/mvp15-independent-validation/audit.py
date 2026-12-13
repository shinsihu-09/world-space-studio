"""D-team evidence auditor. Standard library only; never edits engine code.
Historical ZIP audit and prospective R04 evidence gate are distinct.
"""
import hashlib, json, math, statistics, sys, zipfile
from pathlib import Path
from copy import deepcopy
def need(ok, msg):
    if not ok: raise ValueError(msg)
def sha(b): return hashlib.sha256(b).hexdigest()
def digest(s): return isinstance(s,str) and len(s)==64 and all(c in '0123456789abcdef' for c in s)
def positive(x): return type(x) in (float,int) and math.isfinite(x) and x>0
def med(xs): return statistics.median(xs)
CASES=('100-normal','100-shortage','100-shock','1000-normal')
FAULTS=('stale','duplicate','missing','corrupt','exit','cancel','ownership')
VIEWS=('pc','ipad-portrait','mobile')
PIN={
'p03':('f373209e01a3c7aabf19653ae74d31777fce8d61e2bbdd4db14d80883aa995bd',2338985),
'r01':('41c18953f252b450a9370ac6c2161191d0f33c75ff42c6e7dc48565984ebfcf9',25204),
'r02a':('664efd840ee535872d13662ebaf5245be9b8087bba3cb2e12a180e46f6994d72',6823),
'r02b':('819d335db7a1c043f893af0ffc0acabae53f45c7b5ad6fb72ef8e2691f4f68c3',6823)}
def archive(root, name):
    b=(root/(name+'.zip')).read_bytes()
    need((sha(b),len(b))==PIN[name],name+' raw zip mismatch')
    z=zipfile.ZipFile(root/(name+'.zip'))
    need(z.testzip() is None,name+' CRC')
    names=z.namelist(); need(len(set(names))==len(names), 'duplicate zip member')
    need(sum(i.file_size for i in z.infolist())<=128*1024**2,'archive cap')
    return z
def member(z, basename):
    matches=[n for n in z.namelist() if Path(n).name==basename]
    need(len(matches)==1,'missing/duplicate '+basename)
    return z.read(matches[0])
def load(z, name): return json.loads(member(z,name))
def pairs(ref,cand):
    need(len(ref)==len(cand)==3,'3 pairs required')
    for a,b in zip(ref,cand):
        for k in ('wall','p95','maxRSS','peak'):
            need(positive(a[k]) and positive(b[k]),'invalid '+k)
        for k in ('final','next'):
            need(digest(a[k]) and a[k]==b[k], 'state mismatch '+k)
        need(a['node']==b['node'] and a['cpu']==b['cpu'],'environment mismatch')
    ratios={k:med([b[k]/a[k] for a,b in zip(ref,cand)]) for k in ('p95','maxRSS','peak')}
    aggregate={k:med([b[k] for b in cand])/med([a[k] for a in ref]) for k in ratios}
    improvement=1-med([b['wall'] for b in cand])/med([a['wall'] for a in ref])
    wins=sum(b['wall']<a['wall'] for a,b in zip(ref,cand))
    return dict(improvement=improvement,wins=wins,pairedRatios=ratios,ratioOfMedians=aggregate,
        gate=wins>=2 and improvement>=.05 and max(ratios.values())<=1.10 and max(aggregate.values())<=1.10)
def historic(root):
    out={}
    with archive(root,'p03') as z:
        rows=load(z,'daily.json'); s=load(z,'summary.json')
        need(len(rows)==90 and s['revision']==129600 and s['n']==1000,'P03 duration')
        keys=('water','C','N','P')
        for i,r in enumerate(rows,1):
            need(r['day']==i and r['revision']==i*1440,'day sequence')
            need(r['population']==1000+r['births']-r['deaths']>0,'population ledger')
            for k in keys:
                need(math.isfinite(r['balance'][k]) and abs(r['balance'][k])<1e-6,'daily balance')
                for g in ('regionalBalance','controlBalance'):
                    for region in ('A','B'):
                        need(abs(r[g][region][k])<1e-6,'regional/control balance')
        mx={k:max(abs(r['balance'][k]) for r in rows) for k in keys}
        need(mx==s['maxDailyResidual'] and rows[-1]==s['final'],'summary mismatch')
        need([c['day'] for c in s['checkpoints']]==[1,7,45,90],'checkpoint days')
        for c in s['checkpoints']:
            for typ in ('human','control'):
                b=member(z,f"{typ}-{c['day']}.json")
                need(sha(b)==c[typ+'Hash'] and len(b)==c[typ+'Bytes'],'checkpoint bytes')
        out['p03']=dict(days=len(rows),finalPopulation=rows[-1]['population'],trades=rows[-1]['trades'],
                       dailyMax=mx,checkpointHashes=8,wallMs=s['wallMs'],rawHash=PIN['p03'][0])
    with archive(root,'r01') as z:
        result={}
        for c in CASES:
            e=load(z,c+'-exact.json')
            need(e['consecutive']==60 and e['prefixes']==6 and e['rollback'] is True and e['nextExact'] is True,'R01 exact record')
            r=[load(z,f'{c}-{i}-reference.json') for i in (1,2,3)]
            a=[load(z,f'{c}-{i}-candidate.json') for i in (1,2,3)]
            for i,(x,y) in enumerate(zip(r,a),1):
                for row,engine in ((x,'reference'),(y,'candidate')):
                    need(row['c']==c and row['pair']==i and row['engine']==engine and len(row['blocks'])==20,'pair identity')
                    need(all(positive(t) for t in row['blocks']),'block values')
                    need(sorted(row['blocks'])[18]==row['p95'],'p95 calculation')
            result[c]=pairs(r,a)
        out['r01']=result
    for name in ('r02a','r02b'):
        with archive(root,name) as z:
            out[name]=dict(rawHash=PIN[name][0],members=z.namelist(),
                           status='BLOCKED_INFRASTRUCTURE_FROM_CI_LOG_NOT_RETRIED')
    return out
def gate(x):
    # Input must be produced from independent execution, not developer summaries.
    # This validates evidence structure/math; does not authenticate its provenance.
    need(x['schema']=='ws-d-r04-v1','schema')
    need(x['base']=='5aa3cffd6e78b3154f8802ea5a8162fbed5509a1','base')
    need(isinstance(x['candidate'],str) and len(x['candidate'])==40 and all(c in '0123456789abcdef' for c in x['candidate']),'candidate SHA')
    need(x['environment']['logicalCPU']>=5 and x['environment']['effectiveCPU']>=5,'BLOCKED_CPU')
    cap=x['environment']['rssCapBytes']
    need(positive(cap) and cap<=min(2**31,.7*x['environment']['availableBytes']),'memory cap')
    expected={(c,w) for c in CASES for w in (1,2,4)}
    actual=[(r['case'],r['workers']) for r in x['exact']]
    need(len(actual)==len(expected) and set(actual)==expected,'exact matrix')
    for r in x['exact']:
        for k,n in [('consecutive',60),('prefixes',6)]:
            values=r[k]; need(len(values)==n and all(len(p)==2 and digest(p[0]) and p[0]==p[1] for p in values),k+' exact')
        need(r['rollback'] is True and r['restoreNextExact'] is True and r['ledgerPass'] is True,'correctness')
    need(set(x['faults'])==set(FAULTS) and all(x['faults'][f] is True for f in FAULTS),'faults')
    need(x['day90NextExact'] is True and x['regressionPassed']>=205 and x['regressionFailed']==0 and x['regressionSkipped']==0,'regression')
    need(set(x['ui'])==set(VIEWS) and all(x['ui'][v] is True for v in VIEWS),'viewport')
    need(x['uiStopSaveLoadFault'] is True,'UI actions')
    need(len(x['bench'])==len(CASES) and {b['case'] for b in x['bench']}==set(CASES),'bench matrix')
    results={}
    for b in x['bench']:
        need(b['ticks']==240 and b['scope']=='full-world' and b['workers'] in (1,2,4),'benchmark scope')
        need(b['sameHost'] is True and b['serialOrderAlternated'] is True,'paired design')
        need(all(max(r['peak'],r['maxRSS'])<=cap for r in b['reference']+b['candidate']),'resource cap')
        results[b['case']]=pairs(b['reference'],b['candidate'])
    return dict(status='EVIDENCE_GATE_PASS' if all(v['gate'] for v in results.values()) else 'BLOCKED_PERFORMANCE',results=results)
def selftest():
    h='a'*64
    def row(wall): return dict(wall=wall,p95=10,maxRSS=100,peak=100,final=h,next=h,node='v22',cpu=5)
    x=dict(schema='ws-d-r04-v1',base='5aa3cffd6e78b3154f8802ea5a8162fbed5509a1',candidate='b'*40,
        environment=dict(logicalCPU=5,effectiveCPU=5,rssCapBytes=1000,availableBytes=2000),
        exact=[dict(case=c,workers=w,consecutive=[[h,h]]*60,prefixes=[[h,h]]*6,rollback=True,restoreNextExact=True,ledgerPass=True) for c in CASES for w in (1,2,4)],
        faults=dict.fromkeys(FAULTS,True),day90NextExact=True,regressionPassed=205,regressionFailed=0,regressionSkipped=0,
        ui=dict.fromkeys(VIEWS,True),uiStopSaveLoadFault=True,
        bench=[dict(case=c,ticks=240,scope='full-world',workers=4,sameHost=True,serialOrderAlternated=True,
                    reference=[row(100) for _ in range(3)],candidate=[row(90) for _ in range(3)]) for c in CASES])
    need(gate(x)['status']=='EVIDENCE_GATE_PASS','positive fixture')
    tests=1
    for field in ('stale','missing','corrupt','exit','cancel','ownership','duplicate'):
        y=deepcopy(x); y['faults'][field]=False
        try: gate(y)
        except ValueError: tests+=1
        else: raise ValueError('accepted fault '+field)
    for mutate in (lambda y:y['environment'].update(logicalCPU=4),
        lambda y:y['exact'].pop(),lambda y:y['exact'][0]['consecutive'][0].__setitem__(1,'c'*64),
        lambda y:y['ui'].update(mobile=False),lambda y:y.update(regressionSkipped=1),
        lambda y:y['bench'][0].update(scope='proposal-only'),
        lambda y:y['bench'][0]['candidate'][0].update(final='c'*64),
        lambda y:y['bench'][0]['candidate'][0].update(wall=float('nan')),
        lambda y:y['bench'][0]['candidate'][0].update(maxRSS=1001)):
        y=deepcopy(x); mutate(y)
        try: gate(y)
        except ValueError: tests+=1
        else: raise ValueError('invalid fixture accepted')
    for k,v in [('wall',97),('p95',12),('maxRSS',112),('peak',112)]:
        y=deepcopy(x)
        for r in y['bench'][0]['candidate']: r[k]=v
        need(gate(y)['status']=='BLOCKED_PERFORMANCE','missed '+k); tests+=1
    return dict(syntheticTests=tests,scope='evidence evaluator only, no R04 execution')
if __name__=='__main__':
    mode=sys.argv[1]
    if mode=='selftest': result=selftest()
    elif mode=='historic': result=historic(Path(sys.argv[2]))
    elif mode=='r04': result=gate(json.loads(Path(sys.argv[2]).read_text()))
    else: raise ValueError('mode')
    print(json.dumps(result,indent=2,allow_nan=False))
