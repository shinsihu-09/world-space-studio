// Independently written scalar oracle. Every person acts in increasing numeric ID order.
export function expand(s){
 const people=[];for(const g of s.groups)for(let i=g.start;i<g.end;i++){const {start,end,...v}=structuredClone(g);people.push({id:i,...v})}
 return {tick:s.tick,people,regions:structuredClone(s.regions),events:structuredClone(s.events),counts:{...s.counts},estate:{...s.estate},archive:[],nextId:s.nextId};
}
export function scalar(s){
 const t=++s.tick;
 while(s.events[0]?.tick===t){let e=s.events.shift();if(e.kind==='shock')s.regions[e.region].risk=e.risk;else if(e.kind==='birth'){s.people.push({id:s.nextId++,region:e.region,age:0,skill:0,income:0,wallet:0,deposit:0,food:0,water:0,health:1000,hunger:0,thirst:0,plan:'rest',nextPlan:t,pinned:false,history:[]});s.counts.birth++}else{const p=s.people.find(p=>p.id===e.id);if(p)p.pinned=e.kind==='focus'}}
 const live=[];
 for(const p of s.people){
  const r=s.regions[p.region];
  if(p.nextPlan<=t){p.plan=p.age===0||p.health<500?'rest':'work';p.nextPlan=t+60;s.counts.plans++}
  let a=p.plan==='work'?'work':'rest';
  if(p.hunger>=6){if(p.food>0)a='eat';else if(p.wallet>0)a='buyFood'}
  if(p.thirst>=4){if(p.water>0)a='drink';else if(p.wallet>0)a='buyWater'}
  if(r.risk>=700)a='move';
  let yes=true;
  if(a==='work')yes=r.cash>0;else if(a==='buyFood')yes=r.food>0;else if(a==='buyWater')yes=r.water>0;
  s.counts[a]++;if(!yes)s.counts.denied++;
  p.hunger=Math.min(1000,p.hunger+1);p.thirst=Math.min(1000,p.thirst+1);
  if(yes)switch(a){
   case 'work':r.cash--;p.wallet++;break;
   case 'buyWater':p.wallet--;p.water++;r.cash++;r.water--;break;
   case 'buyFood':p.wallet--;p.food++;r.cash++;r.food--;break;
   case 'drink':p.water--;p.thirst=Math.max(0,p.thirst-5);s.counts.consumedWater++;break;
   case 'eat':p.food--;p.hunger=Math.max(0,p.hunger-7);s.counts.consumedFood++;break;
   case 'move':p.region=(p.region+1)%100;p.nextPlan=t+1;break;
  }
  p.health=Math.max(0,Math.min(1000,p.health-(p.thirst>20?10:0)-(p.hunger>30?5:0)+(yes&&a==='rest'&&p.thirst<=20&&p.hunger<=30?1:0)));
  p.history.push([t,a,yes]);if(p.history.length>8)p.history.shift();
  if(p.health===0){s.counts.death++;for(const f of ['wallet','deposit','food','water'])s.estate[f]+=p[f];s.archive.push(p)}else live.push(p);
 }s.people=live;return s;
}
export function compareState(assert,compressed,scalarState){
 assert.equal(compressed.tick,scalarState.tick);assert.equal(compressed.nextId,scalarState.nextId);assert.deepEqual(compressed.regions,scalarState.regions);assert.deepEqual(compressed.counts,scalarState.counts);assert.deepEqual(compressed.estate,scalarState.estate);assert.deepEqual(compressed.events,scalarState.events);
 function rows(groups){const a=[];for(const g of groups)for(let id=g.start;id<g.end;id++){const {start,end,...p}=g;a.push({id,...p})}return a}
 assert.deepEqual(rows(compressed.groups),scalarState.people);assert.deepEqual(rows(compressed.archive).sort((a,b)=>a.id-b.id),scalarState.archive.toSorted((a,b)=>a.id-b.id));
}
