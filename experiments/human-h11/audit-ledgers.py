"""Read-only independent ledger audit of original chained H11 checkpoints.
Exact integer financial and institutional balances; floating civil pollution uses existing 1e-9 audit bound.
No simulation or historical raw state replay. Source contract: H03 industry, H04 city, H05 society, H06 civilization.
"""
import copy, hashlib, json, math, pathlib, sys, zipfile

def require(ok, msg):
    if not ok: raise ValueError(msg)

def audit(e, row):
    f=e['finance']; b=f['bank']; firms=f['firms']; s=e['society']; c=e['civil']; city=e['city']; l=e['life']; ids=('A','B'); q=list(firms.values())
    loan=sum(b['loans'].values()); dep=sum(b['deposits'].values()); fd=sum(b['firmDeposits'].values())
    a={'cashPartition':b['reserve']+f['service']+sum(v['cash'] for v in q)+s['cash']-e['treasury'], 'bankBalance':b['reserve']+loan-dep-fd-b['equity'],'bankEquity':b['equity']-b['initialEquity']-b['interest']+b['loss'],'loan':sum(firms[i]['loan']-b['loans'][i] for i in ids),'loanFlow':b['issued']-b['repaid']-b['loss']-loan,'depositFlow':b['depositIn']-b['depositOut']-dep,'firmEquity':[],'capital':sum(v['capital'] for v in q)-math.floor(e['toolKg']*1000+.5),'wage':sum(v['wages'] for v in q)-e['counts']['wagePaid'],'fees':f['fees']-e['counts']['fees'],'service':f['service']-f['fees']-sum(v['investment'] for v in q)-city['initialBudget']+city['spent']-sum(c['utilityPayments'].values())}
    for i in ids:
        v=firms[i]; cost=e['h09']['supply']['paid'] if i=='B' else 0
        a['firmEquity'].append(v['cash']+b['firmDeposits'][i]+v['capital']-v['loan']-(v['initialEquity']+v['revenue']-v['wages']-v['depreciation']-v['interest']-cost+v['forgiven']-c['dividends'][i]-c['utilityPayments'][i]))
    gov={'cash':s['cash']-s['tax']-s['donation']+s['transfer']+s['projectSpend'],'projects':s['projectSpend']-80*s['counts']['projects'],'material':sum(z['facilityKg'] for z in city['zones'])-5*s['counts']['projects'],'capacity':sum(z['capacity'][k]-z['initialCapacity'][k] for z in city['zones'] for k in z['initialCapacity'])-2*s['counts']['projects']}
    cb=[z['materialKg']+z['builtKg']+z['repairKg']+z['facilityKg']-z['initialMaterialKg'] for z in city['zones']]
    people=l['cognition']['people']; alive={p['id'] for p in people if p['alive']}
    civil={'pollution':math.fsum([c['pollutionKgC'],-c['pollutedKgC'],c['cleanedKgC']]),'migration':l['counts']['moves']-c['migrations'],'info':c['infoRequests']-c['infoSent']-c['infoDenied'],'regionPopulation':sum(p['cellId']==i and p['id'] in alive for i in ids for p in l['people'])-len(alive),'policy':c['policyRequests']-c['policyApproved']-c['policyRejected']}
    pop=len(alive)-l['initial']['population']-l['counts']['births']+l['counts']['deaths']
    for k,actual in [('finance',a),('government',gov),('city',cb),('population',pop)]:
        require(actual==row['residual'][k],f'{k}: raw/log mismatch {actual}')
        def zeros(x):
            if isinstance(x,dict): return all(zeros(v) for v in x.values())
            if isinstance(x,list): return all(zeros(v) for v in x)
            return x==0
        require(zeros(actual),f'{k}: nonzero')
    for k,v in civil.items():
        if k=='pollution': require(math.isfinite(v) and abs(v)<=1e-9 and abs(v-row['residual']['civil'][k])<=1e-9,'pollution')
        else: require(v==0==row['residual']['civil'][k],k)
    return {'finance':a,'government':gov,'city':cb,'civil':civil,'population':pop,'bankReserve':b['reserve'],'deposits':dep+fd,'loans':loan,'treasury':e['treasury'],'firmCash':{i:firms[i]['cash'] for i in ids},'governmentCash':s['cash']}

def main(root):
    outputs=[]; last=None
    for idx in range(1,4):
        q=json.loads((root/f'segment-{idx}'/'checkpoint.json').read_text()); raw=q['raw']; r=q['records'][-1]
        require(hashlib.sha256(raw.encode()).hexdigest()==r['stateHash'],'raw digest'); require(r['minute']==idx*21600,'cadence'); require(q['identity']['source']=='2e664fe230c8c841c7c0eeb03dfaa9430b927845' and q['identity']['run']=='47609639512','identity')
        e=json.loads(raw); outputs.append({'day':idx*15,'stateHash':r['stateHash'],**audit(e,r)}); last=(e,r)
    e,r=last; tests=[]
    for label,mutate in [('bank-reserve',lambda x:x['finance']['bank'].__setitem__('reserve',x['finance']['bank']['reserve']+1)),('firm-revenue',lambda x:x['finance']['firms']['B'].__setitem__('revenue',x['finance']['firms']['B']['revenue']+1)),('government-tax',lambda x:x['society'].__setitem__('tax',x['society']['tax']+1)),('city-material',lambda x:x['city']['zones'][0].__setitem__('materialKg',x['city']['zones'][0]['materialKg']+1)),('info-account',lambda x:x['civil'].__setitem__('infoSent',x['civil']['infoSent']+1)),('population-births',lambda x:x['life']['counts'].__setitem__('births',x['life']['counts']['births']+1))]:
        x=copy.deepcopy(e); mutate(x)
        try: audit(x,r)
        except ValueError as err: tests.append({'test':label,'rejected':str(err)})
        else: raise ValueError('negative control accepted: '+label)
    return {'source':'2e664fe230c8c841c7c0eeb03dfaa9430b927845','run':47609639512,'rawCheckpoints':3,'days':45,'results':outputs,'negativeControls':tests}
if __name__=='__main__': print(json.dumps(main(pathlib.Path(sys.argv[1])),indent=2))
