"""Bounded independent NLDAS model-derived reference extraction, not observed VWC."""
import csv,datetime as dt,hashlib,json,pathlib,re,urllib.request,sys
OUT=pathlib.Path("e-f05-nldas");OUT.mkdir(exist_ok=True)
meta=json.loads(pathlib.Path("pinned-diagnostics/sciencebase-nldas-metadata.json").read_text())
assert meta["id"]=="62fa7a89d34e25bd092879cc"
kind=sys.argv[1];assert kind in ["Evap","SoilM_0_10cm"]
f=next(x for x in meta["files"] if x["name"]==kind+"_gagesII.csv")
def write(v):(OUT/(kind+"-status.json")).write_text(json.dumps(v,indent=2))
status={"source":f["downloadUri"],"publishedSize":f["size"],"publishedMD5":f["checksum"]["value"],"kind":kind,"scope":"USGS NLDAS-2 Noah modeled values, not field observations"}
write(status)
# Obtain metadata XML, verify complete MD5, and retain for unit review.
xml=next(x for x in meta["files"] if x["name"].endswith(".xml"))
with urllib.request.urlopen(xml["downloadUri"],timeout=30) as r:raw=r.read(1024*1024+1)
assert hashlib.md5(raw).hexdigest()==xml["checksum"]["value"]
(OUT/"metadata.xml").write_bytes(raw)
# Full file streamed, no more than published size, no unverified partial columns.
h=hashlib.md5();sha=hashlib.sha256();size=0;header=None;selected=[];seen=set();counts=0
req=urllib.request.Request(f["downloadUri"],headers={"User-Agent":"WorldSpaceStudio-research/1.0","Accept-Encoding":"identity"})
try:
    with urllib.request.urlopen(req,timeout=90) as r:
        status["finalUrl"]=r.geturl()
        for raw in r:
            size+=len(raw);assert size<=f["size"],"source exceeds published size"
            h.update(raw);sha.update(raw)
            cells=next(csv.reader([raw.decode("utf-8-sig")]))
            if header is None:
                header=cells
                targets=[i for i,v in enumerate(header) if re.fullmatch(r"(?:X|USGS-)?0?2077200",v.strip())]
                assert len(targets)==1,("gauge missing/ambiguous",header[:8])
                ix=targets[0]
                status["headerFirstColumns"]=header[:8];status["column"]=header[ix];status["columnIndex"]=ix;status["columns"]=len(header);write(status)
                continue
            assert len(cells)==len(header),(len(cells),len(header))
            date=dt.date.fromisoformat(cells[0].strip()[:10]);assert date not in seen;seen.add(date)
            if dt.date(2000,1,1)<=date<=dt.date(2013,12,31):
                val=float(cells[ix]);assert 0<=val<10000
                selected.append((date.isoformat(),val))
            counts+=1
    assert size==f["size"] and h.hexdigest()==f["checksum"]["value"],"full source integrity mismatch"
    assert counts==(dt.date(2021,1,1)-dt.date(1980,1,1)).days and len(selected)==5114
    assert [x[0] for x in selected]==[(dt.date(2000,1,1)+dt.timedelta(days=i)).isoformat() for i in range(5114)]
    with (OUT/(kind+".csv")).open("w",newline="") as z:
        w=csv.writer(z);w.writerow(["date","sourceValue"]);w.writerows(selected)
    status.update(status="complete",bytes=size,sourceSHA256=sha.hexdigest(),fullMD5Verified=True,selectedRows=len(selected),retrievedUtc=dt.datetime.now(dt.timezone.utc).isoformat())
    write(status);print("E_F05_NLDAS_RESULT",json.dumps(status),flush=True)
except Exception as e:
    status.update(status="BLOCKED",bytesRead=size,error=type(e).__name__+": "+str(e)[:500]);write(status);print("E_F05_NLDAS_BLOCKED",json.dumps(status),flush=True);raise
