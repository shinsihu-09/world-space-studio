"""Select a measured W02 worker count for the current module benchmark only."""
import json,sys,statistics as st
from pathlib import Path
for p in Path(sys.argv[1]).glob('cells-*.log'):
 rows=[json.loads(x) for x in p.read_text().splitlines()]
 assert len(rows)==9 and len({x['digest'] for x in rows})==1
 med={}
 for n in [1,2,4]:
  runs=[x for x in rows if x['count']==n]
  assert len(runs)==3 and all(len(set(x['threads']))==n for x in runs)
  med[n]={k:st.median(x[k] for x in runs) for k in ['wall','critical','overhead']}
 winner=min(med,key=lambda k:med[k]['wall'])
 print(json.dumps(dict(scenario=rows[0]['scenario'],medians=med,selected=winner)))
