import assert from 'node:assert/strict';import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';import {join} from 'node:path';
import * as B from '../w09-recovery/generated/world-p03.mjs';
import {nativeDiagnostics,selectDomain} from './contract.mjs';
import {buildPopulation,nativeKey} from '../mvp15-p05-native-integration/population-index.mjs';
import {openSession} from '../mvp15-p07-session/session.mjs';
import * as A from '../../b007/experiments/mvp15-p05-parallel/authority.mjs';
import {SocialPopulation} from '../../b007/experiments/mvp15-p05-parallel/social.mjs';
import {observe} from '../../b007/experiments/mvp15-p05-parallel/population.mjs';
const out='gate-evidence';mkdirSync(out,{recursive:true});const mode=process.argv[2],rows=[];
const key=(w,id)=>({namespace:'P03_NATIVE',worldId:w.life.cognition.worldId,agentId:id});
function locate(d,n){for(const e of readdirSync(d,{withFileTypes:true})){const p=join(d,e.name);if(e.isDirectory()){const f=locate(p,n);if(f)return f}else if(e.name===n)return p}}
if(mode==='native'){
 for(const day of [1,7,45,90]){
  const path=locate('archived','human-'+day+'.json');assert(path);const raw=readFileSync(path,'utf8'),w=await B.restore(raw),d=nativeDiagnostics(w),p=buildPopulation(w),m=B.metrics(w);
  const actual=w.life.cognition.people.filter(x=>x.alive),ids=new Set(actual.map(x=>x.id));assert.equal(d.population,actual.length);assert.equal(d.issued,m.economy.issued);assert.equal(d.cashOwners.reduce((n,r)=>n+r.cash,0),m.economy.issued);assert.equal(d.income.status,'unavailable-full-person-income');
  const sum=d.joint.reduce((n,r)=>n+r.count,0);assert.equal(sum,actual.length);const k=nativeKey(d.worldId,'person',actual[0].id),row=p.person(k);assert.deepEqual(row.cognition,actual[0]);assert.throws(()=>p.person(nativeKey('foreign','person',actual[0].id)));assert.throws(()=>p.person('b007:0'));
  const next=B.advance(w),dn=nativeDiagnostics(next);assert.equal(dn.revision,d.revision+1);assert.equal(await B.save(w),raw);assert(Object.isFrozen(d.cashOwners));rows.push({day,population:d.population,jointBins:d.joint.length,cashOwners:d.cashOwners.length,issued:d.issued,exactNative:true,readOnly:true});
 }
 const n={worldId:'p03',kind:'native'},s={worldId:'fixture',kind:'synthetic'};assert.equal(selectDomain({namespace:'P03_NATIVE',worldId:'p03'},{native:n,synthetic:s}),n);assert.throws(()=>selectDomain({namespace:'B007_SYNTHETIC',worldId:'p03'},{native:n,synthetic:s}));assert.throws(()=>selectDomain({namespace:'P03_NATIVE',worldId:'p03',convert:true},{native:n,synthetic:s}));
}else if(mode==='synthetic'){
 for(const seed of [1,2,3]){
  const init=A.opening(10000,1000,seed),p=new SocialPopulation(init),start=observe(init.base),origin=p.snapshot();
  function step(kind,params){const c=p.command(kind,params),before=p.snapshot();const r=p.apply(c);const after=p.audit();assert.deepEqual(p.apply(c).receipt,r.receipt);assert.deepEqual(p.snapshot(),after);assert.equal(after.base.revision,before.base.revision+1);return after}
  step('createOwner',{id:'h',type:'household',region:0});step('join',{person:0,owner:'h'});step('fund',{person:0,owner:'h',field:'wallet',amount:3});
  step('split',{id:1,n:17});step('merge',{id:1});step('move',{id:1,region:2});step('trade',{id:1,to:1001,field:'wallet',amount:5});
  step('exactBirth',{parent:0});step('link',{from:0,to:10000,type:'parent'});step('exactDeath',{person:0,beneficiary:'h'});
  const after=p.audit(),o=observe(after.base);assert.deepEqual(o.assets,start.assets);assert.equal(o.population,start.population);assert.equal(p.archive(0).person.start,0);assert.equal(p.archive(0).beneficiary,'h');assert.equal(p.lookup(0),null);assert(p.lookup(10000));assert.equal(Object.values(o.joint).reduce((n,v)=>n+v,0),o.population);
  const raw=A.save(after),restored=new SocialPopulation(A.restore(raw));assert.deepEqual(restored.audit(),after);const invalid=p.command('trade',{id:1,to:1001,field:'wallet',amount:Number.MAX_SAFE_INTEGER});assert.throws(()=>p.apply(invalid));assert.deepEqual(p.audit(),after);assert.deepEqual(origin,init);rows.push({seed,commands:after.base.revision,assets:o.assets,population:o.population,archive:true,rollback:true});
 }
}else if(mode==='p07'){
 const initial=B.createVillage(100,'shortage','normal','normal','infrastructure','adaptive','normal',1),raw=await B.save(initial),s=await openSession(raw),id=initial.life.people.find(p=>p.cellId==='A').id,h=s.bind(key(initial,id));
 s.advance(0);const view=h.read(),saved=await s.save();assert(view.feedback&&view.decisionEvidence);s.revoke(h);assert.throws(()=>h.read());const rebound=s.bind(key(initial,id)).read();
 // A newly issued capability must not replay a prior generation's event/receipt.
 const replay=Boolean(rebound.feedback||rebound.decisionEvidence||rebound.social);assert.deepEqual(await s.save(),saved);
 rows.push({check:'capability-reissue-no-replay',pass:!replay,actualReplay:replay,revision:rebound.revision});
 const resumed=await openSession(saved.world,{sidecar:saved.sidecar});const fresh=resumed.bind(key(initial,id)).read();assert.equal(fresh.feedback,null);assert.equal(fresh.decisionEvidence,null);rows.push({check:'restore-reissue',pass:true});
 const absent=await openSession(raw,{mode:'sensed'});const ah=absent.bind(key(initial,id));absent.advance(0);assert.equal(ah.read().decisionEvidence.position,null);assert.equal(ah.read().decisionEvidence.status,'unknown');rows.push({check:'missing-geometry-fails-closed',pass:true,actualNativeGeometry:false});
}else throw Error('MODE');
const result={status:'GATE_AUDIT_RESULT',mode,rows,passed:rows.every(x=>x.pass!==false)};writeFileSync(out+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));if(!result.passed)process.exitCode=1;
