"""Independent 2022 NOAA hourly data; retain prior profile bytes, no recalibration."""
import hashlib, json, pathlib, urllib.request, datetime
out=pathlib.Path("e-f05-retention-data")
assert (out/"profile.json").is_file()
old=json.loads((out/"sources.json").read_text())
url="https://www.ncei.noaa.gov/pub/data/uscrn/products/hourly02/2022/CRNH0203-2022-NC_Durham_11_W.txt"
name="crn-hourly-2022.txt"
meta={**old}
try:
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"WorldSpaceStudio-research/1.0","Accept-Encoding":"identity"}),timeout=45) as r:
        raw=r.read(8*1024*1024+1);assert 0<len(raw)<=8*1024*1024
        meta[name]={"url":url,"finalUrl":r.geturl(),"bytes":len(raw),"sha256":hashlib.sha256(raw).hexdigest(),"lastModified":r.headers.get("Last-Modified"),"retrievedUtc":datetime.datetime.now(datetime.timezone.utc).isoformat(),"contentType":r.headers.get("Content-Type")}
    (out/name).write_bytes(raw)
except Exception as e:
    meta[name]={"url":url,"error":type(e).__name__+": "+str(e)[:400]}
    raise
finally:
    (out/"sources.json").write_text(json.dumps(meta,indent=2,allow_nan=False))
