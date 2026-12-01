// Original, bounded JS comparison model. No third-party code or paid API.
// Conversion 10 kcal/g C is a declared synthetic food-energy proxy, not measured diet composition.
// kcal accounting is diagnostic demand/ingestion, not a second physical energy pool.
export const SCHEMA='ws-h07-cognition-v1';
export const KINDS=['drink','eat','rest','work','seekWater','seekFood','shelter','observe','move','study'];
const check=(v,c)=>{if(!v)throw Error('H07_'+c);},nn=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0,int=x=>Number.isSafeInteger(x)&&x>=0,clamp=x=>Math.max(0,Math.min(1,x)),bound=(x,a,b)=>Math.max(a,Math.min(b,x)),sum=a=>a.reduce((x,y)=>x+y,0),hash=s=>[...s].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0);
const actions=()=>Object.fromEntries(KINDS.map(k=>[k,{success:1,failure:1,value:0}]));
export function initPerson(p,ageDays){const seed=hash(p.id),scale=ageDays<2190?.55:ageDays<6570?.8:1,initialKcal=p.hunger*2000*scale,initialL=p.thirst*1.5*scale,initialRest=p.fatigue*480;
 p.h07={scale,trait:{riskAversion:.6+(seed%11)*.08,patience:.65+((seed>>>4)%11)*.065},energy:{initial:initialKcal,spent:0,intake:0,surplus:0,deficit:initialKcal},water:{initial:initialL,spent:0,intake:0,surplus:0,deficit:initialL},rest:{initial:initialRest,spent:0,intake:0,surplus:0,deficit:initialRest},stress:0,satisfaction:.5,belief:actions(),memory:[],decision:null,steps:0,denials:0,reward:0,deathCause:null};return p;}
export function attach(t,mode='learned'){check(['rule','learned','adaptive'].includes(mode)&&!t.cognition.h07,'MODE');t.cognition.h07={schema:SCHEMA,mode,attachedTick:t.cognition.tick};const ages=new Map(t.people.map(p=>[p.id,p.ageDays]));for(const p of t.cognition.people)initPerson(p,ages.get(p.id));validateH07(t.cognition);return t;}
export function validateH07(s){check(s.h07?.schema===SCHEMA&&['rule','learned','adaptive'].includes(s.h07.mode)&&typeof s.h07.attachedTick==='string'&&/^\d+$/.test(s.h07.attachedTick)&&BigInt(s.h07.attachedTick)<=BigInt(s.tick),'SCHEMA');
 for(const p of s.people){const h=p.h07;check(h&&[.55,.8,1].includes(h.scale)&&nn(h.trait?.riskAversion)&&nn(h.trait?.patience)&&h.trait.riskAversion>=.6&&h.trait.riskAversion<=1.4&&h.trait.patience>=.65&&h.trait.patience<=1.3&&nn(h.stress)&&h.stress<=1&&nn(h.satisfaction)&&h.satisfaction<=1&&int(h.steps)&&int(h.denials)&&h.denials<=h.steps&&Number.isFinite(h.reward)&&[null,'energy','water','rest','combined'].includes(h.deathCause),'PERSON');
 for(const k of ['energy','water','rest']){const a=h[k];check(a&&['initial','spent','intake','surplus','deficit'].every(j=>nn(a[j]))&&Math.abs(a.initial+a.spent-a.intake+a.surplus-a.deficit)<=1e-6,'DEFICIT_LEDGER');}
 check(Object.keys(h.belief).length===KINDS.length&&KINDS.every(k=>{const b=h.belief[k];return int(b?.success)&&b.success>=1&&int(b.failure)&&b.failure>=1&&Number.isFinite(b.value)&&Math.abs(b.value)<=2;})&&sum(KINDS.map(k=>h.belief[k].success+h.belief[k].failure-2))===h.steps&&Array.isArray(h.memory)&&h.memory.length<=12&&h.memory.every(x=>KINDS.includes(x.kind)&&['A','B'].includes(x.site)&&typeof x.accepted==='boolean'&&Number.isFinite(x.reward)&&typeof x.reason==='string'&&typeof x.tick==='string'&&/^\d+$/.test(x.tick)&&BigInt(x.tick)<BigInt(s.tick)),'MEMORY');
 if(h.decision)check(KINDS.includes(h.decision.kind)&&Number.isFinite(h.decision.opportunity)&&h.decision.opportunity>=0&&h.decision.alternatives.length<=10&&h.decision.alternatives.every(x=>KINDS.includes(x.kind)&&Number.isFinite(x.score)&&Number.isFinite(x.expected)),'DECISION');
 }return s;}
