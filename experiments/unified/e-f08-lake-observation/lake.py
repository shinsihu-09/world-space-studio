"""Independent oxygen-column research screen, not a full food-web model."""
import csv, datetime as dt, hashlib, html, io, json, math, pathlib, statistics, urllib.request
PIN="59572d74623f2fb09b100faab06e7dbac06d47c4"
PINS={"inst/extdata/sparkling.doobs":"8e76b966e99d0dfb8e45564d6f34f43804929102","inst/extdata/sparkling.wtr":"77619d1cc4b5062e1481837d808b9a073d873ba1","inst/extdata/sparkling.par":"e8b31ab88e4cfd43e442619066009f9b1ee5cd92","inst/extdata/sparkling.wnd":"57659e14eacb1ac13e9c7eb5aa26a5d0a3542303","inst/extdata/sparkling.meta":"31d30640b58aa78aa472e487b7f22e42a00b4e65","DESCRIPTION":"921a75f0466b98286c20688548d425c5dde0f150"}
OUT=pathlib.Path("f08-lake-evidence")
DAY=1/144
def blob(b):return hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()
def acquire():
    raw=OUT/"raw";raw.mkdir(parents=True,exist_ok=True);records={}
    for p,h in PINS.items():
        url=f"https://raw.githubusercontent.com/GLEON/LakeMetabolizer/{PIN}/{p}"
        with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"WorldSpaceStudio research/1.0"}),timeout=30) as r:b=r.read(2_000_001)
        if len(b)>2_000_000 or blob(b)!=h:raise ValueError("raw provenance "+p)
        (raw/pathlib.Path(p).name).write_bytes(b)
        records[p]={"url":url,"gitBlob":h,"sha256":hashlib.sha256(b).hexdigest(),"bytes":len(b)}
    return records
def rows(path,col):
    d={}
    with path.open(encoding="utf-8") as f:
        for r in csv.DictReader(f,delimiter="\t"):
            t=dt.datetime.fromisoformat(r["datetime"])
            if t in d:raise ValueError("duplicate timestamp")
            try:v=float(r[col])
            except (TypeError,ValueError):v=None
            d[t]=v
    return d
def saturation(t):
    # Garcia & Gordon 1992 Garcia-Benson freshwater equation; altitude standard atmosphere,
    # vapor pressure USGS correction. Independent equation implementation; no R source copied.
    if not 4<=t<=35:raise ValueError("temperature range")
    s=math.log((298.15-t)/(273.15+t))
    ml=math.exp(sum(c*s**i for i,c in enumerate([2.00907,3.22014,4.05010,4.94457,-.256847,3.88767])))
    pressure=760*math.exp(-9.80665*.0289644*494/(8.31447*288.15))
    vapor=10**(8.10765-1750.286/(235+t))
    return ml*1.42905*(pressure-vapor)/(760-vapor)
def gas(t,w):
    if not 4<=t<=35 or not math.isfinite(w) or w<0:raise ValueError("gas input")
    u=w*(10/2)**.15
    schmidt=1568-86.04*t+2.142*t*t-.0216*t**3
    return .24*(2.07+.215*u**1.7)*(schmidt/600)**-.5
def advance(c,sat,k,z,source=0,delta=DAY):
    if not all(math.isfinite(v) for v in [c,sat,k,z,source,delta]) or c<0 or sat<0 or k<0 or z<=0 or delta<=0:raise ValueError("step")
    rate=k/z
    if rate==0:return c+source*delta,0.,source*delta*z,0.
    q=-math.expm1(-rate*delta)/rate
    eq=sat+source/rate
    nextc=c+(rate*(sat-c)+source)*q
    integral=eq*delta+(c-eq)*q
    exchange=k*(sat*delta-integral)
    bio=source*delta*z
    residual=(nextc-c)*z-exchange-bio
    return nextc,exchange,bio,residual
def load():
    raw=OUT/"raw"
    series=[rows(raw/"sparkling.doobs","doobs_0.5"),rows(raw/"sparkling.wtr","wtr_0.5"),rows(raw/"sparkling.par","par"),rows(raw/"sparkling.wnd","wnd_2.0")]
    keys=sorted(series[0])
    if any(set(x)!=set(keys) for x in series):raise ValueError("timestamp sets not identical")
    if any(b-a!=dt.timedelta(minutes=10) for a,b in zip(keys,keys[1:])):raise ValueError("discontinuous 600-second source")
    days={};negative=0;invalid=[];counts={}
    for t in keys:
        if not 2<=t.day<=10 or t.month!=7 or t.year!=2009:continue
        day=t.date().isoformat();counts[day]=counts.get(day,0)+1
        d,water,par,wind=(s[t] for s in series)
        if any(v is None or not math.isfinite(v) for v in [d,water,par,wind]) or d<0 or not 4<=water<=35 or wind<0:invalid.append(t.isoformat());continue
        negative+=int(par<0)
        days.setdefault(day,[]).append({"time":t.isoformat(),"do":d,"t":water,"parRaw":par,"light":max(0,par)/1000,"wind":wind,"sat":saturation(water),"k":gas(water,wind)})
    good={k:v for k,v in days.items() if counts[k]==len(v)==144 and v[0]["time"].endswith("00:00:00") and v[-1]["time"].endswith("23:50:00")}
    return good,{"sourceRows":len(keys),"rawDayCounts":counts,"validCompleteDays":list(good),"excludedDays":sorted(set(counts)-set(good)),"invalidTimestamps":invalid,"negativePARClamped":negative,"timezone":"source clock labels; no UTC interpretation"}
