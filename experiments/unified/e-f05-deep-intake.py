import hashlib,json,pathlib,urllib.request,datetime
out=pathlib.Path('e-f05-deep-evidence');out.mkdir(exist_ok=True)
root='https://www.ncei.noaa.gov/pub/data/uscrn/products/hourly02/'
meta={}
for name,url in [('hourly.txt',root+'2025/CRNH0203-2025-NC_Durham_11_W.txt'),('readme.txt',root+'README.txt')]:
    try:
        with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio-research/1.0','Accept-Encoding':'identity'}),timeout=60) as f:
            b=f.read(8*1024*1024+1);assert 0<len(b)<=8*1024*1024
            meta[name]={'url':url,'finalUrl':f.geturl(),'sha256':hashlib.sha256(b).hexdigest(),'bytes':len(b),'lastModified':f.headers.get('Last-Modified'),'retrievedUtc':datetime.datetime.now(datetime.timezone.utc).isoformat()}
        (out/name).write_bytes(b)
    except Exception as e:
        meta[name]={'url':url,'error':str(e)};raise
    finally:
        (out/'sources.json').write_text(json.dumps(meta,indent=2))
