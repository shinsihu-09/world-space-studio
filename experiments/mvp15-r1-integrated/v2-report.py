from pathlib import Path
from statistics import median
import json,sys
root,checks,out=map(Path,sys.argv[1:4])
rows=[json.loads(p.read_text()) for p in root.glob('*-*.json')]
assert len(rows)==36 and len({r['host'] for r in rows})==1
assert all(0<r['cpu']<=4 and r['node'].startswith('v22.') and 0<r['tick']<.01 for r in rows)
report=dict(format='W-D12-02',goal=100000,cases=[])
for profile in ('approved','legacy'):
 for scenario,seed in [('normal',37),('shortage',29)]:
  group=[r for r in rows if r['scenario']==scenario and r['profile']==profile]
  assert len(group)==9
  for key in ('initial','final','next','summary'):
   assert all(r[key]==group[0][key] for r in group)
  results={}
  for mode in ['individual','first','second']:
   trials=[x for x in group if x['mode']==mode]
   assert sorted(x['trial'] for x in trials)==['1','2','3']
   for r in trials:
    assert r['summary']['active']==1000000 and r['stats']['personActions']==r['summary']['counts']['accepted']+r['summary']['counts']['denied']
    if mode=='individual':assert r['stats']['individualAudit'] and r['stats']['transitionCalls']==r['stats']['personActions']
   results[mode]={}
   for k in 'compute init prep total save disk durable withInput restore verify rss bytes tick'.split():
    v=[x[k] for x in trials]
    results[mode][k]=dict(min=min(v),median=median(v),max=max(v))
  x=trials[0]
  if profile=='legacy':
   assert x['final']==('1feaaab04ea5b99cb553af3ede3826c3f465640d57a1504892c79acb7d60c0ec' if seed==37 else '44d0ebfe2564584879dfb983311296408dfd48893a408b4106f8bc4a521256ce')
  else:assert [c['population'] for c in x['summary']['classes'].values()]==[965001,6000,1800,180,20000,1200,360,60,5000,300,90,9]
  fields=['compute','total','durable','withInput']
  gain=lambda m:{k:results[m][k]['median']/results['second'][k]['median'] for k in fields}
  target={k:results['individual'][k]['median']/100000 for k in fields}
  info=dict(profile=profile,scenario=scenario,seed=seed,results=results,gain=gain('individual'),algorithm=gain('first'),target=target,stats=x['stats'],summary=x['summary'],final=x['final'],next=x['next'])
  report['cases'].append(info)
  print(profile,scenario,info['gain'],info['algorithm'],target)
report['checkpoints']=[json.loads((checks/f'{s}.json').read_text()) for s in [37,29,53]]
assert all(c['rollback'] for c in report['checkpoints'])
out.write_text(json.dumps(report,indent=2))
