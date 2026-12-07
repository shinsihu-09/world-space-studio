"""Integer-cohort, stock-paid demographic research; no calibrated biology."""
import math,copy
V=500.;MJ=40.;W=(12.011,14.0067,30.973762)
G={'herb':{'body':1e-8,'q':(1.,.15,.025),'age':2.,'birth':.12,'feed':.6,'K':2e-5},'pred':{'body':1e-5,'q':(1.,.15,.025),'age':4.,'birth':.06,'feed':.4,'K':1e-5}}
P={'growth':.3,'K_N':5.,'K_P':.3,'light':135.168,'K_light':60.,'assim':.65,'maint':.02,'turn':.01,'microbe_feed':.8,'microbe_K':1e-5,'microbe_q':(1.,.18,.04),'birth_overhead':.1,'juvenile_fraction':.25}
POOLS=('producerA','producerB','microbe','detritus','dissolved')
def check(ok,msg):
    if not ok:raise ValueError(msg)
def zero():return [0.,0.,0.]
def mul(v,a):return [x*a for x in v]
def add(v,w):
    for i,x in enumerate(w):v[i]+=x
def take(v,w):
    check(all(math.isfinite(x) and 0<=x<=v[i]+1e-14 for i,x in enumerate(w)),'DONOR')
    actual=[min(x,v[i]) for i,x in enumerate(w)]
    for i,x in enumerate(actual):v[i]-=x
    return actual
def count(g):return g['adult']+sum(n for _,n in g['juveniles'])
def body(g,k):return G[k]['body']*(g['adult']+P['juvenile_fraction']*sum(n for _,n in g['juveniles']))
def totals(s):
    pools=list(s['pools'].values())+[g['reserve'] for g in s['guilds'].values()]+[mul(G[k]['q'],body(g,k)) for k,g in s['guilds'].items()]
    return [math.fsum(v[i] for v in pools) for i in range(3)]
def energy(s):return MJ*(math.fsum(s['pools'][k][0] for k in POOLS if k!='dissolved')+math.fsum(body(g,k)+g['reserve'][0] for k,g in s['guilds'].items()))
def validate(s):
    check(set(s['pools'])==set(POOLS) and set(s['guilds'])==set(G),'SCHEMA')
    check(math.isfinite(s['day']) and s['day']>=0,'TIME')
    for a in list(s['pools'].values())+[g['reserve'] for g in s['guilds'].values()]:
        check(len(a)==3 and all(type(x) in (int,float) and math.isfinite(x) and x>=0 for x in a),'STOCK')
    for k,g in s['guilds'].items():
        check(type(g['adult']) is int and g['adult']>=0 and all(type(n) is int and n>0 and 0<=age<=s['day'] for age,n in g['juveniles']),'COUNT')
        check(all(0<=g[x]<1 for x in ('birthCarry','deathCarry')),'CARRY')
        check(count(g)>0 or g['reserve']==zero(),'ORPHAN_RESERVE')
        l=s['ledger'][k];check(all(type(l[x]) is int and l[x]>=0 for x in ('initial','birth','death','starved','predated','mature')),'COUNT_LEDGER')
        check(count(g)==l['initial']+l['birth']-l['death']-l['starved']-l['predated'],'POPULATION_BALANCE')
    check(all(math.isfinite(s['ledger'][x]) and s['ledger'][x]>=0 for x in ('energyIn','heat','grazeC','predationC','decompositionC','unmetPredationC','predationStructuralC','predationRequestedC')),'ENERGY_LEDGER')
    check(max(abs(x-y) for x,y in zip(totals(s),s['initial']))<1e-10,'CNP_BALANCE')
    check(abs(energy(s)-(s['initialEnergy']+s['ledger']['energyIn']-s['ledger']['heat']))<1e-8,'ENERGY_BALANCE')
