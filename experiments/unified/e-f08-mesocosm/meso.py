"""Independent tank observations: paired biomass and net oxygen changes, not a food web solver."""
import csv, hashlib, io, json, math, pathlib, statistics, urllib.request
import numpy as np
OUT=pathlib.Path("f08-meso-evidence")
PIN="16b047594fc783e136559a0204549245a32401a3"
PINS={"data/GarzkeAllwks.csv":"494957033c2a2c87b154012c3414d1092d719406","LICENSE":"accc8ed4b7a009cc02b0a968cf49adfa0031eaad","README.md":"39790e49168d4cd9620eb9dabcfb5276b62e7502"}
def acquire():
    raw=OUT/"raw";raw.mkdir(parents=True,exist_ok=True);prov={}
    for p,h in PINS.items():
        url=f"https://raw.githubusercontent.com/mioconnor78/Temp_Trophic_Cascade_Garzke/{PIN}/{p}"
        with urllib.request.urlopen(url,timeout=30) as r:b=r.read(2_000_001)
        if len(b)>2_000_000 or hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()!=h:raise ValueError("provenance "+p)
        (raw/pathlib.Path(p).name).write_bytes(b)
        prov[p]={"url":url,"gitBlob":h,"sha256":hashlib.sha256(b).hexdigest(),"bytes":len(b)}
    return prov
def num(x):
    if x is None or x.strip() in ("","NA","NaN"):return None
    a=float(x)
    if not math.isfinite(a):raise ValueError("nonfinite")
    return a
def change(a,b,h):
    if min(a,b)<0 or h<=0:raise ValueError("DO input")
    return (b-a)/h,(b-a)*370/1e6
def stock(ug):
    if ug<0:raise ValueError("negative biomass")
    return ug*1e-6
def load():
    r=[];keys=set()
    with (OUT/"raw/GarzkeAllwks.csv").open() as f:
        for x in csv.DictReader(f):
            tank=x["Tank"];week=int(x["week"]);key=(tank,week)
            if key in keys:raise ValueError("duplicate tank/week")
            keys.add(key)
            level=x["trophic.level"]
            if level not in ["P","PZ","PZN"]:raise ValueError("treatment")
            vals={k:num(x[k]) for k in ["dawn1","dusk","dawn2","hours1","hours2","chla","Pcarbon","zoo.ug.carbon.liter","Notonectids.alive","temp.wk"]}
            a,b,c=map(vals.get,["dawn1","dusk","dawn2"]);h1,h2=map(vals.get,["hours1","hours2"])
            d,dm=change(a,b,h1);n,nm=change(b,c,h2)
            z=vals["zoo.ug.carbon.liter"]
            if vals["chla"]<0 or vals["Pcarbon"]<0:raise ValueError("negative producer")
            r.append({"tank":tank,"week":week,"date":x["date_complete"],"treatment":level,"powerW":num(x["power"]),"tempC":vals["temp.wk"],"chla":vals["chla"],"producerCarbonNative":vals["Pcarbon"],"zooUgCL":z,"zooKgCM3":None if z is None else stock(z),"predatorsAlive":vals["Notonectids.alive"],"dawnDO":a,"duskDO":b,"nextDawnDO":c,"dayHours":h1,"nightHours":h2,"dayChangeMgLh":d,"nightDeclineMgLh":-n,"dayStockChangeKgO2":dm,"nightStockChangeKgO2":nm})
    if len(r)!=240 or len({x["tank"] for x in r})!=30:raise ValueError("experiment size")
    for t in {x["tank"] for x in r}:
        q=[x for x in r if x["tank"]==t]
        if len({x["treatment"] for x in q})!=1 or {x["week"] for x in q}!=set(range(2,10)):raise ValueError("tank history")
    return r
def stats(values):
    v=[x for x in values if x is not None]
    return {"n":len(v),"missing":len(values)-len(v),"min":min(v) if v else None,"median":statistics.median(v) if v else None,"max":max(v) if v else None}
def fit(train,test,fields):
    def matrix(rows):
        return np.array([[x["tempC"] if k=="tempC" else math.log1p(x[k]) for k in fields] for x in rows],dtype=float)
    A=matrix(train);B=matrix(test);mu=A.mean(0);sd=A.std(0);sd[sd==0]=1
    A=np.column_stack([np.ones(len(A)),(A-mu)/sd]);B=np.column_stack([np.ones(len(B)),(B-mu)/sd])
    y=np.array([x["nightDeclineMgLh"] for x in train]);reg=np.diag([0]+[1e-6]*len(fields))
    coef=np.linalg.solve(A.T@A+reg,A.T@y)
    return B@coef,{"fields":fields,"means":mu.tolist(),"scales":sd.tolist(),"coefficients":coef.tolist()}
def score(y,p):
    e=np.asarray(p)-np.asarray(y);return {"n":len(e),"rmse":float(np.sqrt(np.mean(e*e))),"mae":float(np.mean(np.abs(e))),"bias":float(np.mean(e))}
