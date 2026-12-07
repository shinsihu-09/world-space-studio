"""Bounded public research data acquisition, no inferred units or coefficient changes."""
import csv, hashlib, io, json, pathlib, re, urllib.request, urllib.error, urllib.parse, zipfile
from datetime import datetime, timezone
OUT=pathlib.Path("f08-intake-evidence")
MAX=40_000_000
UNPACK=160_000_000
USER_AGENT="WorldSpaceStudio research/1.0"
def require(ok,m):
    if not ok: raise ValueError(m)
def sha(b): return hashlib.sha256(b).hexdigest()
def fetch(url,limit=MAX):
    require(url.startswith("https://"),"HTTPS required")
    req=urllib.request.Request(url,headers={"User-Agent":USER_AGENT})
    with urllib.request.urlopen(req,timeout=35) as r:
        size=r.headers.get("Content-Length")
        require(size is None or int(size)<=limit,"declared size exceeds bound")
        b=r.read(limit+1)
        require(len(b)<=limit,"actual size exceeds bound")
        return b,{"url":url,"finalUrl":r.geturl(),"bytes":len(b),"sha256":sha(b),"contentType":r.headers.get("Content-Type"),"retrievedUTC":datetime.now(timezone.utc).isoformat()}
def name_ok(name):
    p=pathlib.PurePosixPath(name)
    return bool(name) and not p.is_absolute() and ".." not in p.parts and "\\" not in name and not re.match(r"^[A-Za-z]:",name)
def checksum(b,s):
    algorithm,expected=s.split(":",1)
    require(algorithm in ("md5","sha256","sha1","sha512"),"unsupported checksum")
    require(hashlib.new(algorithm,b).hexdigest().lower()==expected.lower(),"provider checksum mismatch")
def table(b,name):
    if len(b)>20_000_000:return {"status":"too large for schema scan"}
    try:t=b.decode("utf-8-sig")
    except UnicodeDecodeError:return {"status":"encoding not inferred"}
    if "\x00" in t:return {"status":"binary"}
    lines=t.splitlines()
    if not lines:return {"status":"empty"}
    ext=pathlib.PurePosixPath(name).suffix.lower()
    if ext==".csv":
        try: dialect=csv.Sniffer().sniff(t[:8192],delimiters=",;\t")
        except csv.Error:return {"status":"delimiter unknown"}
        reader=csv.reader(io.StringIO(t),dialect)
    elif ext in (".tsv",".txt"):
        if "\t" not in lines[0]:return {"status":"text; no explicit tabular header"}
        reader=csv.reader(io.StringIO(t),delimiter="\t")
    else:return {"status":"not a supported table"}
    h=next(reader,[])
    if not h or len(h)>300:return {"status":"header unsuitable"}
    count=0;ragged=0;missing=[0]*len(h)
    for row in reader:
        if not row or all(not x.strip() for x in row):continue
        count+=1
        if len(row)!=len(h):ragged+=1;continue
        for i,v in enumerate(row):
            if v.strip().lower() in ("","na","nan","null"):missing[i]+=1
    return {"status":"schema only","header":h,"rows":count,"raggedRows":ragged,"missingCounts":missing,"units":"unverified"}
def inventory(b,name):
    if not zipfile.is_zipfile(io.BytesIO(b)):
        return [{"path":name,"bytes":len(b),"sha256":sha(b),"table":table(b,name)}]
    result=[]
    with zipfile.ZipFile(io.BytesIO(b)) as z:
        files=[x for x in z.infolist() if not x.is_dir()]
        require(len(files)<=3000 and sum(x.file_size for x in files)<=UNPACK,"archive bound")
        require(len({x.filename for x in files})==len(files),"duplicate ZIP names")
        for x in files:
            require(name_ok(x.filename) and not x.flag_bits&1,"unsafe archive entry")
        require(z.testzip() is None,"archive CRC")
        for x in files:
            data=z.read(x)
            item={"path":x.filename,"bytes":len(data),"sha256":sha(data)}
            if pathlib.PurePosixPath(x.filename).suffix.lower() in (".csv",".tsv",".txt"):item["table"]=table(data,x.filename)
            result.append(item)
    return result
def write_json(p,x):p.write_text(json.dumps(x,ensure_ascii=False,indent=2,allow_nan=False),encoding="utf-8")
def zenodo():
    p=OUT/"zenodo";p.mkdir(exist_ok=True)
    b,trace=fetch("https://zenodo.org/api/records/12731714",2_000_000);(p/"metadata.json").write_bytes(b)
    m=json.loads(b);require(str(m["id"])=="12731714","record identity")
    meta=m["metadata"];lic=meta.get("license",{});license_id=lic.get("id") if isinstance(lic,dict) else lic
    require(isinstance(license_id,str) and license_id.lower().startswith(("cc-","cc0","mit","apache","bsd")),"license unverified")
    require(meta.get("access_right")=="open","open access not confirmed")
    files=m["files"];require(0<len(files)<=30,"file count");require(sum(int(x["size"]) for x in files)<=MAX,"dataset size bound")
    result={"source":"Zenodo 12731714","title":meta.get("title"),"doi":m.get("doi") or meta.get("doi"),"license":license_id,"metadata":trace,"files":[],"status":"metadata only"}
    write_json(p/"progress.json",result)
    for x in files:
        name=x["key"];require(name_ok(name) and "/" not in name,"filename")
        url="https://zenodo.org/records/12731714/files/"+urllib.parse.quote(name,safe="")+"?download=1"
        raw,t=fetch(url,int(x["size"]));require(len(raw)==int(x["size"]),"size mismatch");checksum(raw,x["checksum"])
        (p/name).write_bytes(raw)
        result["files"].append({"name":name,"providerChecksum":x["checksum"],"transfer":t,"inventory":inventory(raw,name)})
        write_json(p/"progress.json",result)
    result["status"]="raw acquired and provider checksum verified";return result
