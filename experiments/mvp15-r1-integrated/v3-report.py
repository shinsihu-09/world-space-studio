"""Recompute from raw individual runs. Reject stale or misrouted samples."""
import json,sys,statistics as st
from pathlib import Path
root,audit,modules,out=map(Path,sys.argv[1:5])
rows=[json.loads(p.read_text()) for p in root.glob('*-*.json')]
assert len(rows)==48 and len({r['host'] for r in rows})==len({r['node'] for r in rows})==1
modes=['individual','first','second','third']
report=dict(format='W-D12-03',goal=100000,cases=[],node=rows[0]['node'],host=rows[0]['host'])
for r in rows:
 assert 0<r['cpu']<=4 and r['tick']>0 and r['summary']['active']==1000000
 assert ('layeredCalls' in r['stats'])==(r['mode']=='third')
 if r['mode']=='individual':assert r['stats']['individualAudit'] and r['stats']['personActions']==r['stats']['transitionCalls']
 if r['mode']=='second':assert 'privateSteps' in r['stats']
 if r['mode']=='third':
  z=r['stats']
  assert z['layeredCalls']+z['privateSteps']==z['groupTransitions']+z['individualTransitions']
  assert sum(z['routes'])==z['layeredCalls'] and z['powers']<=z['privateSteps']
 assert r['stats']['personActions']==r['summary']['counts']['accepted']+r['summary']['counts']['denied']
 r['full']=r['withInput']+r['restore']
for profile in ['approved','legacy']:
 for scenario,seed in [('normal',37),('shortage',29)]:
  group=[r for r in rows if r['scenario']==scenario and r['profile']==profile]
  assert len(group)==12
  for key in ['initial','final','next','summary','bytes']:
   assert all(r[key]==group[0][key] for r in group)
  results={}
  for mode in modes:
   trials=[r for r in group if r['mode']==mode]
   assert sorted(r['trial'] for r in trials)==['1','2','3']
   results[mode]={}
   for field in 'compute init prep total save disk durable withInput restore verify rss bytes tick full'.split():
    values=[r[field] for r in trials]
    results[mode][field]=dict(min=min(values),median=st.median(values),max=max(values))
  x=sorted(trials,key=lambda q:q['compute'])[1]
  fields=['compute','total','durable','withInput','full']
  med=lambda m,k:results[m][k]['median']
  ratios=lambda m:{k:med(m,k)/med('third',k) for k in fields}
  target={k:med('individual',k)/100000 for k in fields}
  info=dict(profile=profile,scenario=scenario,seed=seed,results=results,gain=ratios('individual'),algorithm=ratios('first'),v2=ratios('second'),target=target,stats=x['stats'],summary=x['summary'],final=x['final'],next=x['next'])
  report['cases'].append(info)
  print(profile,scenario,[round(med(m,'compute'),3) for m in modes],info['gain'],info['v2']['compute'],x['stats']['powers'])
report['checkpoints']=[json.loads((audit/f'{s}.json').read_text()) for s in [37,29,53]]
assert all(c['rollback'] for c in report['checkpoints'])
report['modules']={}
for s in ['normal','shortage']:
 info={}
 for row in (modules/f'modules-{s}.log').read_text().splitlines():
  x=json.loads(row)
  if x['name']=='IR':continue
  info[x['name']]={k:st.median(a['ms'] for a in x['samples'] if a['mode']==k) for k in ['base','candidate']}
 cells=[json.loads(v) for v in (modules/f'cells-{s}.log').read_text().splitlines()]
 assert len(cells)==9 and len({x['digest'] for x in cells})==1
 info['W02']={str(k):st.median(a['wall'] for a in cells if a['count']==k) for k in [1,2,4]}
 report['modules'][s]=info
out.write_text(json.dumps(report,indent=2))