def analyze(r):
    cols=["tempC","chla","producerCarbonNative","zooUgCL","zooKgCM3","predatorsAlive","dawnDO","duskDO","nextDawnDO","dayChangeMgLh","nightDeclineMgLh"]
    groups={g:{k:stats([x[k] for x in r if x["treatment"]==g]) for k in cols} for g in ["P","PZ","PZN"]}
    complete=[x for x in r if x["zooUgCL"] is not None]
    train=[x for x in complete if x["week"]<=6];test=[x for x in complete if x["week"]>=7]
    y=[x["nightDeclineMgLh"] for x in test];p0=[statistics.mean([x["nightDeclineMgLh"] for x in train])]*len(test)
    p1,f1=fit(train,test,["tempC"]);p2,f2=fit(train,test,["tempC","chla","zooUgCL"])
    # Explicit units: baseline synthetic 5kg C /100m3 = .05 kg C/m3.
    z=[x["zooKgCM3"] for x in r if x["treatment"]!="P" and x["zooKgCM3"] is not None and x["zooKgCM3"]>0]
    return {"rows":len(r),"tanks":30,"groups":groups,"complete":len(complete),"train":len(train),"test":len(test),"trainWeeks":sorted({x["week"] for x in train}),"testWeeks":sorted({x["week"] for x in test}),"fits":[f1,f2],"scores":{"mean":score(y,p0),"temperature":score(y,p1),"temperatureBiomass":score(y,p2)},"predictions":[{"tank":x["tank"],"week":x["week"],"treatment":x["treatment"],"observed":v,"mean":float(a),"temperature":float(b),"temperatureBiomass":float(c)} for x,v,a,b,c in zip(test,y,p0,p1,p2)],"scale":{"syntheticHerbKgCM3":.05,"observedPositiveZooKgCM3":stats(z),"syntheticOverObservedMedian":.05/statistics.median(z),"syntheticOverObservedMax":.05/max(z)},"records":r}
def selftest():
    assert abs(stock(1000)-.001)<1e-15
    assert change(8,9,10)==(.1,.00037)
    assert change(9,8,10)==(-.1,-.00037)
    assert num("NA") is None and num("0")==0
    assert stats([None,0,2])["median"]==1
    for f in [lambda:stock(-1),lambda:change(8,9,0),lambda:change(-1,9,1),lambda:num("inf")]:
        try:f()
        except ValueError:pass
        else:raise AssertionError("invalid")
    print("6 test groups PASS")
def main():
    selftest();sources=acquire();r=load();a=analyze(r)
    a["sources"]=sources;a["scope"]="conditional observed-covariate regression, not actual ER/gas flux, no native simulation or independent validation"
    (OUT/"report.json").write_text(json.dumps(a,indent=2,allow_nan=False))
    with (OUT/"paired.csv").open("w",newline="") as f:
        w=csv.DictWriter(f,fieldnames=list(r[0]));w.writeheader();w.writerows(r)
    print(json.dumps({k:v for k,v in a.items() if k not in ["records","predictions","sources"]}))
    compact=json.dumps({k:a[k] for k in ["groups","scores","scale","predictions"]},separators=(",",":"))
    page='''<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;max-width:960px;margin:auto;padding:16px;color:#203b43;background:#f4f7f7}section{padding:16px;border:1px solid #d2e1e0;background:white;border-radius:10px;margin-bottom:12px}h1{font-size:1.35rem}table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:.85rem}td,th{padding:6px;border:1px solid #cbd9d8;overflow-wrap:anywhere}select{font:inherit;max-width:100%}svg{width:100%;height:auto}</style><section><h1>F08 수조 생물량·산소 관측</h1><p>370L 수조 · 30개 · 실제 관측자료 · 포식자 인위 보충</p><label>먹이망 <select id="group"><option>P</option><option>PZ</option><option>PZN</option></select></label></section><section><table><thead><tr><th>관측 항목</th><th>중앙값</th><th>유효 행</th></tr></thead><tbody id="stats"></tbody></table></section><section><h2>후반 주차의 야간 순 산소 감소량</h2><svg viewBox="0 0 500 245" role="img" aria-label="관측 대 예측"><path d="M45 10V210H490" fill="none" stroke="#879c9c"/><g id="dots"></g><text x="45" y="234" font-size="12">관측</text><text x="2" y="14" font-size="11">예측</text></svg><p>파랑: 수온 · 초록: 수온과 생물량 지표. 호흡 실측값이 아니며 관측 공변량을 사용한 회귀입니다.</p><table><thead><tr><th>모형</th><th>RMSE mg/L/h</th></tr></thead><tbody id="scores"></tbody></table></section><script>const R=DATA,S=document.getElementById("group"),row=(vals)=>{const r=document.createElement("tr");for(const v of vals){const d=document.createElement("td");d.textContent=v;r.append(d)}return r};function draw(){const g=R.groups[S.value],keys=[["수온 ℃","tempC"],["동물플랑크톤 µg C/L","zooUgCL"],["새벽 산소 mg/L","dawnDO"],["야간 순감소 mg/L/h","nightDeclineMgLh"],["포식자 수","predatorsAlive"]];document.getElementById("stats").replaceChildren(...keys.map(([n,k])=>row([n,g[k].median===null?"—":g[k].median.toPrecision(5),g[k].n])));const p=R.predictions.filter(x=>x.treatment===S.value),v=p.flatMap(x=>[x.observed,x.temperature,x.temperatureBiomass]),lo=Math.min(...v)-.001,hi=Math.max(...v)+.001,ns="http://www.w3.org/2000/svg";document.getElementById("dots").replaceChildren(...p.flatMap(x=>["temperature","temperatureBiomass"].map((k,i)=>{const e=document.createElementNS(ns,"circle");e.setAttribute("cx",45+445*(x.observed-lo)/(hi-lo));e.setAttribute("cy",210-200*(x[k]-lo)/(hi-lo));e.setAttribute("r",3);e.setAttribute("fill",i?"#21854d":"#2379ad");return e})));}S.onchange=draw;draw();document.getElementById("scores").replaceChildren(...Object.entries(R.scores).map(([k,v])=>row([k,v.rmse.toFixed(5)])))</script></html>'''
    (OUT/"report.html").write_text(page.replace("DATA",compact),encoding="utf-8")
if __name__=="__main__":main()