def fit(training,z):
    # Fit only training observed one-step transitions with nonnegative light coefficient
    # and respiration magnitude (both mg/L/day). Weighted least squares on concentration.
    xy=[]
    for day in training:
        for a,b in zip(day,day[1:]):
            rate=a["k"]/z
            q=-math.expm1(-rate*DAY)/rate
            pred=advance(a["do"],a["sat"],a["k"],z)[0]
            xy.append((q*a["light"],-q,b["do"]-pred))
    xx=sum(x*x for x,w,y in xy);ww=sum(w*w for x,w,y in xy);xw=sum(x*w for x,w,y in xy);xy0=sum(x*y for x,w,y in xy);wy=sum(w*y for x,w,y in xy)
    choices=[(0.,0.),(max(0,xy0/xx),0.),(0.,max(0,wy/ww))]
    det=xx*ww-xw*xw
    if det<=0:raise ValueError("singular fit")
    g=(xy0*ww-wy*xw)/det;r=(wy*xx-xy0*xw)/det
    if g>=0 and r>=0:choices.append((g,r))
    g,r=min(choices,key=lambda p:sum((x*p[0]+w*p[1]-y)**2 for x,w,y in xy))
    return {"lightCoefficient":g,"respiration":r,"trainingIntervals":len(xy)}
def score(obs,pred):
    if len(obs)!=len(pred) or not obs:raise ValueError("score")
    e=[p-o for p,o in zip(pred,obs)]
    return {"n":len(e),"rmse":math.sqrt(sum(v*v for v in e)/len(e)),"mae":sum(abs(v) for v in e)/len(e),"bias":sum(e)/len(e)}
def evaluate(days,z):
    train=[v for d,v in days.items() if d<="2009-07-05"]
    test={d:v for d,v in days.items() if d>="2009-07-06"}
    if len(train)!=4 or len(test)!=5:raise ValueError("predeclared split incomplete")
    p=fit(train,z);results=[];allobs=[];preds={k:[] for k in ["persistence","fixed8","dynamic","metabolism"]};maxres=0;negative=[]
    for date,day in test.items():
        c={k:day[0]["do"] for k in preds};out=[{"time":day[0]["time"],"observed":day[0]["do"],**c}]
        for a,b in zip(day,day[1:]):
            for k in ["fixed8","dynamic","metabolism"]:
                s=p["lightCoefficient"]*a["light"]-p["respiration"] if k=="metabolism" else 0
                if c[k]<0:raise ValueError("negative state, no clipping")
                v,gasflux,bio,res=advance(c[k],8 if k=="fixed8" else a["sat"],a["k"],z,s)
                maxres=max(maxres,abs(res))
                if v<0:negative.append({"model":k,"time":b["time"],"value":v})
                c[k]=v
            allobs.append(b["do"])
            for k in preds:preds[k].append(c[k])
            out.append({"time":b["time"],"observed":b["do"],**c})
        results.append({"date":date,"metrics":{k:score([x["observed"] for x in out[1:]],[x[k] for x in out[1:]]) for k in preds},"series":out})
    if maxres>1e-9:raise ValueError("oxygen budget")
    metrics={k:score(allobs,v) for k,v in preds.items()}
    return {"depthM":z,"fit":p,"metrics":metrics,"days":results,"maxBudgetResidualGm2":maxres,"negativePredictions":negative,"beatsPersistenceAndGas":metrics["metabolism"]["rmse"]<min(metrics[k]["rmse"] for k in ["persistence","fixed8","dynamic"])}
def selftest():
    assert 8<saturation(20)<9.2
    assert gas(20,5)>gas(20,0)>0
    assert abs(advance(9,9,1,5)[0]-9)<1e-12
    assert 8<advance(10,8,1,5)[0]<10
    assert 8>advance(7,8,1,5)[0]>7
    assert advance(5,8,0,5,2,1)[0]==7
    for c,s,k,z,b in [(10,8,2,5,1),(6,9,1,3,-1),(8,8,.5,1,.3)]:
        v,g,bio,r=advance(c,s,k,z,b);assert abs(r)<1e-12
    for args in [(1,2,-1,1),(1,2,1,0),(-1,2,1,1)]:
        try:advance(*args)
        except ValueError:pass
        else:raise AssertionError("bad input")
    print("8 analytical/boundary test groups PASS")