// Public local posted quotes only, not access to private stocks or future receipts. One purchase is one commodity.
export function affordableLots(o){check(Array.isArray(o.marketQuotes)&&o.marketQuotes.length===2&&new Set(o.marketQuotes.map(q=>q.kind)).size===2&&int(o.cash)&&int(o.fee)&&o.marketQuotes.every(q=>['grain','animal'].includes(q.kind)&&nn(q.stockKgC)&&int(q.price)&&q.price>=1&&q.price<=30),'QUOTE');
 return Math.max(0,...o.marketQuotes.map(q=>{let n=Math.min(15,Math.floor(q.stockKgC/.0002),Math.floor(Math.max(0,o.cash-o.fee)/q.price),Math.floor((o.localFoodKgC??0)/.0002));while(n>0&&(n*.0002>q.stockKgC||n*.0002>(o.localFoodKgC??0)))n--;return n;}));}
function option(kind,base,amount=0,unit=null,extra={}){return {kind,base,amount,unit,...extra};}
export function rankH07(p,o,mode){const h=p.h07,energy=clamp(h.energy.deficit/(2000*h.scale)),water=clamp(h.water.deficit/(1.5*h.scale)),rest=clamp(h.rest.deficit/480),risk=o.risk??.5;
 const adaptive=mode==='adaptive',missing=[o.risk,o.localWaterM3,o.localFoodKgC].some(v=>v===null||v===undefined);
 const options=[option('rest',1.8*rest+.2*(1-p.health)),option('shelter',adaptive?2.4*Math.max(0,risk-.15):2.4*risk),option('observe',adaptive?(missing?.06:-.15):.06)];
 const portion=.003,waterPortion=.0003;
 const foodLots=Math.min(15,Math.floor((o.foodKgC??0)/.0002+1e-10));const eatLots=o.mealDemandLimited?Math.min(foodLots,Math.max(0,Math.floor((h.energy.deficit+1.25*h.scale)/2))):foodLots;if(eatLots>0)options.push(option('eat',2.7*energy,eatLots*.0002,'kg_C'));
 const drinkLots=Math.min(3,Math.floor((o.waterM3??0)/.0001+1e-10));if(drinkLots>0)options.push(option('drink',3.4*water,drinkLots*.0001,'m3'));
 const localLots=Math.min(15,Math.floor((o.localFoodKgC??0)/.0002+1e-10)),cashLots=o.cash===undefined?15:Math.floor(Math.max(0,o.cash-(o.fee??1))/Math.max(1,o.foodLotPrice??1)),availableLots=adaptive&&o.marketQuotes!==undefined?affordableLots(o):Math.min(localLots,cashLots),buyLots=o.mealDemandLimited?Math.min(availableLots,Math.max(0,Math.ceil((h.energy.deficit+60*1.25*h.scale)/2)-foodLots)):availableLots;
 if(buyLots>0&&foodLots<15)options.push(option('seekFood',2.15*energy+.15*(1-foodLots/15)-.12,buyLots*.0002,'kg_C'));
 const waterLots=Math.min(3,Math.floor((o.localWaterM3??0)/.0001+1e-10));if(waterLots>0&&drinkLots<3)options.push(option('seekWater',2.65*water-.08,waterLots*.0001,'m3'));
 if(o.ageDays>=6570&&(!o.jobOffer||o.jobOffer.open))options.push(option('work',.38+.12*p.skill+(o.cash===undefined?0:.85*clamp((60-o.cash)/60))-.5*risk+(o.jobOffer?(o.jobOffer.wage-2)*.06:0)));
 if(o.school&&o.ageDays>=2190&&o.ageDays<6570)options.push(option('study',.35+.15*(1-p.skill)));
 if(o.neighbor&&risk>o.neighbor.risk+.2)options.push(option('move',3*(risk-o.neighbor.risk),1,'edge',{destination:o.neighbor.cellId}));
 return options.map(x=>{const b=h.belief[x.kind],prob=b.success/(b.success+b.failure),recent=h.memory.slice(-5).filter(m=>m.kind===x.kind&&m.site===o.cellId&&!m.accepted).length;
 // bounded two-step lookahead: procurement enables later consumption; no future world access.
 const follow=x.kind==='seekFood'?energy*.45*Math.min(1,x.amount/portion):x.kind==='seekWater'?water*.45*Math.min(1,x.amount/waterPortion):x.kind==='work'&&o.cash!==undefined&&o.cash<20?energy*.25:0;
 let expected=mode==='learned'?x.base*(.6+.4*prob)+h.trait.patience*follow+.35*b.value-.1*recent:x.base-.10*recent;
 if(adaptive){const local=h.memory.filter(m=>m.kind===x.kind&&m.site===o.cellId),localP=(1+local.filter(m=>m.accepted).length)/(2+local.length),reliability=.35*prob+.65*localP;
 // Local evidence can recover from obsolete cumulative failure counts; uncertainty does not veto essential consumption.
 const useful=['eat','drink'].includes(x.kind),progress=x.kind==='work'&&o.cash!==undefined?.3*clamp((120-o.cash)/120):0;
 expected=x.base*(useful?1:.55+.45*reliability)+h.trait.patience*follow*reliability+.18*b.value+progress-.04*recent;
 // The current observe action does not obtain an extra measurement; no learned bonus for repeating it.
 if(x.kind==='observe')expected=x.base-.05*h.memory.slice(-3).filter(m=>m.kind==='observe').length;
 }
 const score=expected-(mode!=='rule'?h.trait.riskAversion*risk*.16*(['work','move','study'].includes(x.kind)?1:0)+h.stress*.08*(['work','study'].includes(x.kind)?1:0):0);
 return {...x,expected,score};});}
