"""Acquire independent public oxygen observations. No Dryad retry."""
import csv,hashlib,io,json,pathlib,urllib.request,urllib.parse,zipfile,math
OUT=pathlib.Path('f08-oxygen-evidence')
SOURCES={'7974614':'10.1002/ece3.10179','14946376':'10.1111/gcb.70119'}
def check(ok,m):
    if not ok:raise ValueError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def fetch(url,cap):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio scientific research/1.0'}),timeout=40) as r:
        size=r.headers.get('Content-Length');check(size is None or int(size)<=cap,'SIZE_HEADER')
        b=r.read(cap+1);check(len(b)<=cap,'SIZE');return b
def schema(name,b):
    out={'name':name,'sha256':sha(b),'size':len(b)}
    if name.lower().endswith(('.csv','.tsv','.txt','.r','.md')):
        t=b.decode('utf-8-sig',errors='replace')
        out['head']=t.splitlines()[:12]
        if name.lower().endswith(('.csv','.tsv')):
            out['lines']=len(t.splitlines())
    return out
def run(rid):
    p=OUT/rid;p.mkdir(exist_ok=True)
    out={'record':rid,'article':SOURCES[rid],'status':'BLOCKED','files':[]}
    try:
        b=fetch('https://zenodo.org/api/records/'+rid,2_000_000);(p/'metadata.json').write_bytes(b);m=json.loads(b)
        check(str(m['id'])==rid,'RECORD')
        lic=m['metadata']['license'];lic=lic.get('id') if isinstance(lic,dict) else lic
        check(m['metadata']['access_right']=='open' and isinstance(lic,str) and lic.lower().startswith(('cc-','cc0')),'LICENSE')
        out.update(title=m['metadata']['title'],doi=m['doi'],license=lic,metadataSHA=sha(b))
        out['manifest']=[{k:f[k] for k in ('key','size','checksum')} for f in m['files']]
        # Bounded selection of complete published files. No execution of downloaded code.
        candidates=[f for f in m['files'] if f['key'].lower().endswith(('.csv','.tsv','.txt','.r','.md','.xlsx','.zip','.rdata','.rds')) and f['size']<=12_000_000]
        check(0<len(candidates)<=60 and sum(f['size'] for f in candidates)<=30_000_000,'CAP')
        for f in candidates:
            name=f['key'];check(pathlib.PurePosixPath(name).name==name,'PATH')
            raw=fetch('https://zenodo.org/records/'+rid+'/files/'+urllib.parse.quote(name,safe='')+'?download=1',f['size'])
            alg,digest=f['checksum'].split(':',1);check(alg in ('md5','sha256') and len(raw)==f['size'] and hashlib.new(alg,raw).hexdigest()==digest,'DIGEST')
            (p/name).write_bytes(raw);info=schema(name,raw);info['providerDigest']=f['checksum']
            if name.lower().endswith('.zip'):
                with zipfile.ZipFile(io.BytesIO(raw)) as z:
                    check(sum(i.file_size for i in z.infolist())<=60_000_000 and z.testzip() is None,'ZIP')
                    info['members']=[schema(i.filename,z.read(i)) for i in z.infolist() if not i.is_dir() and i.filename.lower().endswith(('.csv','.tsv','.txt','.r','.md','.xlsx','.rds','.rdata'))]
            out['files'].append(info)
        out['status']='ACQUIRED'
    except (ValueError,KeyError,StopIteration,OSError,TypeError,zipfile.BadZipFile) as e:out.update(errorType=type(e).__name__,error=str(e))
    return out
def main():
    OUT.mkdir(exist_ok=True);r={'sources':[run(r) for r in SOURCES],'scope':'independent oxygen source intake, not calibration','engineChanged':False}
    (OUT/'report.json').write_text(json.dumps(r,ensure_ascii=False,indent=2));print(json.dumps(r,ensure_ascii=False))
if __name__=='__main__':main()
