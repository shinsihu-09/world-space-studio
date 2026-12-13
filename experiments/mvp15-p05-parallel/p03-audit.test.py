import importlib.util, sys, json, zipfile, copy, hashlib
from pathlib import Path
spec=importlib.util.spec_from_file_location('audit',Path(__file__).with_name('p03-audit.py'));a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
path=Path(sys.argv[1]);before=a.sha(path.read_bytes())
with zipfile.ZipFile(path) as z:
    h=a.parse(z.read('human-90.json'),'ws-p03-soa-boundary-a-v1');c=a.parse(z.read('control-90.json'),'ws-w11-natural-control-v1');row=json.loads(z.read('daily.json'))[-1]
    r=a.check(h,c,90,row);assert r['population']==1001 and r['crossRegionHouseholds']==500
    print('PASS archived day90 preserves identity, household mismatch exposed')
    def reject(name,fn):
        try:fn()
        except ValueError:print('PASS',name);return
        raise AssertionError(name)
    raw=json.loads(z.read('human-90.json'));raw['sha256']='0'*64;reject('invalid payload checksum',lambda:a.parse(json.dumps(raw),raw['schema']))
    bad=copy.deepcopy(h);bad['economy']['wallets']['H1']+=1;reject('currency drift',lambda:a.check(bad,c,90,row))
    bad=copy.deepcopy(h);bad['society']['edges'][0]['a']='ABSENT';reject('unknown relation endpoint',lambda:a.check(bad,c,90,row))
    bad=copy.deepcopy(h);l=json.loads(bad['life']);l['cognition']['tick']='1';bad['life']=json.dumps(l);reject('clock mismatch',lambda:a.check(bad,c,90,row))
assert a.sha(path.read_bytes())==before;print('PASS evidence remains unchanged');print('TESTS 6')
