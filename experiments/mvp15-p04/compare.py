import json,sys,pathlib,statistics
root=pathlib.Path(sys.argv[1])
med=statistics.median
def load(name):return [json.loads(x) for x in (root/name).read_text().splitlines()]
rows=load('bench.jsonl')
assert len(rows)==48
report=[]
for c in sorted(set(x['c'] for x in rows)):
 def group(n):return sorted([x for x in rows if x['n']==n and x['c']==c],key=lambda x:x['pair'])
 b=group(0)
 for n in (1,2,4):
  p=group(n)
  assert len(b)==len(p)==3
  assert all(x[k]==y[k] for x,y in zip(b,p) for k in ('pair','initial','final','next','verify'))
  def ratio(k):return med(x[k] for x in p)/med(x[k] for x in b)
  wins=sum(y['wall']<x['wall'] for x,y in zip(b,p))
  report.append(dict(c=c,n=n,exact=True,wins=wins,base=med(x['wall'] for x in b),wall=med(x['wall'] for x in p),ratio=ratio('wall'),p95=ratio('p95'),rss=ratio('peak'),maxRSS=ratio('maxRSS'),bytes=med(x['maxRSS'] for x in p),serialBytes=med(x['maxRSS'] for x in b),accepted=wins>=2 and ratio('wall')<=.95 and max(ratio('p95'),ratio('peak'),ratio('maxRSS'))<=1.1,ipc=med(x['stats']['ipc'] for x in p),queue=med(x['stats']['queue'] for x in p),startup=med(x['warm'] for x in p),copy=med(x['stats']['copy'] for x in p),sync=med(x['stats']['wall'] for x in p)))
print(json.dumps(report,indent=2))
