"""Closed six-patch freshwater transport candidate, not a reacting ecosystem."""
import math,json
import numpy as np
from scipy.linalg import expm
V=np.array([50.,75.,100.,125.,100.,50.]);DT=.125;N=6
EDGES=((0,1,30.),(1,2,25.),(2,3,20.),(3,4,30.),(4,5,25.),(5,0,15.),(1,4,10.))
MASKS={'open':(1,1,1,1,1,1,1),'fragmented':(1,1,0,1,1,0,0),'closed':(0,0,0,0,0,0,0)}
POOLS=('producerA','producerB','microbe','detritus','dissolved')
FIELDS=tuple(k+'_'+e for k in POOLS for e in 'CNP')+('oxygen_kg',)
MOB=np.repeat([.25,.25,.25,.5,1.],3).tolist()+[1.]
Q=np.array([[1.,.15,.025],[1.,.15,.025]])
BODY=np.array([[1e-8,2.5e-9],[1e-5,2.5e-6]]) # adult, juvenile; kg C
RATE=np.array([.4,.2]);K=np.array([2e-5,1e-5]);QUALITY=np.array([[.25,.5,.75,1.,.8,.45],[.4,.7,1.,.7,.5,.3]])
DO0=np.array([.05,2.,4.,8.,10.,6.]);VERSION='F08-spatial-026'
INC=np.zeros((N,len(EDGES)))
for e,(i,j,_) in enumerate(EDGES):INC[i,e]=-1;INC[j,e]=1
W=np.array([[2.,1.2,.6,.3,1.1,.8],[.4,.8,1.6,1.4,.7,.3],[1.5,.5,1.,.5,1.4,.8],[1.7,1.2,.5,.3,.7,1.4],[.5,.8,1.4,1.2,.8,1.1]])
ARRAYS=('passive','counts','reserve','initialPassive','initialCounts','initialCNP','passiveNet','animalNet','moves')
def check(ok,msg):
    if not ok:raise ValueError(msg)
def operators(mask,dt=DT):
    check(len(mask)==len(EDGES) and all(x in (0,1) for x in mask) and math.isfinite(dt) and 0<dt<=1,'OP_INPUT')
    A=np.zeros((N,N))
    for on,(i,j,q) in zip(mask,EDGES):
        if on:
            A[i,i]-=q/V[i];A[j,i]+=q/V[i];A[j,j]-=q/V[j];A[i,j]+=q/V[j]
    T=np.empty((16,N,N));B=np.empty_like(T)
    for f in set(MOB):
        block=np.zeros((2*N,2*N));block[:N,:N]=A*f;block[N:,:N]=np.eye(N)
        ex=expm(block*dt);t=ex[:N,:N];b=ex[N:,:N]
        check(np.min(t)>=0 and np.min(b)>=0 and np.max(np.abs(t.sum(axis=0)-1))<1e-13,'OP_CONSERVATION')
        for k,x in enumerate(MOB):
            if x==f:T[k]=t;B[k]=b
    return T,B,A

def body(counts):return np.einsum('bngs,gs->bng',counts,BODY)
def local_cnp(passive,counts,reserve):
    return passive[:,:,:15].reshape(len(passive),N,5,3).sum(axis=2)+np.einsum('bng,gc->bnc',body(counts),Q)+reserve.sum(axis=2)
def distribute(n,weights):
    raw=n*np.array(weights)/sum(weights);out=np.floor(raw).astype(np.int64)
    for i in np.argsort(-(raw-out),kind='stable')[:n-int(out.sum())]:out[i]+=1
    return out

