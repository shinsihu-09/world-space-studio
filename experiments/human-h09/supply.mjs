import {recordShipment} from '../human-h11/trade.mjs';
// H09 opt-in: actual cash settlement for existing feed consumed at the livestock plant.
// Physical stock remains owned by the original production engine; no second inventory.
import {activityUsed} from './activity.mjs';
const PRICE=100,FREIGHT_J=100,check=(v,c)=>{if(!v)throw Error('H09_SUPPLY_'+c);},int=x=>Number.isSafeInteger(x)&&x>=0,nn=x=>Number.isFinite(x)&&x>=0,close=(a,b)=>Math.abs(a-b)<=1e-8;
const reasons=['stock','seller','buyer','budget','labor','energy','route'];
export function feedCharge(q){check(nn(q)&&q>0,'QUANTITY');const value=Math.ceil(q*PRICE);check(int(value)&&value>0,'PRICE');return value;}
export function initSupply(e){check(e.life.revision===0&&e.feed===0&&e.h09.activity,'OPENING');e.h09.supply={method:'feed-cash-v1',attempts:0,filled:0,paid:0,quantityKgC:0,freightLabor:0,freightEnergyJ:0,denials:Object.fromEntries(reasons.map(k=>[k,0]))};}
export const intermediateCost=(e,id)=>id==='B'?(e.h09?.supply?.paid??0):0;
export function procureFeed(e,q,adapter){const s=e.h09.supply,a=e.finance.firms.A,b=e.finance.firms.B;check(s&&nn(q)&&q>0&&typeof adapter?.freight==='function','REQUEST');const cost=feedCharge(q);s.attempts++;const deny=k=>{s.denials[k]++;return false;};
 if(e.feed<q)return deny('stock');if(a.status!=='active')return deny('seller');if(b.status!=='active')return deny('buyer');if(b.cash<cost)return deny('budget');if(e.labor[1]<2)return deny('labor');if(e.energyJ<200+FREIGHT_J)return deny('energy');if(e.mode==='blocked'||!adapter.freight(e,0,1))return deny('route');
 // Existing cash partition is unchanged. The calling production branch immediately consumes q and 200 J.
 b.cash-=cost;a.cash+=cost;a.revenue+=cost;e.labor[1]--;e.energyJ-=FREIGHT_J;e.dissipatedJ+=FREIGHT_J;activityUsed(e,'B','adapter',1,{energyJ:FREIGHT_J});s.filled++;s.paid+=cost;s.quantityKgC+=q;s.freightLabor++;s.freightEnergyJ+=FREIGHT_J;recordShipment(e,'feed',0,1,q,FREIGHT_J,cost);return true;
}
export function validateSupply(e){const s=e.h09.supply;if(s===undefined)return e;check(s?.method==='feed-cash-v1'&&e.h09.attachedMinute===0&&e.h09.activity&&Object.keys(s).length===8&&['attempts','filled','paid','freightLabor','freightEnergyJ'].every(k=>int(s[k]))&&nn(s.quantityKgC)&&Object.keys(s.denials??{}).length===reasons.length&&reasons.every(k=>int(s.denials[k])),'STATE');const t=e.h09.activity.regions.B.tasks;check(s.attempts===s.filled+Object.values(s.denials).reduce((a,b)=>a+b,0)&&s.filled===t.livestock.events&&s.freightLabor===s.filled&&s.freightEnergyJ===s.filled*FREIGHT_J&&s.freightLabor<=t.adapter.labor&&s.freightEnergyJ<=t.adapter.energyJ&&s.filled<=e.city.freight.passed&&s.denials.route<=e.city.freight.denied&&close(s.quantityKgC,t.livestock.feedKgC)&&s.paid+1e-8>=s.quantityKgC*PRICE&&s.paid<=s.quantityKgC*PRICE+s.filled+1e-8,'LEDGER');return e;}
export function supplyMetrics(e){const s=e.h09.supply;return s?{...structuredClone(s),quoteCreditsPerKgC:PRICE,remainingFeedKgC:e.feed}:null;}
