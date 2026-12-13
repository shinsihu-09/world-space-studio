import {B,K,fs,assert,read,sha,cases,check} from './base.mjs';
import {residentSession as session} from './resident.mjs';
const n=+process.argv[2],sessions=[];
async function open(raw){const k=await session(raw,n);sessions.push(k);return k;}
async function pair(raw,ticks,label){
 const k=await open(raw),b=await K.restore(raw);
 b.run(ticks);await k.run(ticks);const s=await k.save();assert(s===await b.save(),label);
 const next=await open(s);await next.run(1);b.run(1);assert(await next.save()===await b.save());
 console.log(JSON.stringify({n,label,ticks,hash:sha(s),next:sha(await next.save())}));
 const snapshot=k.snapshot();await next.close();await k.close();return snapshot;
}
try{
 for(const c of cases){
  const raw=read(c),k=await open(raw),b=await K.restore(raw),hashes=[];
  for(let i=1;i<=60;i++){
   b.run(1);await k.run(1);const s=await k.save();assert(s===await b.save(),c+' '+i);hashes.push(sha(s));
  }
  const checked=check(k,parseInt(c));await k.close();
  for(const i of [1,2,7,12,24,60]){
   const p=await open(raw);await p.run(i);assert(sha(await p.save())===hashes[i-1]);await p.close();
  }
  console.log(JSON.stringify({n,c,hashes,check:checked,prefix:[1,2,7,12,24,60]}));
 }
 if(fs.existsSync('p04-data/90.json')){
  const raw=read('90');assert.equal(sha(raw),'acc5e8dc7da92d4f0f1c573ac573982db8846eae6dded3cb1b91830c55761c4f');
  const w=await pair(raw,1,'day90');assert.equal(w.revision,129601);
  assert(await B.save(w)===await B.save(B.advance(await B.restore(raw))));
  await pair(await B.save(w),1,'day90-next');
 }
 let birth=await K.restore(await B.save(B.createVillage(10)));for(let i=0;i<6;i++)birth.run(i===5?239:240);
 assert.equal((await pair(await birth.save(),3,'birth')).life.counts.births,1);
 const w=B.advanceBatch(B.createVillage(100),60),p=w.life.people.find(x=>x.foodKgC>0),q=w.life.cognition.people.find(x=>x.id===p.id);
 w.life.sites.find(x=>x.id===p.cellId).waterM3-=.001;p.waterM3+=.001;
 q.health=.001;q.thirst=1;q.h07.water.initial+=20;q.h07.water.deficit+=20;
 const z=await pair(await B.save(w),60,'death');assert.equal(z.life.counts.deaths,1);assert(!z.society.edges.some(e=>[e.a,e.b].includes(p.id)));
 const u=B.createVillage(100,'shortage'),v=await pair(await B.save(u),60,'move');
 assert(v.life.counts.moves>0&&v.h10.governance.relationsRemoved>0&&v.h10.governance.relationsAdded>u.h10.governance.relationsAdded);
 console.log(JSON.stringify({n,ok:true,count:sessions.length}));
}finally{for(const k of sessions)await k.close()}
