"""Published data acquisition and safe tabular inventory, no empirical fitting."""
import csv, hashlib, io, json, pathlib, urllib.request, urllib.parse, zipfile, collections
OUT=pathlib.Path("f08-response-evidence")
PINS=[(14334970,"Rtables.zip","600f632ecdc3d5fc1c32ca48c8bfa1a0"),(14334970,"ReadMe.txt","dcfebf049d5210cf151c1cf9142bb997"),(14334970,"a-growthrates_RFU.R","a74ae14069012f6dad808ebe206b5829"),(4959723,"data_sentis.csv","04a0f475561c3432623a111d4a5c904b"),(4959723,"data_uszko_manual_2.csv","74bc9354c5b10fb105c33b272368fc66"),(4959723,"data_fussman_manual.csv","24380f9b59d11d313ad3f069cb1fa316"),(4552471,"DaphniaFeedingRates.csv.RDS","3ab05d898e451ea76ceffcfc1fa4b272")]
def verify(b,h):
    if hashlib.md5(b).hexdigest()!=h:raise ValueError("published MD5 mismatch")
    return hashlib.sha256(b).hexdigest()
def tab(name,b):
    s=b.decode("utf-8-sig",errors="strict")
    dialect=csv.Sniffer().sniff(s[:16000],delimiters=",;\t")
    rows=list(csv.reader(io.StringIO(s),dialect))
    if not rows:raise ValueError("empty table")
    header=rows[0];body=[r for r in rows[1:] if r and any(x.strip() for x in r)]
    bad=sum(len(r)!=len(header) for r in body)
    return {"name":name,"columns":header,"rows":len(body),"ragged":bad,"missing":{k:sum(i>=len(r) or r[i].strip() in ("","NA","NaN") for r in body) for i,k in enumerate(header)},"sample":body[:3]}
def acquire(record,name,h):
    folder=OUT/"raw"/str(record);folder.mkdir(parents=True,exist_ok=True)
    r={"record":record,"name":name,"md5":h,"status":"BLOCKED"}
    url=f"https://zenodo.org/records/{record}/files/{urllib.parse.quote(name,safe='')}?download=1";r["url"]=url
    try:
        with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"WorldSpaceStudio academic inventory/1.0"}),timeout=35) as f:b=f.read(10_000_001)
        if len(b)>10_000_000:raise ValueError("byte limit")
        r["sha256"]=verify(b,h);r["bytes"]=len(b);(folder/name).write_bytes(b)
        r["status"]="VERIFIED_RAW"
        if name.endswith(".zip"):
            with zipfile.ZipFile(io.BytesIO(b)) as z:
                if sum(x.file_size for x in z.infolist())>80_000_000 or len(z.infolist())>200:raise ValueError("archive limit")
                if z.testzip():raise ValueError("CRC")
                r["members"]=[]
                for x in z.infolist():
                    if x.is_dir():continue
                    rec={"name":x.filename,"bytes":x.file_size}
                    if x.filename.lower().endswith((".csv",".txt",".tsv")):
                        try:rec["table"]=tab(x.filename,z.read(x))
                        except Exception as e:rec["parseError"]=str(e)
                    r["members"].append(rec)
        elif name.endswith(".csv"):r["table"]=tab(name,b)
        elif name=="ReadMe.txt":r["documentation"]=b.decode("utf-8",errors="replace")
        else:r["note"]="Archived only; not executed or deserialized."
    except Exception as e:r["error"]=str(e)
    return r
def main():
    OUT.mkdir(exist_ok=True)
    assert verify(b"a",hashlib.md5(b"a").hexdigest())==hashlib.sha256(b"a").hexdigest()
    try:verify(b"b",hashlib.md5(b"a").hexdigest())
    except ValueError:pass
    else:raise AssertionError("tamper accepted")
    assert tab("test.csv",b"a,b\n1,2\n3,NA\n")["missing"]["b"]==1
    import concurrent.futures
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:r=list(ex.map(lambda p:acquire(*p),PINS))
    (OUT/"inventory.json").write_text(json.dumps(r,indent=2,ensure_ascii=False))
    print("3 acquisition tests PASS")
    print(json.dumps([{k:x.get(k) for k in ["record","name","status","bytes","error","members","table","documentation"]} for x in r],ensure_ascii=False))
if __name__=="__main__":main()
