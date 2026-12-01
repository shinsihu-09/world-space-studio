import {createChain,advanceChain,chainView} from './e-f05-catchment.js';
import {initializeOcean,stepOcean,oceanView,oceanTotal} from './e-f06-ocean.js';
const check=(v,c)=>{if(!v)throw Error('E_COAST_'+c)};
const near=(a,b,scale)=>Math.abs(a-b)<=1e-8+1e-9*Math.max(1,scale,Math.abs(a),Math.abs(b));
export function runCoastTrial(base,preset){
 check(['historical','storm'].includes(preset),'PRESET');
 let land=createChain(base,'NZ/7/51/111',preset),sea=initializeOcean(base,'summer');
 check(land.terminal===sea.cells[0].id&&land.cells.at(-1).id===sea.landId,'OUTLET');
 const startLand=chainView(land),startSea=oceanTotal(sea),W=1000*startLand.totals.waterM3+startSea.water,M=startLand.totals.mineralKg;
 let lastW=0,lastM=0,deliveredKg=0,sedimentKg=0,steps=0,maxWaterResidualKg=0;
 const sample=()=>({seconds:sea.seconds,deliveredKg,sedimentKg,sea:oceanView(sea.cells[0])}),series=[sample()];
 for(let h=0;h<24;h++){
  land=advanceChain(land,base,{onInterval:current=>{
   const w=current.ledger.outletM3-lastW,m=current.ledger.outletKg-lastM;
   check(w>=0&&m>=0,'TRANSFER');lastW=current.ledger.outletM3;lastM=current.ledger.outletKg;
   stepOcean(sea,{riverKg:1000*w});deliveredKg+=1000*w;sedimentKg+=m;steps++;
   const v=chainView(current),o=oceanTotal(sea),expected=W+1000*(current.ledger.rainM3-current.ledger.evapM3-current.ledger.transpirationM3)+sea.ledger.snowfallKg;
   const res=1000*v.totals.waterM3+o.water-expected;
   check(near(res,0,W)&&near(v.totals.mineralKg+sedimentKg,M,M),'BALANCE');maxWaterResidualKg=Math.max(maxWaterResidualKg,Math.abs(res));
  }});
  series.push(sample());
 }
 const v=chainView(land),o=oceanTotal(sea),l=sea.ledger;
 const residuals={waterKg:1000*v.totals.waterM3+o.water-(W+1000*(land.ledger.rainM3-land.ledger.evapM3-land.ledger.transpirationM3)+l.snowfallKg),saltKg:o.salt-startSea.salt,mineralKg:v.totals.mineralKg+sedimentKg-M,seaHeatJ:o.H-(startSea.H+l.riverHeatJ+l.snowfallHeatJ+l.landHeatJ+l.oceanHeatJ)};
 check(steps===1440&&land.seconds===sea.seconds&&near(deliveredKg,1000*land.ledger.outletM3,deliveredKg)&&near(l.riverKg,deliveredKg,deliveredKg)&&near(sedimentKg,land.ledger.outletKg,M),'FINAL_TRANSFER');
 check(near(residuals.waterKg,0,W)&&near(residuals.saltKg,0,startSea.salt)&&near(residuals.mineralKg,0,M)&&near(residuals.seaHeatJ,0,Math.abs(startSea.H)+Math.abs(l.oceanHeatJ)+Math.abs(l.riverHeatJ)+Math.abs(l.landHeatJ)),'FINAL_BALANCE');
 return {schema:'e-f06-coast-link-v1',preset,steps,series,deliveredKg,sedimentKg,riverHeatJ:l.riverHeatJ,residuals,maxWaterResidualKg,activeWorldChanged:false,humanCount:0,scope:'24h coupled land and sea research stocks; river 2C assumed; ocean heat boundary open, land thermal stock absent; passive coastal sediment receiver; sea summer forcing synthetic, not observed discharge or closed heat cycle'};
}
