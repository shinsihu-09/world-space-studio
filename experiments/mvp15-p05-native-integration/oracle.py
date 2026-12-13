# Independent pinned B007 native-view crosscheck against archive results, no raw state exported.
import importlib.util, json, hashlib
from pathlib import Path
p=Path('b007/experiments/mvp15-p05-parallel/native-view.py')
spec=importlib.util.spec_from_file_location('b007native',p)
mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
r=json.loads(Path('p05-native-evidence/archive.json').read_text())
keys=['worldId','revision','tickUs','population','cognitiveIdentities','households','crossRegionHouseholds','regions','relations','issuedCurrency','nativeQuantityCount','nonIntegralTargetCount']
for row in r['results']:
 raw=Path(row['rawPath']).read_bytes()
 assert hashlib.sha256(raw).hexdigest()==row['sha']
 expected=mod.NativeView(raw,row['sha']).summary()
 for k in keys: assert expected[k]==row['summary'][k], (row['day'],k,expected[k],row['summary'][k])
print('B007_NATIVE_ORACLE_PASS', len(r['results']),len(keys)*len(r['results']))
