"""Portable synthetic CI fixture. No private archive or engine import."""
import importlib.util,json,hashlib,struct,copy
from pathlib import Path
s=importlib.util.spec_from_file_location('native_view',Path(__file__).with_name('native-view.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
l={'revision':2,'startTick':'0','initial':{'population':2},'counts':{'births':0,'deaths':0},'people':[{'id':'H1','household':'G0','cellId':'A','waterM3':0.0000001,'foodKgC':0},{'id':'H2','household':'G0','cellId':'B','waterM3':0,'foodKgC':0.0025999999999977747}],'cognition':{'worldId':'smoke:world','tick':'120000000','people':[{'id':'H1','alive':True,'memory':[{'tick':'60000000','kind':'rest'}]},{'id':'H2','alive':True,'memory':[]}]}}
h={'schema':m.SCHEMA,'revision':2,'cells':{'A':{},'B':{}},'economy':{'wallets':{'H1':7,'H2':8},'firms':{'A':{'cash':3},'B':{'cash':4}},'bank':{'reserve':5},'government':6,'issued':33},'society':{'trust':{'H1':500,'H2':600},'edges':[{'a':'H1','b':'H2','kind':'household','trust':0}]}}
def build(h,l):
    h=copy.deepcopy(h);h['life']=json.dumps(l);p=json.dumps(h);raw=json.dumps({'schema':m.SCHEMA,'payload':p,'sha256':hashlib.sha256(p.encode()).hexdigest()}).encode();return raw,hashlib.sha256(raw).hexdigest()
def reject(f):
    try:f()
    except ValueError:return
    raise AssertionError('unexpected acceptance')
raw,pin=build(h,l);v=m.NativeView(raw,pin);key=lambda k,i:m.native_key(v.world,k,i)
assert v.raw()==raw and v.summary()['population']==2 and v.summary()['issuedCurrency']==33
print('PASS portable native fixture and exact raw bytes')
assert v.household(key('household','G0'))['regions']==['A','B'] and v.household(key('household','G0'))['walletSumView']==15
print('PASS cross-region group view without separate asset pool')
p=v.person(key('person','H2'));assert p['quantities']['food']['binary64BE']==struct.pack('>d',l['people'][1]['foodKgC']).hex() and not p['quantities']['food']['exactIntegerTarget']
assert m.decode_key(key('person','H2'))==(v.world,'person','H2')
p['relations'].clear();assert len(v.person(key('person','H2'))['relations'])==1
print('PASS native precision, scoped identity and detached results')
bad=copy.deepcopy(h);bad['economy']['wallets']['H1']+=1;reject(lambda:m.NativeView(*build(bad,l)))
reject(lambda:m.NativeView(raw+b' ',pin));reject(lambda:v.person(m.native_key('wrong','person','H1')));reject(lambda:m.strict_json('{"a":1,"a":2}'))
print('PASS malformed and divergent source rejected')
print('TESTS 4')