def initialize(cases,regime,seed,ids=None):
    check(regime in MASKS and type(seed) is int and 0<=seed<2**32 and len(cases)>0,'INIT')
    b=len(cases);p=np.zeros((b,N,16));counts=np.zeros((b,N,2,2),dtype=np.int64);r=np.zeros((b,N,2,3))
    for a,c in enumerate(cases):
        for i,k in enumerate(POOLS):
            frac=V*W[i];frac/=frac.sum();p[a,:,i*3:i*3+3]=frac[:,None]*np.asarray(c['initial'][k])*V.sum()
        p[a,:,15]=DO0*V/1000
        for g,k in enumerate(('herbivore','predator')):
            stock=np.asarray(c['initial'][k])*V.sum();n=math.floor(min(.8*stock[0]/BODY[g,0],*(stock[z]/(BODY[g,0]*Q[g,z]) for z in range(3))))
            counts[a,:,g,0]=distribute(n,([.6,.4,0,0,0,0] if g==0 else [0,1,0,0,0,0]));rem=stock-n*BODY[g,0]*Q[g]
            check(np.all(rem>=0),'INITIAL_RESERVE')
            if n:r[a,:,g,:]=counts[a,:,g,0,None]/n*rem
            else:p[a,0,9:12]+=rem
    s={'version':VERSION,'regime':regime,'seed':seed,'ids':list(range(b)) if ids is None else list(ids),'tick':0,'passive':p,'counts':counts,'reserve':r,'initialPassive':p.copy(),'initialCounts':counts.copy(),'initialCNP':local_cnp(p,counts,r),'passiveNet':np.zeros((b,len(EDGES),16)),'animalNet':np.zeros((b,len(EDGES),3)),'moves':np.zeros((b,len(EDGES),2,2,2),dtype=np.int64)}
    validate(s);return s

def validate(s):
    b=len(s['ids']);p=s['passive'];c=s['counts'];r=s['reserve'];m=s['moves']
    check(s['version']==VERSION and s['regime'] in MASKS and type(s['seed']) is int and 0<=s['seed']<2**32 and type(s['tick']) is int and s['tick']>=0 and len(set(s['ids']))==b,'SCHEMA')
    check(all(s[k].shape==shape for k,shape in [('passive',(b,N,16)),('counts',(b,N,2,2)),('reserve',(b,N,2,3)),('initialPassive',(b,N,16)),('initialCounts',(b,N,2,2)),('initialCNP',(b,N,3)),('passiveNet',(b,len(EDGES),16)),('animalNet',(b,len(EDGES),3)),('moves',(b,len(EDGES),2,2,2))]),'SHAPE')
    check(all(np.isfinite(s[k]).all() for k in ARRAYS) and all(np.min(s[k])>=0 for k in ('passive','counts','reserve','initialPassive','initialCounts','initialCNP','moves')),'STOCK')
    check(c.dtype==np.int64 and m.dtype==np.int64 and s['initialCounts'].dtype==np.int64 and np.all(r[c.sum(axis=3)==0]==0),'COUNT_RESERVE')
    netmove=m[:,:,0]-m[:,:,1];cn=s['initialCounts']+np.einsum('ne,begs->bngs',INC.astype(np.int64),netmove)
    check(np.array_equal(c,cn),'COUNT_LEDGER')
    pf=np.einsum('ne,bef->bnf',INC,s['passiveNet']);pa=p-s['initialPassive']-pf
    an=s['passiveNet'][:,:,:15].reshape(b,len(EDGES),5,3).sum(axis=2)+s['animalNet']
    rr=local_cnp(p,c,r)-s['initialCNP']-np.einsum('ne,bec->bnc',INC,an)
    total=local_cnp(p,c,r).sum(axis=1)-s['initialCNP'].sum(axis=1)
    energy=40*(local_cnp(p,c,r)[:,:,0].sum(axis=1)-p[:,:,12].sum(axis=1)-s['initialCNP'][:,:,0].sum(axis=1)+s['initialPassive'][:,:,12].sum(axis=1))
    oxy=p[:,:,15].sum(axis=1)-s['initialPassive'][:,:,15].sum(axis=1)
    err=np.array([np.max(np.abs(total[:,0])),np.max(np.abs(total[:,1])),np.max(np.abs(total[:,2])),np.max(np.abs(rr)),np.max(np.abs(pa)),np.max(np.abs(oxy)),np.max(np.abs(energy))])
    check(np.max(err[:6])<=1e-10 and err[6]<=1e-8,'MATERIAL_LEDGER')
    for e,on in enumerate(MASKS[s['regime']]):
        if not on:check(not np.any(m[:,e]) and not np.any(s['passiveNet'][:,e]) and not np.any(s['animalNet'][:,e]),'CLOSED_EDGE')
    return err

