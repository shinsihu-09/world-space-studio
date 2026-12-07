#!/usr/bin/env python3
"""E-only evidence audit; not an integration engine or new approved common contract."""
import argparse, hashlib, json, math, pathlib, zipfile, datetime, html, unittest
PINS={
 'F05-flow':('WS-E-F05-GR4J-transfer-20261207.zip','3548473744371972d1b855bbaaff048ef25bd5f8edb12bd763ef2823a228bef5','1c7a44dynuWwxV1X1u1l4j7oX2IGLq3l9'),
 'F05-soil':('WS-E-F05-028-independent-2024.zip','9ed4b9ba6f7ae1d5a46f4ed1aac07ca7441cdf160fdaf535fa733c3876a25ba6','1sCJ6gzELZTD9GT3nql3iujSluwssaTIH'),
 'F06':('WS-E-F06-HEAT-MIX-20261207.zip','5247ed5c3bc7c0048deb93e75cc1986a394366bf6f2610f98e4a017d04eed1f1','1vpQLQnRS2ydfiXSGISRuCIHE1oUiwLfj'),
 'F07':('WS-E-MINIMUM-006V-recovery-evidence.zip','500dc3ed773094e3e38939df24d8b309ca91f5df8e830c2daddcbf29c8a5f8f6','1B6rfkex7PWu5XZZazI16vOPaugjKcL4c'),
 'F09-terrain':('WS-E-F09-TERRAIN-20261207.zip','294b40179245f06cbdb2637517b7a5bfefc7872097f92703d819291caf499f0a','18LfIPfQ2Kp1wWqWb3BKVnL__9A-pUWnO'),
 'F09-hydraulic':('WS-E-F09-HYDRAULIC-20261207.zip','fe6f790e78621e92e4d9b5f82e26647f008f8606415ba88ada8bf49951cab811','1VnoHbVOSJRLTrMazYqk2rN9Q1j6hz8f-'),
 'F09-fire':('WS-E-F09-SPATIAL-20261207.zip','bf28d1cc8e1dc3ef09143f410eb4684b10eb291abfd943bb8eab5b8b1c3f6e93','1TmeM7wt1bzxQ0zMxdtZUmuBKXe4Fudog'),
 'F09-health':('WS-E-F09-HEALTH-20261207.zip','40bc7e4d5b1b621237e9e35644756a566284608a97d192c4107cd2f1ae41389c','1Sth7n7opgEqAySACCXCw3OpPu9ZviGpx'),
 'F09-compound':('WS-E-F09-COMPOUND-20261207.zip','c45c4d5a9f89fdc1123264d5ac2e728042a342a47a5e51719a9b4dffbd96bf0d','1dgrfW4nJrZ0DR9RZZCjj2Zz9KIyRNokc'),
 'H-handoff':('WS-H-H12-001-handoff.zip','43ce4f1809375bb392ac1f59638960beb5e2893f6dc3aefb465b03a241b4c9c4','1HW-w4_NQuJISZKQqlUKF5X9-VpfMClmD'),
 'baseline':('WS-E-NATURAL-001-validation.zip','24d6b76989b8ebae8f32f6502b9b0930f6c62941a3223902d2afd7b02b1f150d','1FqiTaf1Ck3D_wRJSOIo0bdtq_gKed_bJ')}

def checked_zip(path,expected):
    raw=path.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=expected: raise ValueError(f'SHA mismatch: {path.name}')
    z=zipfile.ZipFile(path)
    if z.testzip() is not None: raise ValueError(f'CRC: {path.name}')
    if len(z.namelist())!=len(set(z.namelist())): raise ValueError('duplicate members')
    for p in z.namelist():
        q=pathlib.PurePosixPath(p)
        if q.is_absolute() or '..' in q.parts: raise ValueError('unsafe member')
    return z

def read(z,name): return json.loads(z.read(name))
def nonnegative(x):
    if isinstance(x,bool) or not isinstance(x,(int,float)) or not math.isfinite(x) or x<0:raise ValueError('invalid quantity')
    return x

