"""Resolve missing ORNL version metadata using exact NASA granule identity.
No model recomputation, parameter changes, source replacement or threshold relaxation."""
import concurrent.futures,datetime,hashlib,json,pathlib,urllib.request,urllib.parse,math
src=pathlib.Path("pinned-gpp")
out=pathlib.Path("e-f07-gpp-provenance");out.mkdir(exist_ok=True)
def read(n):return json.loads((src/n).read_text())
meta=read("source-metadata.json")
for n in ("bands","Gpp_500m","Psn_QC_500m"):
 b=(src/(n+".json")).read_bytes();assert len(b)==meta[n]["bytes"] and hashlib.sha256(b).hexdigest()==meta[n]["sha256"]
g,q=read("Gpp_500m.json"),read("Psn_QC_500m.json")
bands={x["band"]:x for x in read("bands.json")["bands"]}
assert bands["Gpp_500m"]["scale_factor"]=="0.0001" and bands["Gpp_500m"]["add_offset"]=="0"
assert bands["Gpp_500m"]["valid_range"]=="0 to 30000"
assert g["scale"]=="0.0001" and g["units"]=="kgC/m^2 in 8 days"
assert g["band"]=="Gpp_500m" and q["band"]=="Psn_QC_500m"
for k in ("xllcorner","yllcorner","cellsize","nrows","ncols","latitude","longitude"):assert g[k]==q[k]
assert int(g["nrows"])==int(g["ncols"])==1 and abs(float(g["latitude"])-35.97)<.001 and abs(float(g["longitude"])+79.09)<.001
dates=["A2024217","A2024225","A2024233","A2024241"]
assert [x["modis_date"] for x in g["subset"]]==[x["modis_date"] for x in q["subset"]]==dates
model=read("report.json");assert model["days"]==32 and model["steps"]==46080 and model["deterministic"] is True
assert [r["date"] for r in model["intervals"]]==dates
ids=[]
for a,b in zip(g["subset"],q["subset"]):
 for k in ("modis_date","calendar_date","tile","proc_date"):assert a[k]==b[k]
 assert a["band"]=="Gpp_500m" and b["band"]=="Psn_QC_500m" and len(a["data"])==len(b["data"])==1
 ids.append("MOD17A2HGF."+a["modis_date"]+"."+a["tile"]+".061."+a["proc_date"]+".hdf")
def check(item):
 i,name=item;url="https://cmr.earthdata.nasa.gov/search/granules.json?"+urllib.parse.urlencode({"short_name":"MOD17A2HGF","version":"061","producer_granule_id":name})
 rec={"expected":name,"url":url,"retrievedUtc":datetime.datetime.now(datetime.timezone.utc).isoformat(),"verified":False}
 try:
  with urllib.request.urlopen(urllib.request.Request(url,headers={"Accept":"application/json","User-Agent":"WorldSpaceStudio-research/1.0"}),timeout=20) as r:
   raw=r.read(4*1024*1024+1);assert 0<len(raw)<=4*1024*1024
   rec.update(bytes=len(raw),sha256=hashlib.sha256(raw).hexdigest(),finalUrl=r.geturl(),hits=r.headers.get("CMR-Hits"))
  (out/f"cmr-{i}.json").write_bytes(raw)
  entries=json.loads(raw)["feed"].get("entry",[])
  rec["returned"]=[{k:e.get(k) for k in ("id","title","producer_granule_id","collection_concept_id","dataset_id")} for e in entries]
  def match(e):
   names=[e.get(k) for k in ("title","producer_granule_id","granule_ur")]
   return any(x in (name,name[:-4]) for x in names)
  matches=[e for e in entries if match(e)]
  assert len(matches)==1,"no unique exact granule identifier"
  rec["verified"]=True
 except Exception as e:rec["error"]=type(e).__name__+": "+str(e)[:400]
 return rec
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:records=list(ex.map(check,enumerate(ids)))
rows=[]
for a,b,m,p in zip(g["subset"],q["subset"],model["intervals"],records):
 v=a["data"][0];c=b["data"][0]
 integer=lambda x:isinstance(x,(int,float)) and not isinstance(x,bool) and math.isfinite(x) and float(x).is_integer()
 good=integer(v) and 0<=v<=3000 and integer(c) and 0<=c<=255 and (int(c)&1)==0 and ((int(c)>>5)&7)<=1
 accepted=bool(good and p["verified"])
 rows.append({"date":m["date"],"rawGpp":v,"rawQC":c,"qualityAccepted":bool(good),"versionVerified":p["verified"],"accepted":accepted,"modelGppKgCM2":m["modelGppKgCM2"],"satelliteGppKgCM2":float(v)*.0001 if accepted else None})
paired=[r for r in rows if r["accepted"]]
errs=[r["modelGppKgCM2"]-r["satelliteGppKgCM2"] for r in paired]
report={"status":"AVAILABLE" if len(paired)==4 else ("PARTIAL" if paired else "BLOCKED"),"verifiedGranules":sum(x["verified"] for x in records),"pairedCount":len(paired),"rows":rows,"maeKgCM2":sum(map(abs,errs))/len(errs) if errs else None,"biasKgCM2":sum(errs)/len(errs) if errs else None,"provenance":records,"scope":"Exact CMR granule identity with version filter 061; original ORNL raw values and prespecified conservative range/QC unchanged. Four 8-day composites only, 500m satellite-model vs 1m2 illustrative plot, approximate UTC alignment; not direct flux validation or F07 acceptance."}
(out/"report.json").write_text(json.dumps(report,indent=2,allow_nan=False))
print("E_F07_GPP_PROVENANCE",json.dumps(report,allow_nan=False))
