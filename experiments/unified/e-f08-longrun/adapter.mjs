import {model as network} from '../e-f08-soil/model.mjs';
import {weather} from '../e-f08-weather/weather.mjs';
import {soil} from '../e-f08-soil/soil.mjs';
function makeAdapter(network,weather,soil,byHabitat=false){
 const V=byHabitat?"F08-thermal-043":"F08-rainspace-041",PIN="6400211a35a54c92c98c4926cad251f0ba2354e8",N=180,DT=60000000,S=1000000,check=(x,c)=>{if(!x)throw Error(c)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),copy=x=>JSON.parse(JSON.stringify(x)),nat=x=>Number.isSafeInteger(x)&&x>=0,num=x=>Number.isFinite(x)&&x>=0,tol=(a,b)=>1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b)),close=(a,b)=>Math.abs(a-b)<=tol(a,b),sum=a=>a.reduce((x,y)=>x+y,0);
 function mapping(m){check(m&&Array.isArray(m.ids)&&m.ids.length===6&&m.ids.every(x=>typeof x==="string"&&x.length)&&new Set(m.ids).size===6&&Array.isArray(m.areas)&&m.areas.length===6&&m.areas.every(x=>num(x)&&x>0)&&Array.isArray(m.edges)&&m.edges.length===5&&m.edges.every((e,i)=>e.from===m.ids[i]&&e.to===m.ids[i+1]&&nat(e.nativeEdge))&&new Set(m.edges.map(e=>e.nativeEdge)).size===5,"SPATIAL_MAPPING")}
 function budget(b){check(b&&["initial","rain","evap","down","up","in","out","end","injectedInitial","nativeRain"].every(k=>num(b[k])),"WATER_BUDGET");check(b.nativeRain===0&&close(b.injectedInitial,b.initial+b.rain)&&close(b.end,b.initial+b.rain-b.evap-b.down+b.up+b.in-b.out),"WATER_BALANCE");return b.initial+b.rain+b.up+b.in}
 function derive(w,ww,map,step,rev,preset){
  mapping(map);check(w&&w.source===PIN&&eq(w.map,map)&&Array.isArray(w.intervals)&&w.intervals.length===N&&Array.isArray(ww)&&ww.length===3&&nat(step)&&nat(rev),"WINDOW");
  const weatherResults=ww.map((v,j)=>weather.derive(v,map.ids.slice(j*2,j*2+2),step*10800,preset,byHabitat?(j===0?"land":"aquatic"):undefined)),forcing=weatherResults.flatMap((v,j)=>v.forcing.slice(j*2,j*2+2)),records=ww.map(v=>v.hours.flatMap(h=>h.radiation)),rainM3=Array(6).fill(0),rainKgM2=Array(6).fill(0),rem=[S,S],gross=[0,0],reverse=[0,0];let maxResidual=0,totalRain=0;
  for(let i=0;i<N;i++){
   const q=w.intervals[i],base=rev+2*(step*N+i);
   check(q&&q.start===(step*N+i)*DT&&q.end===q.start+DT&&q.baseRevision===base&&q.injectionRevision===base+1&&q.revision===base+2&&Array.isArray(q.cells)&&q.cells.length===6&&Array.isArray(q.links)&&q.links.length===2,"CLOCK");
   check(num(q.inputBefore)&&num(q.inputAfter)&&num(q.totalRainM3)&&q.nativeRainM3===0&&q.inputAfter===q.inputBefore+q.totalRainM3,"INPUT_LEDGER");if(i)check(close(q.inputBefore,w.intervals[i-1].inputAfter),"INPUT_CONTINUITY");
   for(let j=0;j<6;j++){const b=q.cells[j],r=records[Math.floor(j/2)][i].cells[j%2],a=map.areas[j];check(b.id===map.ids[j]&&r.id===b.id&&num(r.rainKgM2)&&r.rainKgM2<=1000&&close(b.areaM2,a)&&num(b.rain)&&close(b.rain,r.rainKgM2*a/1000),"RAIN_CONTRACT");budget(b);if(i)check(close(b.initial,w.intervals[i-1].cells[j].end),"CELL_CONTINUITY");rainM3[j]+=b.rain;rainKgM2[j]+=r.rainKgM2;maxResidual=Math.max(maxResidual,Math.abs(b.end-(b.initial+b.rain-b.evap-b.down+b.up+b.in-b.out)))}
   check(close(sum(q.cells.map(b=>b.rain)),q.totalRainM3),"GLOBAL_RAIN");totalRain+=q.totalRainM3;
   for(let j=0;j<2;j++){const e=map.edges[1+j*2],l=q.links[j],d=q.cells[1+j*2],r=q.cells[2+j*2];check(l.edge===6+j&&l.from===e.from&&l.to===e.to&&l.nativeEdge===e.nativeEdge&&num(l.gross)&&num(l.reverse)&&l.gross<=d.out+tol(l.gross,d.out)&&l.gross<=r.in+tol(l.gross,r.in)&&l.reverse<=r.out+tol(l.reverse,r.out)&&l.reverse<=d.in+tol(l.reverse,d.in),"CROSS_EDGE");const supply=budget(d);check(l.gross<=supply+tol(l.gross,supply)&&(supply>0||l.gross===0),"SUPPLY");const ppm=supply?Math.min(S,Math.floor(l.gross/supply*S)):0;rem[j]-=Number(BigInt(rem[j])*BigInt(ppm)/BigInt(S));gross[j]+=l.gross;reverse[j]+=l.reverse}
  }
  const landWindow={intervals:w.intervals.map(q=>({soil:q.soil,links:[{donor:q.cells[0],receiver:q.cells[1]}]}))};
  const soilResult=soil.derive(landWindow,ww[0],{forcing},[{from:map.ids[0],to:map.ids[1]}]);
  return {rainM3,rainKgM2,totalRainM3:totalRain,rates:rem.map(x=>S-x),grossM3:gross,reverseM3:reverse,maxResidualM3:maxResidual,weatherResults,soilResult,forcing:soilResult.forcing};
 }
 function bridge(a,b){const x=a.window.intervals.at(-1),y=b.window.intervals[0];check(close(x.inputAfter,y.inputBefore)&&x.cells.every((v,i)=>close(v.end,y.cells[i].initial)),"WINDOW_CONTINUITY");soil.bridge(a.window,b.window);for(let j=0;j<3;j++)weather.bridge(a.weather[j],b.weather[j])}
 function init(map,rev,c="baseline",r="refuge",preset="temperate"){mapping(map);check(nat(rev)&&["temperate","humid"].includes(preset),"INIT");return {version:V,map:copy(map),initialRevision:rev,c,r,preset,network:network.init(c,r,true),windows:[]}}
 function validate(s){check(s&&s.version===V&&Array.isArray(s.windows)&&s.windows.length===s.network.tick&&nat(s.initialRevision)&&["temperate","humid"].includes(s.preset),"SESSION");mapping(s.map);network.validate(s.network);let n=network.init(s.c,s.r,true);for(let i=0;i<s.windows.length;i++){const e=s.windows[i],d=derive(e.window,e.weather,s.map,i,s.initialRevision,s.preset);check(eq(d,e.result),"EVIDENCE");if(i)bridge(s.windows[i-1],e);n=network.step(n,d.rates,d.forcing)}check(eq(n,s.network),"STATE_EVIDENCE");return true}
 function step(s,w,ww){validate(s);const result=derive(w,ww,s.map,s.windows.length,s.initialRevision,s.preset),e={window:copy(w),weather:copy(ww),result};if(s.windows.length)bridge(s.windows.at(-1),e);const z={...copy(s),network:network.step(s.network,result.rates,result.forcing),windows:[...copy(s.windows),e]};validate(z);return z}
 // Private verified state; only untrusted input at open and new records at append.
 function open(checkpoint){
  validate(checkpoint);check(checkpoint.windows.length<=56,"F04_LIMIT");
  let s=copy(checkpoint);const counts={accepted:0,deriveCalls:0,networkSteps:0};
  function append(w,ww){
   check(s.windows.length<56,"F04_LIMIT");
   const e={window:copy(w),weather:copy(ww)};
   const result=derive(e.window,e.weather,s.map,s.windows.length,s.initialRevision,s.preset);e.result=result;
   if(s.windows.length)bridge(s.windows.at(-1),e);
   const next=network.step(s.network,result.rates,result.forcing);
   // No mutation or publication before all validators succeed.
   s={...s,network:next,windows:[...s.windows,e]};
   counts.accepted++;counts.deriveCalls++;counts.networkSteps++;
   return copy(result)
  }
  return Object.freeze({append,checkpoint:()=>copy(s),metrics:()=>copy(network.metrics(s.network)),stats:()=>({...counts}),tick:()=>s.network.tick})
 }
 return {V,PIN,N,DT,derive,init,step,validate,open};
}
export const adapter=makeAdapter(network,weather,soil);
export const thermalAdapter=makeAdapter(network,weather,soil,true);
