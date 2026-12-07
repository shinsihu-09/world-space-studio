"""Observed paired composition sensitivity, not a calibrated growth model."""
import csv, hashlib, io, json, math, pathlib, statistics, zipfile
OUT=pathlib.Path('f08-quota-evidence')
W=(12.011,14.0067,30.973762)
FIX=(1.,16*W[1]/(106*W[0]),W[2]/(106*W[0]))
SHA='54f3a0bae31b0ce4cb7c309df9bc905e23ea97f2ba1ab58b4b182177ffd68045'
REG={'N-low':(1.,5.),'P-low':(30.,.05),'balanced':(30.,2.)}
PARAM={'max_incorporation_day':.3,'K_N_uM':5.,'K_P_uM':.3,'K_light':60.,'light':135.168,'temperature_C':20.,'maintenance_day':.02,'turnover_day':.01,'recycle_day':.05}
def check(x,m):
    if not x:raise ValueError(m)
def num(x):
    try:v=float(x);return v if math.isfinite(v) else None
    except (ValueError,TypeError):return None
def read(path):
    b=path.read_bytes();check(hashlib.sha256(b).hexdigest()==SHA,'SOURCE_SHA')
    rows=[];counts={}
    with zipfile.ZipFile(io.BytesIO(b)) as z:
        check(z.testzip() is None,'CRC')
        for s,file,idkey,cols in [('Scenedesmus armatus','scenedesmus_complete_cnp.txt','sample',('C_mumol_l','N_mumol_l','P_mumol_l')),('Staurastrum manfeldtii','staurastrum_complete_cnp.txt','bottle',('C_muMol_l','N_muMol_l','P_muMol_l'))]:
            raw=z.read('R_EE/Rtable/'+file);seen=set();n=0;missing=0
            for x in csv.DictReader(io.StringIO(raw.decode('utf-8-sig'))):
                n+=1;ident=x[idkey];check(ident not in seen,'DUPLICATE');seen.add(ident)
                c,nit,p=map(lambda k:num(x[k]),cols)
                if not all(v is not None and v>0 for v in (c,nit,p)):missing+=1;continue
                q=(1.,nit*W[1]/(c*W[0]),p*W[2]/(c*W[0]))
                check(all(math.isfinite(v) and v>0 for v in q),'QUOTA')
                rows.append((s,ident,q))
            counts[s]={'rows':n,'eligible':n-missing,'excluded':missing}
    check(len(rows)==1002 and [x['eligible'] for x in counts.values()]==[529,473],'COUNTS')
    return rows,counts
def totals(s):return tuple(math.fsum(p[i] for p in s) for i in range(3))
def initial(n,p):
    return (tuple(1e-5*x for x in FIX),(.01,n*W[1]/1e6,p*W[2]/1e6),(0.,0.,0.))
def validate(s):
    check(len(s)==3 and all(len(p)==3 and all(type(v) in (int,float) and math.isfinite(v) and v>=0 for v in p) for p in s),'STATE')
    return s
def step(s,q,dt=1.):
    validate(s);check(len(q)==3 and q[0]==1 and all(type(x) in (int,float) and math.isfinite(x) and x>0 for x in q),'QUOTA')
    check(type(dt) in (int,float) and math.isfinite(dt) and 0<dt<=1,'DT')
    b,d,o=[list(p) for p in s]
    def move(a,z,amount):
        for i,x in enumerate(amount):
            check(0<=x<=a[i]+1e-18,'DONOR')
            x=min(a[i],x);a[i]-=x;z[i]+=x
    # Actual pool composition is retained during loss; no retroactive relabeling.
    move(o,d,[v*(-math.expm1(-PARAM['recycle_day']*dt)) for v in o])
    n=d[1]*1e6/W[1];p=d[2]*1e6/W[2];L=PARAM['light']
    lim=min(n/(n+PARAM['K_N_uM']),p/(p+PARAM['K_P_uM']),L/(L+PARAM['K_light']))
    potential=b[0]*PARAM['max_incorporation_day']*lim*dt
    inc=min(potential,*(d[i]/q[i] for i in range(3)))
    move(d,b,[inc*x for x in q])
    move(b,d,[x*(-math.expm1(-PARAM['maintenance_day']*dt)) for x in b])
    move(b,o,[x*(-math.expm1(-PARAM['turnover_day']*dt)) for x in b])
    result=tuple(tuple(p) for p in (b,d,o));validate(result)
    return result,inc
def run(s,q,days,record=False):
    origin=totals(s);maxerr=[0.,0.,0.];series=[]
    for day in range(1,days+1):
        s,inc=step(s,q)
        for i,x in enumerate(totals(s)):maxerr[i]=max(maxerr[i],abs(x-origin[i]))
        if record:series.append({'day':day,'biomassC':s[0][0],'N_per_C':s[0][1]/s[0][0] if s[0][0] else None,'P_per_C':s[0][2]/s[0][0] if s[0][0] else None,'dissolvedN_uM':s[1][1]*1e6/W[1],'dissolvedP_uM':s[1][2]*1e6/W[2]})
    check(max(maxerr)<1e-12,'BALANCE')
    return s,maxerr,series
def quant(a,p):
    a=sorted(a);i=(len(a)-1)*p;j=int(i);return a[j]+(a[min(j+1,len(a)-1)]-a[j])*(i-j)
