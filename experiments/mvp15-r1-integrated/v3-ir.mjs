// Event-time transducer. No regional writer increases water between controls.
// During a run of rejected orders neither wallet nor inventory can increase.
// For consumption, stop strictly before a competing clock fires.
export function compose(s,g,end,z){
 const r=s.regions[g.region],k=g.hi-g.lo,low=g.cls.endsWith('-L')
 if(g.cls.endsWith('-I')||g.cls.endsWith('-VI')||r.risk>=7)return
 const cap=low?120:60,c=s.counts
 while(g.next<=end){
  const t=g.next,d=t-g.last,h=g.hunger+d,w=g.thirst+d,f=g.fatigue+d
  let n=1,last=t,action
  z.guards++
  if(w>=60){
   if(!g.water){
    if(g.wallet&&r.water>=k)break
    // Saturated clocks leave only cadence. Rejection is a monotone fixed point.
    if(h<90||f<180)break
    n=1+Math.floor((end-t)/cap);last=t+(n-1)*cap
    g.denied+=n;c.denied+=n*k;z.denied+=n*k;z.transactions+=n
    g.thirst=w+last-t;action='buyWater'
   }else{
    if(w<=120){
     const bound=Math.min(end-t,h<90?89-h:Infinity,f<180?179-f:Infinity)
     n=Math.min(g.water,1+Math.floor(bound/60));last=t+60*(n-1)
    }
    g.water-=n;g.thirst=Math.max(0,w-120);c.waterConsumed+=n*k;action='drink'
   }
   g.hunger=h+last-t;g.fatigue=f+last-t
  }else{
   g.thirst=w
   if(h>=90){
    if(!g.food){g.thirst-=d;break}
    g.food--;g.hunger=Math.max(0,h-180);g.fatigue=f;c.foodConsumed+=k;action='eat'
   }else{
    const age=g.profile.ageDays+Math.floor(t/1440)
    if(f<180&&age>=6570){g.thirst-=d;break}
    g.hunger=h
    if(f<180&&age>=2190&&r.school){action='study';g.skill++;g.studyEvents++;g.fatigue=f+2}
    else{action='rest';g.fatigue=Math.max(0,f-240)}
   }
  }
  if(action!=='buyWater')c.accepted+=n*k
  c[action]+=n*k;g.acts+=n;g.lastKind=action
  z.affineMinutes+=(last-g.last)*k;z.maxInterval=Math.max(z.maxInterval,d,n>1?(action==='drink'?60:cap):0)
  g.last=last;g.next=last+Math.min(cap,g.thirst<60?60-g.thirst:Infinity,g.hunger<90?90-g.hunger:Infinity,g.fatigue<180?180-g.fatigue:Infinity)
  z.privateSteps+=n;z.personActions+=n*k;z.powers+=n-1
  if(low)z.groupTransitions+=n;else z.individualTransitions+=n
 }
}
// Scheduling precision only. Never change social role, policy, holdings or class.
export function route(g,r,z){
 const risk=r.risk>=7,uncertain=g.denied>0&&!g.water,links=!!g.detail?.goal
 const importance=risk?3:uncertain?2:links?1:0
 const scale=links||risk?2:g.hi-g.lo>1?0:1
 z.routes[4*scale+importance]++
 if(risk)z.risk++;if(links)z.goals++;if(uncertain)z.uncertain++
 return !risk&&!links&&!uncertain
}
// One pass with a deterministic tie key, replacing a full sort of goal candidates.
export function argmax(rows){
 let best
 for(const x of rows)if(!best||x.u>best.u||(x.u===best.u&&x.g.type<best.g.type))best=x
 return best?.g??null
}
