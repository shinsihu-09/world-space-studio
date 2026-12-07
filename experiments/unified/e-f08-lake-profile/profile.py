"""F08 depth and biomass availability audit; no parameter fit or score."""
import sys, pathlib, csv, json, math, statistics, hashlib, urllib.request, urllib.parse, xml.etree.ElementTree as ET, re, datetime as dt, concurrent.futures
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parent.parent/"e-f08-lake-observation"))
import lake
OUT=pathlib.Path("f08-profile-evidence")
API="https://pasta.lternet.edu"
def get(url,limit=30_000_000):
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"WorldSpaceStudio research/1.0"}),timeout=25) as r:
        b=r.read(limit+1)
    if len(b)>limit:raise ValueError("byte limit")
    return b
def depth(z,t,threshold):
    if len(z)!=len(t) or not all(math.isfinite(x) for x in t) or any(b<=a for a,b in zip(z,z[1:])) or threshold<=0:raise ValueError("profile")
    for i in range(1,len(z)):
        if t[0]-t[i]>=threshold:
            return z[i-1]+(z[i]-z[i-1])*(threshold-(t[0]-t[i-1]))/(t[i-1]-t[i])
    return None
def density(t):
    return 1000*(1-((t+288.9414)/(508929.2*(t+68.12963)))*(t-3.9863)**2)
def profile():
    lake.OUT=OUT/"lake";sources=lake.acquire();days,qc=lake.load();obs={x["time"]:x for v in days.values() for x in v}
    records=[]
    with (lake.OUT/"raw/sparkling.wtr").open() as f:
        reader=csv.DictReader(f,delimiter="\t");cols=reader.fieldnames[1:];z=[float(x.split("_")[1]) for x in cols]
        for r in reader:
            time=dt.datetime.fromisoformat(r["datetime"]).isoformat()
            if time not in obs:continue
            t=[float(r[c]) for c in cols];o=obs[time]
            ds=[depth(z,t,v) for v in [.5,1,2]]
            if any(x is None or x<=0 for x in ds):raise ValueError("depth undefined")
            grad=[(density(b)-density(a))/(q-p) for a,b,p,q in zip(t,t[1:],z,z[1:])]
            j=max(range(len(grad)),key=lambda i:grad[i]);h=ds[1]
            # Areal flux only if sensor DO is representative; not observed gas flux.
            flux=o["k"]*(o["sat"]-o["do"])
            records.append({"time":time,"surfaceC":t[0],"bottomC":t[-1],"depth05":ds[0],"depth1":h,"depth2":ds[2],"maxDensityGradientDepth":(z[j]+z[j+1])/2,"kPerDayAtDepth":o["k"]/h,"kPerDayAt5m":o["k"]/5,"gasFluxProxyGm2Day":flux,"lightFractionAtDepth":math.exp(-.35*h),"observedDO":o["do"]})
    if len(records)!=1296:raise ValueError("pair count")
    with (OUT/"profiles.csv").open("w",newline="") as f:
        w=csv.DictWriter(f,fieldnames=list(records[0]));w.writeheader();w.writerows(records)
    def stats(v):return {"min":min(v),"median":statistics.median(v),"max":max(v)}
    keys=list(records[0])[1:];summary={k:stats([x[k] for x in records]) for k in keys}
    daily=[{"date":d,**{k:stats([x[k] for x in records if x["time"].startswith(d)]) for k in keys}} for d in days]
    return {"sources":sources,"qc":qc,"summary":summary,"daily":daily,"profileCount":len(records),"temperatureMeasurements":len(records)*len(z),"depthsM":z,"records":records}
