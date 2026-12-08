function soilContract(){
 const check=(x,c)=>{if(!x)throw Error(c)},num=x=>Number.isFinite(x)&&x>=0,close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b)),same=(a,b)=>["id","areaM2","sedimentKg","densityKgM3","porosity","capacityM3","soilM3","surfaceM3"].every(k=>k==="id"?a[k]===b[k]:close(a[k],b[k])),geometry=(a,b)=>["id","areaM2","sedimentKg","densityKgM3","porosity","capacityM3"].every(k=>k==="id"?a[k]===b[k]:close(a[k],b[k]));
 function sample(s,id,total){check(s&&s.id===id&&["areaM2","sedimentKg","densityKgM3","porosity","capacityM3","soilM3","surfaceM3"].every(k=>num(s[k]))&&s.areaM2>0&&s.densityKgM3>0&&s.porosity>0&&s.porosity<1&&s.capacityM3>0,"SOIL_STOCK");const cap=s.porosity*s.sedimentKg/(s.densityKgM3*(1-s.porosity));check(close(cap,s.capacityM3),"SOIL_CAPACITY");check(s.soilM3<=cap+1e-8+1e-12*Math.max(1,cap)&&close(s.soilM3+s.surfaceM3,total),"SOIL_WATER");return Math.min(1,s.soilM3/cap)}
 function derive(w,ww,weatherResult,map){
  const ids=[map[0].from,map[0].to],saturation=[0,0],start=[0,0],end=[0,0],soilC=[0,0],capacityM3=[0,0],thicknessM=[0,0];
  check(w.intervals.length===180,"SOIL_COVERAGE");
  for(let i=0;i<180;i++){const q=w.intervals[i];check(q.soil&&Array.isArray(q.soil.before)&&q.soil.before.length===2&&Array.isArray(q.soil.after)&&q.soil.after.length===2,"SOIL_RECORD");
   for(let j=0;j<2;j++){const a=q.soil.before[j],b=q.soil.after[j],balance=j===0?q.links[0].donor:q.links[0].receiver,x=sample(a,ids[j],balance.initial),y=sample(b,ids[j],balance.end);check(geometry(a,b),"SOIL_GEOMETRY");if(i)check(same(a,w.intervals[i-1].soil.after[j]),"SOIL_CONTINUITY");else{start[j]=x;capacityM3[j]=a.capacityM3;thicknessM[j]=a.capacityM3/a.porosity/a.areaM2}end[j]=y;saturation[j]+=(x+y)/360}
  }
  for(const h of ww.hours)for(let j=0;j<2;j++){const a=h.before[j].soilK,b=h.after[j].soilK;check(Number.isFinite(a)&&Number.isFinite(b)&&a>=283.15&&a<=303.15&&b>=283.15&&b<=303.15,"SOIL_TEMPERATURE");soilC[j]+=(a+b)/6}
  for(let j=0;j<2;j++)soilC[j]-=273.15;
  const forcing=weatherResult.forcing.map((f,i)=>i<2?{...f,moisture:Math.min(1,saturation[i]),soilTempC:soilC[i]}:f);
  return {ids,start,end,saturation,soilC,capacityM3,thicknessM,forcing};
 }
 function bridge(a,b){for(let j=0;j<2;j++)check(same(a.intervals.at(-1).soil.after[j],b.intervals[0].soil.before[j]),"SOIL_WINDOW_CONTINUITY")}
 return {derive,bridge};
}
export const soil=soilContract();
