# Independent reconstruction of fictional tool scores and native paid experiment histories.
import json,itertools
from pathlib import Path
parts=[(1,3,4,1),(2,8,3,2),(1,5,2,2),(3,12,1,3)]
tasks={'ridge':(12,4,27,9,4),'scarce':(7,3,20,6,3),'training':(9,2,24,8,3)}
def evaluate(d,task):
 load,rough,budget,limit,cycles=tasks[task]
 assert len(d)==4 and all(0<=v<4 for v in d[:3]) and 0<=d[3]<3
 a,b,c=[parts[i] for i in d[:3]];j=d[3]
 material=a[3]+b[3]+c[3]+j;mass=a[0]+b[0]+c[0]+j
 capacity=min(a[1]+j,b[1]+2*j);per=c[2]*rough+mass+max(0,j-1)+(load+2)//3
 safe=capacity>=(load+1)//2 and material<=limit
 n=min(cycles,budget//per) if safe else 0
 energy=n*per;delivered=n*load
 return dict(safe=safe,material=material,mass=mass,capacity=capacity,perCycle=per,completed=n,energy=energy,delivered=delivered,score=100*delivered-energy-material,reason='material-limit' if material>limit else 'weak-link' if capacity<(load+1)//2 else 'energy-limit' if n==0 else 'tested')
def read(p):return json.loads(Path(p).read_text())
rows=[]
for r in read('p12-evidence/functional.json')['rows']:
 best=evaluate(r['baselineDesign'],r['task']);assert best==r['baseline'] and best['safe'] and best['delivered']>0
 seen={tuple(r['baselineDesign'])};energy=loan=fail=0
 for t in r['history'][1:]:
  d=tuple(t['design']);assert d not in seen;seen.add(d);v=evaluate(d,r['task']);assert v==t['result']
  assert t['improved']==(v['score']>best['score'])
  if v['score']>best['score']:best=v
  else:fail+=1
  energy+=30+v['energy'];loan+=v['material']
 assert best==r['best']['result'] and evaluate(r['best']['design'],r['task'])==best and best['score']>r['baseline']['score']
 assert energy==r['energy'] and loan==r['loans']
 optimal=max(evaluate(d,r['task'])['score'] for d in itertools.product(range(4),range(4),range(4),range(3)))
 rows.append(dict(seed=r['seed'],task=r['task'],before=r['baseline']['delivered'],after=best['delivered'],energyBefore=r['baseline']['energy'],energyAfter=best['energy'],scoreBefore=r['baseline']['score'],scoreAfter=best['score'],optimal=optimal,failed=fail))
assert len(rows)==18 and any(r['after']>r['before'] for r in rows)
native=[]
for seed in [17,29,37]:
 files=list(Path('prior').glob(f'p12-native-{seed}/**/result.json'));assert len(files)==1,files
 r=read(files[0])['rows'][0];assert r['seed']==seed and r['trials']==len(r['history'])
 events=r['history'];keys={(e['region'],e['revision'],e['actor']) for e in events};assert len(keys)==len(events)
 for e in events:
  assert e['result']==evaluate(e['design'],'training');assert e['energyJ']==30+e['result']['energy']
  assert e['loanKg']==e['returnedKg']==e['result']['material'];assert e['workMinutes']==1 and e['source'] in ('research_success','research_failed')
  assert e['improved']==(e['result']['score']>e['bestBefore'])
 assert sum(e['energyJ'] for e in events)==r['energy'];assert sum(e['loanKg'] for e in events)==r['loans'];assert sum(e['improved'] for e in events)==r['improved']
 for region,z in r['zones'].items():
  local=[e for e in events if e['region']==region];assert z['history']==local
  assert z['trials']==len(local) and z['failed']+z['improved']==len(local)
  assert z['best']['result']==evaluate(z['best']['design'],'training')
  assert z['best']['design']==[0,0,0,0] or any(e['design']==z['best']['design'] for e in events)
 assert r['zones']['A']['knowledgeSent']+r['zones']['B']['knowledgeSent']==r['zones']['A']['knowledgeReceived']+r['zones']['B']['knowledgeReceived']
 native.append(dict(seed=seed,trials=len(events),improved=r['improved'],failed=r['failed'],energy=r['energy'],loan=r['loans'],knowledge=sum(z['knowledgeSent'] for z in r['zones'].values()),bestDelivered={k:z['best']['result']['delivered'] for k,z in r['zones'].items()}))
result=dict(status='P12_FUNCTIONAL_INDEPENDENT_PASS',functionalChecks=1152,rows=rows,native=native)
Path('p12-evidence/final-audit.json').write_text(json.dumps(result,indent=2));print(json.dumps(result))