def passive_step(p,mask,op):
    T,B,_=op;out=np.ascontiguousarray(np.einsum('fnm,bmf->bnf',T,np.ascontiguousarray(p)));integ=np.ascontiguousarray(np.einsum('fnm,bmf->bnf',B,np.ascontiguousarray(p)))
    flux=np.zeros((len(p),len(EDGES),16))
    for e,(i,j,q) in enumerate(EDGES):
        if mask[e]:flux[:,e]=q*np.asarray(MOB)*(integ[:,i]/V[i]-integ[:,j]/V[j])
    check(np.min(out)>=0 and np.max(np.abs(out-p-np.einsum('ne,bef->bnf',INC,flux)))<=1e-10,'PASSIVE_STEP')
    return out,flux

def suitability(p,c):
    do=p[:,:,15]*1000/V;food=np.stack(((p[:,:,0]+p[:,:,3])/V,body(c)[:,:,0]/V),axis=2)
    return QUALITY.T[None,:,:]*(do/(do+1))[:,:,None]*food/(food+K)

def migration(p,c,r,mask,seed,tick):
    b=len(p);score=suitability(p,c);nc=c.copy();nr=np.zeros_like(r);net=np.zeros((b,len(EDGES),3));moves=np.zeros((b,len(EDGES),2,2,2),dtype=np.int64);struct=body(c)
    for i in range(N):
        neighbors=[]
        for e,(u,v,q) in enumerate(EDGES):
            if mask[e] and i in (u,v):neighbors.append((e,v if i==u else u,0 if i==u else 1,q))
        if not neighbors:
            nr[:,i]+=r[:,i];continue
        for g in range(2):
            probs=np.zeros((b,N+1))
            for e,j,d,q in neighbors:probs[:,j]=np.maximum(0,score[:,j,g]-score[:,i,g])*q/30
            w=probs.sum(axis=1);cap=-math.expm1(-RATE[g]*DT);probs*=np.divide(cap*np.minimum(1,w),w,out=np.zeros_like(w),where=w>0)[:,None];probs[:,-1]=1-probs.sum(axis=1)
            moved=np.zeros((b,N,2),dtype=np.int64)
            for stage in range(2):
                rng=np.random.default_rng(np.random.SeedSequence([seed,tick,i,g,stage]))
                draw=rng.multinomial(c[:,i,g,stage],probs)
                moved[:,:,stage]=draw[:,:N];check(np.all(draw.sum(axis=1)==c[:,i,g,stage]) and np.all(draw[:,i]==0),'DONOR_COUNT')
            nc[:,i,g]-=moved.sum(axis=1);nc[:,:,g]+=moved
            movedbody=np.einsum('bns,s->bn',moved,BODY[g]);frac=np.divide(movedbody,struct[:,i,g,None],out=np.zeros_like(movedbody),where=struct[:,i,g,None]>0)
            check(np.max(frac.sum(axis=1))<=1+1e-14,'DONOR_RESERVE');stay=c[:,i,g]-moved.sum(axis=1);remain=np.divide(stay@BODY[g],struct[:,i,g],out=np.zeros(b),where=struct[:,i,g]>0);check(np.min(remain)>=0,'RESERVE_ROUND')
            nr[:,i,g]+=r[:,i,g]*remain[:,None]
            for e,j,d,q in neighbors:
                carried=r[:,i,g]*frac[:,j,None];nr[:,j,g]+=carried;moves[:,e,d,g]=moved[:,j];net[:,e]+=(1 if d==0 else -1)*(carried+movedbody[:,j,None]*Q[g])
    check(np.min(nc)>=0 and np.min(nr)>=0 and np.array_equal(nc.sum(axis=1),c.sum(axis=1)),'MIGRATION')
    return nc,nr,moves,net

def step(s,op):
    mask=MASKS[s['regime']];p,f=passive_step(s['passive'],mask,op);c,r,m,n=migration(p,s['counts'],s['reserve'],mask,s['seed'],s['tick'])
    out={**s,'tick':s['tick']+1,'passive':p,'counts':c,'reserve':r,'passiveNet':s['passiveNet']+f,'animalNet':s['animalNet']+n,'moves':s['moves']+m}
    return out,validate(out)

def dump(s):return json.dumps({k:v.tolist() if isinstance(v,np.ndarray) else v for k,v in s.items()},allow_nan=False,separators=(',',':'))
def load(raw):
    s=json.loads(raw)
    for k in ARRAYS:
        a=np.asarray(s[k]);check(k not in ('counts','initialCounts','moves') or a.dtype.kind in 'iu','CHECKPOINT_COUNT');s[k]=a.astype(np.int64 if k in ('counts','initialCounts','moves') else float)
    validate(s);return s
