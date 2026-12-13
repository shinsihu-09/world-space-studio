"""Read-only P03 native identity/quantity view. No B005 state conversion or writes."""
import json, hashlib, math, struct, zipfile, importlib.util
from pathlib import Path
from collections import defaultdict
from copy import deepcopy

_spec=importlib.util.spec_from_file_location('p03audit',Path(__file__).with_name('p03-audit.py'))
_a=importlib.util.module_from_spec(_spec);_spec.loader.exec_module(_a)
PIN=_a.PIN
SOURCE='5aa3cffd6e78b3154f8802ea5a8162fbed5509a1'
SCHEMA='ws-p03-soa-boundary-a-v1'
MAX=64*1024*1024

def require(b,msg):
    if not b: raise ValueError(msg)
def strict_json(raw):
    def pairs(items):
        d={}
        for k,v in items:
            require(k not in d,'DUPLICATE_JSON_KEY');d[k]=v
        return d
    def bad(n): raise ValueError('NONFINITE_JSON')
    return json.loads(raw,object_pairs_hook=pairs,parse_constant=bad)
def text_id(v):
    require(isinstance(v,str) and 0<len(v)<=256,'IDENTITY')
    return v

def native_key(world,kind,identity):
    """Reversible scoped identity, not a B numeric ID allocation."""
    require(kind in ('person','household','region','firm'),'KIND')
    return 'p03:'+kind+':'+text_id(world).encode('utf-8').hex()+':'+text_id(identity).encode('utf-8').hex()
def decode_key(key):
    require(isinstance(key,str) and len(key)<=5000,'KEY')
    try:
        p,k,w,i=key.split(':'); world=bytes.fromhex(w).decode('utf-8'); ident=bytes.fromhex(i).decode('utf-8')
    except (ValueError,UnicodeError) as e: raise ValueError('KEY') from e
    require(p=='p03' and native_key(world,k,ident)==key,'KEY')
    return world,k,ident

def quantity(v,unit):
    require(type(v) in (int,float) and math.isfinite(v) and v>=0,'QUANTITY')
    require(unit in ('m3','kg_C'),'UNIT')
    f=float(v); n,d=f.as_integer_ratio()
    # m3 -> mL is 10^6, kg_C -> mgC is 10^6. Keep native binary64;
    # no conversion or rounding. Report whether exact integer target exists.
    scaled=n*1_000_000
    return {'value':v,'unit':unit,'binary64BE':struct.pack('>d',f).hex(),'exactIntegerTarget':scaled%d==0}

