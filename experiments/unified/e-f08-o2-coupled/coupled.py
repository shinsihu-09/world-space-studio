"""Isolated synthetic O2 activity coupling, independent proxy ledgers."""
import math
import demography_activity as bio
from oxygen import advance,saturation
T=20.;CS=saturation(T)
R={'netLight':300.,'darkProducer':100.,'herb':180.,'pred':150.,'microbe':120.,'K_DO':1.}
K=(0.,.05,.2)
def check(ok,msg):
    if not ok:raise ValueError(msg)
def init(case,k,do=2.):
    check(type(k) in (int,float) and k in K and type(do) in (int,float) and math.isfinite(do) and do>=0,'O2_INPUT')
    return {'bio':bio.initialize(case),'k':k,'do':do,'initialDO':do,'o2':{x:0. for x in ('source','requested','actual','unmet','gasIn','gasOut','boundaryHours','activityHours','darkHours','lightHours')},'sinkActual':[0.]*4,'lastActivity':1.}
def forcing(s):
    b=s['bio'];p=b['pools'];g=b['guilds'];light=float(b['day']%1>=.5)
    prod=(p['producerA'][0]+p['producerB'][0])/bio.V
    demand=[(1-light)*R['darkProducer']*prod]+[R[k]*(bio.body(g[k],k)+g[k]['reserve'][0])/bio.V for k in ('herb','pred')]+[R['microbe']*p['microbe'][0]/bio.V]
    return light,R['netLight']*prod*light,demand
def validate(s):
    bio.validate(s['bio']);o=s['o2'];c=s['do'];check(math.isfinite(c) and c>=0 and all(math.isfinite(x) and x>=0 for x in o.values()),'O2_STATE')
    check(abs(c-s['initialDO']-o['source']+o['actual']-o['gasIn']+o['gasOut'])<1e-9,'O2_BALANCE')
    check(abs(o['requested']-o['actual']-o['unmet'])<1e-9 and abs(sum(s['sinkActual'])-o['actual'])<1e-9,'O2_DEMAND')
    check(0<=s['lastActivity']<=1,'ACTIVITY')
def step(s,q,dt,oxygen_substeps=1):
    validate(s);check(dt in (.25,.125) and oxygen_substeps in (1,2),'DT')
    light,src,dem=forcing(s);h=24*dt;start=s['do'];end=start
    o={x:0. for x in ('source','requested','actual','unmet','gasIn','gasOut','boundaryHours')};actual=[0.]*4
    for _ in range(oxygen_substeps):
        z=advance(end,CS,s['k'],src,dem,h/oxygen_substeps);end=z['end']
        for x in o:o[x]+=z[x]
        actual=[a+b for a,b in zip(actual,z['actualBySink'])]
    a=min(start/(start+R['K_DO']),o['actual']/o['requested'] if o['requested'] else 1.)
    b=bio.step(s['bio'],q,dt,a,light)
    ledger={x:s['o2'][x]+o.get(x,0.) for x in s['o2']}
    ledger['activityHours']+=a*h;ledger['darkHours']+=(1-light)*h;ledger['lightHours']+=light*h
    out={'bio':b,'k':s['k'],'do':end,'initialDO':s['initialDO'],'o2':ledger,'sinkActual':[x+y for x,y in zip(s['sinkActual'],actual)],'lastActivity':a}
    validate(out);return out
