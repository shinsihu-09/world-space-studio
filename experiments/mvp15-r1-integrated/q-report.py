"""Recompute from raw individual runs. Reject stale or misrouted samples."""
import json,sys,statistics as st
from pathlib import Path
root,audit,modules,out=map(Path,sys.argv[1:5])
rows=[json.loads(p.read_text()) for p in root.glob('*-*.json')]
assert len(rows)==48 and len({r['host'] for r in rows})==len({r['node'] for r in rows})==1
modes=['individual','second','third','fourth']
report=dict(format='W-D12-04',goal=100000,cases=[],node=rows[0]['node'],host=rows[0]['host'])
for r in rows:
 assert 0<r['cpu']<=4 and r['tick']>0 and r['summary']['active']==1000000
 assert ('layeredCalls' in r['stats'])==(r['mode'] in ('third','fourth'))
 assert ('vectorRows' in r['stats'])==(r['mode']=='fourth')
 if r['mode']=='individual':assert r['stats']['individualAudit'] and r['stats']['personActions']==r['stats']['transitionCalls']
 if r['mode']=='second':assert 'privateSteps' in r['stats']
 if r['mode']=='fourth':
  z=r['stats']
  assert z['layeredCalls']+z['privateSteps']==z['groupTransitions']+z['individualTransitions']
  assert sum(z['routes'])==z['layeredCalls'] and z['powers']<=z['privateSteps']
 assert r['stats']['personActions']==r['summary']['counts']['accepted']+r['summary']['counts']['denied']
 r['cpuMs']=sum(r['cpuTime'].values())/1000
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
   for field in 'compute init prep total save disk durable withInput restore verify rss bytes tick full cpuMs'.split():
    values=[r[field] for r in trials]
    results[mode][field]=dict(min=min(values),median=st.median(values),max=max(values))
  x=sorted(trials,key=lambda q:q['compute'])[1]
  fields=['compute','total','durable','withInput','full']
  med=lambda m,k:results[m][k]['median']
  ratios=lambda m:{k:med(m,k)/med('fourth',k) for k in fields}
  target={k:med('individual',k)/100000 for k in fields}
  info=dict(profile=profile,scenario=scenario,seed=seed,results=results,gain=ratios('individual'),algorithm=ratios('third'),v2=ratios('second'),target=target,stats=x['stats'],summary=x['summary'],final=x['final'],next=x['next'])
  report['cases'].append(info)
  print(profile,scenario,[round(med(m,'compute'),3) for m in modes],info['gain'],info['v2']['compute'],x['stats']['powers'])
report['checkpoints']=[json.loads((audit/f'{s}.json').read_text()) for s in [37,29,53]]
assert all(c['rollback'] for c in report['checkpoints'])
report['modules']={}
for s in ['normal','shortage']:
 info={}
 for row in (modules/f'{s}.log').read_text().splitlines():
  x=json.loads(row)
  assert len(x['samples'])==6 and x['rows']==11520
  info[x['name']]={k:st.median(a['ms'] for a in x['samples'] if a['mode']==k) for k in ['base','compiled']}
 blocks=[json.loads(l) for l in (Path(sys.argv[5])/f'{s}.log').read_text().splitlines()]
 assert len(blocks)==9 and len({b['digest'] for b in blocks})==1
 info['workers']={}
 for n in (1,2,4):
  runs=[b for b in blocks if b['n']==n]
  assert len(runs)==3 and all(len(set(b['threads']))==n for b in runs)
  info['workers'][str(n)]=st.median(b['ms'] for b in runs)
 info['blocks']=len(blocks[0]['blocks'])
 info['factor']={k:st.median(json.loads(f.read_text())['compute'] for f in audit.glob(f'{s}-approved-{k}-*.json')) for k in ['ref','table','clock','joint']}
 report['modules'][s]=info
out.write_text(json.dumps(report,indent=2))
