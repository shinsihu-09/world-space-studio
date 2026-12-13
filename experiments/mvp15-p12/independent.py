# Independent mathematical evaluation of all submitted designs, without importing JS.
import json,itertools
from pathlib import Path
x=json.loads(Path('p12-evidence/heldout.json').read_text())
parts=[(1,3,4,1),(2,8,3,2),(1,5,2,2),(3,12,1,3)]
tasks={'ridge':(12,4,27,9,4),'scarce':(7,3,20,6,3),'training':(9,2,24,8,3)}
def evaluate(d,task):
 load,rough,budget,limit,cycles=tasks[task]
 a,b,c=[parts[i] for i in d[:3]];j=d[3]
 material=a[3]+b[3]+c[3]+j;mass=a[0]+b[0]+c[0]+j
 capacity=min(a[1]+j,b[1]+2*j);per=c[2]*rough+mass+max(0,j-1)+(load+2)//3
 safe=capacity>=(load+1)//2 and material<=limit
 n=min(cycles,budget//per) if safe else 0
 energy=n*per;delivered=n*load
 return dict(safe=safe,material=material,mass=mass,capacity=capacity,perCycle=per,completed=n,energy=energy,delivered=delivered,score=100*delivered-energy-material,reason='material-limit' if material>limit else 'weak-link' if capacity<(load+1)//2 else 'energy-limit' if n==0 else 'tested')
rows=[]
for r in x['rows']:
 best=evaluate([0,0,0,0],r['task']);assert best==r['baseline'];seen=set();energy=0;loan=0;failed=0
 for t in r['history']:
  d=tuple(t['design']);assert d not in seen;seen.add(d);v=evaluate(d,r['task']);assert v==t['result'];assert t['improved']==(v['score']>best['score'])
  if v['score']>best['score']:best=v
  else:failed+=1
  energy+=30+v['energy'];loan+=v['material']
 assert best==r['best']['result'];assert evaluate(r['best']['design'],r['task'])==best
 assert best['delivered']>r['baseline']['delivered'] and best['safe'];assert energy==r['energy'] and loan==r['loanKg']==r['returnedKg']
 optimal=max(evaluate(d,r['task'])['score'] for d in itertools.product(range(4),range(4),range(4),range(3)))
 rows.append(dict(seed=r['seed'],task=r['task'],delivered=best['delivered'],baseline=r['baseline']['delivered'],score=best['score'],optimal=optimal,failed=failed))
assert len(rows)==12
result=dict(status='P12_INDEPENDENT_HELDOUT_PASS',checked=576,rows=rows)
Path('p12-evidence/independent.json').write_text(json.dumps(result,indent=2));print(json.dumps(result))
