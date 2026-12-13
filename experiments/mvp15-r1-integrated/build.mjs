import fs from 'node:fs';
import assert from 'node:assert/strict';
const root='experiments/mvp15-r1-integrated/';
function once(s,a,b){assert.equal(s.split(a).length,2,'R1_ANCHOR '+a);return s.replace(a,()=>b)}
let s=fs.readFileSync('experiments/mvp15-p07-session/session.mjs','utf8');
s=once(s,'invention=null}={})','invention=null,pool=null}={})');
s=once(s,' function advance(expectedRevision){',' async function advance(expectedRevision){');
const a='const nextAlive=living(next),nextPop=buildPopulation(next),nextCells=new Map(next.life.people.map(p=>[p.id,p.cellId])),views=new Map(),nextSpace=space?advanceSpace(space,world,next):null,nextPsyche=psyche?advanceMind(psyche,world,next,contexts):null,nextPlans=plans?advancePlans(plans,world,next):null,nextLearning=learned?advanceLearning(learned,psyche,world,next,space):null,nextContracts=contracts?advanceContracts(contracts,world,next,nextLearning,settled):null;';
const b=`const nextAlive=living(next),nextPop=buildPopulation(next),nextCells=new Map(next.life.people.map(p=>[p.id,p.cellId])),views=new Map();
   let nextSpace=null,nextPsyche=null,nextPlans=null,nextLearning=null,nextContracts=null;
   if(pool){
    const jobs=[];
    if(space)jobs.push({kind:'space',args:[space,world,next]});
    if(psyche)jobs.push({kind:'mind',args:[psyche,world,next,contexts]});
    if(plans)jobs.push({kind:'plans',args:[plans,world,next]});
    if(learned)jobs.push({kind:'learning',args:[learned,psyche,world,next,space]});
    const r=await pool.batch('post-settlement',jobs,world.revision);
    nextSpace=r.space??null;nextPsyche=r.mind??null;nextPlans=r.plans??null;nextLearning=r.learning??null;
    if(contracts)nextContracts=(await pool.batch('learning-to-contracts',[{kind:'contracts',args:[contracts,world,next,nextLearning,settled]}],world.revision)).contracts;
   }else{
    nextSpace=space?advanceSpace(space,world,next):null;nextPsyche=psyche?advanceMind(psyche,world,next,contexts):null;nextPlans=plans?advancePlans(plans,world,next):null;nextLearning=learned?advanceLearning(learned,psyche,world,next,space):null;nextContracts=contracts?advanceContracts(contracts,world,next,nextLearning,settled):null;
   }`;
s=once(s,a,b);
fs.writeFileSync(root+'session.generated.mjs',s,{flag:'wx'});
let c=fs.readFileSync('experiments/mvp15-a2-native-authority/coordinator.mjs','utf8');
c="import {openSession as openParallel} from './session.generated.mjs';\n"+c;
c=once(c,'export async function open(raw,{allowResearch=false}={})','export async function open(raw,{allowResearch=false,pool=null}={})');
c=once(c,'const sess=x.mode===\'research\'?await research(x.native):native;',`ok(!pool||x.mode==='exact','PARALLEL_RESEARCH_NOT_APPROVED');
   const v=x.native;
   const sess=x.mode==='research'?await research(v):pool?await openParallel(v.world,{mode:'sensed',sidecar:v.sidecar,spatial:{save:v.spatial},psychology:{save:v.psychology},planning:{save:v.planning},learning:{save:v.learning},cooperation:{save:v.cooperation},invention:{save:v.invention},pool}):native;`);
c=once(c,'{result:sess.advance(x.revision),metrics:null}','{result:await sess.advance(x.revision),metrics:null}');
fs.writeFileSync(root+'coordinator.generated.mjs',c,{flag:'wx'});
console.log('R1_NATIVE_BUILD_PASS');
