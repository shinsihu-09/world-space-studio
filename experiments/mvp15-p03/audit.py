# P03 actual failure: independent exact-binary arithmetic, then a one-tick
# Kahan boundary-transfer fixture. No production source or tolerance changes.
# python audit.py <failure.json> <phase.json>
import sys,json,collections
from fractions import Fraction as F
f=json.load(open(sys.argv[1])); phases=json.load(open(sys.argv[2]))
assert f['failedRevision']==35287 and f['previousRevision']==35286
assert not f['balance']['N']['pass'] and f['previousBalance']['N']['pass']
def terms(t,k):
    env=sum(F(v) for c in t['cells'].values() for v in (c['water'] if k=='water' else c['elements'][k]).values())
    field='waterM3' if k=='water' else 'foodKgC'
    cf='sewerM3' if k=='water' else 'wasteKgC'
    h=sum(F(p[field]) for p in t['people']+t['sites'])+sum(F(z[cf]) for z in t['city'].values())
    return env,h*(F(1) if k=='water' else F(t['ratio'][k]))
rows={}
for k in ['water','C','N','P']:
    a,b=terms(f['previousTerms'],k);c,d=terms(f['failedTerms'],k);initial=F(f['balance'][k]['initial'])
    rows[k]={'previousExactResidual':float(a+b-initial),'failedExactResidual':float(c+d-initial),'increment':float(c+d-a-b),'environmentDelta':float(c-a),'humanCityDelta':float(d-b),'floatingSumError':float(F(f['balance'][k]['actual'])-c-d)}
oldsum=newsum=nature=F(0); regions={}
for id,r in phases.items():
    assert r['pre']==f['previousTerms']['cells'][id]['elements']
    assert r['failed']==f['failedTerms']['cells'][id]['elements']
    pre,after,failed=[{k:F(v) for k,v in r[s]['N'].items()} for s in ('pre','afterNature','failed')]
    original={k:float(v) for k,v in after.items()}
    candidate=original.copy(); corr={k:0. for k in after}; posted=F(0)
    for q in r['posts']:
        if q['from'].startswith('E:'): k=q['from'].split(':')[-1]; delta=-q['amount']
        else: k=q['to'].split(':')[-1]; delta=q['amount']
        original[k]+=delta; posted+=F(delta)
        y=delta-corr[k]; t=candidate[k]+y; corr[k]=(t-candidate[k])-y; candidate[k]=t
    assert {k:F(v) for k,v in original.items()}==failed, 'original boundary replay mismatch'
    old=sum(failed.values())-sum(after.values())-posted
    new=sum(F(v) for v in candidate.values())-sum(after.values())-posted
    nat=sum(after.values())-sum(pre.values())
    oldsum+=old;newsum+=new;nature+=nat
    regions[id]={'posts':len(r['posts']),'naturalResidual':float(nat),'boundaryResidual':float(old),'compensatedBoundaryResidual':float(new)}
assert sum(r['posts'] for r in regions.values())==24
assert abs(newsum)<abs(oldsum)/10
print(json.dumps({'schema':'p03-boundary-audit-v1','revision':35287,'exact':rows,'regions':regions,'naturalResidual':float(nature),'boundaryOriginal':float(oldsum),'boundaryCompensated':float(newsum),'fixtureReduction':float(1-abs(newsum)/abs(oldsum)),'scope':'one tick fixture, not integrated repair or 90-day acceptance'},indent=2))
