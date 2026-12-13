"""Read-only evidence audit; never writes, imports or converts the P03 state."""
import sys, json, zipfile, hashlib, collections, math
from pathlib import Path
sha=lambda x:hashlib.sha256(x).hexdigest()
PIN='f373209e01a3c7aabf19653ae74d31777fce8d61e2bbdd4db14d80883aa995bd'
DAYS=[1,7,45,90]
def require(ok, msg):
    if not ok: raise ValueError(msg)
def parse(raw,schema):
    o=json.loads(raw);require(o['schema']==schema and sha(o['payload'].encode())==o['sha256'],'envelope checksum/schema');s=json.loads(o['payload']);require(s['schema']==schema,'payload schema');return s
def ids(rows):
    a=[x['id'] for x in rows];require(all(isinstance(x,str) and x for x in a) and len(a)==len(set(a)),'unique identity');return set(a)
def check(h,c,day,row):
    l=json.loads(h['life']);people=l['people'];pids=ids(people);cog=l['cognition'];live=ids([p for p in cog['people'] if p['alive']]);ids(cog['people']);require(pids==live,'cognition identity');e=h['economy'];require(pids==set(e['wallets']),'wallet identity');require(pids==set(h['society']['trust']),'trust identity');require(h['revision']==c['revision']==l['revision']==day*1440,'revision');require(int(cog['tick'])==int(l['startTick'])+h['revision']*60000000,'clock');require(len(people)==l['initial']['population']+l['counts']['births']-l['counts']['deaths']==row['population'],'population');require(l['counts']['births']==row['births'] and l['counts']['deaths']==row['deaths'],'life counts');require(e['counts']['trades']==row['trades'],'trade count');require(all(p['cellId'] in h['cells'] for p in people),'region');require(all(math.isfinite(p[k]) and p[k]>=0 for p in people for k in ['waterM3','foodKgC']),'physical stocks');money=[*e['wallets'].values(),*[f['cash'] for f in e['firms'].values()],e['bank']['reserve'],e['government']];require(all(type(x) is int and x>=0 for x in money) and sum(money)==e['issued'],'currency');edges=h['society']['edges'];require(all(x['a'] in pids and x['b'] in pids and x['a']!=x['b'] for x in edges),'edge endpoints');ek=[(x['a'],x['b'],x['kind']) for x in edges];require(len(ek)==len(set(ek)),'duplicate edges');hh=collections.defaultdict(set)
    for p in people:hh[p['household']].add(p['cellId'])
    return dict(day=day,revision=h['revision'],worldId=cog['worldId'],tick=cog['tick'],population=len(pids),regions=dict(collections.Counter(p['cellId'] for p in people)),households=len(hh),crossRegionHouseholds=sum(len(v)>1 for v in hh.values()),edges=len(edges),currency=e['issued'],births=l['counts']['births'],deaths=l['counts']['deaths'],trades=e['counts']['trades'],memoryRecords=sum(len(p.get('memory',[])) for p in cog['people']),personWaterM3=math.fsum(p['waterM3'] for p in people),personFoodKgC=math.fsum(p['foodKgC'] for p in people))
def main(path):
    require(sha(Path(path).read_bytes())==PIN,'archive SHA256');
    with zipfile.ZipFile(path) as z:
        require(z.testzip() is None,'CRC');summary=json.loads(z.read('summary.json'));daily=json.loads(z.read('daily.json'));require(len(daily)==90 and [x['day'] for x in daily]==list(range(1,91)),'daily coverage');require(summary['kind']=='P03_SOA_LONG_PASS' and summary['final']==daily[-1],'summary final');rows=[]
        for m in summary['checkpoints']:
            day=m['day'];hr=z.read(f'human-{day}.json');cr=z.read(f'control-{day}.json');require(sha(hr)==m['humanHash'] and sha(cr)==m['controlHash'] and len(hr)==m['humanBytes'] and len(cr)==m['controlBytes'],'summary checkpoint hash/size');h=parse(hr,'ws-p03-soa-boundary-a-v1');c=parse(cr,'ws-w11-natural-control-v1');rows.append(check(h,c,day,daily[day-1]))
        require([r['day'] for r in rows]==DAYS,'checkpoint coverage')
        print(json.dumps(dict(archiveSha256=PIN,checkpoints=rows,scope='read-only structural audit; no engine restore or conversion',sourceCommit='5aa3cffd6e78b3154f8802ea5a8162fbed5509a1'),indent=2,ensure_ascii=False))
if __name__=='__main__': main(sys.argv[1])
