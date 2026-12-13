import {Organization,Calendar} from './organization.mjs';
import {seedProfiles,validateSource,profileSummary} from '../mvp15-a2-native-input/profiles.mjs';
import {detailed,choose,receipt,validateDetail,detailSummary} from '../mvp15-a2-native-input/detail.mjs';
// Isolated D12 aggregate event-time model. Synthetic units, not native P03 authority.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const CLASSES=['B','M','S'].flatMap(s=>['L','LE','I','VI'].map(i=>s+'-'+i));
export const CAPS=Object.fromEntries(CLASSES.map((k,i)=>[k,[100000,20000,5000,2000,1000,500,200,50,10,5,2,1][i]]));
const SCHEMA='ws-d12-native-input-research-v1',MAX=1000000,REGIONS=8,MAX_TIME=525600;
const actions=['work','study','rest','drink','eat','buyWater','buyFood','move','shelter'];
const nat=x=>Number.isSafeInteger(x)&&x>=0,ok=(v,k)=>{if(!v)throw Error('D12_TIME_'+k)},hash=x=>createHash('sha256').update(x).digest('hex'),json=JSON.stringify;
const size=g=>g.hi-g.lo,low=g=>g.cls.endsWith('-L');
const fields=['wallet','food','water','hunger','thirst','fatigue','skill','acts','denied','moves','last','next'];
const safe=(a,b)=>{const x=a+b;ok(nat(x),'OVERFLOW');return x},mul=(a,b)=>{const x=a*b;ok(nat(x),'OVERFLOW');return x};
function random(seed,id){let x=(seed^Math.imul(id+1,0x9e3779b1))>>>0;x=Math.imul(x^(x>>>16),0x85ebca6b);return (x^(x>>>13))>>>0}
function role(cls){return cls.endsWith('-VI')?'leader':cls.endsWith('-I')?'manager':cls.endsWith('-LE')?'worker':'citizen'}
function ledger(s){let cash=0,food=s.counts.foodConsumed,water=s.counts.waterConsumed,n=0;
 for(const g of s.groups){const k=size(g);n=safe(n,k);cash=safe(cash,mul(k,g.wallet));food=safe(food,mul(k,g.food));water=safe(water,mul(k,g.water))}
 for(const r of s.regions){cash=safe(cash,r.cash);food=safe(food,r.food);water=safe(water,r.water)}
 return {population:n,cash,food,water}
}
export function validate(s){
 ok(s?.schema===SCHEMA&&nat(s.seed)&&nat(s.time)&&s.time<=MAX_TIME&&nat(s.population)&&s.population>=100&&s.population<=MAX&&['normal','shortage'].includes(s.scenario),'STATE');
 ok(Array.isArray(s.groups)&&s.groups.length<=MAX&&Array.isArray(s.regions)&&s.regions.length===REGIONS&&Array.isArray(s.controls)&&s.controls.length<=32,'SHAPE');
 let end=0,acts=0,denied=0,moves=0;
 for(const g of s.groups){ok(g.lo===end&&nat(g.hi)&&g.hi>g.lo&&g.hi<=s.population&&CLASSES.includes(g.cls)&&CLASSES.includes(g.home)&&size(g)<=CAPS[g.cls]&&(low(g)||size(g)===1)&&nat(g.region)&&g.region<REGIONS&&fields.every(f=>nat(g[f]))&&g.last<=s.time&&g.next>s.time&&g.next>g.last&&g.denied<=g.acts&&g.moves<=g.acts&&g.role===role(g.cls)&&[null,...actions].includes(g.lastKind),'GROUP');
 validateDetail(g);end=g.hi;acts=safe(acts,mul(size(g),g.acts));denied=safe(denied,mul(size(g),g.denied));moves=safe(moves,mul(size(g),g.moves))}
 ok(end===s.population,'COVERAGE');for(const r of s.regions)ok(['cash','food','water','risk'].every(k=>nat(r[k]))&&r.risk<=10,'REGION');
 ok(['foodConsumed','waterConsumed','accepted','denied','moves','focus','release','shocks',...actions].every(k=>nat(s.counts[k])),'COUNTS');
 ok(s.counts.accepted+s.counts.denied===acts&&s.counts.denied===denied&&s.counts.moves===moves&&actions.reduce((a,k)=>a+s.counts[k],0)===acts,'ACTION_LEDGER');
 validateSource(s);assert.deepEqual(ledger(s),s.initial);
 let t=s.time;for(const e of s.controls){ok(nat(e.time)&&e.time>s.time&&e.time>=t&&e.time<=MAX_TIME,'CONTROL_CLOCK');t=e.time;
 if(e.kind==='nativeSignal')ok(nat(e.region)&&e.region<REGIONS&&nat(e.risk)&&e.risk<=10&&typeof e.school==='boolean'&&e.sourceRevision===s.nativeSource.finalRevision&&e.time===e.sourceRevision,'NATIVE_SIGNAL');else if(e.kind==='shock')ok(nat(e.region)&&e.region<REGIONS&&nat(e.risk)&&e.risk<=10,'SHOCK');else ok(['focus','release'].includes(e.kind)&&nat(e.id)&&e.id<s.population,'FOCUS')}
 return s
}
export function opening(n,scenario='normal',seed=37,bundle,feed=true){
 ok(nat(n)&&n>=100&&n<=MAX&&nat(seed)&&['normal','shortage'].includes(scenario),'OPEN');
 const independent=Math.max(1,Math.floor(n/900)),medium=Math.max(1,Math.floor(n*.02)),small=Math.max(1,Math.floor(n*.005));
 const counts=Object.fromEntries(CLASSES.map(c=>[c,c.endsWith('-L')?(c==='B-L'?n-9*independent-medium-small:c==='M-L'?medium:small):independent]));
 let at=0;const groups=[],regions=Array.from({length:REGIONS},()=>({cash:0,food:0,water:0,risk:0}));
 for(const cls of CLASSES){let remaining=counts[cls];while(remaining){const k=Math.min(remaining,cls.endsWith('-L')?CAPS[cls]:1),z=random(seed,at),region=groups.length%REGIONS;
 const g={lo:at,hi:at+k,cls,home:cls,role:role(cls),region,wallet:20+z%21,food:scenario==='normal'?3:1,water:scenario==='normal'?4:1,hunger:z%31,thirst:(z>>>8)%31,fatigue:(z>>>16)%61,skill:z%20,acts:0,denied:0,moves:0,last:0,next:1+z%20,lastKind:null};
 groups.push(g);at+=k;remaining-=k;const r=regions[region];r.cash+=k*120;r.food+=k*(scenario==='normal'?30:3);r.water+=k*(scenario==='normal'?40:4)
 }}
 const counts0=Object.fromEntries(['foodConsumed','waterConsumed','accepted','denied','moves','focus','release','shocks',...actions].map(k=>[k,0]));
 const s={schema:SCHEMA,time:0,population:n,scenario,seed,groups,regions,counts:counts0,controls:[{time:180,kind:'focus',id:5},{time:360,kind:'shock',region:0,risk:9},{time:540,kind:'shock',region:0,risk:0},{time:720,kind:'release',id:5}],initial:null};
 seedProfiles(s,bundle,feed);s.initial=ledger(s);return validate(s)
}
function nextDelay(g){
 const cadence=g.cls.endsWith('-VI')?15:g.cls.endsWith('-I')?30:g.cls.endsWith('-LE')?60:120;
 const bounds=[cadence];if(g.thirst<60)bounds.push(60-g.thirst);if(g.hunger<90)bounds.push(90-g.hunger);if(g.fatigue<180)bounds.push(180-g.fatigue);
 return Math.max(1,Math.min(...bounds))
}
function transition(s,g,t){
 ok(t>g.last&&t===g.next,'TRANSITION_CLOCK');const k=size(g),dt=t-g.last,r=s.regions[g.region],target=(g.region+1)%REGIONS;
 g.hunger=safe(g.hunger,dt);g.thirst=safe(g.thirst,dt);g.fatigue=safe(g.fatigue,dt);
 let action,accepted=true,q=null;
 if(detailed(g)){q=choose(g,s.regions,t);action=q.action}
 else if(r.risk>=7){action=s.regions[target].risk<7?'move':'shelter'}
 else if(g.thirst>=60)action=g.water>0?'drink':'buyWater';
 else if(g.hunger>=90)action=g.food>0?'eat':'buyFood';
 else if(g.fatigue>=180)action='rest';
 else {const age=g.profile.ageDays+Math.floor(t/1440);action=age<6570?(age>=2190&&r.school?'study':'rest'):'work'}
 const qty=q?.quantity??1,amount=mul(k,qty);
 if(action==='drink'){ok(g.water>=qty,'DRINK_BALANCE');g.water-=qty;g.thirst=Math.max(0,g.thirst-120*qty);s.counts.waterConsumed=safe(s.counts.waterConsumed,amount)}
 else if(action==='eat'){ok(g.food>=qty,'EAT_BALANCE');g.food-=qty;g.hunger=Math.max(0,g.hunger-180*qty);s.counts.foodConsumed=safe(s.counts.foodConsumed,amount)}
 else if(action==='buyWater'||action==='buyFood'){const f=action==='buyWater'?'water':'food',price=f==='water'?1:2*qty;accepted=g.wallet>=price&&r[f]>=amount;if(accepted){g.wallet-=price;r.cash=safe(r.cash,mul(k,price));r[f]-=amount;g[f]+=qty}}
 else if(action==='work'){accepted=r.cash>=k;if(accepted){r.cash-=k;g.wallet++;g.skill++;g.fatigue+=4}}
 else if(action==='study'){const age=g.profile.ageDays+Math.floor(t/1440);ok(age>=2190&&age<6570&&r.school,'STUDY_ELIGIBILITY');g.skill++;g.fatigue+=2;g.studyEvents++}
 else if(action==='rest'||action==='shelter')g.fatigue=Math.max(0,g.fatigue-240);
 else if(action==='move'){g.region=target;g.moves++;s.counts.moves=safe(s.counts.moves,k)}
 g.acts++;g.denied+=Number(!accepted);s.counts[action]=safe(s.counts[action],k);s.counts[accepted?'accepted':'denied']=safe(s.counts[accepted?'accepted':'denied'],k);
 if(q)receipt(g,q,accepted,t);g.lastKind=action;g.last=t;g.next=t+nextDelay(g)
}
const before=(a,b)=>a.t<b.t||a.t===b.t&&a.id<b.id||a.t===b.t&&a.id===b.id&&a.token<b.token;
class Heap{a=[];push(x){let i=this.a.length;this.a.push(x);while(i){let p=(i-1)>>1;if(!before(x,this.a[p]))break;this.a[i]=this.a[p];i=p;this.a[i]=x}}peek(){return this.a[0]}pop(){const a=this.a,x=a[0],last=a.pop();if(a.length){let i=0;a[0]=last;for(;;){let l=i*2+1;if(l>=a.length)break;let j=l+1<a.length&&before(a[l+1],a[l])?l+1:l;if(!before(a[j],last))break;a[i]=a[j];i=j;a[i]=last}}return x}}
function equalState(a,b){const {lo:x,hi:y,...p}=a,{lo:u,hi:v,...q}=b;return json(p)===json(q)}
export function advance(previous,target,method='heap',{fail=false}={}){
 validate(previous);ok(nat(target)&&target>previous.time&&target<=MAX_TIME&&['heap','scan','calendar'].includes(method),'TARGET');
 const s=structuredClone(previous),groups=new Map(s.groups.map(g=>[g.lo,g])),regionIndex=Array.from({length:REGIONS},()=>new Set()),heap=new Heap(),tokens=new Map(),calendar=method==='calendar'?new Calendar():null,org=new Organization(method);let serial=0;
 const stats={groupTransitions:0,individualTransitions:0,personActions:0,queuePops:0,stalePops:0,scanChecks:0,controlEvents:0,invalidatedGroups:0,splits:0,merges:0,eventInstants:0,minuteVisits:0};
 function schedule(g,t){g.next=t;const token=++serial;tokens.set(g.lo,token);if(method==='heap')heap.push({t,id:g.lo,token});else if(calendar)calendar.schedule(g.lo,t)}
 function add(g){ok(!groups.has(g.lo),'ADD');groups.set(g.lo,g);regionIndex[g.region].add(g.lo);schedule(g,g.next)}
 function remove(g){groups.delete(g.lo);regionIndex[g.region].delete(g.lo);tokens.delete(g.lo);if(calendar)calendar.cancel(g.lo)}
 for(const g of groups.values()){regionIndex[g.region].add(g.lo);schedule(g,g.next)}
 function locate(id){for(const g of groups.values())if(g.lo<=id&&id<g.hi)return g;throw Error('D12_TIME_ID')}
 function invalidate(g,t){if(g.last<t){schedule(g,t);stats.invalidatedGroups++}}
 function control(e,t){
  stats.controlEvents++;
  if(e.kind==='nativeSignal'){const r=s.regions[e.region];const changed=r.risk!==e.risk||r.school!==e.school;r.risk=e.risk;r.school=e.school;s.counts.nativeSignals++;if(changed)for(const id of regionIndex[e.region])invalidate(groups.get(id),t);return}
  if(e.kind==='shock'){s.regions[e.region].risk=e.risk;s.counts.shocks++;for(const id of regionIndex[e.region])invalidate(groups.get(id),t);return}
  let g=locate(e.id);
  if(e.kind==='focus'){ok(low(g),'FOCUS_CLASS');remove(g);if(g.lo<e.id)add({...g,hi:e.id});const one={...g,lo:e.id,hi:e.id+1,cls:'S-VI',role:'leader'};add(one);invalidate(one,t);if(e.id+1<g.hi)add({...g,lo:e.id+1});s.counts.focus++;stats.splits++}
  else{ok(size(g)===1&&g.cls==='S-VI','RELEASE_CLASS');g.cls=g.home;g.role=role(g.cls);invalidate(g,t);s.counts.release++;
   const left=[...groups.values()].find(x=>x.hi===g.lo),right=groups.get(g.hi);
   if(left&&size(left)+size(g)<=CAPS[g.cls]&&equalState(left,g)){remove(left);remove(g);g={...left,hi:g.hi};add(g);stats.merges++}
   if(right&&size(right)+size(g)<=CAPS[g.cls]&&equalState(right,g)){remove(g);remove(right);g={...g,hi:right.hi};add(g);stats.merges++}
  }
 }
 function execute(g,t){const old=g.region;transition(s,g,t);if(old!==g.region){regionIndex[old].delete(g.lo);regionIndex[g.region].add(g.lo)}stats[low(g)?'groupTransitions':'individualTransitions']++;stats.personActions+=size(g);schedule(g,g.next)}
 function processControls(t){while(s.controls[0]?.time===t)control(s.controls.shift(),t)}
 function clean(){while(heap.peek()&&tokens.get(heap.peek().id)!==heap.peek().token){heap.pop();stats.queuePops++;stats.stalePops++}}
 if(method==='heap'){
  let lastInstant=-1;
  for(;;){clean();const t=Math.min(heap.peek()?.t??Infinity,s.controls[0]?.time??Infinity);if(t>target)break;
   if(t!==lastInstant){stats.eventInstants++;lastInstant=t}org.begin(t);org.run('control',()=>{processControls(t);clean()});
   const due=org.run('select',()=>{const ids=[];while(heap.peek()?.t===t){const e=heap.pop();stats.queuePops++;const g=groups.get(e.id);ok(g&&tokens.get(e.id)===e.token&&g.next===t,'QUEUE');ids.push(g);clean()}return ids});
   org.run('commit',()=>{for(const g of due)execute(g,t)})
  }
 }else{
  for(let t=previous.time+1;t<=target;t++){stats.minuteVisits++;const controls=s.controls[0]?.time===t;org.begin(t);org.run('control',()=>processControls(t));
   const due=org.run('select',()=>{if(calendar)return calendar.take(t).map(id=>{const g=groups.get(id);ok(g&&g.next===t,'CALENDAR');return g});const a=[];for(const g of groups.values()){stats.scanChecks++;if(g.next===t)a.push(g);else ok(g.next>t,'MISSED')}return a.sort((a,b)=>a.lo-b.lo)});
   if(controls||due.length)stats.eventInstants++;org.run('commit',()=>{for(const g of due)execute(g,t)})
  }
 }
 s.time=target;s.groups=[...groups.values()].sort((a,b)=>a.lo-b.lo);if(fail)throw Error('D12_TIME_INJECTED');validate(s);
 ok(stats.personActions===s.counts.accepted+s.counts.denied-previous.counts.accepted-previous.counts.denied,'ACTIVITY');return {state:s,stats:{...stats,organization:org.report(),calendar:calendar?.report()??null}}
}
export function summary(s){validate(s);const classes=Object.fromEntries(CLASSES.map(k=>[k,{population:0,units:0,active:0}]));let active=0,individual=0,grouped=0;
 for(const g of s.groups){const k=size(g),c=classes[g.cls];c.population+=k;c.units++;c.active+=g.acts>0?k:0;active+=g.acts>0?k:0;if(low(g))grouped+=k;else individual+=k}
 return {population:s.population,time:s.time,active,grouped,individual,units:s.groups.length,classes,counts:{...s.counts},detail:detailSummary(s),profiles:profileSummary(s),ledger:ledger(s),scope:'isolated synthetic-unit aggregate model; not native full human AI'}
}
export function person(s,id){ok(nat(id)&&id<s.population,'ID');let lo=0,hi=s.groups.length;while(lo<hi){const m=(lo+hi)>>1;if(s.groups[m].hi<=id)lo=m+1;else hi=m}const g=s.groups[lo];ok(g&&g.lo<=id,'ID');return {...g,id}}
export function save(s){validate(s);const payload=json(s);return json({payload,sha256:hash(payload)})}
export function restore(raw){ok(typeof raw==='string'&&Buffer.byteLength(raw)<=64*1024*1024,'SAVE_SIZE');const e=JSON.parse(raw);ok(typeof e.payload==='string'&&hash(e.payload)===e.sha256,'HASH');return validate(JSON.parse(e.payload))}
