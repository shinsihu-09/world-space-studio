"""Independent read-only H11 feedback evidence audit; Python standard library only."""
import argparse
import copy
import hashlib
import json
import math
import pathlib
import statistics
import zipfile

SEEDS = (1, 17, 97)
MODES = ('full', 'no-tech', 'no-env', 'neither')
SOURCE = '5d8ca782e352e7c98a29714b6269f94980c697e0'
MINUTES = 10080
N = 100
IDS = ('A', 'B')

def require(ok, label):
    if not ok:
        raise ValueError(label)

def digest(raw):
    return hashlib.sha256(raw).hexdigest()

def close(x, y=0, tol=1e-9):
    require(math.isfinite(x) and math.isfinite(y) and abs(x-y)<=tol, f'ledger {x} != {y}')

def leaves(x):
    if isinstance(x, dict):
        return [v for a in x.values() for v in leaves(a)]
    if isinstance(x, list):
        return [v for a in x for v in leaves(a)]
    return [x]

def mode_of(e):
    return e['civil'].get('h11Feedback', {}).get('mode', 'full')

def check_state(e, r):
    l=e['life']; c=e['civil']; p=l['people']; agents={a['id']:a for a in l['cognition']['people']}; k=l['counts']
    require(l['revision']==r['minute'] and int(l['cognition']['tick'])-int(l['startTick'])==r['minute']*60000000, 'clock')
    require(l['initial']['population']==N and len(p)==len(agents)==N+k['births'] and len({a['id'] for a in p})==len(p) and {a['id'] for a in p}==set(agents), 'IDs')
    require(all(type(a['alive']) is bool for a in agents.values()), 'alive type')
    alive=sum(a['alive'] for a in agents.values()); dead=len(agents)-alive
    require((alive,dead,k['births'],k['deaths'])==(r['population'],r['deaths'],r['births'],r['deaths']), 'population')
    food=[a['foodKgC'] for a in p+l['sites']]+[l['consumed']['foodKgC']]
    water=[a['waterM3'] for a in p+l['sites']]+[l['consumed']['waterM3']]
    carbon=food+[e[v] for v in ('soil','seed','crop','grainWarehouse','animalWarehouse','feed','animal')]+[c['pollutionKgC']]
    require(all(math.isfinite(v) and v>=0 for v in carbon+water), 'physical stock')
    life_food=math.fsum(food+[-l['initial']['foodKgC'],-l['marketBoundary']['inKgC'],l['marketBoundary']['outKgC']]); life_water=math.fsum(water+[-l['initial']['waterM3']]); close(life_food,tol=1e-10); close(life_water,tol=1e-10)
    C=math.fsum(carbon); now={'C':C,'N':C*.05,'P':C*.005,'water':math.fsum(water),'material':math.fsum(e[v] for v in ('rawKg','toolKg','scrapKg')),'energy':e['energyJ']+e['dissipatedJ'],'currency':e['treasury']+sum(e['wallets'].values())}
    physical={v:now[v]-e['initial'][v] for v in now}
    for v,x in physical.items(): close(x); close(x,r['residual']['physical'][v])
    require(physical['currency']==0,'currency')
    f=e['finance']; b=f['bank']; firms=f['firms']; s=e['society']; city=e['city']; q=list(firms.values()); loan=sum(b['loans'].values()); deposits=sum(b['deposits'].values())
    finance={'cashPartition':b['reserve']+f['service']+sum(a['cash'] for a in q)+s['cash']-e['treasury'],'bankBalance':b['reserve']+loan-deposits-sum(b['firmDeposits'].values())-b['equity'],'bankEquity':b['equity']-b['initialEquity']-b['interest']+b['loss'],'loan':sum(firms[v]['loan']-b['loans'][v] for v in IDS),'loanFlow':b['issued']-b['repaid']-b['loss']-loan,'depositFlow':b['depositIn']-b['depositOut']-deposits,'firmEquity':[],'capital':sum(a['capital'] for a in q)-math.floor(e['toolKg']*1000+.5),'wage':sum(a['wages'] for a in q)-e['counts']['wagePaid'],'fees':f['fees']-e['counts']['fees'],'service':f['service']-f['fees']-sum(a['investment'] for a in q)-city['initialBudget']+city['spent']-sum(c['utilityPayments'].values())}
    for v in IDS:
        a=firms[v]; cost=e['h09']['supply']['paid'] if v=='B' else 0
        finance['firmEquity'].append(a['cash']+b['firmDeposits'][v]+a['capital']-a['loan']-(a['initialEquity']+a['revenue']-a['wages']-a['depreciation']-a['interest']-cost+a['forgiven']-c['dividends'][v]-c['utilityPayments'][v]))
    gov={'cash':s['cash']-s['tax']-s['donation']+s['transfer']+s['projectSpend'],'projects':s['projectSpend']-80*s['counts']['projects'],'material':sum(z['facilityKg'] for z in city['zones'])-5*s['counts']['projects'],'capacity':sum(z['capacity'][v]-z['initialCapacity'][v] for z in city['zones'] for v in z['initialCapacity'])-2*s['counts']['projects']}
    city_bal=[z['materialKg']+z['builtKg']+z['repairKg']+z['facilityKg']-z['initialMaterialKg'] for z in city['zones']]
    for key,value in [('finance',finance),('government',gov),('city',city_bal)]:
        require(all(v==0 for v in leaves(value)) and value==r['residual'][key], key)
    close(c['pollutionKgC']-c['pollutedKgC']+c['cleanedKgC']); require(mode_of(e)==r['identity']['mode'],'mode')
    require(e['h10']['scenario']=='outage' and e['h10']['allocation']['mode']=='crossReserve' and e['h11']['mode']=='adaptive' and 'h11Trade' in e and 'h11Cohort' not in l['cognition'], 'configuration')
    require(e['h10']['trips']['freight']==r['freight'] and all(e['h11'][v]==r['policy'][v] for v in ('completed','failed')),'transport/policy')
    for site,market,reg in zip(l['sites'],e['markets'],r['regions']):
        v=site['id']; require(v==market['id']==reg['region'],'region IDs'); close(math.fsum(market['stock'].values()),site['foodKgC']); close(reg['marketFoodKgC'],site['foodKgC']); close(reg['siteWaterM3'],site['waterM3']); require(reg['prices']==market['price'],'prices')
        living=[a for a in p if a['cellId']==v and agents[a['id']]['alive']]; deceased=[a for a in p if a['cellId']==v and not agents[a['id']]['alive']]
        require((len(living),len(deceased))==(reg['alive'],reg['dead']),'regional population'); require(sum(e['wallets'][a['id']]+b['deposits'].get(a['id'],0)==0 for a in living)==reg['noLiquidFunds'],'liquidity')
        require(sum(e['wallets'][a['id']] for a in living)==reg['cash'] and sum(b['deposits'].get(a['id'],0) for a in living)==reg['deposits'],'regional assets')
        for cause,num in reg['deaths'].items(): require(sum(agents[a['id']]['h07'].get('deathCause')==cause for a in deceased)==num,'death cause')
    for key,val in [('harvestKgC',e['counts']['harvestKgC']),('soilKgC',e['soil']),('pollutionKgC',c['pollutionKgC']),('cleanedKgC',c['cleanedKgC'])]: close(r[key],val)
    check_feedback(r)
    require(r['feedback']['knowledge']==[z['knowledge'] for z in c['zones']] and r['feedback']['learning']==[z['learning'] for z in c['zones']],'knowledge/learning')
    return {'lifeFood':life_food,'lifeWater':life_water,'physical':physical}

