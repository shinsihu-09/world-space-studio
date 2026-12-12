// W06 bounded infrastructure authority; shared W05 world, actual H10 route search.
import {shortest} from '../human-h10/roads.mjs';
import {addCarbon} from '../human-h11/carbon-precision.mjs';
import {addSiteWater} from '../human-h01/life-w04.mjs';
const ids=['A','B'],services=['water','education','clinic','waste','sewer','production'],check=(v,c)=>{if(!v)throw Error('W06_'+c)},nn=x=>Number.isFinite(x)&&x>=0,int=x=>Number.isSafeInteger(x)&&x>=0,sum=x=>x.reduce((a,b)=>a+b,0);
const trip=()=>({attempts:0,passed:0,closed:0,congestion:0,distanceM:0});
const row=()=>({attempts:0,served:0,denied:0,used:0});
const near=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
export function opening(w,scenario='normal'){
 check(['normal','outage'].includes(scenario),'SCENARIO');
 const n=w.life.initial.population,cap=Math.max(2,Math.ceil(n/10));
 return {schema:'ws-w11-precise-city-v1',scenario,tick:-1,edges:[{id:'accessA',a:'A',b:'X',lengthM:100,capacity:cap,used:0,traversals:0,closed:false},{id:'bridge',a:'X',b:'Y',lengthM:300,capacity:cap,used:0,traversals:0,closed:false},{id:'accessB',a:'Y',b:'B',lengthM:100,capacity:cap,used:0,traversals:0,closed:false}],trips:{commute:trip(),move:trip(),freight:trip()},zones:Object.fromEntries(ids.map(id=>[id,{landM2:w.cells[id].state.food.bgc.heat.planet.areaM2,usedM2:w.housing[id]*20,initialBeds:w.housing[id],rawKg:10000,installedKg:0,facilityKg:0,energyJ:1e8,dissipatedJ:0,solar:{collectorM2:n/100,capacityJ:1e8,incidentJ:0,generatedJ:0,acceptedJ:0,spilledJ:0,conversionLossJ:0,lastJ:0},outage:false,repaired:false,builds:0,repairs:0,constructionWages:0,freightKgC:0,freightWaterM3:0,wasteKgC:0,sewerM3:0,generatedKgC:0,generatedM3:0,processedKgC:0,processedM3:0,roundoff:{generatedKgC:0,generatedM3:0,processedKgC:0,processedM3:0},capacity:{water:cap,education:cap,clinic:cap,waste:cap,sewer:cap,production:cap},services:Object.fromEntries(services.map(k=>[k,row()]))}]))};
}
export function validate(c,w){
 check(c?.schema==='ws-w11-precise-city-v1'&&['normal','outage'].includes(c.scenario)&&c.tick===w.revision-1,'CLOCK');
 check(c.edges.length===3&&c.edges.every(x=>int(x.used)&&x.used<=x.capacity&&int(x.traversals)&&x.traversals>=x.used&&typeof x.closed==='boolean'&&(!x.closed||x.used===0)),'ROADS');
 for(const r of Object.values(c.trips))check(Object.values(r).every(int)&&r.attempts===r.passed+r.closed+r.congestion,'TRIPS');
 for(const id of ids){const z=c.zones[id];check(z&&Object.values(z.capacity).every(int)&&services.every(k=>{const r=z.services[k];return r&&Object.values(r).every(int)&&r.used<=z.capacity[k]&&r.attempts===r.served+r.denied&&r.used<=r.served;}),'CAPACITY');
 check([z.rawKg,z.installedKg,z.energyJ,z.dissipatedJ,z.wasteKgC,z.sewerM3,z.generatedKgC,z.generatedM3,z.processedKgC,z.processedM3,z.freightKgC,z.freightWaterM3].every(nn)&&near(z.rawKg+z.installedKg,10000)&&z.solar&&[z.solar.incidentJ,z.solar.generatedJ,z.solar.acceptedJ,z.solar.spilledJ,z.solar.conversionLossJ,z.solar.lastJ].every(int)&&z.solar.collectorM2===w.life.initial.population/100&&z.solar.capacityJ===1e8&&z.energyJ<=z.solar.capacityJ&&z.solar.incidentJ===z.solar.generatedJ+z.solar.conversionLossJ&&z.solar.generatedJ===z.solar.acceptedJ+z.solar.spilledJ&&z.energyJ+z.dissipatedJ===1e8+z.solar.acceptedJ&&z.usedM2<=z.landM2&&z.usedM2===w.housing[id]*20&&w.housing[id]===z.initialBeds+z.builds&&nn(z.facilityKg)&&z.installedKg===z.builds*100+z.repairs*20+z.facilityKg ,'STOCK');
 check(z.roundoff&&['generatedKgC','generatedM3','processedKgC','processedM3'].every(k=>Number.isFinite(z.roundoff[k])&&Math.abs(z.roundoff[k])<=Number.EPSILON*Math.max(1,z[k])),'ROUND_OFF');
 check(near(z.generatedKgC,z.wasteKgC+z.processedKgC),'WASTE_C_'+id+'_'+(z.generatedKgC-z.wasteKgC-z.processedKgC));
 check(near(z.generatedM3,z.sewerM3+z.processedM3),'SEWER_'+id+'_'+(z.generatedM3-z.sewerM3-z.processedM3));
 check([z.initialBeds,z.builds,z.repairs,z.constructionWages].every(int)&&typeof z.outage==='boolean'&&typeof z.repaired==='boolean','STATE');}
 check(sum(c.edges.map(x=>x.traversals*x.lengthM))===sum(Object.values(c.trips).map(x=>x.distanceM)),'DISTANCE');return c;
}
export function begin(c,w){
 check(c.tick===w.revision-1,'BEGIN');c.tick=w.revision;
 for(const id of ids){const z=c.zones[id];if(c.scenario==='outage'&&id==='A'&&c.tick>=1440&&!z.repaired)z.outage=true;for(const r of Object.values(z.services))r.used=0;charge(z,id,c.tick);}
 for(const e of c.edges){e.used=0;e.closed=e.id==='bridge'&&c.zones.A.outage;}
}
// Separate external solar collector boundary, not a second withdrawal of E's solar heat.
// Synthetic equinox daylight, 1000 W/m2 peak and 20% conversion, finite battery.
export function charge(z,id,tick){
 const q=z.solar,light=Math.max(0,Math.sin(Math.PI*((tick%1440)-360)/720)),latitude=id==='A'?1:Math.cos(35*Math.PI/180);
 const incident=Math.floor(1000*q.collectorM2*60*light*latitude);
 // Night is exactly zero; the grid outage disables charging.
 const input=(tick%1440>=360&&tick%1440<1080&&!z.outage)?incident:0,generated=Math.floor(input*.2),accepted=Math.min(generated,q.capacityJ-z.energyJ);
 q.incidentJ+=input;q.generatedJ+=generated;q.conversionLossJ+=input-generated;q.acceptedJ+=accepted;q.spilledJ+=generated-accepted;q.lastJ=accepted;z.energyJ+=accepted;
 return accepted;
}
export function route(c,kind,from,to){
 const r=c.trips[kind];r.attempts++;const topo=shortest(c.edges,from,to,false);if(!topo){r.closed++;return false;}const p=shortest(c.edges,from,to,true);if(!p){r.congestion++;return false;}
 for(const id of p.path){const e=c.edges.find(x=>x.id===id);e.used++;e.traversals++;}r.passed++;r.distanceM+=p.distance;return true;
}
export function available(c,id,k){const z=c.zones[id];return !z.outage&&z.energyJ>=100&&z.services[k].used<z.capacity[k];}
export function service(c,id,k){const z=c.zones[id],r=z.services[k];r.attempts++;if(!available(c,id,k)){r.denied++;return false;}r.used++;r.served++;z.energyJ-=100;z.dissipatedJ+=100;return true;}
export function infrastructureWork(c,w,a,pop,wage){
 const z=c.zones[a.id];if(z.outage&&c.tick>=2160&&z.rawKg>=20){z.rawKg-=20;z.installedKg+=20;z.repairs++;z.repaired=true;z.outage=false;z.constructionWages+=wage;return 'repair';}
 if(pop>w.housing[a.id]&&z.rawKg>=100&&z.usedM2+20<=z.landM2&&service(c,a.id,'production')){z.rawKg-=100;z.installedKg+=100;z.usedM2+=20;z.builds++;w.housing[a.id]++;z.constructionWages+=wage;return 'construction';}
 return null;
}
export function freight(c,t,a){
 const b=t.sites.find(x=>x.id!==a.id),food=Math.min(.03,Math.max(0,(a.foodKgC-b.foodKgC)/2-.3)),water=Math.min(.003,Math.max(0,(a.waterM3-b.waterM3)/2-.003));
 if(food<=0&&water<=0)return false;
 if(!available(c,a.id,'production')||!route(c,'freight',a.id,b.id)||!service(c,a.id,'production'))return false;
 addCarbon(a,'foodKgC',-food);addCarbon(b,'foodKgC',food);addSiteWater(a,-water);addSiteWater(b,water);c.zones[a.id].freightKgC+=food;c.zones[a.id].freightWaterM3+=water;return true;
}
// Compensated summation for cumulative diagnostic flows; physical transfers unchanged.
function accumulate(z,k,x){const y=x-z.roundoff[k],v=z[k]+y;z.roundoff[k]=(v-z[k])-y;z[k]=v;}
export function generate(c,id,k,amount){const z=c.zones[id];if(k==='eat'){z.wasteKgC+=amount;accumulate(z,'generatedKgC',amount);}else{z.sewerM3+=amount;accumulate(z,'generatedM3',amount);}}
export function process(c,id,k){const z=c.zones[id],field=k==='waste'?'wasteKgC':'sewerM3',out=k==='waste'?'processedKgC':'processedM3';let q=0;while(z[field]>0&&service(c,id,k)){const x=Math.min(z[field],k==='waste'?.01:.002);z[field]-=x;accumulate(z,out,x);q+=x;}return q;}
export function metrics(c,w){validate(c,w);return {scenario:c.scenario,edges:structuredClone(c.edges),trips:structuredClone(c.trips),zones:structuredClone(c.zones),unhoused:ids.reduce((s,id)=>s+Math.max(0,w.life.people.filter(p=>p.cellId===id&&w.life.cognition.people.some(q=>q.id===p.id&&q.alive)).length-w.housing[id]),0),materialResidual:sum(ids.map(id=>c.zones[id].rawKg+c.zones[id].installedKg-10000)),energyResidualJ:sum(ids.map(id=>c.zones[id].energyJ+c.zones[id].dissipatedJ-1e8-c.zones[id].solar.acceptedJ))};}
