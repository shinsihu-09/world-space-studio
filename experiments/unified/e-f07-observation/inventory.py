"""F07 independent observation feasibility; no model fitting or formal acceptance."""
import csv, hashlib, html, io, json, pathlib, sys, urllib.request, urllib.parse, zipfile
import openpyxl
BASE="https://datadryad.org"
DOIS=["10.5061/dryad.d7wm37q67","10.5061/dryad.2t3sn"]
LIMIT=40*1024*1024
OUT=pathlib.Path("f07-observation-evidence")
def sha(b): return hashlib.sha256(b).hexdigest()
def get(url):
    req=urllib.request.Request(url,headers={"User-Agent":"WorldSpaceStudio research data inventory/1.0","Accept":"*/*"})
    with urllib.request.urlopen(req,timeout=35) as r:
        b=r.read(LIMIT+1)
        if len(b)>LIMIT: raise ValueError("size limit")
        return b
def api(path):
    u=urllib.parse.urljoin(BASE,path)
    if urllib.parse.urlparse(u).netloc!="datadryad.org": raise ValueError("unexpected API host")
    return get(u)
def jsonapi(path, target):
    b=api(path)
    target.write_bytes(b)
    return json.loads(b)
def inventory(name,b):
    if name.lower().endswith(".xlsx"):
        with zipfile.ZipFile(io.BytesIO(b)) as z:
            if sum(i.file_size for i in z.infolist())>200*1024*1024: raise ValueError("expanded size limit")
            if z.testzip(): raise ValueError("CRC")
        w=openpyxl.load_workbook(io.BytesIO(b),read_only=True,data_only=True)
        try:
            result=[]
            for s in w:
                if s.max_row and s.max_row>500000: raise ValueError("row limit")
                first=[]
                for i,row in enumerate(s.iter_rows(values_only=True)):
                    if i<8: first.append([str(v)[:160] if v is not None else None for v in row[:60]])
                result.append({"sheet":s.title,"rows":s.max_row,"columns":s.max_column,"firstRows":first})
            return result
        finally: w.close()
    if name.lower().endswith(".csv"):
        rows=csv.reader(io.StringIO(b.decode("utf-8-sig")))
        first=[]; n=0
        for row in rows:
            if n<8: first.append(row[:60])
            n+=1
        return [{"sheet":"csv","rows":n,"firstRows":first}]
    return []
def selftest():
    w=openpyxl.Workbook();w.active.append(["day","root_N"]);w.active.append([1,2])
    b=io.BytesIO();w.save(b)
    assert inventory("example.xlsx",b.getvalue())[0]["rows"]==2
    assert inventory("x.csv",b"day,N\n1,2\n")[0]["rows"]==2
    try: inventory("broken.xlsx",b"not zip")
    except zipfile.BadZipFile: pass
    else: raise AssertionError("bad file accepted")
    try: api("https://example.com/")
    except ValueError: pass
    else: raise AssertionError("bad host")
    print("four synthetic inventory checks PASS")
def collect(doi):
    folder=OUT/doi.split(".")[-1];folder.mkdir(parents=True,exist_ok=True)
    rec={"doi":doi,"status":"BLOCKED","files":[],"scientificAcceptance":False}
    try:
        m=jsonapi("/api/v2/datasets/"+urllib.parse.quote("doi:"+doi,safe=""),folder/"dataset.json")
        rec["title"]=m.get("title");rec["license"]=m.get("license")
        link=m.get("_links",{}).get("stash:version",{}).get("href")
        if not link: raise ValueError("missing pinned version")
        v=jsonapi(link,folder/"version.json")
        rec["version"]=v.get("versionNumber");rec["versionHref"]=link
        fpath=v.get("_links",{}).get("stash:files",{}).get("href")
        if not fpath: raise ValueError("no file listing")
        fl=jsonapi(fpath,folder/"files.json")
        files=fl.get("_embedded",{}).get("stash:files",[])
        rec["listedFiles"]=len(files)
        rec["listingTotal"]=fl.get("total")
        lic=str(rec["license"]).lower()
        if "cc0" not in lic and "publicdomain/zero" not in lic and "public domain" not in lic: raise ValueError("CC0 license not verified")
        for i,f in enumerate(files):
            name=str(f.get("path",""))
            if not name.lower().endswith((".xlsx",".csv",".txt",".md",".pdf")): continue
            href=f.get("_links",{}).get("stash:download",{}).get("href")
            if not href: continue
            entry={"name":name,"href":href}
            try:
                b=api(href);entry["bytes"]=len(b);entry["sha256"]=sha(b)
                p=folder/(str(i)+"-"+pathlib.PurePosixPath(name).name)
                p.write_bytes(b);entry["savedAs"]=str(p)
                entry["inventory"]=inventory(name,b)
            except Exception as e: entry["error"]=str(e)
            rec["files"].append(entry)
        if any(f.get("inventory") for f in rec["files"]):rec["status"]="RAW_TABLE_INVENTORIED"
        else:rec["reason"]="no readable observational table"
    except Exception as e: rec["reason"]=str(e)
    return rec
def main():
    selftest()
    if "--selftest" in sys.argv:return
    OUT.mkdir(exist_ok=True)
    report={"scope":"source inventory only; no fit, no score, no acceptance", "candidates":[collect(x) for x in DOIS]}
    (OUT/"report.json").write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding="utf-8")
    rows="".join("<tr><td>"+html.escape(x["doi"])+"</td><td>"+html.escape(x["status"])+"</td><td>"+str(len(x["files"]))+"</td><td>"+html.escape(x.get("reason","variable mapping pending"))+"</td></tr>" for x in report["candidates"])
    (OUT/"report.html").write_text('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;max-width:980px;margin:auto;padding:1rem}table{width:100%;border-collapse:collapse;overflow-wrap:anywhere}td,th{padding:.5rem;border:1px solid #aaa;text-align:left}small{color:#555}</style><h1>F07 observation inventory</h1><p>Research only; formal acceptance BLOCKED. No model score.</p><table><thead><tr><th>DOI</th><th>Status</th><th>Files attempted</th><th>Reason</th></tr></thead><tbody>'+rows+'</tbody></table></html>',encoding="utf-8")
    print(json.dumps([{"doi":x["doi"],"status":x["status"],"reason":x.get("reason"),"files":len(x["files"])} for x in report["candidates"]]))
if __name__=="__main__":main()