def inventory(identifier):
    r={"id":identifier,"status":"BLOCKED","entities":[]}
    folder=OUT/"edi"/str(identifier);folder.mkdir(parents=True,exist_ok=True)
    try:
        revs=get(f"{API}/package/eml/knb-lter-ntl/{identifier}?filter=newest",10000).decode().strip()
        if not re.fullmatch(r"\d+",revs):raise ValueError("revision response")
        r["revision"]=revs;url=f"{API}/package/metadata/eml/knb-lter-ntl/{identifier}/{revs}"
        b=get(url,3_000_000);(folder/"metadata.xml").write_bytes(b);r["metadataSHA256"]=hashlib.sha256(b).hexdigest();r["metadataURL"]=url
        root=ET.fromstring(b)
        for e in root.iter():e.tag=e.tag.split("}")[-1]
        r["title"]=root.findtext(".//dataset/title");r["rights"]=" ".join(root.find(".//dataset/intellectualRights").itertext()) if root.find(".//dataset/intellectualRights") is not None else ""
        for i,t in enumerate(root.findall(".//dataset/dataTable")):
            cols=[{"name":x.findtext("attributeName"),"definition":x.findtext("attributeDefinition"),"unit":x.findtext(".//standardUnit") or x.findtext(".//customUnit"),"format":x.findtext(".//formatString")} for x in t.findall("./attributeList/attribute")]
            en={"name":t.findtext("entityName"),"columns":cols,"status":"METADATA_ONLY"};r["entities"].append(en)
            urls=[x.text for x in t.findall("./physical/distribution/online/url") if x.text and x.text.startswith(API+"/package/data/eml/")]
            if len(urls)!=1:continue
            # Only explicit CSV tables with a lake and date field; no assumption about biomass units.
            names=[x["name"] for x in cols];lk=next((x for x in names if x and x.lower() in ("lakeid","lake_id","lake","lakecode","lake_code")),None);date=next((x for x in names if x and x.lower() in ("sampledate","sample_date","date","samplingdate")),None)
            if not lk or not date:continue
            en["url"]=urls[0]
            try:
                data=get(urls[0]);en["sha256"]=hashlib.sha256(data).hexdigest()
                expected=t.findtext("./physical/authentication")
                method=t.find("./physical/authentication")
                if expected and method is not None:
                    alg=method.attrib.get("method","").lower().replace("-","")
                    if alg in ("md5","sha1","sha256"):
                        if hashlib.new(alg,data).hexdigest().lower()!=expected.strip().lower():raise ValueError("published checksum mismatch")
                        en["publishedChecksumVerified"]=True
                (folder/f"entity-{i}.csv").write_bytes(data)
                reader=csv.DictReader(data.decode("utf-8-sig").splitlines())
                if not reader.fieldnames or lk not in reader.fieldnames or date not in reader.fieldnames:raise ValueError("header mismatch")
                chosen=[];allDates=set()
                for row in reader:
                    if str(row.get(lk,"")).strip().lower() not in ("sp","sparkling","sparkling lake"):continue
                    value=str(row.get(date,"")).strip()
                    dd=None
                    for fmt in ("%Y-%m-%d","%m/%d/%Y","%Y/%m/%d","%Y-%m-%d %H:%M:%S"):
                        try:dd=dt.datetime.strptime(value,fmt).date();break
                        except ValueError:pass
                    if dd and dd.year==2009:
                        allDates.add(str(dd))
                        if dt.date(2009,6,25)<=dd<=dt.date(2009,7,17):chosen.append(row)
                with (folder/f"selected-{i}.csv").open("w",newline="") as f:
                    w=csv.DictWriter(f,fieldnames=reader.fieldnames);w.writeheader();w.writerows(chosen)
                en.update(status="RAW_READ",lakeColumn=lk,dateColumn=date,selectedRows=len(chosen),dates2009=sorted(allDates),selectedDates=sorted({str(x[date]) for x in chosen}))
            except Exception as e:en["error"]=str(e)
        r["status"]="METADATA_READ"
    except Exception as e:r["error"]=str(e)
    return r
