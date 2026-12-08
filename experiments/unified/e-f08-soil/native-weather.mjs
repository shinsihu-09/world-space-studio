import assert from 'node:assert/strict';
import {createSimulationState} from '../../../native/preview/engine/simulation-state.js';
import {DEFAULT_WORLD} from '../../../native/preview/engine/world-core.js';
import {createWeather,advanceWeather,weatherView} from '../../../native/preview/engine/f04-spatial-weather.js';
import {weather} from '../e-f08-weather/weather.mjs';
export function weatherTrial(preset,hours){
 const grid=createSimulationState({...DEFAULT_WORLD,radius:100000},{level:2}).grid;
 let s=createWeather(grid,'PX/2/0/0',preset,182),records=[],ids=s.cells.map(c=>c.id),maxWater=0,maxEnergy=0;
 const temps=s=>weatherView(s).cells.map(c=>({airK:c.airK,surfaceK:c.surfaceK,soilK:c.soilK}));
 for(let i=0;i<hours;i++){const old=s,before=temps(s),start=s.seconds,serialized=JSON.stringify(old),radiation=[];
  s=advanceWeather(s,{onInterval:q=>radiation.push({seconds:q.seconds,cells:q.cells.map(c=>({id:c.id,incomingJm2:c.incomingJm2}))})});
  assert.equal(JSON.stringify(old),serialized);assert.equal(s.seconds,start+3600);maxWater=Math.max(maxWater,Math.abs(s.last.waterResidualKg));maxEnergy=Math.max(maxEnergy,Math.abs(s.last.energyResidualJ));
  records.push({start,end:s.seconds,before,after:temps(s),radiation})
 }
 return {preset,ids,hours,windows:Array.from({length:hours/3},(_,i)=>({source:weather.PIN,preset,ids,hours:records.slice(i*3,i*3+3)})),maxHourlyWaterResidualKg:maxWater,maxHourlyEnergyResidualJ:maxEnergy,final:weatherView(s)}
}
