import hashlib,json,pathlib,copy,time,concurrent.futures,statistics
import numpy as np
import clock as m
OUT=pathlib.Path('evidence');OUT.mkdir(exist_ok=True)
FIX=(1.,16*m.W[1]/(106*m.W[0]),m.W[2]/(106*m.W[0]))
STOCKS=[k+'_'+e for k in m.bio.POOLS for e in 'CNP']+[g+'_'+a+'_'+e for g in m.G for a in ('body','reserve') for e in 'CNP']
COUNTS=[g+'_'+k for g in m.G for k in ('adult','juvenile','total','birth','death','starved','predated','mature')]
CF=['energyIn','heat','grazeC','predationC','decompositionC','unmetPredationC','predationStructuralC','predationRequestedC']
OF=['source','requested','actual','unmet','gasIn','gasOut']
TOL={'stock':(1e-10,.01),'count':(1.,.01),'carbonFlux':(1e-10,.01),'oxygen':(1e-6,.01)}
def snapshot(s):
 b=s['bio'];l=b['ledger'];stocks=[x/m.V for k in m.bio.POOLS for x in b['pools'][k]];counts=[]
 for k,g in b['guilds'].items():
  stocks.extend([x/m.V for x in m.bio.mul(m.G[k]['q'],m.bio.body(g,k))]+[x/m.V for x in g['reserve']]);counts.extend([g['adult'],sum(n for _,n in g['juveniles']),m.bio.count(g)]+[l[k][f] for f in ('birth','death','starved','predated','mature')])
 return {'stock':stocks,'count':counts,'carbonFlux':[l[k]/m.V/(m.MJ if k in ('energyIn','heat') else 1) for k in CF],'oxygen':[s['do']]+[s['o2'][k] for k in OF]+s['sinkActual']}
def residual(s):
 b=s['bio'];o=s['o2'];return [abs(a-z) for a,z in zip(m.bio.totals(b),b['initial'])]+[abs(m.bio.energy(b)-(b['initialEnergy']+b['ledger']['energyIn']-b['ledger']['heat'])),abs(s['do']-s['initialDO']-o['source']+o['actual']-o['gasIn']+o['gasOut'])]
def run(s,q,days=90,checkpoint=False):
 out=[];err=[0.]*5;cp=None
 while s['tick']<days*m.TICKS:
  s=m.microstep(s,q);err=[max(a,b) for a,b in zip(err,residual(s))]
  if checkpoint and s['tick']==45*m.TICKS+1:cp=json.loads(json.dumps(s,allow_nan=False))
  if s['tick']%m.TICKS==0:out.append(snapshot(s))
 return s,out,err,cp

def compare(a,b):
 out={};worst={}
 for k,(at,rt) in TOL.items():
  x=np.array([z[k] for z in a]);y=np.array([z[k] for z in b]);err=np.abs(x-y)/(at+rt*np.maximum(np.abs(x),np.abs(y)))
  idx=np.unravel_index(np.argmax(err),err.shape);out[k]=float(err[idx]);worst[k]=[int(idx[0]+1),int(idx[1]),float(x[idx]),float(y[idx])]
 return out,worst

def job(args):
 i,c,k,q=args
 s=m.init(c,k,1);coarse=m.init(c,k,2)
 a=m.advance_to(s,q,64);b=s
 for target in (1,7,8,13,23,32,49,64):b=m.advance_to(b,q,target)
 m.check(a==b,'BATCH')
 a,aa,e1,_=run(coarse,q);b,bb,e2,cp=run(s,q,checkpoint=True)
 m.check(cp is not None and cp['tick']%m.EVENT!=0,'MID_EVENT')
 restored,tail,e3,_=run(cp,q);m.check(restored==b and tail==bb[45:],'REPLAY')
 scores,worst=compare(aa,bb);passes={k:v<=1 for k,v in scores.items()}
 persistence=all((x['count'][j]>0)==(y['count'][j]>0) for x,y in zip(aa,bb) for j in (2,10))
 for st in (a,b):
  l=st['bio']['ledger'];m.check(abs(l['predationRequestedC']-l['predationStructuralC']-l['unmetPredationC'])<1e-10,'PREDATION_LEDGER')
 return {'index':i,'k':k,**{x:c[x] for x in ('regime','composition','web','density','decomposer')},'scores':scores,'worst':worst,'pass':passes,'persistence':persistence,'accepted':all(passes.values()) and persistence,'residual':[max(x,y,z) for x,y,z in zip(e1,e2,e3)],'initialCounts':[m.bio.count(s['bio']['guilds'][g]) for g in m.G],'coarseCounts':[m.bio.count(a['bio']['guilds'][g]) for g in m.G],'fineCounts':[m.bio.count(b['bio']['guilds'][g]) for g in m.G],'coarseDO':a['do'],'fineDO':b['do'],'coarse':aa,'fine':bb,'events':b['events'],'ledger':b['bio']['ledger'],'oxygenLedger':b['o2']}

