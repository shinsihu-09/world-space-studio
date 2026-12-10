function weatherContract(){
 const PIN="4d139bb0115e63e6e4d6174a7b09aa8dee0a4a4d",check=(v,c)=>{if(!v)throw Error(c)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),bound=x=>Number.isFinite(x)&&x>=283.15&&x<=303.15,idsOk=a=>Array.isArray(a)&&a.length===2&&a.every(x=>typeof x==="string"&&x.length)&&a[0]!==a[1],temperature=x=>x&&bound(x.airK)&&bound(x.surfaceK);
 function derive(w,ids,start,preset,habitat){
  check(habitat===undefined||habitat==="land"||habitat==="aquatic","WEATHER_HABITAT");
  // Both channels remain part of the evidence. Only the channel consumed by this pair
  // is subject to the biological range. Legacy callers still validate both channels.
  function temperatureForPair(x){
   if(habitat===undefined)return temperature(x);
   if(!x||![x.airK,x.surfaceK].every(k=>Number.isFinite(k)&&k>0))return false;
   return bound(habitat==="land"?x.airK:x.surfaceK)
  }
  check(w&&w.source===PIN&&w.preset===preset&&["temperate","humid","cold"].includes(preset)&&idsOk(ids)&&eq(w.ids,ids)&&Number.isSafeInteger(start)&&start>=0&&start%10800===0&&Array.isArray(w.hours)&&w.hours.length===3,"WEATHER_WINDOW");
  const sum=[0,0],air=[0,0],surface=[0,0];
  for(let h=0;h<3;h++){
   const q=w.hours[h];check(q.start===start+h*3600&&q.end===q.start+3600&&Array.isArray(q.before)&&q.before.length===2&&q.before.every(temperatureForPair)&&Array.isArray(q.after)&&q.after.length===2&&q.after.every(temperatureForPair),"WEATHER_TEMPERATURE");
   if(h)check(eq(q.before,w.hours[h-1].after),"WEATHER_CONTINUITY");
   check(Array.isArray(q.radiation)&&q.radiation.length===60,"RADIATION_COVERAGE");
   for(let i=0;i<60;i++){const r=q.radiation[i];check(r.seconds===q.start+(i+1)*60&&Array.isArray(r.cells)&&r.cells.length===2,"RADIATION_CLOCK");for(let j=0;j<2;j++){const c=r.cells[j];check(c.id===ids[j]&&Number.isFinite(c.incomingJm2)&&c.incomingJm2>=0&&c.incomingJm2<=1361*.7*60+1e-9,"RADIATION_UNITS");sum[j]+=c.incomingJm2}}
   for(let j=0;j<2;j++){air[j]+=(q.before[j].airK+q.after[j].airK)/6;surface[j]+=(q.before[j].surfaceK+q.after[j].surfaceK)/6}
  }
  const light=sum.map(x=>x/(10800*1361*.7)),airC=air.map(x=>x-273.15),surfaceC=surface.map(x=>x-273.15);
  const forcing=Array.from({length:6},(_,i)=>({tempC:(i<2?airC:surfaceC)[i%2],light:light[i%2]}));
  const used=habitat==="land"?forcing.slice(0,2):habitat==="aquatic"?forcing.slice(2):forcing;
  check(used.every(f=>f.tempC>=10&&f.tempC<=30&&f.light>=0&&f.light<=1),"WEATHER_RANGE");
  return {airC,surfaceC,light,incomingJm2:sum,forcing,end:start+10800};
 }
 function bridge(a,b){check(eq(a.hours.at(-1).after,b.hours[0].before),"WEATHER_WINDOW_CONTINUITY")}
 return {PIN,derive,bridge,idsOk};
}
export const weather=weatherContract();
