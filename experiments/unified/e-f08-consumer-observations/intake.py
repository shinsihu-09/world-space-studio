"""Verified public consumer observation intake. No automatic ecological coefficient adoption."""
import csv,hashlib,io,json,math,pathlib,statistics,urllib.request,urllib.parse,urllib.error,zipfile
from openpyxl import load_workbook
OUT=pathlib.Path('f08-consumer-evidence')
SOURCES={
'6944193':{'doi':'10.5281/zenodo.6944193','article':'10.1111/ele.14093','files':{
'Body CP ratio in the temperature gradient.xlsx':'fbc26f2d151132d745bbff4e034cd46c',
'CP Threshold Elemental Ratio in the temperature gradient.xlsx':'f15cdb5fffff8c90f2aa1957d90e217e',
'Daphnia magna Growth Rate in Temperature and Food quality gradients.xlsx':'d0413aaa1847ba173aa9f858eb39f644',
'Gross Growth Efficiency of C and P in the temperature gradient.xlsx':'960bd15e049fba739de34d1a8b3343de',
'Growth Rate in the temperature gradient.xlsx':'3ddff5ceca6511ce045318b332219be4',
'Ingestion Rate in the temperature gradient.xlsx':'6f4255bcbf0b65dcb9ac48c499884722',
'Respiration Rate in the temperature gradient.xlsx':'9ad16b449fda1dc4728cd3bebaa5f427'}},
'7339911':{'doi':'10.5281/zenodo.7339911','files':{'readme.txt':'af75ad38b7709e28b93dc27d459e2dd6','Res-manip-daphnie-BB_totaux_fig.R':'8f734a67e63653b79f1ed79942bea674','Res-survie-repro_Bateau.csv':'7e86c1e075d1c7c85ffd19aab9210dcc'}}}
def check(ok,m):
    if not ok:raise ValueError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def fetch(url,cap):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'WorldSpaceStudio scientific-data/1.0'}),timeout=35) as r:
        n=r.headers.get('Content-Length');check(n is None or int(n)<=cap,'SIZE_HEADER')
        b=r.read(cap+1);check(len(b)<=cap,'SIZE');return b
def safe(v):
    if v is None or isinstance(v,(str,bool,int)):return v
    if isinstance(v,float):return v if math.isfinite(v) else str(v)
    return str(v)
def workbook(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        check(sum(i.file_size for i in z.infolist())<=15_000_000 and z.testzip() is None,'XLSX_ARCHIVE')
    wb=load_workbook(io.BytesIO(raw),read_only=True,data_only=True)
    result=[]
    for ws in wb:
        check(ws.max_row<=15000 and ws.max_column<=200,'SHEET_BOUND')
        rows=[[safe(v) for v in row] for row in ws.iter_rows(values_only=True)]
        while rows and all(v is None for v in rows[-1]):rows.pop()
        result.append({'sheet':ws.title,'rowCount':len(rows),'columns':ws.max_column,'rows':rows})
    wb.close();return result
def acquire(rid,cfg):
    p=OUT/rid;p.mkdir(exist_ok=True);result={'record':rid,'doi':cfg['doi'],'status':'BLOCKED','files':[]}
    try:
        b=fetch('https://zenodo.org/api/records/'+rid,2_000_000);(p/'metadata.json').write_bytes(b);m=json.loads(b)
        check(str(m['id'])==rid and m['doi']==cfg['doi'],'IDENTITY')
        meta=m['metadata'];lic=meta.get('license',{});lic=lic.get('id') if isinstance(lic,dict) else lic
        check(isinstance(lic,str) and lic.lower().startswith(('cc-','cc0','mit','bsd','apache')) and meta.get('access_right')=='open','LICENSE')
        result.update(title=meta.get('title'),license=lic,metadataSHA=sha(b))
        for name,digest in cfg['files'].items():
            f=next(x for x in m['files'] if x['key']==name)
            check(f['checksum']=='md5:'+digest and 0<f['size']<=1_000_000,'MANIFEST')
            raw=fetch('https://zenodo.org/records/'+rid+'/files/'+urllib.parse.quote(name,safe='')+'?download=1',f['size'])
            check(len(raw)==f['size'] and hashlib.md5(raw).hexdigest()==digest,'CHECKSUM')
            (p/name).write_bytes(raw)
            info={'name':name,'size':len(raw),'md5':digest,'sha256':sha(raw)}
            if name.endswith('.xlsx'):
                info['sheets']=workbook(raw)
            elif name.endswith('.csv'):
                t=raw.decode('utf-8-sig');dialect=csv.Sniffer().sniff(t.splitlines()[0],delimiters=',;\t')
                info['rows']=list(csv.reader(io.StringIO(t),dialect))
            elif name.endswith('.txt'):info['text']=raw.decode('utf-8-sig',errors='strict')
            result['files'].append(info)
        result['status']='ACQUIRED'
    except (ValueError,KeyError,StopIteration,OSError,TypeError,UnicodeError,zipfile.BadZipFile) as e:
        result.update(errorType=type(e).__name__,error=str(e)[:500])
    return result
def main():
    OUT.mkdir(exist_ok=True)
    sources=[acquire(k,v) for k,v in SOURCES.items()]
    # Archive exact cell values with their original sheet/row order. Never infer column units.
    report={'scope':'source acquisition and cell-level inventory, no fitted rates','sources':sources,'gates':{'species':'Daphnia magna only for freshwater transfer; marine species excluded','units':'requires article and workbook agreement','respiration':'oxygen consumption not carbon respiration without RQ','reproduction':'brood counts not instantaneous birth rates','assimilation':'gross growth efficiency is not assimilation efficiency'},'engineChanged':False}
    (OUT/'report.json').write_text(json.dumps(report,ensure_ascii=False,allow_nan=False))
    print(json.dumps([{'record':s['record'],'status':s['status'],'error':s.get('error'),'files':[{'name':f['name'],'sheets':[(x['sheet'],x['rowCount'],x['columns'],x['rows'][:5]) for x in f.get('sheets',[])],'csvHead':f.get('rows',[])[:5],'readme':f.get('text','')} for f in s['files']]} for s in sources],ensure_ascii=False))
if __name__=='__main__':main()