def main():
    selftest();sources=acquire();days,qc=load()
    observed=[x for d in days.values() for x in d]
    report={"scope":"Sparkling Lake oxygen-only research, no full F08 acceptance, same-site chronological holdout, assumed depth","sourcePin":PIN,"sources":sources,"qc":qc,"observed":{"doMin":min(x["do"] for x in observed),"doMax":max(x["do"] for x in observed),"tempMin":min(x["t"] for x in observed),"tempMax":max(x["t"] for x in observed),"satMin":min(x["sat"] for x in observed),"satMax":max(x["sat"] for x in observed),"maxSaturationRatio":max(x["do"]/x["sat"] for x in observed),"kMin":min(x["k"] for x in observed),"kMax":max(x["k"] for x in observed)},"depths":[evaluate(days,z) for z in [5,1,3]]}
    (OUT/"report.json").write_text(json.dumps(report,indent=2,allow_nan=False),encoding="utf-8")
    with (OUT/"observations.csv").open("w",newline="") as f:
        w=csv.DictWriter(f,fieldnames=list(observed[0]));w.writeheader();w.writerows(observed)
    summary=[{"depthM":r["depthM"],"fit":r["fit"],"metrics":r["metrics"],"maxBudgetResidualGm2":r["maxBudgetResidualGm2"],"negativePredictions":r["negativePredictions"],"beatsPersistenceAndGas":r["beatsPersistenceAndGas"]} for r in report["depths"]]
    print(json.dumps({"qc":qc,"observed":report["observed"],"summary":summary}))
    compact=json.dumps({"depths":report["depths"]},separators=(",",":"))
    page='''<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;max-width:1000px;margin:auto;padding:16px;background:#f5f8fa;color:#203b48}section{background:white;border:1px solid #cfdde3;padding:16px;border-radius:12px;margin-bottom:12px}select{font:inherit;max-width:100%}svg{width:100%;height:auto}table{border-collapse:collapse;width:100%;font-size:.85rem}td,th{border:1px solid #cfdde3;padding:5px;overflow-wrap:anywhere}h1{font-size:1.4rem}</style><section><h1>F08 호수 용존산소 관측 비교</h1><p>Sparkling Lake · 2009년 7월 · 초기 관측값 일별 재설정 · 전체 먹이망 검증 아님</p><label>가정 혼합층 깊이 <select id="depth"><option value="0">5m (사전 지정)</option><option value="1">1m</option><option value="2">3m</option></select></label><p><label>평가일 <select id="date"></select></label></p></section><section><svg viewBox="0 0 600 245" role="img" aria-label="관측 및 예측 산소"><path d="M55 15V215H590" fill="none" stroke="#8399a4"/><text id="top" x="2" y="20" font-size="11"></text><text id="bottom" x="2" y="215" font-size="11"></text><g id="lines"></g><text x="55" y="237" font-size="12">00:00</text><text x="545" y="237" font-size="12">23:50</text></svg><p>검정 관측 · 회색 지속성 · 주황 고정 8 · 파랑 동적 포화 · 초록 대사 모형</p><table><thead><tr><th>비교</th><th>RMSE mg/L</th><th>MAE mg/L</th></tr></thead><tbody id="scores"></tbody></table></section><script>const report=DATA;const depth=document.getElementById("depth"),date=document.getElementById("date");for(const [i,d] of report.depths[0].days.entries()){const o=document.createElement("option");o.value=i;o.textContent=d.date;date.append(o)}function draw(){const d=report.depths[+depth.value].days[+date.value],keys=["observed","persistence","fixed8","dynamic","metabolism"],colors=["#26323a","#9ca3af","#c27622","#2679af","#28864d"],v=d.series.flatMap(r=>keys.map(k=>r[k])),lo=Math.min(...v)-.02,hi=Math.max(...v)+.02;document.getElementById("top").textContent=hi.toFixed(2);document.getElementById("bottom").textContent=lo.toFixed(2);const ns="http://www.w3.org/2000/svg";document.getElementById("lines").replaceChildren(...keys.map((k,i)=>{let p=document.createElementNS(ns,"polyline");p.setAttribute("points",d.series.map((r,j)=>(55+535*j/(d.series.length-1))+","+(215-200*(r[k]-lo)/(hi-lo))).join(" "));p.setAttribute("stroke",colors[i]);p.setAttribute("stroke-width","2");p.setAttribute("fill","none");return p}));document.getElementById("scores").replaceChildren(...keys.slice(1).map(k=>{let r=document.createElement("tr");for(const s of [k,d.metrics[k].rmse.toFixed(4),d.metrics[k].mae.toFixed(4)]){let t=document.createElement("td");t.textContent=s;r.append(t)}return r}))}depth.onchange=date.onchange=draw;draw()</script></html>'''
    (OUT/"report.html").write_text(page.replace("DATA",compact),encoding="utf-8")
if __name__=="__main__":main()