def check_feedback(r):
    f=r['feedback']; m=r['identity']['mode']; require(f['mode']==m,'feedback mode')
    tech=1+f['knowledge'][0]*.25; erosion=1-f['erosionIndex']*.4; pollution=1-min(.75,r['pollutionKgC']*.1)
    applied=(1 if m in ('no-tech','neither') else tech,1 if m in ('no-env','neither') else erosion,1 if m in ('no-env','neither') else pollution)
    for k,v in zip(('technology','erosion','pollution','appliedTechnology','appliedErosion','appliedPollution','yieldFactor'),(tech,erosion,pollution,*applied,max(.1,math.prod(applied)))): close(f[k],v,tol=1e-12)
    for k in ('soilKgC','pollutionKgC','cleanedKgC','harvestKgC'): close(f[k],r[k])

def audit_arm(open_raw, final_raw, log, seed, mode):
    ident={'seed':seed,'mode':mode,'source':SOURCE,'openingHash':digest(open_raw),'n':N,'minutes':MINUTES}
    rows=[json.loads(a.split(' ',1)[1]) for a in log.splitlines() if a.startswith('H11_FEEDBACK_DAY ')]
    passes=[json.loads(a.split(' ',1)[1]) for a in log.splitlines() if a.startswith('H11_FEEDBACK_PASS ')]
    require(len(rows)==8 and len(passes)==1,'day/pass count'); require([r['minute'] for r in rows]==list(range(0,MINUTES+1,1440)),'day cadence')
    for r in rows:
        require(r['identity']==ident and len(r['stateHash'])==64 and all(c in '0123456789abcdef' for c in r['stateHash']),'identity/hash'); require(r['population']==N+r['births']-r['deaths'],'daily population')
        require(all(math.isfinite(v) and abs(v)<=1e-9 for v in leaves(r['residual'])),'daily residual'); require(all(v==0 for k in ('finance','government','city','population') for v in leaves(r['residual'][k])),'daily exact ledger')
        require(r['freight']['attempts']==sum(r['freight'][k] for k in ('passed','closed','congestion')),'daily freight'); check_feedback(r)
    for a,b in zip(rows,rows[1:]): require(all(b[k]>=a[k] for k in ('births','deaths','harvestKgC','cleanedKgC')),'nonmonotonic cumulative flow')
    require(rows[0]['stateHash']==digest(open_raw) and rows[-1]['stateHash']==digest(final_raw),'raw digest')
    end=rows[-1]; require(passes[0]=={'identity':ident,'minute':MINUTES,'population':end['population'],'feedback':end['feedback']},'pass manifest')
    opening=json.loads(open_raw); final=json.loads(final_raw); first=check_state(opening,rows[0]); last=check_state(final,end)
    return opening, {'seed':seed,'mode':mode,'population':end['population'],'deaths':end['deaths'],'harvestKgC':end['harvestKgC'],'cleanedKgC':end['cleanedKgC'],'pollutionKgC':end['pollutionKgC'],'openingHash':ident['openingHash'],'finalHash':end['stateHash'],'independentOpening':first,'independentFinal':last,'days':[{'minute':r['minute'],'population':r['population'],'harvestKgC':r['harvestKgC']} for r in rows]}

