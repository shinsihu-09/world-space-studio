"""Two-clock synthetic food web: physical substeps and fixed cohort event boundaries."""
import math,copy
from activity import average
import coupled as prev
bio=prev.bio
V=bio.V; P=bio.P; G=bio.G; W=bio.W; MJ=bio.MJ
TICKS=32; EVENT=4; VERSION='F08-clock-025-integrated'; RESOLUTIONS=(1,2)
check=prev.check

def init(case,k,microticks,do=2.):
    check(type(microticks) is int and microticks in RESOLUTIONS,'RESOLUTION')
    s=prev.init(case,k,do)
    s.update(version=VERSION,tick=0,microticks=microticks,pending={'predationC':0.,'activityDays':0.},events=0)
    validate(s);return s

def validate(s):
    prev.validate(s)
    t=s['tick'];m=s['microticks'];p=s['pending']
    check(s['version']==VERSION and type(t) is int and t>=0 and type(m) is int and m in RESOLUTIONS and t%m==0 and s['bio']['day']==t/TICKS,'CLOCK')
    check(type(s['events']) is int and s['events']==t//EVENT,'EVENT_CLOCK')
    check(set(p)=={'predationC','activityDays'} and all(type(x) in (int,float) and math.isfinite(x) and x>=0 for x in p.values()),'PENDING')
    check(p['activityDays']<=t%EVENT/TICKS+1e-14,'EXPOSURE')
    check(t%EVENT!=0 or p=={'predationC':0.,'activityDays':0.},'UNSETTLED_EVENT')

def settle(s):
    b=s['bio'];p=b['pools'];l=b['ledger'];herb=b['guilds']['herb'];pred=b['guilds']['pred']
    req=s['pending']['predationC'];av=bio.body(herb,'herb')
    eaten,_=bio.remove(b,'herb',bio.count(herb),'predated',True,min(av,req))
    structural=av-bio.body(herb,'herb');check(-1e-14<=structural<=req+1e-14,'PREDATION_CAP');structural=max(0.,structural)
    l['predationC']+=eaten[0];l['predationStructuralC']+=structural;l['predationRequestedC']+=req;l['unmetPredationC']+=max(0.,req-structural)
    dig=bio.mul(eaten,P['assim']);bio.add(pred['reserve'],dig);bio.add(p['detritus'],[x-y for x,y in zip(eaten,dig)]);bio.flush(b,'herb')
    activity=s['pending']['activityDays']/(EVENT/TICKS)
    check(0<=activity<=1+1e-14,'EVENT_ACTIVITY')
    for k in G:bio.demography(b,k,EVENT/TICKS,min(1.,activity))
    s['pending']={'predationC':0.,'activityDays':0.};s['events']+=1

def microstep(state,quotas):
    s=copy.deepcopy(state);dt=s['microticks']/TICKS;h=dt*24
    b=s['bio'];p=b['pools'];d=p['dissolved'];l=b['ledger'];herb=b['guilds']['herb'];pred=b['guilds']['pred']
    light,src,dem=prev.forcing(s);start=s['do'];z=prev.advance(start,prev.CS,s['k'],src,dem,h)
    a=average(start,prev.CS,s['k'],src,dem,h,prev.R['K_DO'])
    s['do']=z['end'];s['lastActivity']=a
    for k in ('source','requested','actual','unmet','gasIn','gasOut','boundaryHours'):s['o2'][k]+=z[k]
    s['o2']['activityHours']+=a*h;s['o2']['darkHours']+=(1-light)*h;s['o2']['lightHours']+=light*h
    s['sinkActual']=[x+y for x,y in zip(s['sinkActual'],z['actualBySink'])]
    n=d[1]/V*1e6/W[1];ph=d[2]/V*1e6/W[2];lim=min(n/(n+P['K_N']),ph/(ph+P['K_P']),P['light']/(P['light']+P['K_light']))
    growth=[bio.mul(q,p[k][0]*P['growth']*lim*dt*light) for k,q in zip(('producerA','producerB'),quotas)]
    combined=[sum(x[i] for x in growth) for i in range(3)];scale=min([1.]+[d[i]/x for i,x in enumerate(combined) if x>0])
    for k,v in zip(('producerA','producerB'),growth):
        v=bio.take(d,bio.mul(v,scale));bio.add(p[k],v);l['energyIn']+=MJ*v[0]
    av=sum(p[k][0] for k in ('producerA','producerB'));c=bio.body(herb,'herb')*G['herb']['feed']*dt*a*av/(av+V*G['herb']['K']);food=bio.zero()
    if av>0:
        for k in ('producerA','producerB'):bio.add(food,bio.take(p[k],bio.mul(p[k],min(1.,c/av))))
    l['grazeC']+=food[0];dig=bio.mul(food,P['assim']);bio.add(herb['reserve'],dig);bio.add(p['detritus'],[x-y for x,y in zip(food,dig)])
    av=bio.body(herb,'herb');req=bio.body(pred,'pred')*G['pred']['feed']*dt*a*av/(av+V*G['pred']['K'])
    s['pending']['predationC']+=req;s['pending']['activityDays']+=a*dt
    av=p['detritus'][0];c=p['microbe'][0]*P['microbe_feed']*dt*a*av/(av+V*P['microbe_K'])
    if av>0:
        food=bio.take(p['detritus'],bio.mul(p['detritus'],min(1.,c/av)));l['decompositionC']+=food[0]
        dig=bio.mul(food,P['assim']);q=P['microbe_q'];g=min(dig[i]/q[i] for i in range(3));retained=[min(dig[i],g*q[i]) for i in range(3)]
        bio.add(p['microbe'],retained);bio.add(p['detritus'],[x-y for x,y in zip(food,dig)]);bio.mineralize(b,[x-y for x,y in zip(dig,retained)])
    for k in ('producerA','producerB','microbe'):
        bio.mineralize(b,bio.take(p[k],bio.mul(p[k],-math.expm1(-P['maint']*dt))));bio.add(p['detritus'],bio.take(p[k],bio.mul(p[k],-math.expm1(-P['turn']*dt))))
    s['tick']+=s['microticks'];b['day']=s['tick']/TICKS
    if s['tick']%EVENT==0:settle(s)
    validate(s);return s

def advance_to(state,quotas,target):
    validate(state);check(type(target) is int and target>=state['tick'] and target%state['microticks']==0,'TARGET')
    check(len(quotas)==2 and all(len(q)==3 and q[0]==1 and all(type(x) in (int,float) and math.isfinite(x) and x>0 for x in q) for q in quotas),'QUOTA')
    s=state
    while s['tick']<target:s=microstep(s,quotas)
    return copy.deepcopy(s) if s is state else s