def main():
 raw=pathlib.Path('baseline.json').read_bytes();m.check(hashlib.sha256(raw).hexdigest()=='034cf0925e35ee05ddcf5317a71142d7d36de36111683cd055011e7a6710ada2','HASH');r=json.loads(raw);cases=r['cases'];obs=tuple(x['quota'] for x in r['selected']);qs=[(FIX,FIX) if c['composition']=='fixed' else obs for c in cases];tests=[]
 def test(n,ok):m.check(ok,n);tests.append(n)
 test('frozen 84 source cases',len(cases)==84)
 s=m.init(cases[-1],0.,1,0.);before=copy.deepcopy(s);a=m.advance_to(s,qs[-1],1)
 test('input unchanged',s==before)
 test('anoxic dark no active feeding or pending request',a['lastActivity']==0 and a['pending']['predationC']==0 and a['bio']['ledger']['grazeC']==0 and a['bio']['ledger']['decompositionC']==0 and a['do']==0)
 test('no discrete event before boundary',a['events']==0 and a['bio']['ledger']['herb']['birth']==a['bio']['ledger']['herb']['predated']==0)
 a=m.advance_to(a,qs[-1],4);test('event settles exactly once and clears pending',a['events']==1 and a['pending']=={'predationC':0.,'activityDays':0.})
 z=m.advance_to(m.init(cases[0],.2,1),qs[0],32);test('unseeded guild remains zero',all(m.bio.count(z['bio']['guilds'][g])==0 for g in m.G))
 for name,fn in [('invalid resolution',lambda:m.init(cases[0],.05,3)),('unaligned target',lambda:m.advance_to(m.init(cases[0],.05,2),qs[0],1)),('backward target',lambda:m.advance_to(a,qs[-1],0)),('invalid pending',lambda:m.validate({**a,'pending':{'predationC':1.,'activityDays':0.}})),('wrong version',lambda:m.validate({**a,'version':'other'}))]:
  try:fn()
  except ValueError:test(name,True)
  else:raise ValueError(name)
 jobs=[(i,c,k,qs[i]) for i,c in enumerate(cases) for k in m.prev.K];start=time.monotonic()
 with concurrent.futures.ProcessPoolExecutor(max_workers=4) as pool:
  rows=[]
  for j,row in enumerate(pool.map(job,jobs),1):
   rows.append(row)
   if j%42==0:print('completed',j,'/252',round(time.monotonic()-start,2),flush=True)
 test('252 full paired runs and exact mid-event restart',len(rows)==252 and all(x['events']==720 for x in rows))
 test('252 caller batch invariance checks',len(rows)==252)
 test('predation and births exercised',any(x['ledger']['herb']['predated']>0 for x in rows) and any(x['ledger']['herb']['birth']>0 for x in rows))
 err=[max(x['residual'][i] for x in rows) for i in range(5)];test('CNP energy O2 conservation',max(err[:3])<1e-10 and err[3]<1e-8 and err[4]<1e-9)
 arr={f'{res}_{k}':np.array([[v[k] for v in x[res]] for x in rows]) for res in ('coarse','fine') for k in TOL}
 np.savez_compressed(OUT/'trajectories.npz',**arr)
 ex=[{'index':j,'coarseDO':[z['oxygen'][0] for z in rows[j]['coarse']],'fineDO':[z['oxygen'][0] for z in rows[j]['fine']],'coarseCounts':[z['count'][2] for z in rows[j]['coarse']],'fineCounts':[z['count'][2] for z in rows[j]['fine']]} for j in (11*3+1,67*3+1,81*3+1)]
 for x in rows:x.pop('coarse');x.pop('fine')
 report={'scope':'synthetic fixed 3h cohort event lattice, not empirical demographic or O2 validation','tolerance':TOL,'stockColumns':STOCKS,'countColumns':COUNTS,'carbonFluxColumns':CF,'oxygenColumns':['DO']+OF+['sink'+str(i) for i in range(4)],'eventHours':3,'microstepHours':[1.5,.75],'passCounts':{k:sum(x['pass'][k] for x in rows) for k in TOL},'persistencePass':sum(x['persistence'] for x in rows),'accepted':sum(x['accepted'] for x in rows),'maxResidual':err,'tests':tests,'batchPass':252,'replayPass':252,'mainSteps':252*90*(16+32),'replaySteps':252*(45*32-1),'examples':ex,'cases':rows,'elapsedSeconds':time.monotonic()-start}
 (OUT/'report.json').write_text(json.dumps(report,allow_nan=False));print(json.dumps({k:v for k,v in report.items() if k not in ('cases','examples')},ensure_ascii=False),flush=True)
if __name__=='__main__':main()
