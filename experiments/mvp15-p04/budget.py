import subprocess,psutil,sys,time,os,signal
cap=min(2**31,int(psutil.virtual_memory().available*.7))
try:cap=min(cap,int(int(open('/sys/fs/cgroup/memory.max').read())*.7))
except (ValueError,OSError):pass
p=subprocess.Popen(sys.argv[2:],start_new_session=True)
root=psutil.Process(p.pid)
start=time.monotonic()
peak=0
while p.poll() is None:
 total=0
 try:
  for c in [root]+root.children(recursive=True):
   try:total+=c.memory_info().rss
   except psutil.NoSuchProcess:pass
 except psutil.NoSuchProcess:pass
 if peak<min(cap,1536*2**20)<=total:print('RSS_WARNING',total,file=sys.stderr)
 peak=max(total,peak)
 if total>cap or time.monotonic()-start>float(sys.argv[1]):
  os.killpg(p.pid,signal.SIGTERM)
  print('BLOCKED',peak,cap,file=sys.stderr)
  sys.exit(124)
 time.sleep(.05)
print('peakRSS',peak,'cap',cap,'elapsed',time.monotonic()-start,file=sys.stderr)
sys.exit(p.returncode)
