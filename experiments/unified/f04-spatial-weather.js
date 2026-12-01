// Georeferenced two-cell autonomous experiment: separate water and energy ownership.
import {initial,step,view,pressure,energy,water} from './f04-column.js';
import {directionToLatLon} from './world-core.js';
const check=(v,c)=>{if(!v)throw Error('F04_SPATIAL_'+c);};
const presets={temperate:[288,20,20],cold:[255,20,2],humid:[295,20,180],dry:[315,0,0]};
const L=2.45e6,Cair=1e7,DT=60;
const total=(cells,fn)=>cells.reduce((n,c)=>n+c.areaM2*fn(c.column),0);
const close=(a,b)=>Math.abs(a-b)<=1e-10*Math.max(1,Math.abs(a),Math.abs(b));
export function createWeather(grid,id,preset,day){
 check(typeof id==='string'&&grid.cellIndex.has(id)&&Object.hasOwn(presets,preset)&&Number.isInteger(day)&&day>=1&&day<=365,'INPUT');
 const i=grid.cellIndex.get(id);let e=-1,j=-1;
 for(let k=0;k<grid.edgeCount;k++){const a=grid.edgeCells[2*k],b=grid.edgeCells[2*k+1];if(a===i||b===i){e=k;j=a===i?b:a;break;}}
 check(j>=0&&grid.centerDistances[e]>0,'NEIGHBOR');
 const cells=[i,j].map(k=>{const {lat,lon}=directionToLatLon(Array.from(grid.centers.subarray(3*k,3*k+3)));return {id:grid.cellIds[k],lat,lon,areaM2:grid.areas[k],column:initial(...presets[preset])};});
 return {schema:'f04-two-cell-autonomous-v1',preset,day,seconds:0,distanceM:grid.centerDistances[e],edgeLengthM:grid.edgeLengths[e],cells,initialWaterKg:total(cells,water),initialEnergyJ:total(cells,energy),solarJ:0,outgoingJ:0,vapourExchangeKg:0,last:null};
}
export function advanceWeather(old,{onInterval=null}={}){
 check(old?.schema==='f04-two-cell-autonomous-v1'&&old.seconds<7*86400,'LIMIT');
 let s=structuredClone(old);
 for(let k=0;k<60;k++){
  const previous=s.cells,day=(s.day-1+Math.floor(s.seconds/86400))%365+1;
  const interval=[];
  const next=previous.map(c=>{const r=step(c.column,c.lat,c.lon,day);interval.push({id:c.id,...r.ledger});s.solarJ+=r.ledger.incomingJm2*c.areaM2;s.outgoingJ+=r.ledger.outgoingJm2*c.areaM2;return {...c,column:r.state};});
  // Pressure-gradient-driven, bounded vapor transfer. Dry-air and momentum
  // are not prognostic fields; diagnostic wind is not an actual wind forecast.
  const [a,b]=next,pa=pressure(a.column.vapour),pb=pressure(b.column.vapour);
  const wind=Math.max(-50,Math.min(50,(pa-pb)/s.distanceM/1.2*600));
  const [donor,receiver]=wind>=0?[a,b]:[b,a];
  const q=Math.min(donor.column.vapour*donor.areaM2*.01,Math.abs(wind)*DT*s.edgeLengthM*donor.column.vapour,Math.abs(a.column.vapour-b.column.vapour)/(1/a.areaM2+1/b.areaM2));
  donor.column.vapour-=q/donor.areaM2;receiver.column.vapour+=q/receiver.areaM2;
  // Vapor carries its latent energy through its mass; no extra sensible heat posting.
  const dw=total(next,water)-total(previous,water);
  check(close(total(next,water),total(previous,water))&&next.every(c=>c.column.vapour>=0),'TRANSFER_WATER');
  s.cells=next;s.seconds+=DT;s.vapourExchangeKg+=q;
  const w=total(next,water)-s.initialWaterKg,j=total(next,energy)-(s.initialEnergyJ+s.solarJ-s.outgoingJ);
  check(close(total(next,water),s.initialWaterKg)&&close(total(next,energy),s.initialEnergyJ+s.solarJ-s.outgoingJ),'BALANCE');
  s.last={windDiagnosticMs:wind,exchangeKg:q,waterResidualKg:w,energyResidualJ:j,transferResidualKg:dw};
  if(onInterval)onInterval({seconds:s.seconds,cells:interval});
 }
 return s;
}
export function weatherView(s){if(!s)return null;return {mode:'synthetic-georeferenced-experiment',seconds:s.seconds,day:s.day,preset:s.preset,cells:s.cells.map(c=>({id:c.id,lat:c.lat,lon:c.lon,areaM2:c.areaM2,...view(c.column)})),initialWaterKg:s.initialWaterKg,waterKg:total(s.cells,water),energyJ:total(s.cells,energy),solarJ:s.solarJ,outgoingJ:s.outgoingJ,vapourExchangeKg:s.vapourExchangeKg,last:s.last,scope:'two real cell geometries; synthetic initial water/temperature; separate clock and ledger; no native forcing replacement or forecast validation'};}
