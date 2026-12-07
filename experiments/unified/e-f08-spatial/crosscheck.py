"""Independent archive-level checks on daily arrays, not a separate transport implementation."""
import json,pathlib,numpy as np
p=pathlib.Path('evidence');r=json.loads((p/'report.json').read_text());max_cnp=0.;max_oxy=0.;max_component=0.;max_component_o2=0.;checked=0
for regime in r['masks']:
    a=np.load(p/(regime+'.npz'));c=a['counts'];cnp=a['CNP'];do=a['do'];mig=a['migration'];v=np.array(r['volumesM3'])
    assert c.shape==(84,91,6,2) and c.dtype.kind in 'iu' and np.min(c)>=0 and np.min(cnp)>=0 and np.min(do)>=0
    assert np.array_equal(c.sum(axis=2),np.broadcast_to(c[:,0].sum(axis=1)[:,None],(84,91,2)))
    assert np.all(np.diff(mig,axis=1)>=0)
    max_cnp=max(max_cnp,float(np.max(np.abs(cnp.sum(axis=2)-cnp[:,0].sum(axis=1)[:,None]))))
    max_oxy=max(max_oxy,float(np.max(np.abs((do*v/1000).sum(axis=2)-(do[:,0]*v/1000).sum(axis=1)[:,None]))))
    groups=[list(range(6))] if regime=='open' else [[0,1,2],[3,4,5]] if regime=='fragmented' else [[i] for i in range(6)]
    for g in groups:
        x=c[:,:,g].sum(axis=2);assert np.array_equal(x,np.broadcast_to(x[:,0,None],x.shape))
        x=cnp[:,:,g].sum(axis=2);max_component=max(max_component,float(np.max(np.abs(x-x[:,0,None]))))
        x=(do[:,:,g]*v[g]/1000).sum(axis=2);max_component_o2=max(max_component_o2,float(np.max(np.abs(x-x[:,0,None]))))
    for i,row in enumerate(x for x in r['cases'] if x['regime']==regime):
        assert np.array_equal(c[i,0],row['initialCounts']) and np.array_equal(c[i,-1],row['finalCounts']) and np.array_equal(mig[i,-1],row['movesTotal'])
        for e,on in enumerate(r['masks'][regime]):
            if not on:assert not np.any(row['movesByEdge'][e]) and not np.any(row['passiveNetKg'][e]) and not np.any(row['animalNetKg'][e])
    checked+=84*91
assert max(max_cnp,max_oxy,max_component,max_component_o2)<=1e-10
out={'dailySnapshots':checked,'countAndConnectivityExact':True,'globalCNPMaxKg':max_cnp,'globalO2MaxKg':max_oxy,'componentCNPMaxKg':max_component,'componentO2MaxKg':max_component_o2,'independentArchiveCheck':True};(p/'crosscheck.json').write_text(json.dumps(out));print(out)
