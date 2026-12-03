"""Read-only MODIS subset acquisition. Failure remains explicit; no invented values."""
import concurrent.futures,datetime,hashlib,json,pathlib,urllib.request,urllib.parse
out=pathlib.Path("e-f07-gpp-evidence");out.mkdir(exist_ok=True)
base="https://modis.ornl.gov/rst/api/v1/MOD17A2HGF"
dates=["A2024217","A2024225","A2024233","A2024241"]
bands=["Gpp_500m","Psn_QC_500m"]
common={"latitude":35.97,"longitude":-79.09,"startDate":dates[0],"endDate":dates[-1],"kmAboveBelow":0,"kmLeftRight":0}
urls={"bands":base+"/bands",**{b:base+"/subset?"+urllib.parse.urlencode({**common,"band":b}) for b in bands}}
def get(item):
 name,url=item;meta={"url":url,"retrievedUtc":datetime.datetime.now(datetime.timezone.utc).isoformat()}
 try:
  with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"WorldSpaceStudio-research/1.0","Accept":"application/json"}),timeout=40) as r:
   raw=r.read(2*1024*1024+1);assert 0<len(raw)<=2*1024*1024
   meta.update(bytes=len(raw),sha256=hashlib.sha256(raw).hexdigest(),finalUrl=r.geturl())
   (out/(name+".json")).write_bytes(raw)
   return name,meta,json.loads(raw)
 except Exception as e:
  meta["error"]=type(e).__name__+": "+str(e)[:400];return name,meta,None
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:results=list(ex.map(get,urls.items()))
meta={n:m for n,m,_ in results};data={n:d for n,_,d in results}
(out/"source-metadata.json").write_text(json.dumps(meta,indent=2))
report={"product":"MOD17A2HGF","requestedVersion":"061","lat":35.97,"lon":-79.09,"dates":dates,"status":"BLOCKED","rows":[]}
try:
 assert all(data[b] is not None for b in bands),"band source unavailable"
 parsed={}
 for b in bands:
  x=data[b];assert int(x["nrows"])==int(x["ncols"])==1
  assert abs(float(x["latitude"])-35.97)<.001 and abs(float(x["longitude"])+79.09)<.001
  rows=x["subset"];assert len(rows)==4
  assert [r["modis_date"] for r in rows]==dates
  assert all(r["band"]==b and len(r["data"])==1 for r in rows)
  parsed[b]=[r["data"][0] for r in rows]
  report[b+"Metadata"]={k:v for k,v in x.items() if k!="subset"}
  # Version must be evidenced by a returned product/version or granule identifier.
  version_text=json.dumps([x.get("product"),x.get("version"),[r.get("tile","") for r in rows],[r.get("filename","") for r in rows]])
  report[b+"VersionEvidence"]=version_text
  assert "061" in version_text or x.get("version") in ("6.1","061",61),"version 061 not verified from response"
 g,q=parsed[bands[0]],parsed[bands[1]]
 for d,v,c in zip(dates,g,q):
  integer=lambda x:isinstance(x,(int,float)) and not isinstance(x,bool) and float(x).is_integer()
  good=integer(v) and 0<=v<=3000 and integer(c) and 0<=c<=255 and int(c)&1==0 and (int(c)>>5)&7<=1
  report["rows"].append({"date":d,"rawGpp":v,"rawQC":c,"accepted":bool(good),"gppKgCM2":float(v)*.0001 if good else None})
 report["status"]="AVAILABLE" if all(r["accepted"] for r in report["rows"]) else "PARTIAL_QC"
except Exception as e:report["error"]=type(e).__name__+": "+str(e)
(out/"satellite.json").write_text(json.dumps(report,indent=2));print("E_F07_SATELLITE",json.dumps(report))
