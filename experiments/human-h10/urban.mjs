import {createMarket,advanceMarket,validate as validateMarket,metrics as marketMetrics} from '../human-h09/market.mjs';
import {metrics as cityMetrics} from '../human-h04/city.mjs';
import {initRoad,validateRoad,roadMetrics} from './roads.mjs';
export function createUrban(n=100,scenario='normal',policy='shared'){return validate(initRoad(createMarket(n,'normal','deposit','screened','turnover','weighted','contract','trade'),scenario,policy));}
export function validate(e){validateMarket(e);return validateRoad(e);}
export function advanceUrban(previous){validate(previous);return validate(advanceMarket(previous));}
export function metrics(e){const road=roadMetrics(e),city=cityMetrics(e),market=marketMetrics(e);return {minute:market.minute,population:market.population,road,city,market};}
export function save(e){return JSON.stringify(validate(e));}
export function load(raw){if(typeof raw!=='string'||raw.length>=60000000)throw Error('H10_SAVE');return validate(JSON.parse(raw));}
