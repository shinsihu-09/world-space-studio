"""Conditional Daphnia magna AR C/P budget; not a dynamic population model."""
import hashlib,json,pathlib,math,statistics,itertools,csv
from openpyxl import load_workbook
OUT=pathlib.Path('f08-daphnia-evidence')
W=(12.011,30.973762)
FILES={'ingestion':('Ingestion Rate in the temperature gradient.xlsx','4cd9adf9fb67b34f889731a9f9e3f01bf554445bcbf82c4ad28c0730b8c90a6c'), 'bodyCP':('Body CP ratio in the temperature gradient.xlsx','3c27051453e31c92fc94e47a0dead297796a426520140b69d155a9f137670ee0'), 'efficiency':('Gross Growth Efficiency of C and P in the temperature gradient.xlsx','49796d5ad0323ea9a6e972b2e303db66e0a50743b7c7e44561197194f6ea0a62'), 'respiration':('Respiration Rate in the temperature gradient.xlsx','36c799d5fff44d37236f7949ff33fcf5e90a0998665db40d1d81d8a0cdbf8f61'), 'growth':('Growth Rate in the temperature gradient.xlsx','f5923d18e355084efe972ef0d8618b195e0205611ea886d6c57fd51ab064adeb')}
def check(ok,m):
    if not ok:raise ValueError(m)
def number(x):return type(x) in (float,int) and math.isfinite(x)
def load():
    p=pathlib.Path('intake/f08-consumer-evidence/6944193');data={t:{} for t in (15,24)}
    for metric,(name,digest) in FILES.items():
        f=p/name;check(hashlib.sha256(f.read_bytes()).hexdigest()==digest,'SOURCE_HASH')
        wb=load_workbook(f,read_only=True,data_only=True);ws=wb['Sheet1']
        rows=list(ws.values);wb.close()
        check(rows[3][1]=='Daphnia magna (AR)','SPECIES')
        check(rows[4][1] in {'Body C:P','GGEP','Growth rate (day-1)','Ingestion rate (µgC.µgC-1.day-1)','Respiration rate (µgC.µgC-1.day-1)'},'HEADER')
        for t in data:data[t][metric]=[]
        for idx,r in enumerate(rows[5:],6):
            if r[1] is None:continue
            t=r[3] if metric=='efficiency' else r[2]
            check(t in data and number(r[1]) and r[1]>=0,'ROW')
            v=[r[2],r[1]] if metric=='efficiency' else r[1]
            if metric=='efficiency':check(all(number(x) and 0<=x<=1 for x in v),'GGE')
            if metric=='bodyCP':check(v>0,'CP')
            data[t][metric].append({'row':idx,'value':v})
        for t in data:check(len(data[t][metric])==(6 if metric=='respiration' else 4),'COUNT')
    b=pathlib.Path('foodweb/f08-foodweb-evidence/report.json').read_bytes()
    check(hashlib.sha256(b).hexdigest()=='034cf0925e35ee05ddcf5317a71142d7d36de36111683cd055011e7a6710ada2','FOODWEB_HASH')
    source=json.loads(b)
    diets={'fixed-106':W[1]/(106*W[0])}
    for r in source['selected']:diets[r['species']]=r['quota'][2]
    check(len(diets)==3 and all(number(x) and x>0 for x in diets.values()),'DIETS')
    return data,diets
def budget(temp,bodyC,foodC,foodPC,ingestion,effC,effP,bodyCP,dt=1.):
    check(temp in (15,24),'TEMP_UNSUPPORTED')
    check(all(number(x) and x>=0 for x in (bodyC,foodC,foodPC,ingestion,effC,effP,bodyCP,dt)) and bodyCP>0 and 0<dt<=1 and effC<=1 and effP<=1,'INPUT')
    # Body C is a fixed initial reference for this interval, not an updated population.
    pc=W[1]/(W[0]*bodyCP)
    requested=bodyC*ingestion*dt;consumed=min(foodC,requested);p=consumed*foodPC
    c_bound=consumed*effC;p_bound=p*effP/pc
    gain=min(c_bound,p_bound);retP=min(p,gain*pc)
    result={'requestedC':requested,'ingestedC':consumed,'ingestedP':p,'unmetC':requested-consumed,'growthC':gain,'growthP':retP,'bodyPC':pc,'foodRemainingC':foodC-consumed,'foodRemainingP':(foodC-consumed)*foodPC,'unallocatedC':consumed-gain,'unallocatedP':p-retP,'limiter':'no intake' if consumed==0 else ('P' if p_bound<c_bound else 'C'),'respirationC':None,'oxygen':None,'nitrogen':None,'births':None}
    check(all(number(x) and x>=0 for x in result.values() if x is not None and not isinstance(x,str)),'NONNEGATIVE')
    check(abs(foodC-result['foodRemainingC']-gain-result['unallocatedC'])<=1e-12 and abs(foodC*foodPC-result['foodRemainingP']-retP-result['unallocatedP'])<=1e-12,'BALANCE')
    return result
