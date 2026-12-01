"""Execute the pinned official RothC functions, not its top-level example.
D: independent numerical reference; synthetic conditions, not observation validation.
"""
import ast,hashlib,json,pathlib,urllib.request,datetime,math,time
import numpy as np
out=pathlib.Path('e-f07-rothc-evidence');out.mkdir(exist_ok=True)
sha='bd90ce3cf616d5316042b73a3b1f09c5b6e3b361'
blobs={'RothC_Py.py':'7b14f362d5d49dd0900972ea76903a576ecbab85','LICENSE':'0d1f5e84a97f3057a19a125d277f694a951b6124','README.md':'cac0e515c3d87ff9f331fe72d66955476eb5cda8'}
meta={}
for name,blob in blobs.items():
    url=f'https://raw.githubusercontent.com/Rothamsted-Models/RothC_Py/{sha}/{name}'
    with urllib.request.urlopen(url,timeout=60) as r:
        raw=r.read(1024*1024+1)
        assert 0<len(raw)<=1024*1024
    assert hashlib.sha1(f'blob {len(raw)}\0'.encode()+raw).hexdigest()==blob,name
    (out/name).write_bytes(raw)
    meta[name]={'url':url,'gitBlob':blob,'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw),'retrievedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat()}
(out/'source-metadata.json').write_text(json.dumps(meta,indent=2))
tree=ast.parse((out/'RothC_Py.py').read_text())
names={'RMF_Tmp','RMF_Moist','RMF_PC','decomp','RothC'}
funcs=[x for x in tree.body if isinstance(x,ast.FunctionDef) and x.name in names]
assert {x.name for x in funcs}==names
# Upstream example initializes the inert pool radiocarbon age globally.
env={'np':np,'IOM_Rage':[50000.0]};exec(compile(ast.Module(body=funcs,type_ignores=[]),'pinned-RothC-functions','exec'),env)
cases=[]
for label,clay,temps,rain,evap,cover in [('wet',23.4,[18]*12,100,55,1),('dry',23.4,[25]*12,5,100,1),('seasonal',23.4,[2,4,8,13,17,21,24,23,19,13,7,3],55,65,1),('bare',10,[18]*12,100,55,0)]:
    # t C/ha: 1 t C/ha = .1 kg C/m². Initial four active pools and inert pool explicit.
    p=[[.8],[1.2],[1.5],[18.0]];iom=[2.0];soc=[sum(x[0] for x in p)+iom[0]]
    ages=[[0.0] for _ in range(4)];total_age=[0.0];swc=[0.0]
    initial=[x[0] for x in p]+iom;rows=[];t=time.perf_counter()
    for month,temp in enumerate(temps,1):
        start=soc[0];inp=.25;fym=0.0;ratio=1.44;depth=23
        # Independent actual upstream moisture modifiers use a separate copy so
        # the stateful water-deficit function is not applied twice.
        probe=swc.copy();a=float(env['RMF_Tmp'](temp));b=float(env['RMF_Moist'](rain,evap,clay,depth,cover,probe));c=float(env['RMF_PC'](cover))
        env['RothC'](12,*p,iom,soc,*ages,total_age,1.0,clay,depth,temp,rain,evap,cover,ratio,inp,fym,swc)
        pools=[float(x[0]) for x in p]+iom
        assert all(math.isfinite(v) and v>=0 for v in pools) and abs(sum(pools)-soc[0])<1e-10
        assert abs(probe[0]-swc[0])<1e-10
        co2=start+inp+fym-soc[0];assert co2>=-1e-10
        rows.append({'month':month,'tempC':temp,'rainMm':rain,'panEvapMm':evap,'cover':cover,'clayPct':clay,'depthCm':depth,'plantInputTCperHa':inp,'manureInputTCperHa':fym,'dpmRpmRatio':ratio,'rateModifiers':[a,b,c],'deficitMm':float(swc[0]),'poolsTCperHa':pools,'co2TCperHa':float(co2)})
    cases.append({'name':label,'initialTCperHa':initial,'rows':rows,'pythonSeconds':time.perf_counter()-t})
report={'schema':'e-f07-rothc-upstream-reference-v1','commit':sha,'license':'Apache-2.0','source':meta,'numpyVersion':np.__version__,'cases':cases,'scope':'Actual official functions on four synthetic monthly cases; no observed SOC or GPP, no whole native engine validation.'}
(out/'upstream.json').write_text(json.dumps(report,indent=2))
print('E_F07_ROTHC_UPSTREAM_PASS',len(cases),sum(len(c['rows']) for c in cases))
