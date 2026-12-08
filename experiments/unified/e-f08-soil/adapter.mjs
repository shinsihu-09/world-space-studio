import {soil} from './soil.mjs';
import {weather} from '../e-f08-weather/weather.mjs';
import {model as network} from './model.mjs';
function makeAdapter(network){
 const PIN="6400211a35a54c92c98c4926cad251f0ba2354e8",V="F08-soil-040",N=180,DT=60000000,S=1000000,check=(v,c)=>{if(!v)throw Error(c)},nat=x=>Number.isSafeInteger(x)&&x>=0,num=x=>Number.isFinite(x)&&x>=0,eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),copy=x=>JSON.parse(JSON.stringify(x)),tol=(a,b)=>1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b)),close=(a,b)=>Math.abs(a-b)<=tol(a,b);
 function mapping(map){check(Array.isArray(map)&&map.length===2&&map.every((m,i)=>m.edge===i+6&&typeof m.from==="string"&&m.from.length&&typeof m.to==="string"&&m.to.length&&m.from!==m.to)&&new Set(map.flatMap(m=>[m.from,m.to])).size===4,"MAPPING")}
 function budget(b){check(b&&["initial","rain","evap","down","up","in","out","end"].every(k=>num(b[k])),"BUDGET");const expected=b.initial+b.rain-b.evap-b.down+b.up+b.in-b.out;check(close(expected,b.end),"NATIVE_BALANCE");return b.initial+b.rain+b.up+b.in}
 function derive(w,map,start,rev){
  mapping(map);check(w&&w.source===PIN&&eq(w.map,map)&&Array.isArray(w.intervals)&&w.intervals.length===N&&nat(start)&&nat(rev),"WINDOW");
  const rem=[S,S],gross=[0,0],reverse=[0,0];let maxResidual=0;
  for(let i=0;i<N;i++){const q=w.intervals[i];check(q&&q.start===start+i*DT&&q.end===q.start+DT&&q.baseRevision===rev+i&&q.revision===rev+i+1&&Array.isArray(q.links)&&q.links.length===2,"CLOCK");
   for(let j=0;j<2;j++){const l=q.links[j];check(l&&l.edge===map[j].edge&&l.from===map[j].from&&l.to===map[j].to&&num(l.gross)&&num(l.reverse),"EDGE");
    const supply=budget(l.donor);budget(l.receiver);if(i){const prior=w.intervals[i-1].links[j];check(close(l.donor.initial,prior.donor.end)&&close(l.receiver.initial,prior.receiver.end),"WATER_CONTINUITY")}check(l.gross<=l.donor.out+tol(l.gross,l.donor.out)&&l.gross<=l.receiver.in+tol(l.gross,l.receiver.in)&&l.reverse<=l.receiver.out+tol(l.reverse,l.receiver.out)&&l.reverse<=l.donor.in+tol(l.reverse,l.donor.in),"GROSS");
    check(l.gross<=supply+tol(l.gross,supply),"SUPPLY");
    const ppm=supply?Math.min(S,Math.floor(l.gross/supply*S)):0;check(supply>0||l.gross===0,"DRY_GROSS");rem[j]-=Number(BigInt(rem[j])*BigInt(ppm)/BigInt(S));gross[j]+=l.gross;reverse[j]+=l.reverse;
    for(const b of [l.donor,l.receiver])maxResidual=Math.max(maxResidual,Math.abs(b.end-(b.initial+b.rain-b.evap-b.down+b.up+b.in-b.out)))
   }
  }
  return {rates:rem.map(x=>S-x),grossM3:gross,reverseM3:reverse,maxResidualM3:maxResidual,end:start+N*DT,revision:rev+N}
 }
 function bridge(a,b){for(let j=0;j<2;j++){const x=a.intervals.at(-1).links[j],y=b.intervals[0].links[j];check(close(x.donor.end,y.donor.initial)&&close(x.receiver.end,y.receiver.initial),"WINDOW_WATER_CONTINUITY")}}
 function init(map,rev=0,c="baseline",r="refuge",ids,preset){mapping(map);check(nat(rev)&&weather.idsOk(ids)&&["temperate","humid","cold"].includes(preset),"SESSION_INIT");return {version:V,map:copy(map),initialRevision:rev,ids:copy(ids),preset,network:network.init(c,r,true),windows:[]}}
 function validate(s){check(s&&s.version===V&&nat(s.initialRevision)&&Array.isArray(s.windows)&&s.windows.length===s.network.tick,"SESSION");mapping(s.map);check(weather.idsOk(s.ids)&&["temperate","humid","cold"].includes(s.preset),"WEATHER_SESSION");network.validate(s.network);check(s.network.connected,"CONNECTED");for(let i=0;i<s.windows.length;i++){const a=s.windows[i];check(eq(a.result,derive(a.window,s.map,i*N*DT,s.initialRevision+i*N)),"EVIDENCE");check(eq(a.weatherResult,weather.derive(a.weather,s.ids,i*10800,s.preset)),"WEATHER_EVIDENCE");check(eq(a.soilResult,soil.derive(a.window,a.weather,a.weatherResult,s.map)),"SOIL_EVIDENCE");if(i){bridge(s.windows[i-1].window,a.window);weather.bridge(s.windows[i-1].weather,a.weather);soil.bridge(s.windows[i-1].window,a.window)}}return true}
 function step(s,w,ww){validate(s);const weatherResult=weather.derive(ww,s.ids,s.network.tick*10800,s.preset);if(s.windows.length)weather.bridge(s.windows.at(-1).weather,ww);const result=derive(w,s.map,s.network.tick*N*DT,s.initialRevision+s.network.tick*N);const soilResult=soil.derive(w,ww,weatherResult,s.map);if(s.windows.length){bridge(s.windows.at(-1).window,w);soil.bridge(s.windows.at(-1).window,w)}const z={...copy(s),network:network.step(s.network,result.rates,soilResult.forcing),windows:[...copy(s.windows),{window:copy(w),result,weather:copy(ww),weatherResult,soilResult}]};validate(z);return z}
 return {PIN,V,N,DT,derive,init,validate,step};
}
export const adapter=makeAdapter(network);