def selftest():
    assert depth([0,1,2],[20,20,18],1)==1.5
    assert depth([0,1],[20,20],1) is None
    assert depth([0,1],[20,19],1)==1
    assert density(4)>density(20)
    try:depth([0,0],[20,19],1)
    except ValueError:pass
    else:raise AssertionError("invalid profile")
    print("5 profile tests PASS")
def main():
    OUT.mkdir(exist_ok=True);selftest();p=profile()
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:edi=list(ex.map(inventory,[35,238,37,259]))
    report={"scope":"derived thermal-layer proxies and public biological data inventory; no fit, no forecast, no trophic calibration","profile":p,"edi":edi}
    (OUT/"report.json").write_text(json.dumps(report,indent=2,allow_nan=False))
    print(json.dumps({"count":p["profileCount"],"measurements":p["temperatureMeasurements"],"summary":p["summary"],"edi":[{"id":x["id"],"status":x["status"],"revision":x.get("revision"),"error":x.get("error"),"entities":[{k:e.get(k) for k in ["name","status","selectedRows","selectedDates","error"]} for e in x["entities"]]} for x in edi]}))
    data=json.dumps({"daily":p["daily"],"edi":[{"id":x["id"],"status":x["status"],"title":x.get("title",""),"entities":[{"name":e["name"],"status":e["status"],"rows":e.get("selectedRows")} for e in x["entities"]]} for x in edi]})
    page='''<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;max-width:900px;margin:auto;padding:16px;color:#243a46;background:#f5f8fa}section{background:white;border:1px solid #d0dce4;border-radius:12px;margin:0 0 12px;padding:16px}h1{font-size:1.35rem}select{font:inherit;max-width:100%}svg{width:100%;height:auto}table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:.85rem}td,th{border:1px solid #ccd9df;padding:6px;overflow-wrap:anywhere}</style><section><h1>F08 수온 수직 구조와 관측자료</h1><p>실측 수온에서 유도한 열적 경계 깊이. 직접 측정 혼합층과 동일하지 않습니다.</p><select id="day" aria-label="날짜"></select></section><section><svg viewBox="0 0 500 230" aria-label="열적 깊이 비교"><g id="bars"></g></svg><p id="flux"></p></section><section><h2>생물자료 확보 상태</h2><table><thead><tr><th>EDI ID</th><th>자료 접근</th><th>기간 일치 행</th></tr></thead><tbody id="inventory"></tbody></table></section><script>const R=DATA,S=document.getElementById("day");for(const [i,d] of R.daily.entries()){const o=document.createElement("option");o.value=i;o.textContent=d.date;S.append(o)}function draw(){const d=R.daily[+S.value],ns="http://www.w3.org/2000/svg",g=document.getElementById("bars");g.replaceChildren();for(const [i,[name,key]] of [["0.5℃","depth05"],["1℃","depth1"],["2℃","depth2"]].entries()){const x=130+i*120,y=20,h=d[key].median/18*160;for(const [tag,attrs,txt] of [["rect",{x,y,width:46,height:h,fill:"#2879a5"},null],["text",{x,y:205,"font-size":13},name],["text",{x,y:y+h+17,"font-size":12},d[key].median.toFixed(2)+"m"]]){const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(txt)e.textContent=txt;g.append(e)}}document.getElementById("flux").textContent="수면 교환량 대리값 중앙값: "+d.gasFluxProxyGm2Day.median.toFixed(3)+" g O₂/m²/day"}S.onchange=draw;draw();for(const x of R.edi){const tr=document.createElement("tr");for(const v of [x.id,x.status,x.entities.some(e=>e.rows!==null&&e.rows!==undefined)?x.entities.reduce((a,e)=>a+(e.rows??0),0):"—"]){const td=document.createElement("td");td.textContent=v;tr.append(td)}document.getElementById("inventory").append(tr)}</script></html>'''
    (OUT/"report.html").write_text(page.replace("DATA",data))
if __name__=="__main__":main()
