// W08: knowledge, paid research and adoption on the actual W07 world.
import {feedback} from '../human-h11/feedback.mjs';
import {service,available} from '../w07-society/city.mjs';
const ids=['A','B'],check=(x,c)=>{if(!x)throw Error('W08_'+c)},int=x=>Number.isSafeInteger(x)&&x>=0,nn=x=>Number.isFinite(x)&&x>=0,unit=x=>nn(x)&&x<=1,clamp=x=>Math.max(0,Math.min(1,x));
const row=k=>({knowledge:k,adoption:0,progress:0,learning:0,attempts:0,success:0,failures:0,innovations:0,researchJ:0,researchWages:0,lastHour:-1,diffusionIn:0,diffusionOut:0,harvestKgC:0,aboveBaseKgC:0});
export function opening(w,mode='adaptive'){
 check(['adaptive','fixed'].includes(mode),'MODE');
 w.technology={schema:'ws-w08-technology-v1',mode,zones:{A:row(.2),B:row(.05)},infoRequests:0,infoSent:0,infoDenied:0,infoEnergyJ:0,events:[],history:[]};
 return validate(w);
}
function log(w,kind,data={}){const t=w.technology;t.events.push({minute:w.life.revision,kind,...data});if(t.events.length>240)t.events.shift();}
export function validate(w){
 const t=w.technology;check(t?.schema==='ws-w08-technology-v1'&&['adaptive','fixed'].includes(t.mode)&&[t.infoRequests,t.infoSent,t.infoDenied,t.infoEnergyJ].every(int)&&t.infoRequests===t.infoSent+t.infoDenied&&t.infoEnergyJ===200*t.infoSent&&Array.isArray(t.events)&&t.events.length<=240&&Array.isArray(t.history)&&t.history.length<=100,'STATE');
 for(const id of ids){const z=t.zones[id];check(unit(z.knowledge)&&unit(z.adoption)&&['progress','learning','attempts','success','failures','innovations','researchJ','researchWages','diffusionIn','diffusionOut'].every(k=>int(z[k]))&&Number.isSafeInteger(z.lastHour)&&z.lastHour>=-1&&z.lastHour<=Math.floor(w.revision/60)&&z.progress<4&&z.attempts===z.success+z.failures&&z.success===4*z.innovations+z.progress&&z.researchJ===500*z.attempts&&nn(z.harvestKgC)&&nn(z.aboveBaseKgC)&&z.aboveBaseKgC<=z.harvestKgC&&z.researchJ<=w.city.zones[id].dissipatedJ,'RESEARCH');}
 check(ids.reduce((s,id)=>s+t.zones[id].diffusionIn,0)===t.infoSent&&ids.reduce((s,id)=>s+t.zones[id].diffusionOut,0)===t.infoSent,'DIFFUSION');
 check(t.mode!=='fixed'||ids.every(id=>t.zones[id].attempts===0&&t.zones[id].adoption===0&&t.zones[id].aboveBaseKgC===0),'CONTROL');return w;
}
export function factor(w,id){
 // Existing H11 yield algorithm, with adopted technology as its knowledge input.
 // Physical climate/resource limitations remain enforced by W07's actual stock gates.
 return feedback({civil:{zones:[{knowledge:w.technology.zones[id].adoption,erosion:0}],pollutionKgC:0},soil:0,counts:{harvestKgC:0}}).appliedTechnology;
}
export function research(w,p,a){
 const t=w.technology,z=t.zones[a.id],city=w.city.zones[a.id],f=w.economy.firms[a.id],hour=Math.floor(w.life.revision/60);
 if(t.mode==='fixed'||p.ageDays<6570||z.lastHour===hour||z.adoption>=1||a.foodKgC<.01||city.outage||city.energyJ<600||f.cash<f.wage||!available(w.city,a.id,'production'))return null;
 if(!service(w.city,a.id,'production'))return null;
 city.energyJ-=500;city.dissipatedJ+=500;z.researchJ+=500;z.researchWages+=f.wage;z.attempts++;z.lastHour=hour;
 const success=z.knowledge>=.15;
 if(success){z.success++;z.progress++;if(z.progress===4){z.progress=0;z.innovations++;z.adoption=clamp(z.adoption+.1);log(w,'innovation',{region:a.id,adoption:z.adoption,knowledge:z.knowledge});}}
 else z.failures++;
 log(w,'research',{region:a.id,agentId:p.id,success,energyJ:500,wage:f.wage,knowledge:z.knowledge});
 return success?'research_success':'research_failed';
}
export function harvest(w,id,x){const z=w.technology.zones[id];z.harvestKgC+=x;z.aboveBaseKgC+=Math.max(0,x-.015);}
export function after(w){
 const t=w.technology;
 for(const r of w.life.last){if(r.accepted&&['study','work'].includes(r.kind)){const z=t.zones[r.cellId];z.learning++;z.knowledge=clamp(z.knowledge+(r.kind==='study'?.000005:.000001));}}
 if(w.life.revision%60===0){
  const [from,to]=t.zones.A.knowledge>=t.zones.B.knowledge?['A','B']:['B','A'],a=t.zones[from],b=t.zones[to];
  t.infoRequests++;const alive=new Set(w.life.cognition.people.filter(p=>p.alive).map(p=>p.id));
  if(ids.every(id=>w.life.people.some(p=>p.cellId===id&&alive.has(p.id)))&&!w.city.edges.some(e=>e.closed)&&available(w.city,from,'education')&&available(w.city,to,'education')){
   check(service(w.city,from,'education')&&service(w.city,to,'education'),'INFO_CAPACITY');t.infoSent++;t.infoEnergyJ+=200;a.diffusionOut++;b.diffusionIn++;b.knowledge=clamp(b.knowledge+.05*(a.knowledge-b.knowledge));
   if(t.mode==='adaptive'&&b.knowledge>=.15&&a.adoption>b.adoption)b.adoption=clamp(b.adoption+.05*(a.adoption-b.adoption));
   log(w,'knowledge_exchange',{from,to,knowledge:b.knowledge,adoption:b.adoption});
  }else t.infoDenied++;
 }
 if(w.life.revision%1440===0){t.history.push({day:w.life.revision/1440,zones:structuredClone(t.zones),infoSent:t.infoSent});if(t.history.length>100)t.history.shift();}
 return validate(w);
}
export function metrics(w){validate(w);const t=w.technology;return {mode:t.mode,zones:Object.fromEntries(ids.map(id=>[id,{...t.zones[id],yieldFactor:factor(w,id)}])),infoRequests:t.infoRequests,infoSent:t.infoSent,infoDenied:t.infoDenied,infoEnergyJ:t.infoEnergyJ,events:t.events.slice(-12),history:t.history.slice(-10)};}
