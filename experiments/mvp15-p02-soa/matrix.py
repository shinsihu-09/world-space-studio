"""Run from repo root on Linux. Never overwrite a trial."""
from pathlib import Path
import sys,os,json,statistics,subprocess,time,platform
here=Path(__file__).resolve().parent
out,source=map(Path,sys.argv[1:3])
out.mkdir(exist_ok=True)
def rss(pid):
 try:return int(Path(f'/proc/{pid}/status').read_text().split('VmRSS:')[1].split()[0])*1024
 except (FileNotFoundError,IndexError,ProcessLookupError):return 0
ram=int(Path('/proc/meminfo').read_text().split('MemAvailable:')[1].split()[0])*1024
for f in ['/sys/fs/cgroup/memory.max','/sys/fs/cgroup/memory/memory.limit_in_bytes']:
 if Path(f).exists() and Path(f).read_text().strip().isdigit():ram=min(ram,int(Path(f).read_text()))
cap=min(2**31,int(.7*ram));warn=min(1536*2**20,int(.9*cap))
assert subprocess.check_output(['node','-v']).startswith(b'v22.')
print(platform.platform(),ram,cap,warn,flush=True)
def run(mode,rep):
 path=out/f'{id}-{mode}-{rep}.json'
 start=time.monotonic()
 deadline=min(job_end,start+(120 if mode=='exact' else 180),memory_end)
 with path.open('x') as log:
  p=subprocess.Popen(['node','--max-old-space-size=1536',here/'probe.mjs',mode,id,source/('p02-'+id)],stdout=log,env=dict(os.environ,RSS_CAP=str(cap)))
  high=0
  while p.poll() is None:
   high=max(high,rss(p.pid)+rss(os.getpid()))
   if high>cap or time.monotonic()>deadline:
    p.kill();p.wait();raise RuntimeError((id,rep,mode,high,'RSS' if high>cap else 'timeout'))
   time.sleep(.05)
  assert not p.returncode,(id,mode,rep,p.returncode)
 data=json.loads(path.read_text())
 print(id,mode,rep,'seconds',round(time.monotonic()-start,3),'sampled combined',high,'warn',high>warn,'wall',data.get('wall'),flush=True)
 return data
results=[]
for id in ['100-normal','100-shortage','100-shock','1000-normal']:
 job_end=time.monotonic()+1200;memory_end=job_end
 exact=run('exact',0)
 memory_end=time.monotonic()+600
 pairs=[]
 for i in range(3):
  pair={m:run(m,i+1) for m in (['reference','soa'] if i%2==0 else ['soa','reference'])}
  for key in ['input','cpu','node','hash','next','bytes','population']:
   assert pair['reference'][key]==pair['soa'][key],(id,key)
  pairs.append(pair)
 assert len({p['soa']['hash'] for p in pairs})==len({p['soa']['next'] for p in pairs})==1
 r={'id':id,'wins':sum(p['soa']['wall']<p['reference']['wall'] for p in pairs)}
 for key in ['wall','p50','p95','mean','rss','rssIO','peakEnd','heap','bytes','saveMs','restoreMs']:
  r[key]=[statistics.median(p[m][key] for p in pairs) for m in ['reference','soa']]
  r[key+'Range']=[sorted(p[m][key] for p in pairs)[::2] for m in ['reference','soa']]
 r['reduction']=1-r['wall'][1]/r['wall'][0]
 r['accept']=r['wins']>=2 and r['reduction']>=.05 and all(r[k][1]<=1.1*r[k][0] for k in ['p95','rss','rssIO'])
 results.append(r)
 print(json.dumps(r),flush=True)
 (out/'summary.json').write_text(json.dumps(results,indent=2))