def clutch_gate(age,alive,first_day):
    check(number(age) and age>=0 and type(alive) is bool and type(first_day) is int and 7<=first_day<=11,'CLUTCH_INPUT')
    return alive and age>=first_day # eligibility only; never counts or guarantees a clutch
def main():
    data,diets=load();tests=[]
    def test(n,ok):check(ok,n);tests.append(n)
    test('all source rows and conditions',sum(len(a) for v in data.values() for a in v.values())==44)
    test('zero food stops uptake',budget(15,1,0,.02,1,.2,.5,80)['growthC']==0)
    test('zero P blocks net growth',budget(15,1,2,0,1,.2,.5,80)['growthC']==0)
    test('zero reference body stops uptake',budget(24,0,2,.02,1,.2,.5,80)['ingestedC']==0)
    test('donor capped',budget(24,1,.5,.02,1,.2,.5,80)['ingestedC']==.5)
    test('first clutch eligibility independent',not clutch_gate(6,True,7) and clutch_gate(7,True,7) and not clutch_gate(12,False,7) and not clutch_gate(10,True,11))
    for n,args in [('unsupported temperature',(20,1,1,.02,1,.2,.5,80)),('negative stock',(15,1,-1,.02,1,.2,.5,80)),('invalid efficiency',(15,1,1,.02,1,1.1,.5,80)),('invalid dt',(15,1,1,.02,1,.2,.5,80,0))]:
        try:budget(*args)
        except ValueError:test(n,True)
        else:raise ValueError(n)
    cases=[];maxerr=[0.,0.];groups=[]
    for t,d in data.items():
        for diet,pc in diets.items():
            for supply in (0.,.5,2.):
                current=[]
                for ir,gg,cp in itertools.product(d['ingestion'],d['efficiency'],d['bodyCP']):
                    a=budget(t,1.,supply,pc,ir['value'],*gg['value'],cp['value'])
                    err=[abs(supply-a['foodRemainingC']-a['growthC']-a['unallocatedC']),abs(supply*pc-a['foodRemainingP']-a['growthP']-a['unallocatedP'])]
                    maxerr=[max(x,y) for x,y in zip(maxerr,err)]
                    row={'temperature':t,'diet':diet,'foodC':supply,'ingestionRow':ir['row'],'efficiencyRow':gg['row'],'bodyCPRow':cp['row'],**a}
                    current.append(row);cases.append(row)
                g=[r['growthC'] for r in current]
                groups.append({'temperature':t,'diet':diet,'foodC':supply,'n':len(g),'minGrowth':min(g),'medianGrowth':statistics.median(g),'maxGrowth':max(g),'PBinding':sum(r['limiter']=='P' for r in current),'CBinding':sum(r['limiter']=='C' for r in current),'noIntake':sum(r['limiter']=='no intake' for r in current)})
    test('1152 crossed conditional cases',len(cases)==1152)
    test('all C/P closure',max(maxerr)<=1e-12)
    test('no invented nitrogen or oxygen',all(r['oxygen'] is None and r['nitrogen'] is None and r['births'] is None for r in cases))
    report={'scope':'Daphnia magna AR observation-conditioned one-day fixed reference C/P budget; diets and stocks counterfactual; not growth rate calibration, assimilation, actual respiration or population prediction','source':'10.1111/ele.14093; Zenodo6944193','data':data,'dietsPC':diets,'groups':groups,'cases':cases,'tests':tests,'maxResidualKg':maxerr,'firstClutchGate':{'source':'Zenodo7339911 silence group, distinct experiment','rangeDays':[7,11],'medianDays':8,'birthsPredicted':False},'engineChanged':False}
    OUT.mkdir(exist_ok=True);(OUT/'report.json').write_text(json.dumps(report,ensure_ascii=False,allow_nan=False))
    with (OUT/'cases.csv').open('w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(cases[0]));w.writeheader();w.writerows(cases)
    print(json.dumps({k:v for k,v in report.items() if k not in ('cases','data')},ensure_ascii=False))
if __name__=='__main__':main()