def dryad():
    p=OUT/"dryad";p.mkdir(exist_ok=True)
    url="https://datadryad.org/api/v2/datasets/"+urllib.parse.quote("doi:10.5061/dryad.ngf1vhj7s",safe="")
    b,t=fetch(url,2_000_000);(p/"metadata.json").write_bytes(b)
    m=json.loads(b);require("10.5061/dryad.ngf1vhj7s" in str(m.get("identifier","")),"dataset identity")
    lic=m.get("license") or m.get("licenseURI") or m.get("licenseId") or m.get("rights")
    require(lic and ("creativecommons.org" in str(lic).lower() or "cc0" in str(lic).lower() or "cc-by" in str(lic).lower()),"license unverified")
    result={"source":"Dryad 10.5061/dryad.ngf1vhj7s","title":m.get("title"),"doi":m.get("identifier"),"license":lic,"metadata":t,"files":[],"status":"metadata only"}
    write_json(p/"progress.json",result)
    v,vt=fetch(url+"/versions",2_000_000);(p/"versions.json").write_bytes(v)
    versions=json.loads(v);vs=versions.get("_embedded",{}).get("stash:versions",[])
    require(vs,"version listing absent")
    latest=vs[0];version=latest.get("versionNumber");href=latest.get("_links",{}).get("self",{}).get("href","")
    require(re.fullmatch(r"/api/v2/versions/\d+",href),"version link unverified")
    filebase="https://datadryad.org"+href
    fb,ft=fetch(filebase+"/files",2_000_000);(p/"files.json").write_bytes(fb)
    listing=json.loads(fb);items=listing.get("_embedded",{}).get("stash:files",[])
    require(items,"file list absent");result["version"]=version;result["fileMetadata"]=ft;result["availableFiles"]=[{"path":x.get("path"),"size":x.get("size"),"digest":x.get("digest"),"digestType":x.get("digestType")} for x in items]
    write_json(p/"progress.json",result)
    # Select only small processed tables/readmes, never blindly download all raw plate-reader files.
    selected=[]
    for x in items:
        name=str(x.get("path",""));size=x.get("size");lower=name.lower()
        if name_ok(name) and isinstance(size,int) and 0<size<=8_000_000 and (("monod" in lower and lower.endswith((".csv",".tsv",".txt"))) or ("readme" in lower and lower.endswith((".md",".txt")))):
            selected.append(x)
    require(selected,"no eligible documented Monod table or readme")
    require(len(selected)<=30 and sum(x["size"] for x in selected)<=MAX,"selected files bound")
    for i,x in enumerate(selected):
        name=x["path"];link=x.get("_links",{}).get("stash:download",{}).get("href","")
        require(re.fullmatch(r"/api/v2/files/\d+/download",link),"download link unverified")
        digest=x.get("digest");alg=x.get("digestType");require(isinstance(digest,str) and isinstance(alg,str),"provider digest absent")
        raw,trace=fetch("https://datadryad.org"+link,x["size"]);require(len(raw)==x["size"],"size mismatch");checksum(raw,alg.lower().replace("-","")+":"+digest)
        (p/(str(i)+"-"+pathlib.PurePosixPath(name).name)).write_bytes(raw)
        result["files"].append({"name":name,"transfer":trace,"providerChecksum":alg+":"+digest,"inventory":inventory(raw,name)})
        write_json(p/"progress.json",result)
    result["status"]="selected raw files acquired and provider checksum verified";return result
def tests():
    b=b"species,rate\nA,1\nB,NA\nC,2,3\n"
    x=table(b,"test.csv");require(x["rows"]==3 and x["raggedRows"]==1 and x["missingCounts"]==[0,1],"CSV inventory")
    checksum(b,"sha256:"+sha(b));require(name_ok("folder/a.csv") and not name_ok("../a") and not name_ok("/tmp/a") and not name_ok("C:/a"),"path rejection")
    def reject(f):
        try:f()
        except ValueError:return
        raise AssertionError("invalid accepted")
    reject(lambda:checksum(b,"md5:"+"0"*32))
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,"w") as z:z.writestr("data.csv",b)
    require(inventory(buf.getvalue(),"a.zip")[0]["table"]["rows"]==3,"zip schema")
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,"w") as z:z.writestr("../bad",b)
    reject(lambda:inventory(buf.getvalue(),"bad.zip"))
    return ["CSV row/ragged/missing count","provider hash","unsafe path rejection","checksum mismatch rejection","ZIP inventory","unsafe ZIP rejection"]
def main():
    OUT.mkdir(exist_ok=True);results=[]
    for fn in (zenodo,dryad):
        try:result=fn()
        except (ValueError,KeyError,TypeError,OSError,urllib.error.URLError,zipfile.BadZipFile) as e:
            p=OUT/fn.__name__/"progress.json"
            result=json.loads(p.read_text()) if p.exists() else {"source":fn.__name__,"files":[]}
            result.update(status="BLOCKED / partial acquisition",errorType=type(e).__name__,error=str(e)[:600])
        results.append(result)
    r={"scope":"source acquisition and schema inventory, no ecological model calibration or inferred units","tests":tests(),"sources":results}
    write_json(OUT/"report.json",r);print(json.dumps(r,ensure_ascii=False))
if __name__=="__main__":main()