def mm_to_m3(depth,area): return nonnegative(depth)*nonnegative(area)/1000

def gc_m2_to_kgc(stock,area):return nonnegative(stock)*nonnegative(area)/1000

def salt_mass(mass,salinity):
    mass=nonnegative(mass);salinity=nonnegative(salinity)
    if salinity>1000:raise ValueError('salinity exceeds mass fraction')
    salt=mass*salinity/1000
    return {'waterKg':mass-salt,'saltKg':salt}

def supports_overlap(a,b):
    if not all(x.get(k) is not None for x in (a,b) for k in ('grid','start','end','mode')):return False
    return a['grid']==b['grid'] and a['mode']==b['mode'] and max(a['start'],b['start'])<min(a['end'],b['end'])

def receipt_compatible(a,b):
    # Only preflight checks. No authorisation, transaction or actual state write.
    required=('worldId','cellId','tick','revision','unit','stockOwner','mode')
    return all(k in a and k in b and a[k] is not None and a[k]==b[k] for k in required)

def allowed(stages,authorised_i):return bool(authorised_i and len(stages)==5 and all(s['formal']=='ACCEPTED' for s in stages))

def audit(root,source):
    zs={};archives={}
    try:
        for k,(name,digest,drive) in PINS.items():
            path=root/name;z=checked_zip(path,digest);zs[k]=z
            archives[k]={'file':name,'bytes':path.stat().st_size,'sha256':digest,'members':len(z.namelist()),'driveId':drive,'crc':'PASS'}
        flow=read(zs['F05-flow'],'report.json');soil=read(zs['F05-soil'],'e-f05-independent-2024/report.json')
        ocean=read(zs['F06'],'report.json');ocean_in=read(zs['F06'],'input.json');plant=read(zs['F07'],'summary.json')
        terrain=read(zs['F09-terrain'],'report.json');hyd=read(zs['F09-hydraulic'],'results/report.json');fire=read(zs['F09-fire'],'summary.json');health=read(zs['F09-health'],'results/summary.json');compound=read(zs['F09-compound'],'results/summary.json');h=read(zs['H-handoff'],'handoff.json')
        # F08 evidence is the exact pinned GitHub readback summary plus one actual source replay, not a new archive.
        f08=source['F08']; assert f08['rows']==16 and f08['allNormalPredZero'] and f08['day1ReplayExact']
        assert source['main']==h['main']=='c51399b8b3a3bea56bd936c83bc8a2c7a3bad26d'
        assert flow['selected']['gauge']==terrain['geometry']['site']==hyd['geometry']['site']
        assert hyd['geometry']==terrain['geometry']
        m=flow['models']['GR4J']['all2001_13'];p=next(x for x in soil['results'] if x['depth']==50)
        assert not flow['screen']['all2001_13']['absoluteBiasBelow20Percent'] and not soil['allDepthsPass']
        oceanrows=[]
        for month in (1,7):
            a=next(x for x in ocean['rows'] if x['month']==month and not x['heat'] and x['K']==0)
            b=next(x for x in ocean['rows'] if x['month']==month and x['heat'] and x['K']==.0001)
            oceanrows.append({'month':month,'priorMaet':a['maeT'],'combinedMaet':b['maeT'],'priorMaes':a['maeS'],'combinedMaes':b['maeS']})
        assert all(x['combinedMaet']>x['priorMaet'] for x in oceanrows)
        assert ocean['restoreExact'] and ocean['baselineExact'] and compound['restoreExact'] and health['restoreExact'] and hyd['checkpointExact']
        assert all(x==0 for x in health['maxResidual'].values())
        assert h['formal_pass']==0 and h['formal_total']==12
        assert plant['sharedLedgerPlantNPerC']==.03 and source['F08']['contract']['organicCNP']['N']==.05
        a={'grid':'USGS-02128000','start':'2000-01-01','end':'2014-01-01','mode':'observed forcing'}
        b={'grid':'GODAS-Pacific-151.5E','start':'2023-01-01','end':'2023-09-01','mode':'reanalysis'}
        c={'grid':'Durham-11-W-point','start':soil['start'][:10],'end':soil['end'][:10],'mode':'station'}
        stages=[
          {'id':'F05','formal':'BLOCKED','numericEvidence':'PASS in pinned tests','remaining':'Independent 50/100cm soil and matched basin water balance','metrics':{'flowNSE':m['nse'],'flowBiasPercent':m['biasPercent'],'depth50HybridRMSE':p['hybrid']['rmseVwc'],'depth50PersistenceRMSE':p['persistence']['rmseVwc'],'soilAllDepthsPass':soil['allDepthsPass']}},
          {'id':'F06','formal':'BLOCKED','numericEvidence':'PASS in pinned tests','remaining':'Independent heat/freshwater/vertical observations; coherent land–coast forcing','metrics':oceanrows},
          {'id':'F07','formal':'BLOCKED','numericEvidence':'26 archived recovery cases; not new solver runs','remaining':'Independent early growth and plant nitrogen time series; explicit variable stoichiometry','metrics':{'savedCases':plant['uniqueSavedCases'],'newSolverRunsIn006V':plant['newSolverRuns'],'fixedPlantNPerC':plant['sharedLedgerPlantNPerC']}},
          {'id':'F08','formal':'BLOCKED','numericEvidence':'16 saved 90-day cases checked; one source day exact','remaining':'Matched absorbed PAR, biomass, respiration and reaeration; normal survival','metrics':{'cases':f08['rows'],'normalPredatorsAllExtinct':f08['allNormalPredZero'],'maxResidual':f08['maxResidual']}},
          {'id':'F09','formal':'BLOCKED','numericEvidence':'PASS in isolated disturbance and drainage tests','remaining':'F05–08 acceptance, coherent native 30/90/365-day run, field water level/geometry/roughness and 3-climate validation','metrics':{'terrainJaccard':terrain['geometry']['polygonJaccard'],'hydraulicNSE':hyd['candidate']['metrics']['NSE'],'hydraulicRMSE':hyd['candidate']['metrics']['RMSEm3s'],'priorRMSE':hyd['previous']['metrics']['RMSEm3s'],'compoundCases':compound['cases'],'healthCases':health['cases']}}
        ]
        checks=[
          {'edge':'F05 → F06','status':'BLOCKED','reason':'Space/time mismatch; no coastal receiver mapping or freshwater/heat source contract','match':supports_overlap(a,b)},
          {'edge':'F05 soil → F05 basin / F07','status':'BLOCKED','reason':'Point station and separate period cannot be interpreted as basin stock; no conservative overlap mapping','match':supports_overlap(a,c)},
          {'edge':'F07 → F08 / F09','status':'BLOCKED','reason':'Fixed 0.03 vs 0.05 kgN/kgC: copying 1 kgC creates 0.02 kgN unless explicit source and sink are defined','nitrogenDifferenceKgPerKgC':source['F08']['contract']['organicCNP']['N']-plant['sharedLedgerPlantNPerC']},
          {'edge':'F08 → F09 health','status':'BLOCKED','reason':'F08 fractional expected counts vs F09 integer counts; different grids; no cohort mapping or common owner'},
          {'edge':'Native clock → F05–F09','status':'BLOCKED','reason':'Existing native core STEP=60 seconds, END=5 days; independent daily and hourly models need authorized scheduling and longer forcing coverage','nativeStepSeconds':60,'nativeWindowDays':5},
          {'edge':'F09 → H','status':'BLOCKED','reason':'F09 not accepted; H handoff isolated and actual common writer not designated; old E pin not latest'}
        ]
        assert checks[0]['match'] is False and checks[1]['match'] is False
        assert not allowed(stages,False) and not allowed(stages,True)
        return {'schema':'e-preflight-evidence-v1','scope':'Read-only archived evidence audit and unapproved compatibility proposal; no actual coupled simulation or new scientific acceptance','source':source,'archives':archives,'archiveCount':len(archives),'memberCount':sum(x['members'] for x in archives.values()),'stages':stages,'interfaces':checks,'operatingGate':'BLOCKED','formalCount':'4/24 (unchanged official record)','environmentFormal':'0/5','human':{'candidate':h['candidate'],'internal':f"{h['internal_pass']}/{h['internal_total']}",'formal':f"{h['formal_pass']}/{h['formal_total']}",'handoffEcoPin':h['eco_ledger_sha'],'h12':h['h12']},'next':'Do not repeat synthetic tuning. Obtain matched independent observations, resolve actual common contract via designated owner, preserve operating version.'}
    finally:
        for z in zs.values():z.close()

