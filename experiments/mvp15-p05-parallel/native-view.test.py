import sys,json,zipfile,hashlib,struct,importlib.util,copy,tempfile
from pathlib import Path
spec=importlib.util.spec_from_file_location('native_view',Path(__file__).with_name('native-view.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
path=Path(sys.argv[1]);before=m._a.sha(path.read_bytes());vs=m.load_archive(path);v=vs[90];count=0

def test(name,f):
    global count
    f();count+=1;print('PASS',name)
def reject(f):
    try:f()
    except ValueError:return
    raise AssertionError('accepted invalid input')
def raw_state(day):
    with zipfile.ZipFile(path) as z:raw=z.read(f'human-{day}.json')
    h=json.loads(json.loads(raw)['payload']);return raw,h,json.loads(h['life'])
def raw_check():
    for d,q in vs.items():
        raw,_,_=raw_state(d);assert q.raw()==raw and q.summary()['sourceSha256']==hashlib.sha256(raw).hexdigest()
test('four original checkpoint bytes exactly preserved',raw_check)
def all_people():
    for d,q in vs.items():
        _,h,l=raw_state(d);cog={c['id']:c for c in l['cognition']['people']};ps={p['id']:p for p in l['people']}
        incident={p:[] for p in ps}
        for e in h['society']['edges']:
            incident[e['a']].append(e);incident[e['b']].append(e)
        for k in q.keys():
            w,kind,i=m.decode_key(k);assert w==q.world and kind=='person';r=q.person(k)
            assert r['nativeId']==i and r['cognition']==cog[i] and r['person']==ps.get(i) and r['alive']==cog[i]['alive'];assert r['wallet']==h['economy']['wallets'].get(i) and r['trust']==h['society']['trust'].get(i) and r['relations']==incident.get(i,[])
        assert len(q.keys())==len(cog)
test('all 4004 native person rows including cognition, trust, wallet and edges exact',all_people)
def stable():
    keys=set(v.keys());assert all(set(q.keys())==keys for q in vs.values());assert m.native_key(v.world,'person','H1') in keys and m.native_key(v.world,'person','BORN-1') in keys;assert [q.revision for q in vs.values()]==[1440,10080,64800,129600]
    for s in [('world:한글','person','H:1'),('world:한글','household','H:1')]:assert m.decode_key(m.native_key(*s))==s
    assert m.native_key('a','person','same')!=m.native_key('b','person','same')!=m.native_key('b','household','same')
test('stable scoped reversible keys across four times and namespaces',stable)
def household():
    for d,q in vs.items():
        _,h,l=raw_state(d);groups={}
        for p in l['people']:groups.setdefault(p['household'],[]).append(p)
        assert len(groups)==500
        for i,ps in groups.items():
            o=q.household(m.native_key(q.world,'household',i));assert o['members']==[m.native_key(q.world,'person',p['id']) for p in ps] and o['regions']==['A','B'];assert o['walletSumView']==sum(h['economy']['wallets'][p['id']] for p in ps)
        assert sum(q.household(m.native_key(q.world,'household',i))['walletSumView'] for i in groups)==sum(h['economy']['wallets'].values())
test('all 2000 household rows preserve global cross-region membership and nonadditive balances',household)
def regions():
    for d,q in vs.items():
        _,h,l=raw_state(d);members=[]
        for i in ('A','B'):
            r=q.region(m.native_key(q.world,'region',i));ids=[p['id'] for p in l['people'] if p['cellId']==i];assert r['members']==[m.native_key(q.world,'person',p) for p in ids];assert r['firm']==h['economy']['firms'][i];members+=r['members']
        assert len(set(members))==len(members)==1001
        assert q.summary()['issuedCurrency']==h['economy']['issued']==2030000
test('eight native region views and firm assets preserved',regions)
def physical():
    for d,q in vs.items():
        _,_,l=raw_state(d);n=0
        for p in l['people']:
            r=q.person(m.native_key(q.world,'person',p['id']))
            for k,field,u in [('water','waterM3','m3'),('food','foodKgC','kg_C')]:
                a=r['quantities'][k];assert a['unit']==u and a['binary64BE']==struct.pack('>d',float(p[field])).hex() and struct.unpack('>d',bytes.fromhex(a['binary64BE']))[0]==p[field]
                num,den=float(p[field]).as_integer_ratio();assert a['exactIntegerTarget']==((num*10**6)%den==0);n+=not a['exactIntegerTarget']
        assert n==q.summary()['nonIntegralTargetCount']
    assert [q.summary()['nonIntegralTargetCount'] for q in vs.values()]==[130,136,65,61]
test('8008 quantities preserve native binary64 bits and exact integer eligibility',physical)
def detached():
    k=m.native_key(v.world,'person','H1');x=v.person(k);old=copy.deepcopy(x);x['person']['household']='fake';x['cognition']['memory'].clear();x['relations'].clear();assert v.person(k)==old
    g=m.native_key(v.world,'household','G0');y=v.household(g);y['members'].clear();assert len(v.household(g)['members'])==3
    r=m.native_key(v.world,'region','A');v.region(r)['firm'].clear();assert v.region(r)['firm']
test('detached queries do not mutate native data',detached)
def scope():
    assert v.person(m.native_key(v.world,'person','ABSENT')) is None and v.household(m.native_key(v.world,'household','ABSENT')) is None
    reject(lambda:v.person(m.native_key('other','person','H1')));reject(lambda:v.person(m.native_key(v.world,'household','G0')));reject(lambda:m.decode_key('p03:person:00:GG'))
test('unknown IDs and scope mismatches rejected or null',scope)
def tamper():
    raw,h,l=raw_state(90);reject(lambda:m.NativeView(raw+b' ',hashlib.sha256(raw).hexdigest()))
    o=json.loads(raw);o['sha256']='0'*64;changed=json.dumps(o).encode();reject(lambda:m.NativeView(changed,hashlib.sha256(changed).hexdigest()))
    reject(lambda:m.strict_json('{"id":"H1","id":"H2"}'));reject(lambda:m.strict_json('{"x":NaN}'));reject(lambda:m.quantity(-1,'m3'));reject(lambda:m.quantity(float('inf'),'kg_C'))
test('hash corruption, duplicate JSON keys and invalid quantities fail closed',tamper)
def modified(fn):
    _,h,l=raw_state(90);fn(h,l);h['life']=json.dumps(l,separators=(',',':'));payload=json.dumps(h,separators=(',',':'));raw=json.dumps({'schema':m.SCHEMA,'payload':payload,'sha256':hashlib.sha256(payload.encode()).hexdigest()}).encode();return raw,hashlib.sha256(raw).hexdigest()
def mismatches():
    for fn in [lambda h,l:l['people'].append(l['people'][0]),lambda h,l:h['economy']['wallets'].pop('H1'),lambda h,l:h['society']['edges'][0].update(a='ABSENT'),lambda h,l:l['cognition'].update(tick='1'),lambda h,l:h['economy']['wallets'].update(H1=h['economy']['wallets']['H1']+1)]:reject(lambda:m.NativeView(*modified(fn)))
test('semantically inconsistent recomputed envelopes rejected',mismatches)
def dead_fixture():
    # Synthetic negative/positive fixture only, not a claim about P03 archive deaths.
    def edit(h,l):
        l['people']=[p for p in l['people'] if p['id']!='H1'];next(c for c in l['cognition']['people'] if c['id']=='H1')['alive']=False;l['counts']['deaths']+=1;h['economy']['government']+=h['economy']['wallets'].pop('H1');h['society']['trust'].pop('H1');h['society']['edges']=[e for e in h['society']['edges'] if 'H1' not in (e['a'],e['b'])]
    q=m.NativeView(*modified(edit));r=q.person(m.native_key(q.world,'person','H1'));assert not r['alive'] and r['person'] is None and r['wallet'] is None and r['quantities'] is None and r['cognition']['memory'];assert q.summary()['population']==1000
    # No fabricated history or assets for dead identity.
test('synthetic deceased cognitive identity preserves only available source fields',dead_fixture)
def pinned():
    with tempfile.TemporaryDirectory() as tmp:
        p=Path(tmp)/'bad.zip';p.write_bytes(path.read_bytes()+b'X');reject(lambda:m.load_archive(p))
    assert m._a.sha(path.read_bytes())==before
    assert len(set(v.keys()))==1001
test('pinned ZIP rejected after alteration; original immutable',pinned)
print('TESTS',count)
