"""Official USDA map interpretation and new NOAA point forcing, bounded sources."""
import json,hashlib,pathlib,urllib.request,datetime,math
OUT=pathlib.Path("e-f05-retention-data");OUT.mkdir(exist_ok=True)
meta={}
def save(name,x):(OUT/name).write_text(json.dumps(x,indent=2,allow_nan=False))
def fetch(name,url,body=None,limit=8*1024*1024):
    req=urllib.request.Request(url,data=body,headers={"User-Agent":"WorldSpaceStudio-research/1.0","Accept-Encoding":"identity",**({"Content-Type":"application/json"} if body else {})})
    try:
        with urllib.request.urlopen(req,timeout=45) as r:
            raw=r.read(limit+1);assert 0<len(raw)<=limit
            meta[name]={"url":url,"finalUrl":r.geturl(),"bytes":len(raw),"sha256":hashlib.sha256(raw).hexdigest(),"lastModified":r.headers.get("Last-Modified"),"retrievedUtc":datetime.datetime.now(datetime.timezone.utc).isoformat(),"contentType":r.headers.get("Content-Type")}
        (OUT/name).write_bytes(raw);save("sources.json",meta);return raw
    except Exception as e:
        meta[name]={"url":url,"error":type(e).__name__+": "+str(e)[:400]};save("sources.json",meta);raise
# Obtain future independent period raw source even if USDA is blocked.
fetch("crn-hourly-2021.txt","https://www.ncei.noaa.gov/pub/data/uscrn/products/hourly02/2021/CRNH0203-2021-NC_Durham_11_W.txt")
sql="""SELECT m.mukey,m.muname,c.cokey,c.compname,c.comppct_r,h.chkey,h.hzname,h.hzdept_r,h.hzdepb_r,h.wfifteenbar_r,h.wthirdbar_r,h.wsatiated_r,h.ksat_r
FROM mapunit m JOIN component c ON c.mukey=m.mukey JOIN chorizon h ON h.cokey=c.cokey
WHERE m.mukey IN (SELECT mukey FROM dbo.SDA_Get_Mukey_from_intersection_with_WktWgs84('POINT(-79.0931 35.9705)')) AND h.hzdept_r<65 AND h.hzdepb_r>0
ORDER BY m.mukey,c.comppct_r DESC,c.cokey,h.hzdept_r,h.chkey"""
(OUT/"query.sql").write_text(sql)
raw=fetch("ssurgo.json","https://SDMDataAccess.sc.egov.usda.gov/Tabular/post.rest",json.dumps({"query":sql,"format":"JSON"}).encode())
table=json.loads(raw)["Table"];assert table
assert all(len(r)==13 for r in table)
units=set(r[0] for r in table);assert len(units)==1,("multiple map units",units)
components={r[2]:(float(r[4]),r[3]) for r in table if r[4] is not None}
assert components
chosen=sorted(components,key=lambda c:(-components[c][0],c))[0]
hs=[r for r in table if r[2]==chosen]
profile=[]
for lo,hi,root in [(0,12.5,.6),(12.5,35,.3),(35,65,.1)]:
    covered=0.;weighted=[0.,0.,0.];resistance=0.;cursor=lo;details=[]
    for r in sorted(hs,key=lambda r:float(r[7])):
        a=max(lo,float(r[7]));b=min(hi,float(r[8]))
        if b<=a:continue
        assert abs(a-cursor)<1e-9,("gap/overlap",a,cursor,r)
        wp,fc,sat,k=map(float,r[9:13]);wp/=100;fc/=100;sat/=100;k*=3.6
        assert 0<=wp<fc<sat<=1 and k>0,("invalid hydraulic attributes",r)
        d=b-a;cursor=b;covered+=d
        for i,v in enumerate([wp,fc,sat]):weighted[i]+=d*v
        resistance+=d/k;details.append({"chkey":r[5],"overlapCm":d,"wp":wp,"fc":fc,"sat":sat,"ksatMmH":k})
    assert abs(covered-(hi-lo))<1e-9 and abs(cursor-hi)<1e-9
    profile.append({"boundsCm":[lo,hi],"thicknessMm":10*(hi-lo),"wp":weighted[0]/covered,"fc":weighted[1]/covered,"sat":weighted[2]/covered,"ksatMmH":covered/resistance,"root":root,"horizons":details})
report={"mapunit":list(units)[0],"mapunitName":hs[0][1],"component":chosen,"componentName":components[chosen][1],"componentPercent":components[chosen][0],"coordinates":[35.9705,-79.0931],"profile":profile,"source":"SSURGO mapped representative horizons, not sensor-core measurements; volumetric percentage /100, Ksat um/s *3.6, depth-weighted VWC and harmonic conductivity; fixed dominant component, not fit"}
save("profile.json",report)
print("E_F05_RETENTION_PROFILE",json.dumps(report),flush=True)