class Tests(unittest.TestCase):
    def test_area(self):self.assertEqual(mm_to_m3(10,100),1)
    def test_carbon(self):self.assertEqual(gc_m2_to_kgc(50,100),5)
    def test_salt(self):self.assertEqual(salt_mass(1000,35),{'waterKg':965,'saltKg':35})
    def test_invalid(self):
        for x in (-1,float('nan'),float('inf'),True):
            with self.assertRaises(ValueError):mm_to_m3(x,100)
    def test_salinity(self):
        with self.assertRaises(ValueError):salt_mass(1,1001)
    def test_support(self):
        a={'grid':'test','mode':'synthetic','start':'2020-01-01','end':'2020-02-01'}
        self.assertTrue(supports_overlap(a,a));self.assertFalse(supports_overlap(a,{**a,'grid':'other'}));self.assertFalse(supports_overlap(a,{**a,'start':'2020-02-01'}));self.assertFalse(supports_overlap(a,{}))
    def test_receipt(self):
        a={'worldId':'test','cellId':'a','tick':'60000000','revision':2,'unit':'kg','stockOwner':'E','mode':'synthetic'}
        self.assertTrue(receipt_compatible(a,a))
        for k in a:self.assertFalse(receipt_compatible(a,{**a,k:None}))
        self.assertFalse(receipt_compatible(a,{**a,'revision':1}));self.assertFalse(receipt_compatible(a,{**a,'unit':'g'}))
    def test_gate(self):
        a=[{'formal':'ACCEPTED'}]*5
        self.assertTrue(allowed(a,True));self.assertFalse(allowed(a,False));self.assertFalse(allowed(a[:4],True));self.assertFalse(allowed(a[:4]+[{'formal':'BLOCKED'}],True))
    def test_bad_archive(self):
        import tempfile
        with tempfile.TemporaryDirectory() as t:
            p=pathlib.Path(t)/'bad.zip';p.write_bytes(b'bad')
            with self.assertRaises(ValueError):checked_zip(p,'0'*64)
            with self.assertRaises(FileNotFoundError):checked_zip(p.with_name('missing.zip'),'0'*64)

def main():
    if not __debug__:raise SystemExit("Assertions required; optimized mode forbidden")
    p=argparse.ArgumentParser();p.add_argument('archive_directory',type=pathlib.Path);p.add_argument('source_readback',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);p.add_argument('--request-formal',action='store_true');a=p.parse_args()
    tests=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests))
    if not tests.wasSuccessful():raise SystemExit(1)
    r=audit(a.archive_directory,json.loads(a.source_readback.read_text()));r['unitTestGroups']=tests.testsRun
    a.output.mkdir(parents=True,exist_ok=True);(a.output/'report.json').write_text(json.dumps(r,indent=2,ensure_ascii=False,allow_nan=False)+'\n')
    print(json.dumps({'archives':r['archiveCount'],'members':r['memberCount'],'tests':tests.testsRun,'operatingGate':r['operatingGate']},ensure_ascii=False))
    if a.request_formal:raise SystemExit(3)
if __name__=='__main__':main()
