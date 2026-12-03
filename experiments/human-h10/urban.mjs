import {createMarket,advanceMarket,validate as validateMarket,metrics as marketMetrics} from '../human-h09/market.mjs';
import {metrics as cityMetrics} from '../human-h04/city.mjs';
import {initUtility,validateUtility,utilityMetrics} from './utility.mjs';
import {initHousing,validateHousing,housingMetrics,serviceGaps} from './housing.mjs';
import {initRoad,validateRoad,roadMetrics} from './roads.mjs';
export function createUrban(n=100,scenario='normal',policy='shared',housing='legacy',utility='legacy'){if(!['legacy','regional'].includes(utility))throw Error('H10_UTILITY_MODE');if(!['legacy','open','zoned'].includes(housing))throw Error('H10_HOUSING_MODE');const e=initRoad(createMarket(n,'normal','deposit','screened','turnover','weighted','contract','trade'),scenario,policy);if(housing!=='legacy')initHousing(e,housing);if(utility==='regional')initUtility(e);return validate(e);}
export function validate(e){validateMarket(e);validateRoad(e);validateHousing(e);return validateUtility(e);}
export function advanceUrban(previous){validate(previous);return validate(advanceMarket(previous));}
export function metrics(e){const road=roadMetrics(e),city=cityMetrics(e),market=marketMetrics(e);return {minute:market.minute,population:market.population,road,city,market,housing:housingMetrics(e),serviceGaps:serviceGaps(e),utility:utilityMetrics(e)};}
export function save(e){return JSON.stringify(validate(e));}
export function load(raw){if(typeof raw!=='string'||raw.length>=60000000)throw Error('H10_SAVE');return validate(JSON.parse(raw));}
