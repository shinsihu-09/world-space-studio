import hashlib,json,pathlib,urllib.request,datetime
p=pathlib.Path("e-f05-et-demand-input");p.mkdir(exist_ok=True)
meta={}
for name,url,limit in [
 ("wind-2022.txt","https://www.ncei.noaa.gov/pub/data/uscrn/products/subhourly01/2022/CRNS0101-05-2022-NC_Durham_11_W.txt",20*1024*1024),
 ("subhourly-readme.txt","https://www.ncei.noaa.gov/pub/data/uscrn/products/subhourly01/README.txt",65536)]:
 try:
  with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"WorldSpaceStudio-research/1.0","Accept-Encoding":"identity"}),timeout=60) as r:
   raw=r.read(limit+1);assert 0<len(raw)<=limit
   meta[name]={"url":url,"finalUrl":r.geturl(),"bytes":len(raw),"sha256":hashlib.sha256(raw).hexdigest(),"lastModified":r.headers.get("Last-Modified"),"retrievedUtc":datetime.datetime.now(datetime.timezone.utc).isoformat()}
   (p/name).write_bytes(raw)
 except Exception as e:
  meta[name]={"url":url,"error":str(e)};raise
 finally:
  (p/"sources.json").write_text(json.dumps(meta,indent=2))
