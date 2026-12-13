// Native population index: P03 remains sole state/transaction authority.
// No numeric crosswalk, rounding, new assets, or aggregate-agent approximation.
const check=(x,k)=>{if(!x)throw Error('P05_NATIVE_'+k)};
const nat=x=>Number.isSafeInteger(x)&&x>=0;
const text=x=>typeof x==='string'&&x.length>0&&x.length<=256;
const frozen=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(frozen);Object.freeze(x)}return x};
const copy=x=>frozen(structuredClone(x));
const kinds=new Set(['person','household','region','firm']);
export function nativeKey(world,kind,id){check(text(world)&&text(id)&&kinds.has(kind),'KEY');return 'p03:'+kind+':'+Buffer.from(world).toString('hex')+':'+Buffer.from(id).toString('hex')}
export function decodeKey(key){
 check(typeof key==='string'&&key.length<=5000,'KEY');
 const p=key.split(':');check(p.length===4&&p[0]==='p03'&&kinds.has(p[1])&&p.slice(2).every(x=>/^(?:[0-9a-f]{2})+$/.test(x)),'KEY');
 const world=Buffer.from(p[2],'hex').toString('utf8'),id=Buffer.from(p[3],'hex').toString('utf8');
 check(nativeKey(world,p[1],id)===key,'KEY');return {world,kind:p[1],id};
}
function quantity(v,unit){
 check(Number.isFinite(v)&&v>=0,'QUANTITY');
 const b=Buffer.alloc(8);b.writeDoubleBE(v);const bits=b.readBigUInt64BE(),e=Number((bits>>52n)&2047n),m=(bits&((1n<<52n)-1n))+(e?1n<<52n:0n),shift=e?e-1023-52:-1074;
 // Exact binary64 rational times 10^6, without converting the native stock.
 const exactIntegerTarget=shift>=0||(m*1000000n)%(1n<<BigInt(-shift))===0n;
 return frozen({value:v,unit,binary64BE:b.toString('hex'),exactIntegerTarget});
}
const add=(a,b)=>{check(nat(a)&&nat(b)&&nat(a+b),'WALLET');return a+b};
function push(map,key,value){let a=map.get(key);if(!a)map.set(key,a=[]);a.push(value)}
export function buildPopulation(w){
 const l=w.life,c=l.cognition,world=c.worldId,revision=w.revision;
 check(text(world)&&nat(revision)&&l.revision===revision&&BigInt(c.tick)===BigInt(l.startTick)+BigInt(revision)*60000000n,'CLOCK');
 const bodies=new Map(),minds=new Map(),groups=new Map(),regions=new Map(),edges=new Map(),seen=new Set(),cohort=new Map(),details=new Map();
 for(const m of c.people){check(text(m.id)&&!minds.has(m.id)&&typeof m.alive==='boolean','MIND');minds.set(m.id,m)}
 const live=[...minds.values()].filter(m=>m.alive);
 for(const id of Object.keys(w.cells))regions.set(id,[]);
 let walletSum=0,nonIntegralTargetCount=0;
 for(const p of l.people){
  check(text(p.id)&&!bodies.has(p.id)&&minds.has(p.id)&&regions.has(p.cellId)&&text(p.household),'BODY');bodies.set(p.id,p);
  const m=minds.get(p.id);if(!m.alive)continue;
  check(nat(w.economy.wallets[p.id])&&nat(w.society.trust[p.id]),'LIVE_AUTHORITY');
  const water=quantity(p.waterM3,'m3'),food=quantity(p.foodKgC,'kg_C');
  nonIntegralTargetCount+=Number(!water.exactIntegerTarget)+Number(!food.exactIntegerTarget);
  walletSum=add(walletSum,w.economy.wallets[p.id]);
  push(groups,p.household,p.id);regions.get(p.cellId).push(p.id);
  details.set(p.id,{water,food});
  // Read-only count partition; never substitutes for P03 individual computation.
  const age=p.ageDays<18*365?'minor':p.ageDays<65*365?'adult':'senior',health=m.health<.5?'low':'stable';
  push(cohort,JSON.stringify([p.cellId,age,health]),p.id);
 }
 check(live.every(m=>details.has(m.id))&&live.length===l.initial.population+l.counts.births-l.counts.deaths,'POPULATION');
 for(const e of w.society.edges){const k=JSON.stringify([e.a,e.b,e.kind]);check(bodies.has(e.a)&&bodies.has(e.b)&&e.a!==e.b&&!seen.has(k),'RELATION');seen.add(k);push(edges,e.a,e);push(edges,e.b,e)}
 const keys=(kind,id)=>nativeKey(world,kind,id);
 function scope(key,kind){const x=decodeKey(key);check(x.world===world&&x.kind===kind,'SCOPE');return x.id}
 function person(key){
  const id=scope(key,'person'),m=minds.get(id);if(!m)return null;
  const p=m.alive?bodies.get(id):null;
  return copy({key,nativeId:id,alive:m.alive,person:p,cognition:m,wallet:p?w.economy.wallets[id]:null,trust:p?w.society.trust[id]:null,relations:p?(edges.get(id)??[]):[],householdKey:p?keys('household',p.household):null,regionKey:p?keys('region',p.cellId):null,quantities:p?details.get(id):null});
 }
 function household(key){const id=scope(key,'household'),ids=groups.get(id);if(!ids)return null;
  return frozen({key,nativeId:id,members:ids.map(p=>keys('person',p)),regions:[...new Set(ids.map(p=>bodies.get(p).cellId))].sort(),walletSumView:ids.reduce((s,p)=>add(s,w.economy.wallets[p]),0),authority:'read-only aggregate, not separate assets'});
 }
 function region(key){const id=scope(key,'region'),ids=regions.get(id);if(!ids)return null;return copy({key,nativeId:id,members:ids.map(p=>keys('person',p)),firm:w.economy.firms[id]??null,authority:'native read-only region'})}
 const summary=frozen({worldId:world,revision,tickUs:c.tick,population:live.length,cognitiveIdentities:minds.size,births:l.counts.births,deaths:l.counts.deaths,households:groups.size,crossRegionHouseholds:[...groups.values()].filter(ids=>new Set(ids.map(id=>bodies.get(id).cellId)).size>1).length,regions:Object.fromEntries([...regions].map(([id,ids])=>[id,ids.length])),relations:w.society.edges.length,issuedCurrency:w.economy.issued,liveWalletSum:walletSum,nativeQuantityCount:live.length*2,nonIntegralTargetCount,exactActive:live.length,aggregateAgents:0,authority:'P03 exact; coordinator read-only indexed views'});
 const cohorts=frozen([...cohort].map(([key,ids])=>{const [region,age,health]=JSON.parse(key);return {region,age,health,count:ids.length}}));
 check(cohorts.reduce((s,r)=>s+r.count,0)===live.length,'PARTITION');
 return Object.freeze({summary:()=>summary,person,household,region,cohorts:()=>cohorts});
}