class NativeView:
    __slots__=('__raw','__h','__life','__people','__cog','__groups','__regions','__edges','__world','__revision','__tick')
    def __init__(self,raw,expected_sha):
        require(type(raw) is bytes and len(raw)<=MAX,'SIZE_OR_TYPE');require(_a.sha(raw)==expected_sha,'SOURCE_HASH')
        envelope=strict_json(raw);require(envelope.get('schema')==SCHEMA and isinstance(envelope.get('payload'),str),'SCHEMA')
        require(_a.sha(envelope['payload'].encode())==envelope.get('sha256'),'PAYLOAD_HASH')
        h=strict_json(envelope['payload']);require(h.get('schema')==SCHEMA,'SCHEMA');life=strict_json(h['life']);cog=life['cognition']
        world=text_id(cog['worldId']); revision=h['revision'];tick=cog['tick']
        require(type(revision) is int and revision>=0 and revision==life['revision'],'REVISION')
        require(isinstance(tick,str) and tick.isdecimal() and int(tick)==int(life['startTick'])+revision*60_000_000,'CLOCK')
        people={};allc={};groups=defaultdict(list);regions=defaultdict(list);edges=defaultdict(list)
        for c in cog['people']:
            i=text_id(c['id']);require(i not in allc and type(c['alive']) is bool,'COGNITIVE_ID');allc[i]=c
        for p in life['people']:
            i=text_id(p['id']);require(i not in people and i in allc and allc[i]['alive'],'LIVE_ID');people[i]=p
            hh=text_id(p['household']);r=text_id(p['cellId']);require(r in h['cells'],'REGION');groups[hh].append(i);regions[r].append(i)
            quantity(p['waterM3'],'m3');quantity(p['foodKgC'],'kg_C')
        require(set(people)=={i for i,c in allc.items() if c['alive']}==set(h['economy']['wallets'])==set(h['society']['trust']),'IDENTITY_CROSSWALK')
        require(len(people)==life['initial']['population']+life['counts']['births']-life['counts']['deaths'],'POPULATION')
        seen=set()
        for e in h['society']['edges']:
            a,b=e['a'],e['b'];k=(a,b,e['kind']);require(a in people and b in people and a!=b and k not in seen,'RELATION');seen.add(k);edges[a].append(e);edges[b].append(e)
        money=[*h['economy']['wallets'].values(),*[f['cash'] for f in h['economy']['firms'].values()],h['economy']['bank']['reserve'],h['economy']['government']]
        require(all(type(n) is int and 0<=n<=2**53-1 for n in money) and sum(money)==h['economy']['issued'],'CURRENCY')
        self.__raw=raw;self.__h=h;self.__life=life;self.__people=people;self.__cog=allc;self.__groups=groups;self.__regions=regions;self.__edges=edges;self.__world=world;self.__revision=revision;self.__tick=tick
    @property
    def world(self): return self.__world
    @property
    def revision(self): return self.__revision
    @property
    def tick(self): return self.__tick
    def raw(self): return self.__raw # immutable original bytes, not a reconstructed save
    def keys(self): return tuple(native_key(self.world,'person',i) for i in self.__cog)
    def person(self,key):
        w,k,i=decode_key(key);require(w==self.world and k=='person','SCOPE')
        if i not in self.__cog:return None
        p=self.__people.get(i);c=self.__cog[i]
        result={'key':key,'nativeId':i,'alive':c['alive'],'person':deepcopy(p),'cognition':deepcopy(c),'wallet':self.__h['economy']['wallets'].get(i),'trust':self.__h['society']['trust'].get(i),'relations':deepcopy(self.__edges.get(i,[])),'householdKey':native_key(w,'household',p['household']) if p else None,'regionKey':native_key(w,'region',p['cellId']) if p else None,'quantities':{'water':quantity(p['waterM3'],'m3'),'food':quantity(p['foodKgC'],'kg_C')} if p else None}
        return result
    def household(self,key):
        w,k,i=decode_key(key);require(w==self.world and k=='household','SCOPE')
        if i not in self.__groups:return None
        ids=self.__groups[i];r=sorted({self.__people[p]['cellId'] for p in ids})
        return {'key':key,'nativeId':i,'members':[native_key(w,'person',p) for p in ids],'regions':r,'walletSumView':sum(self.__h['economy']['wallets'][p] for p in ids),'authority':'read-only aggregate, not separate assets'}
    def region(self,key):
        w,k,i=decode_key(key);require(w==self.world and k=='region','SCOPE')
        if i not in self.__h['cells']:return None
        return {'key':key,'nativeId':i,'members':[native_key(w,'person',p) for p in self.__regions.get(i,[])],'firm':deepcopy(self.__h['economy']['firms'].get(i)),'authority':'native read-only region'}
    def summary(self):
        quantities=[quantity(p[k],u) for p in self.__people.values() for k,u in [('waterM3','m3'),('foodKgC','kg_C')]]
        h=self.__h;live=len(self.__people)
        return {'worldId':self.world,'revision':self.revision,'tickUs':self.tick,'population':live,'cognitiveIdentities':len(self.__cog),'memoryRecords':sum(len(c.get('memory',[])) for c in self.__cog.values()),'households':len(self.__groups),'crossRegionHouseholds':sum(len({self.__people[p]['cellId'] for p in ids})>1 for ids in self.__groups.values()),'regions':{r:len(p) for r,p in self.__regions.items()},'relations':len(h['society']['edges']),'issuedCurrency':h['economy']['issued'],'nativeQuantityCount':len(quantities),'nonIntegralTargetCount':sum(not q['exactIntegerTarget'] for q in quantities),'sourceSha256':_a.sha(self.__raw),'scope':'read-only; no B numeric allocation, no state conversion, no physical validator rerun'}

def load_archive(path):
    p=Path(path);require(p.stat().st_size<=MAX,'ARCHIVE_SIZE');data=p.read_bytes();require(_a.sha(data)==PIN,'ARCHIVE_HASH')
    import io
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        require(z.testzip() is None,'CRC');summary=strict_json(z.read('summary.json'));daily=strict_json(z.read('daily.json'));require(len(daily)==90 and [x['day'] for x in daily]==list(range(1,91)) and summary['final']==daily[-1],'COVERAGE')
        views={}
        for m in summary['checkpoints']:
            day=m['day'];require(day not in views,'DUP_DAY');hr=z.read(f'human-{day}.json');cr=z.read(f'control-{day}.json')
            require(len(hr)==m['humanBytes'] and len(cr)==m['controlBytes'] and _a.sha(cr)==m['controlHash'],'CHECKPOINT_META')
            v=NativeView(hr,m['humanHash']);h=_a.parse(hr,SCHEMA);c=_a.parse(cr,'ws-w11-natural-control-v1');_a.check(h,c,day,daily[day-1]);views[day]=v
        require(list(views)==[1,7,45,90],'DAYS');return views

if __name__=='__main__':
    import sys
    vs=load_archive(sys.argv[1]);print(json.dumps({'sourceCommit':SOURCE,'archiveSha256':PIN,'checkpoints':[dict(day=d,**v.summary()) for d,v in vs.items()]},indent=2))
