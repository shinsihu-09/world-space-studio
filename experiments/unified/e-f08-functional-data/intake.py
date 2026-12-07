"""Acquire public functional response and direct oxygen data, fail closed on access errors."""
import csv,hashlib,io,json,pathlib,urllib.request,urllib.parse,urllib.error,re,zipfile
OUT=pathlib.Path('f08-functional-evidence')
ZEN={'data_uszko_manual_2.csv':'74bc9354c5b10fb105c33b272368fc66','main_fr_manual.r':'ffda1681681c9b0c4111c79ee9465bc9','source_fr_manual.r':'0725517154462ff71742e70d01137d3e'}
def check(ok,m):
    if not ok:raise ValueError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def fetch(url,cap=2_000_000):
    check(url.startswith('https://'),'HTTPS')
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio research/1.0'}),timeout=30) as r:
        n=r.headers.get('Content-Length');check(n is None or int(n)<=cap,'HEADER_SIZE')
        b=r.read(cap+1);check(len(b)<=cap,'SIZE');return b
def store(p,name,b):
    check(pathlib.PurePosixPath(name).name==name and name not in ('','.','..'),'FILENAME')
    (p/name).write_bytes(b)
    x={'name':name,'size':len(b),'sha256':sha(b)}
    if name.lower().endswith('.csv'):
        txt=b.decode('utf-8-sig');dialect=csv.Sniffer().sniff(txt.splitlines()[0],delimiters=',;\t')
        rows=list(csv.reader(io.StringIO(txt),dialect));x.update(header=rows[0],rows=len(rows)-1,head=rows[:4])
    return x
def zenodo():
    p=OUT/'feeding';p.mkdir(exist_ok=True);r={'source':'Zenodo4959723','status':'BLOCKED','files':[]}
    try:
        b=fetch('https://zenodo.org/api/records/4959723');(p/'metadata.json').write_bytes(b);m=json.loads(b)
        check(str(m['id'])=='4959723' and m['doi']=='10.5061/dryad.kb76qj8','IDENTITY')
        lic=m['metadata']['license'];lic=lic.get('id') if isinstance(lic,dict) else lic
        check(m['metadata']['access_right']=='open' and isinstance(lic,str) and lic.lower().startswith(('cc-','cc0')),'LICENSE')
        r.update(license=lic,metadataSHA=sha(b))
        for name,md5 in ZEN.items():
            f=next(x for x in m['files'] if x['key']==name);check(f['checksum']=='md5:'+md5,'MANIFEST')
            b=fetch('https://zenodo.org/records/4959723/files/'+urllib.parse.quote(name,safe='')+'?download=1',f['size'])
            check(len(b)==f['size'] and hashlib.md5(b).hexdigest()==md5,'DIGEST')
            r['files'].append({**store(p,name,b),'providerMD5':md5})
        r['status']='ACQUIRED'
    except (ValueError,KeyError,StopIteration,OSError,TypeError,UnicodeError) as e:r.update(errorType=type(e).__name__,error=str(e))
    return r
def dryad(doi):
    p=OUT/doi.split('.')[-1];p.mkdir(exist_ok=True);r={'source':doi,'status':'BLOCKED','files':[]}
    try:
        u='https://datadryad.org/api/v2/datasets/'+urllib.parse.quote('doi:'+doi,safe='')
        b=fetch(u);(p/'metadata.json').write_bytes(b);m=json.loads(b)
        check(doi in m.get('identifier',''),'IDENTITY')
        lic=m.get('license') or m.get('licenseURI') or m.get('licenseId') or m.get('rights')
        r['license']=lic;check(lic and ('creativecommons.org' in str(lic).lower() or 'cc0' in str(lic).lower() or 'cc-by' in str(lic).lower()),'LICENSE')
        b=fetch(u+'/versions');(p/'versions.json').write_bytes(b);vs=json.loads(b)['_embedded']['stash:versions'];check(vs,'VERSIONS')
        v=vs[0];href=v['_links']['self']['href'];check(re.fullmatch(r'/api/v2/versions/\d+',href),'VERSION_LINK')
        r['version']=v.get('versionNumber')
        b=fetch('https://datadryad.org'+href+'/files');(p/'files.json').write_bytes(b);items=json.loads(b)['_embedded']['stash:files']
        r['availableFiles']=[{k:x.get(k) for k in ('path','size','digest','digestType')} for x in items]
        selected=[x for x in items if x.get('path','').lower().endswith(('.csv','.txt','.xlsx','.xls')) and isinstance(x.get('size'),int) and 0<x['size']<=2_000_000]
        check(0<len(selected)<=20 and sum(x['size'] for x in selected)<=10_000_000,'FILE_BOUNDS')
        for x in selected:
            name=x['path'];check(pathlib.PurePosixPath(name).name==name,'NESTED_PATH')
            href=x['_links']['stash:download']['href'];check(re.fullmatch(r'/api/v2/files/\d+/download',href),'DOWNLOAD_LINK')
            alg=x['digestType'].lower().replace('-','');check(alg in ('md5','sha256','sha1','sha512'),'ALGORITHM')
            b=fetch('https://datadryad.org'+href,x['size']);check(len(b)==x['size'] and hashlib.new(alg,b).hexdigest()==x['digest'].lower(),'DIGEST')
            r['files'].append({**store(p,name,b),'providerDigest':alg+':'+x['digest']})
        r['status']='ACQUIRED'
    except (ValueError,KeyError,StopIteration,OSError,TypeError,UnicodeError) as e:r.update(errorType=type(e).__name__,error=str(e))
    return r
def main():
    OUT.mkdir(exist_ok=True);sources=[zenodo(),dryad('10.5061/dryad.c2fqz616k'),dryad('10.5061/dryad.c538kq7')]
    r={'scope':'raw acquisition and schema, no coefficient adoption','sources':sources,'engineChanged':False}
    (OUT/'report.json').write_text(json.dumps(r,ensure_ascii=False,indent=2));print(json.dumps(r,ensure_ascii=False))
if __name__=='__main__':main()
