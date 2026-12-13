// Transform only byte-pinned generated sources. Preserve each validation call.
export function transform(name,s,once,profile){
 const patch=(a,b)=>{s=once(s,a,b)};
 const index="import {index} from '../index.mjs';\n";
 if(name==='world-p02.mjs'){
  s=index+s+'\nexport {step,validate};\n';
  patch('new Map(next.life.people.map(p=>[p.id,p])),cognitionById=new Map(next.life.cognition.people.map(p=>[p.id,p]))','index(next.life.people),cognitionById=index(next.life.cognition.people)');
 }
 if(name==='life-c02.mjs'){
  s=index+s;
  patch('new Map(t.people.map(p=>[p.id,p]))','index(t.people)');
  patch('new Map(t.cognition.people.map(p=>[p.id,p]))','index(t.cognition.people)');
  patch('for(const p of t.cognition.people)check(typeof','const clock=BigInt(t.cognition.tick);for(const p of t.cognition.people)check(typeof');
  patch("typeof m.tick==='string'&&/^\\d+$/.test(m.tick)&&BigInt(m.tick)<BigInt(t.cognition.tick)","decimal(m.tick)<clock");
 }
 if(name==='policy-c02.mjs'){
  s=index+s;
  patch('new Map(result.people.map(p=>[p.id,p]))','index(result.people)');
  patch("const tick=(x)=>","const validTimes=new Map();function tick(x){if(typeof x!=='string')return false;if(validTimes.has(x))return true;if(!validTick(x))return false;if(validTimes.size>=128)validTimes.clear();validTimes.set(x,true);return true;}\nconst validTick=(x)=>");
 }
 if(name==='cognition.mjs'){
  patch('for(const p of s.people){const h=p.h07;','const clock=BigInt(s.tick);for(const p of s.people){const h=p.h07;');
  patch("['initial','spent','intake','surplus','deficit'].every(j=>nn(a[j]))","nn(a.initial)&&nn(a.spent)&&nn(a.intake)&&nn(a.surplus)&&nn(a.deficit)");
  patch("typeof x.tick==='string'&&/^\\d+$/.test(x.tick)&&BigInt(x.tick)<BigInt(s.tick)","decimal(x.tick)<clock");
  // Same ascending-order counts as filter/slice, without allocating per option.
  patch("recent=h.memory.slice(-5).filter(m=>m.kind===x.kind&&m.site===o.cellId&&!m.accepted).length;",
   "size=h.memory.length;let recent=0,localCount=0,success=0;for(let i=0;i<size;i++){const m=h.memory[i];if(m.kind===x.kind&&m.site===o.cellId){localCount++;if(m.accepted)success++;else if(i>=size-5)recent++;}}");
  patch("const local=h.memory.filter(m=>m.kind===x.kind&&m.site===o.cellId),localP=(1+local.filter(m=>m.accepted).length)/(2+local.length)","const localP=(1+success)/(2+localCount)");
 }
 if(s.includes('decimal('))s+="\nconst times=new Map();function decimal(x){if(typeof x!=='string')return NaN;let v=times.get(x);if(v!==undefined)return v;if(!/^\\d+$/.test(x))return NaN;v=BigInt(x);if(times.size>=128)times.clear();times.set(x,v);return v;}\n";
 return s;
}
