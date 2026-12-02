"""Bounded source acquisition attempt, does not affect the frozen 2023 model."""
import pathlib, urllib.request, hashlib, json, datetime, concurrent.futures
out=pathlib.Path("e-f05-site-soil-source");out.mkdir(exist_ok=True)
urls=["ftp://ftp.atdd.noaa.gov/pub/wilson/Supplemental_Table_T1.xls","ftp://ftp.ars.usda.gov/pub/wilson/Supplemental_Table_T1.xls","https://ftp.atdd.noaa.gov/pub/wilson/Supplemental_Table_T1.xls","https://ftp.ars.usda.gov/pub/wilson/Supplemental_Table_T1.xls"]
def attempt(pair):
 i,url=pair;record={"url":url,"retrievedUtc":datetime.datetime.now(datetime.timezone.utc).isoformat()}
 try:
  with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"WorldSpaceStudio-research/1.0"}),timeout=8) as r:
   raw=r.read(12*1024*1024+1);assert 0<len(raw)<=12*1024*1024
   record.update(bytes=len(raw),sha256=hashlib.sha256(raw).hexdigest(),finalUrl=r.geturl())
   if raw.startswith(bytes.fromhex("d0cf11e0a1b11ae1")) or raw.startswith(b"PK\x03\x04"):
    name=f"source-{i}.xls";(out/name).write_bytes(raw);record.update(status="spreadsheet signature only; membership unverified",file=name)
   else:record.update(status="not spreadsheet signature")
 except Exception as e:record.update(status="unavailable",error=type(e).__name__+": "+str(e)[:300])
 return record
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:records=list(pool.map(attempt,enumerate(urls)))
(out/"source-attempts.json").write_text(json.dumps(records,indent=2));print("E_F05_SITE_SOIL_SOURCE",json.dumps(records))
