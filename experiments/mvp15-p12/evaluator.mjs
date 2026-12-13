// Fictional tool bench. No correspondence to real material properties or manufacture.
export const PARTS=Object.freeze([
 Object.freeze({name:'plain',mass:1,strength:3,drag:4,cost:1}),
 Object.freeze({name:'azure',mass:2,strength:8,drag:3,cost:2}),
 Object.freeze({name:'amber',mass:1,strength:5,drag:2,cost:2}),
 Object.freeze({name:'violet',mass:3,strength:12,drag:1,cost:3})
]);
export const BASE=Object.freeze([0,0,0,0]);
export const TASKS=Object.freeze({
 training:Object.freeze({id:'training',load:9,rough:2,budget:24,maxParts:8,cycles:3}),
 ridge:Object.freeze({id:'ridge',load:12,rough:4,budget:27,maxParts:9,cycles:4}),
 scarce:Object.freeze({id:'scarce',load:7,rough:3,budget:20,maxParts:6,cycles:3})
});
const ok=(v,k)=>{if(!v)throw Error('BENCH_'+k)};
export function validDesign(d){return Array.isArray(d)&&d.length===4&&d.slice(0,3).every(x=>Number.isSafeInteger(x)&&x>=0&&x<PARTS.length)&&Number.isSafeInteger(d[3])&&d[3]>=0&&d[3]<=2}
export function evaluate(d,t){
 ok(validDesign(d)&&Object.values(TASKS).includes(t),'INPUT');
 const [frame,link,shoe]=d.slice(0,3).map(i=>PARTS[i]),joint=d[3],material=frame.cost+link.cost+shoe.cost+joint;
 const mass=frame.mass+link.mass+shoe.mass+joint;
 const capacity=Math.min(frame.strength+joint,link.strength+2*joint);
 const friction=shoe.drag*t.rough+mass+Math.max(0,joint-1);
 const perCycle=Math.max(1,friction+Math.ceil(t.load/3));
 const safe=capacity>=Math.ceil(t.load/2)&&material<=t.maxParts;
 const completed=safe?Math.min(t.cycles,Math.floor(t.budget/perCycle)):0;
 // Units are abstract cargo units and energy tokens. All cycles consume positive budget.
 const energy=completed*perCycle,delivered=completed*t.load,score=delivered*100-energy-material;
 return Object.freeze({safe,material,mass,capacity,perCycle,completed,energy,delivered,score,reason:material>t.maxParts?'material-limit':capacity<Math.ceil(t.load/2)?'weak-link':completed===0?'energy-limit':'tested'});
}