def initialize(case):
    initial=case['initial'];p={k:mul(initial[k],V) for k in POOLS};s={'day':0.,'pools':p,'guilds':{},'ledger':{x:0. for x in ('energyIn','heat','grazeC','predationC','decompositionC','unmetPredationC','predationStructuralC','predationRequestedC')}}
    for k,name in [('herb','herbivore'),('pred','predator')]:
        a=mul(initial[name],V);b=G[k]['body'];q=G[k]['q'];n=math.floor(min(.8*a[0]/b,*(a[i]/(b*q[i]) for i in range(3))))
        reserve=[max(0.,a[i]-n*b*q[i]) for i in range(3)]
        if n==0:add(p['detritus'],reserve);reserve=zero()
        s['guilds'][k]={'adult':n,'juveniles':[],'reserve':reserve,'birthCarry':0.,'deathCarry':0.}
        s['ledger'][k]={'initial':n,'birth':0,'death':0,'starved':0,'predated':0,'mature':0}
    s['initial']=[math.fsum(a[i]*V for a in initial.values()) for i in range(3)];s['initialEnergy']=energy(s);validate(s);return s
def flush(s,k):
    g=s['guilds'][k]
    if count(g)==0:
        add(s['pools']['detritus'],g['reserve']);g['reserve']=zero();g['birthCarry']=g['deathCarry']=0.
def remove(s,k,n,kind,proportional=True,carbon_limit=None):
    """Juveniles first, whole animals only, deterministic oldest-first."""
    g=s['guilds'][k];before=body(g,k);remaining=n;out=zero();removed=0;new=[]
    for age,m in g['juveniles']:
        unit=G[k]['body']*P['juvenile_fraction']
        cap=m if carbon_limit is None else max(0,math.floor((carbon_limit-out[0])/unit))
        t=min(m,remaining,cap);add(out,mul(G[k]['q'],unit*t));remaining-=t;removed+=t
        if m>t:new.append([age,m-t])
    g['juveniles']=new;unit=G[k]['body']
    cap=g['adult'] if carbon_limit is None else max(0,math.floor((carbon_limit-out[0])/unit))
    t=min(g['adult'],remaining,cap);g['adult']-=t;removed+=t;add(out,mul(G[k]['q'],unit*t))
    if proportional and before>0:
        r=take(g['reserve'],mul(g['reserve'],1. if count(g)==0 else min(1.,out[0]/before)));add(out,r)
    s['ledger'][k][kind]+=removed
    return out,removed
def mineralize(s,v):
    add(s['pools']['dissolved'],v);s['ledger']['heat']+=MJ*v[0]
def burn(s,k,c):
    r=s['guilds'][k]['reserve'];check(c<=r[0]+1e-14 and c>=0,'UNPAID_ENERGY')
    if c>0:
        x=take(r,mul(r,min(1.,c/r[0])));mineralize(s,x)
def capacity(g,q,c,overhead):
    # Reserve supplies body elements and overhead carbon. Overhead consumes C only.
    r=g['reserve'];return max(0,math.floor(min(r[0]/(c*(1+overhead)),r[1]/(c*q[1]),r[2]/(c*q[2]))))
def purchase(s,k,n,c):
    g=s['guilds'][k];q=G[k]['q'];check(n<=capacity(g,q,c,P['birth_overhead']),'UNPAID_BODY')
    take(g['reserve'],mul(q,n*c))
    extra=n*c*P['birth_overhead'];mineralize(s,take(g['reserve'],[extra,0.,0.]))
def demography(s,k,dt,activity=1.):
    g=s['guilds'][k];cfg=G[k]
    # Maintenance is paid from actual assimilated reserve; unsupported animals die.
    if count(g):
        required=body(g,k)*P['maint']*dt
        if required>g['reserve'][0]:
            supported=g['reserve'][0]/(P['maint']*dt)
            # Remove enough juvenile bodies, then adults, to meet the energy limit.
            deficit=max(0.,body(g,k)-supported)
            j=sum(n for _,n in g['juveniles']);jm=cfg['body']*P['juvenile_fraction']
            killj=min(j,math.ceil(deficit/jm));deficit=max(0.,deficit-killj*jm)
            killa=min(g['adult'],math.ceil(deficit/cfg['body']))
            dead,_=remove(s,k,killj+killa,'starved',False);add(s['pools']['detritus'],dead)
        if count(g):burn(s,k,min(g['reserve'][0],body(g,k)*P['maint']*dt))
    flush(s,k)
    if not count(g):return
    raw=g['deathCarry']+count(g)*(-math.expm1(-P['turn']*dt));n=min(count(g),math.floor(raw));g['deathCarry']=raw-math.floor(raw)
    dead,_=remove(s,k,n,'death');add(s['pools']['detritus'],dead);flush(s,k)
    if not count(g):return
    new=[];delta=cfg['body']*(1-P['juvenile_fraction'])
    for age,n in g['juveniles']:
        m=min(n,capacity(g,cfg['q'],delta,P['birth_overhead'])) if s['day']-age>=cfg['age'] and activity>=.5 else 0
        if m:purchase(s,k,m,delta);g['adult']+=m;s['ledger'][k]['mature']+=m
        if n>m:new.append([age,n-m])
    g['juveniles']=new
    raw=g['birthCarry']+g['adult']*cfg['birth']*dt*activity;attempt=math.floor(raw);g['birthCarry']=raw-attempt
    c=cfg['body']*P['juvenile_fraction'];n=min(attempt,capacity(g,cfg['q'],c,P['birth_overhead']))
    if n:purchase(s,k,n,c);g['juveniles'].append([s['day'],n]);s['ledger'][k]['birth']+=n
