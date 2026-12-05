import {createUrban,advanceUrban,metrics,save,load,validate} from '../human-h10/urban.mjs';
import {survival} from './survival.mjs';
import {addSiteWater} from '../human-h01/life.mjs';
// Deterministic permutation of existing trait vectors; preserves multiset, resources and demographic structure.
// This is a sensitivity ensemble, not a calibrated stochastic population or independent empirical sample.
export const SEEDS=[1,17,97],ENV=['normal','soil-stress'],POLICY=['fixed','adaptive'];
export function seededTraits(e,seed){
 if(!Number.isSafeInteger(seed)||seed<=0||seed>0xffffffff||e.life.revision!==0)throw Error('H11_SEED');
 let x=seed>>>0;const draw=()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296;};
 const people=e.life.cognition.people,traits=people.map(p=>({...p.h07.trait}));
 for(let i=traits.length-1;i>0;i--){const j=Math.floor(draw()*(i+1));[traits[i],traits[j]]=[traits[j],traits[i]];}
 people.forEach((p,i)=>{p.h07.trait=traits[i];});return e;
}
export function experiment(n,seed,environment,policy){
 if(![10,100,1000].includes(n)||!SEEDS.includes(seed)||!ENV.includes(environment)||!POLICY.includes(policy))throw Error('H11_EXPERIMENT');
 const e=seededTraits(createUrban(n,'outage','crossReserve','open','regional','majority','open','community',policy,'cargo','legacy'),seed);
 const stress=environment==='soil-stress'?e.soil*.25:0;
 // Existing H06 soil/pollution transfer: no source or sink; 25% is an explicit synthetic sensitivity setting.
 e.soil-=stress;e.civil.pollutionKgC+=stress;e.civil.pollutedKgC+=stress;
 return validate(e);
}
export function observe(e){const m=metrics(e),h=survival(e);return {...h,population:m.population,births:e.life.counts.births,deaths:e.life.counts.deaths,harvestKgC:e.counts.harvestKgC,soilKgC:e.soil,pollutionKgC:e.civil.pollutionKgC,cleanedKgC:e.civil.cleanedKgC,policy:{completed:m.planner.completed,failed:m.planner.failed},freight:m.road.trips.freight,wealthGini:m.market.wealthGini??null,residual:m.market.residual};}
export function step(e){return advanceUrban(e);}
export {save,load};
