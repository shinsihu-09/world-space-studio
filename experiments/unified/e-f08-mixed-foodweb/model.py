"""Conservative mixed-composition guild transfers, synthetic rates only."""
import math
W=(12.011,14.0067,30.973762)
FIX=(1.,16*W[1]/(106*W[0]),W[2]/(106*W[0]))
POOLS=('producerA','producerB','herbivore','predator','microbe','detritus','dissolved')
LIVING=POOLS[:5]
P={'growth':.3,'K_N':5.,'K_P':.3,'light':135.168,'K_light':60.,'herb_ingestion':.6,'herb_K':2e-5,'pred_ingestion':.4,'pred_K':1e-5,'microbe_ingestion':.8,'microbe_K':1e-5,'assimilation':.65,'maintenance':.02,'turnover':.01,'herb_quota':(1.,.15,.025),'pred_quota':(1.,.15,.025),'microbe_quota':(1.,.18,.04)}
def check(ok,m):
    if not ok:raise ValueError(m)
def finite(x):return type(x) in (int,float) and math.isfinite(x)
def validate(s):
    check(isinstance(s,dict) and set(s)==set(POOLS),'POOLS')
    for v in s.values():check(len(v)==3 and all(finite(x) and x>=0 for x in v),'STOCK')
    for k in LIVING:check(s[k][0]>0 or s[k][1:]==[0.,0.] or tuple(s[k][1:])==(0.,0.),'LIVING_WITHOUT_C')
def total(s):return [math.fsum(s[k][i] for k in POOLS) for i in range(3)]
def initial(n,p,zoo=0.,pred=0.,microbe=0.):
    def stock(c,q):return [c*x for x in q]
    s={'producerA':stock(5e-6,FIX),'producerB':stock(5e-6,FIX),'herbivore':stock(zoo,P['herb_quota']),'predator':stock(pred,P['pred_quota']),'microbe':stock(microbe,P['microbe_quota']),'detritus':stock(1e-5,FIX),'dissolved':[.01,n*W[1]/1e6,p*W[2]/1e6]}
    validate(s);return s
def step(state,quotas,dt):
    validate(state);check(finite(dt) and 0<dt<=.25,'DT')
    check(len(quotas)==2 and all(len(q)==3 and q[0]==1 and all(finite(x) and x>0 for x in q) for q in quotas),'QUOTA')
    s={k:list(v) for k,v in state.items()};flux={}
    def take(k,amount):
        for i,x in enumerate(amount):check(finite(x) and 0<=x<=s[k][i]+1e-18,'DONOR')
        a=[min(x,s[k][i]) for i,x in enumerate(amount)]
        for i,x in enumerate(a):s[k][i]-=x
        return a
    def add(k,a):
        for i,x in enumerate(a):s[k][i]+=x
    def fraction(k,f):
        check(0<=f<=1,'FRACTION');return take(k,[x*f for x in s[k]])
    # Simultaneous producer demand with a common elemental resource scale.
    d=s['dissolved'];n=d[1]*1e6/W[1];p=d[2]*1e6/W[2]
    lim=min(n/(n+P['K_N']),p/(p+P['K_P']),P['light']/(P['light']+P['K_light']))
    demand=[[s[k][0]*P['growth']*lim*dt*q[i] for i in range(3)] for k,q in zip(LIVING[:2],quotas)]
    combined=[sum(a[i] for a in demand) for i in range(3)]
    scale=min([1.]+[d[i]/x for i,x in enumerate(combined) if x>0])
    for k,a in zip(LIVING[:2],demand):
        moved=take('dissolved',[x*scale for x in a]);add(k,moved);flux['incorporation_'+k]=moved
    def feed(consumer,prey,rate,K,q):
        available=sum(s[k][0] for k in prey)
        requested=s[consumer][0]*rate*dt*available/(available+K)
        eaten=min(available,requested)
        food=[0.,0.,0.]
        if available>0:
            for k in prey:
                a=fraction(k,eaten/available)
                for i,x in enumerate(a):food[i]+=x
        digest=[x*P['assimilation'] for x in food]
        gain=min(digest[i]/q[i] for i in range(3))
        retained=[min(digest[i],gain*q[i]) for i in range(3)]
        # Undigested organic fraction, and surplus digested elements explicitly returned.
        waste=[food[i]-digest[i] for i in range(3)]
        mineral=[digest[i]-retained[i] for i in range(3)]
        add(consumer,retained);add('detritus',waste);add('dissolved',mineral)
        for label,a in [('ingestion',food),('retained',retained),('waste',waste),('mineral',mineral)]:flux[consumer+'_'+label]=a
    feed('herbivore',LIVING[:2],P['herb_ingestion'],P['herb_K'],P['herb_quota'])
    feed('predator',('herbivore',),P['pred_ingestion'],P['pred_K'],P['pred_quota'])
    feed('microbe',('detritus',),P['microbe_ingestion'],P['microbe_K'],P['microbe_quota'])
    for k in LIVING:
        a=fraction(k,-math.expm1(-P['maintenance']*dt));add('dissolved',a);flux[k+'_maintenance_return']=a
        a=fraction(k,-math.expm1(-P['turnover']*dt));add('detritus',a);flux[k+'_turnover']=a
    validate(s);check(all(abs(a-b)<1e-12 for a,b in zip(total(s),total(state))),'BALANCE')
    return s,flux