def step(state,quotas,dt,activity=1.,light=1.):
    check(type(activity) in (int,float) and math.isfinite(activity) and 0<=activity<=1 and type(light) in (int,float) and math.isfinite(light) and 0<=light<=1,'ACTIVITY')
    validate(state);check(dt in (.25,.125),'DT');check(len(quotas)==2 and all(len(q)==3 and q[0]==1 and all(math.isfinite(x) and x>0 for x in q) for q in quotas),'QUOTA')
    s=copy.deepcopy(state);s['day']+=dt;p=s['pools'];d=p['dissolved'];l=s['ledger']
    n=d[1]/V*1e6/W[1];ph=d[2]/V*1e6/W[2];lim=min(n/(n+P['K_N']),ph/(ph+P['K_P']),P['light']/(P['light']+P['K_light']))
    growth=[mul(q,p[k][0]*P['growth']*lim*dt*light) for k,q in zip(('producerA','producerB'),quotas)]
    combined=[sum(a[i] for a in growth) for i in range(3)];scale=min([1.]+[d[i]/x for i,x in enumerate(combined) if x>0])
    for k,a in zip(('producerA','producerB'),growth):
        v=take(d,mul(a,scale));add(p[k],v);l['energyIn']+=MJ*v[0]
    herb=s['guilds']['herb'];pred=s['guilds']['pred']
    av=sum(p[k][0] for k in ('producerA','producerB'));c=body(herb,'herb')*G['herb']['feed']*dt*activity*av/(av+V*G['herb']['K']);food=zero()
    if av>0:
        for k in ('producerA','producerB'):add(food,take(p[k],mul(p[k],min(1.,c/av))))
    l['grazeC']+=food[0];dig=mul(food,P['assim']);add(herb['reserve'],dig);add(p['detritus'],[x-y for x,y in zip(food,dig)])
    av=body(herb,'herb');req=body(pred,'pred')*G['pred']['feed']*dt*activity*av/(av+V*G['pred']['K'])
    eaten,_=remove(s,'herb',count(herb),'predated',True,min(av,req));structural=av-body(herb,'herb');check(-1e-14<=structural<=req+1e-14,'PREDATION_CAP');l['predationC']+=eaten[0];l['predationStructuralC']+=max(0.,structural);l['predationRequestedC']+=req;l['unmetPredationC']+=max(0.,req-structural)
    dig=mul(eaten,P['assim']);add(pred['reserve'],dig);add(p['detritus'],[x-y for x,y in zip(eaten,dig)]);flush(s,'herb')
    for k in G:demography(s,k,dt,activity)
    av=p['detritus'][0];c=p['microbe'][0]*P['microbe_feed']*dt*activity*av/(av+V*P['microbe_K'])
    if av>0:
        food=take(p['detritus'],mul(p['detritus'],min(1.,c/av)));l['decompositionC']+=food[0]
        dig=mul(food,P['assim']);q=P['microbe_q'];g=min(dig[i]/q[i] for i in range(3));retained=[min(dig[i],g*q[i]) for i in range(3)]
        add(p['microbe'],retained);add(p['detritus'],[food[i]-dig[i] for i in range(3)]);mineralize(s,[dig[i]-retained[i] for i in range(3)])
    for k in ('producerA','producerB','microbe'):
        mineralize(s,take(p[k],mul(p[k],-math.expm1(-P['maint']*dt))));add(p['detritus'],take(p[k],mul(p[k],-math.expm1(-P['turn']*dt))))
    validate(s);return s