function debit(a,spent,intake){a.spent+=spent;a.intake+=intake;const next=a.deficit+spent-intake;if(next<0)a.surplus-=next;a.deficit=Math.max(0,next);}
export function updateH07(p,o,q,r,mode,tick){const h=p.h07,accepted=r.accepted,kind=q.kind,oldHealth=p.health,old=h.energy.deficit/(2000*h.scale)+h.water.deficit/(1.5*h.scale)+h.rest.deficit/480;
 const activity=accepted&&['work','move'].includes(kind)?1.8:accepted&&kind==='study'?1.2:accepted&&['rest','shelter'].includes(kind)?.8:1;
 debit(h.energy,1.25*h.scale*activity,accepted&&kind==='eat'?r.amount*10000:0);
 debit(h.water,.0014*h.scale*activity,accepted&&kind==='drink'?r.amount*1000:0);
 debit(h.rest,accepted&&['rest','shelter'].includes(kind)?0:.4,accepted&&['rest','shelter'].includes(kind)?1:0);
 p.hunger=clamp(h.energy.deficit/(2000*h.scale));p.thirst=clamp(h.water.deficit/(1.5*h.scale));p.fatigue=clamp(h.rest.deficit/480);
 // Explicit synthetic damage threshold/rate, not population-target calibration.
 const e=Math.max(0,h.energy.deficit/(3000*h.scale)-1),w=Math.max(0,h.water.deficit/(2*h.scale)-1),f=Math.max(0,h.rest.deficit/720-1);
 const damage=Math.min(.02,.0007*e+.002*w+.0003*f),recovery=damage===0&&p.hunger<.5&&p.thirst<.5&&accepted&&kind==='rest'?.0004:0;
 p.health=clamp(p.health-damage+recovery);if(p.health===0){p.alive=false;h.deathCause=[e>0,w>0,f>0].filter(Boolean).length>1?'combined':w>0?'water':e>0?'energy':'rest';}
 if(accepted&&kind==='work')p.skill=clamp(p.skill+.0003);if(accepted&&kind==='study')p.skill=clamp(p.skill+.0005);
 const after=h.energy.deficit/(2000*h.scale)+h.water.deficit/(1.5*h.scale)+h.rest.deficit/480;
 let reward=bound((old-after)*4+(accepted?.04:-.25)+(p.health-oldHealth)*8,-2,2);
 if(mode==='adaptive'){const useful=accepted?(kind==='seekFood'?.08*clamp(p.hunger)*Math.min(1,r.amount/.003):kind==='seekWater'?.08*clamp(p.thirst)*Math.min(1,r.amount/.0003):kind==='work'&&r.reason==='paid_labor'?.12*(.25+.75*clamp((120-(o.cash??120))/120)):kind==='study'?.02:kind==='move'?.08*Math.max(0,(o.risk??0)-(o.neighbor?.risk??0)):0):-.18;
 reward=bound((old-after)*4+useful+(p.health-oldHealth)*8-(kind==='observe'?.03:0),-2,2);}

 h.stress=clamp(h.stress*.98+.02*clamp((p.hunger+p.thirst+(o.risk??0)+(!accepted?1:0))/3));h.satisfaction=clamp(h.satisfaction*.99+.01*clamp(.5+reward/4));
 const b=h.belief[kind];b[accepted?'success':'failure']++;if(mode!=='rule')b.value=bound(.9*b.value+.1*reward,-2,2);
 h.steps++;h.denials+=accepted?0:1;h.reward+=reward;h.memory=[...h.memory,{tick,kind,site:o.cellId,accepted,reason:r.reason,reward}].slice(-12);
 h.decision={kind,opportunity:q.alternatives.length>1?Math.max(0,q.alternatives[0].score-q.alternatives[1].score):0,alternatives:q.alternatives.map(a=>({kind:a.kind,score:a.score,expected:a.expected})),reason:r.reason};
}