def audit(root, manifest):
    require(len(manifest)==12 and {a['name'] for a in manifest}=={f'h11-feedback-{s}-{m}' for s in SEEDS for m in MODES},'artifact coverage'); openings={}; results=[]; data={}
    for a in manifest:
        stem=a['name']; raw=(root/(stem+'.zip')).read_bytes(); require(len(raw)==a['size'] and digest(raw)==a['sha256'],'ZIP hash/size')
        seed=int(stem.split('-')[2]); mode=stem.split('-',3)[3]
        with zipfile.ZipFile(root/(stem+'.zip')) as z:
            require(z.testzip() is None and sorted(z.namelist())==['checkpoint.json','opening.json','run.log'],'ZIP members/CRC'); contents=(z.read('opening.json'),z.read('checkpoint.json'),z.read('run.log').decode())
        opening,row=audit_arm(*contents,seed,mode); data[seed,mode]=contents; openings[seed,mode]=opening; results.append({**row,'artifact':a['id'],'zipSha256':a['sha256']})
    stripped={}; traits={}
    for key,opening in openings.items():
        e=copy.deepcopy(opening); e['civil'].pop('h11Feedback',None); stripped[key]=e
        traits[key]=sorted(json.dumps(a['h07']['trait'],sort_keys=True) for a in e['life']['cognition']['people'])
    for seed in SEEDS: require(all(stripped[seed,mode]==stripped[seed,'full'] for mode in MODES),'paired opening mismatch')
    require(all(v==traits[1,'full'] for v in traits.values()),'trait multiset')
    require(len({json.dumps(stripped[s,'full'],sort_keys=True) for s in SEEDS})==3,'seed duplication')
    for e in stripped.values():
        for a in e['life']['cognition']['people']: del a['h07']['trait']
    require(all(e==stripped[1,'full'] for e in stripped.values()),'unintended seed variation')
    by={(a['seed'],a['mode']):a for a in results}; comparisons=[]
    for left,right in [('full','no-tech'),('no-env','neither'),('no-env','full'),('neither','no-tech')]:
        d=[{'seed':s,'harvestKgC':by[s,left]['harvestKgC']-by[s,right]['harvestKgC'],'population':by[s,left]['population']-by[s,right]['population']} for s in SEEDS]
        comparisons.append({'left':left,'right':right,'differences':d,'meanHarvestKgC':statistics.mean(v['harvestKgC'] for v in d),'meanPopulation':statistics.mean(v['population'] for v in d)})
    # Negative controls are in-memory copies only; original archives never change.
    a,b,log=data[1,'full']; reject=[]
    for label,args in [('wrong-seed',(a,b,log,17,'full')),('wrong-mode',(a,b,log,1,'no-tech')),('altered-final',(a,b+b' ',log,1,'full')),('missing-day',(a,b,'\n'.join(log.splitlines()[1:]),1,'full')),('altered-opening',(a+b' ',b,log,1,'full'))]:
        try: audit_arm(*args)
        except ValueError: reject.append(label)
        else: raise ValueError('negative control accepted: '+label)
    return {'source':SOURCE,'arms':len(results),'rawStates':24,'dailyRecords':96,'simulatedMinutes':12*MINUTES,'matchedOpenings':3,'negativeControls':reject,'results':results,'pairedComparisons':comparisons}

if __name__=='__main__':
    p=argparse.ArgumentParser(); p.add_argument('root',type=pathlib.Path); p.add_argument('manifest',type=pathlib.Path); a=p.parse_args()
    print(json.dumps(audit(a.root,json.loads(a.manifest.read_text())),ensure_ascii=False,indent=2))