def main():
    rows,counts=read(pathlib.Path('intake/f08-intake-evidence/zenodo/R_EE.zip'))
    OUT.mkdir(exist_ok=True);results=[];groups=[];examples=[];maxerr=[0.,0.,0.];replay=0;tests=[]
    def test(n,f):f();tests.append(n)
    def reject(f,code):
        try:f()
        except ValueError as e:check(str(e)==code,'WRONG_ERROR');return
        raise AssertionError('invalid accepted')
    test('source identity and complete cases',lambda:check(len(rows)==1002,'ROWS'))
    test('paired ratio not resampled',lambda:check(len({(s,i) for s,i,q in rows})==1002,'IDENTITY'))
    test('zero N or P stops incorporation',lambda:check(all(step(initial(*x),FIX)[1]==0 for x in [(0,1),(1,0)]),'ZERO'))
    test('zero biomass stays zero',lambda:check(step(((0.,0.,0.),(.01,.01,.01),(0.,0.,0.)),FIX)[0][0]==(0.,0.,0.),'ZERO_B'))
    test('invalid quotas and dt',lambda:[reject(lambda:step(initial(1,1),q,dt),err) for q,dt,err in [((1.,0.,1.),1,'QUOTA'),((1.,float('nan'),1.),1,'QUOTA'),(FIX,0,'DT')]])
    test('invalid checkpoint',lambda:reject(lambda:step(((1.,-1.,0.),(.01,.01,.01),(0.,0.,0.)),FIX),'STATE'))
    def same_initial():
        for n,p in REG.values():
            s=initial(n,p);t=totals(s)
            check(all(math.isclose(t[i],v,rel_tol=1e-14) for i,v in enumerate((.01001,1e-5*FIX[1]+n*W[1]/1e6,1e-5*FIX[2]+p*W[2]/1e6))),'INIT')
            before=json.dumps(s)
            for q in (FIX,rows[0][2]):step(s,q);check(json.dumps(s)==before,'INPUT_MUTATION')
    test('initial mass and atomic input preservation',same_initial)
    for regime,(n,p) in REG.items():
        s0=initial(n,p);fixed,err,baseline_series=run(s0,FIX,90,True)
        for i,v in enumerate(err):maxerr[i]=max(maxerr[i],v)
        for species,ident,q in rows:
            # Re-execute each fixed arm, not merely count copied baselines.
            fa,fe,_=run(s0,FIX,90);check(fa==fixed,'FIXED_REPLAY')
            a,e,_=run(s0,q,90)
            for i,v in enumerate(e):maxerr[i]=max(maxerr[i],v,fe[i])
            results.append({'species':species,'id':ident,'regime':regime,'quotaN_per_C':q[1],'quotaP_per_C':q[2],'fixedFinalC':fa[0][0],'observedQuotaFinalC':a[0][0],'ratio':a[0][0]/fa[0][0],'finalN_per_C':a[0][1]/a[0][0],'finalP_per_C':a[0][2]/a[0][0]})
        for species in counts:
            subset=[x for x in results if x['regime']==regime and x['species']==species]
            ratios=[x['ratio'] for x in subset]
            groups.append({'species':species,'regime':regime,'n':len(subset),'fixedFinalC':fixed[0][0],'observedMedianC':statistics.median(x['observedQuotaFinalC'] for x in subset),'ratioQ05':quant(ratios,.05),'ratioMedian':statistics.median(ratios),'ratioQ95':quant(ratios,.95),'higher':sum(x>1+1e-10 for x in ratios),'lower':sum(x<1-1e-10 for x in ratios),'equal':sum(abs(x-1)<=1e-10 for x in ratios)})
            # Choose actual paired observation nearest median response, deterministic tie by id.
            item=min(subset,key=lambda x:(abs(x['ratio']-statistics.median(ratios)),x['id']))
            q=(1.,item['quotaN_per_C'],item['quotaP_per_C'])
            a,_,series=run(s0,q,90,True)
            for qq in (q,FIX):
                mid,_,_=run(s0,qq,45);restored=tuple(tuple(x) for x in json.loads(json.dumps(mid)));end,_,_=run(restored,qq,45);full,_,_=run(s0,qq,90)
                check(end==full,'CHECKPOINT_REPLAY');replay+=45
            examples.append({'species':species,'regime':regime,'id':item['id'],'quota':q,'fixed':baseline_series,'observed':series})
    test('all paired 90d outcomes',lambda:check(len(results)==3006 and len(groups)==6,'PAIRS'))
    test('exact checkpoint replay',lambda:check(replay==540,'REPLAY'))
    test('CNP conservation',lambda:check(max(maxerr)<1e-12,'BALANCE'))
    def composition():
        s=initial(0,0);q=rows[0][2];a,inc=step(s,q)
        check(inc==0 and all(math.isclose(a[0][i]/a[0][0],FIX[i],rel_tol=1e-12) for i in (1,2)),'NO_RESET')
        s=initial(30,2);a,inc=step(s,q)
        check(inc>0 and all(math.isclose(a[0][i]/a[0][0],(s[0][i]+inc*q[i])/(s[0][0]+inc),rel_tol=1e-12) for i in (1,2)),'ADDITIVE_COMPOSITION')
    test('no reset and exact additive composition',composition)
    r={'scope':'synthetic process sensitivity; observed particulate paired ratios assigned to new assimilation, not measured uptake or acclimation','sourceSHA':SHA,'fixed':FIX,'assumptions':PARAM,'regimes_uM':REG,'counts':counts,'pairedCases':len(results),'trajectories':2*len(results),'simulatedDays':180*len(results),'checkpointReplayDays':replay,'maxResidualKgM3':maxerr,'groups':groups,'examples':examples,'tests':tests}
    (OUT/'report.json').write_text(json.dumps(r,allow_nan=False,ensure_ascii=False))
    with (OUT/'paired-results.csv').open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(results[0]));w.writeheader();w.writerows(results)
    print(json.dumps({k:v for k,v in r.items() if k!='examples'},ensure_ascii=False))
if __name__=='__main__':main()
