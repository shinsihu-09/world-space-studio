"""Diagnose the previous NLDAS XML integrity failure; no bypass or data promotion."""
import json,pathlib,hashlib,urllib.request,datetime as dt,xml.etree.ElementTree as ET
OUT=pathlib.Path("e-f05-nldas-integrity");OUT.mkdir(exist_ok=True)
URL="https://www.sciencebase.gov/catalog/item/62fa7a89d34e25bd092879cc?format=json"
def fetch(url,limit,name):
    try:
        req=urllib.request.Request(url,headers={"User-Agent":"WorldSpaceStudio-research/1.0","Accept-Encoding":"identity"})
        with urllib.request.urlopen(req,timeout=30) as r:
            raw=r.read(limit+1);assert 0<len(raw)<=limit
            info={"url":url,"finalUrl":r.geturl(),"status":r.status,"contentType":r.headers.get("Content-Type"),"contentEncoding":r.headers.get("Content-Encoding"),"contentLength":r.headers.get("Content-Length"),"bytes":len(raw),"md5":hashlib.md5(raw).hexdigest(),"sha256":hashlib.sha256(raw).hexdigest(),"retrievedUtc":dt.datetime.now(dt.timezone.utc).isoformat()}
        (OUT/name).write_bytes(raw);return raw,info
    except Exception as e:return None,{"url":url,"error":type(e).__name__+": "+str(e)[:400]}
p=json.loads(pathlib.Path("pinned-diagnostics/sciencebase-nldas-metadata.json").read_text())
raw,freshinfo=fetch(URL,1024*1024,"fresh-catalog.json")
report={"freshCatalog":freshinfo,"attempts":[],"status":"BLOCKED"}
try:
    assert raw is not None
    fresh=json.loads(raw);assert fresh["id"]==p["id"]=="62fa7a89d34e25bd092879cc"
    old=next(x for x in p["files"] if x["name"].endswith(".xml"))
    new=next(x for x in fresh["files"] if x["name"]==old["name"])
    report["pinned"]={"size":old["size"],"checksum":old["checksum"]}
    report["fresh"]={"size":new["size"],"checksum":new["checksum"]}
    assert old["checksum"]["type"]==new["checksum"]["type"]=="MD5"
    good=False
    for key in ["downloadUri","viewUri"]:
        url=new.get(key)
        if not url:continue
        b,x=fetch(url,1024*1024,"xml-"+key+".bin")
        x["matchesPublishedMD5"]=bool(b is not None and x.get("md5")==new["checksum"]["value"])
        x["matchesPublishedSize"]=bool(b is not None and len(b)==new["size"])
        if b is not None:
            try:x["xmlRoot"]=ET.fromstring(b).tag
            except Exception as e:x["xmlParseError"]=str(e)[:250]
        report["attempts"].append(x)
        good=good or (x["matchesPublishedMD5"] and x["matchesPublishedSize"] and x.get("xmlRoot")=="metadata")
    report["status"]="METADATA_VERIFIED" if good else "BLOCKED"
    report["scope"]="No CSV acquisition in this bounded diagnosis; no measured VWC; verified XML prerequisite only."
except Exception as e:report["error"]=type(e).__name__+": "+str(e)[:400]
(OUT/"report.json").write_text(json.dumps(report,indent=2))
print("E_F05_NLDAS_INTEGRITY",json.dumps(report),flush=True)
assert report["status"]=="METADATA_VERIFIED","NLDAS metadata integrity unresolved"
