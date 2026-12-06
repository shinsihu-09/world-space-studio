import {initFeedback,feedback} from '../human-h11/feedback.mjs';
import {initCohort,validateCohort,cohortMetrics} from '../human-h11/cohort.mjs';
import {initTrade,validateTrade,tradeMetrics} from '../human-h11/trade.mjs';
import {initPlanner,validatePlanner,plannerMetrics} from '../human-h11/planner.mjs';
import {initInstitutions,validateInstitutions,institutionMetrics} from './institutions.mjs';
import {initExchange,validateExchange,exchangeMetrics} from './exchange.mjs';
import {createMarket,advanceMarket,validate as validateMarket,metrics as marketMetrics} from '../human-h09/market.mjs';
import {metrics as cityMetrics} from '../human-h04/city.mjs';
import {initGovernance,validateGovernance,governanceMetrics} from './governance.mjs';
import {initUtility,validateUtility,utilityMetrics} from './utility.mjs';
import {initHousing,validateHousing,housingMetrics,serviceGaps} from './housing.mjs';
import {initRoad,validateRoad,roadMetrics} from './roads.mjs';
export function createUrban(n=100,scenario='normal',policy='shared',housing='legacy',utility='legacy',governance='legacy',exchange='legacy',institutions='legacy',planner='legacy',trade='legacy',cohort='legacy',feedbackMode='full'){if(!['legacy','exact'].includes(cohort))throw Error('H11_COHORT_MODE');if(!['legacy','cargo'].includes(trade))throw Error('H11_TRADE_MODE');if(!['legacy','fixed','adaptive'].includes(planner))throw Error('H11_POLICY_MODE');if(!['legacy','community','council'].includes(institutions))throw Error('H10_INSTITUTION_MODE');if(!['legacy','open','trusted'].includes(exchange))throw Error('H10_EXCHANGE_MODE');if(!['legacy','majority','regional'].includes(governance))throw Error('H10_GOV_MODE');if(!['legacy','regional'].includes(utility))throw Error('H10_UTILITY_MODE');if(!['legacy','open','zoned'].includes(housing))throw Error('H10_HOUSING_MODE');const e=initRoad(createMarket(n,'normal','deposit','screened','turnover','weighted','contract','trade'),scenario,policy);if(housing!=='legacy')initHousing(e,housing);if(utility==='regional')initUtility(e);if(governance!=='legacy')initGovernance(e,governance);if(exchange!=='legacy')initExchange(e,exchange);if(institutions!=='legacy')initInstitutions(e,institutions);if(planner!=='legacy')initPlanner(e,planner);if(trade==='cargo')initTrade(e);if(cohort==='exact')initCohort(e);initFeedback(e,feedbackMode);return validate(e);}
export function validate(e){validateMarket(e);validateRoad(e);validateHousing(e);validateUtility(e);validateGovernance(e);validateExchange(e);validateInstitutions(e);validatePlanner(e);validateTrade(e);return validateCohort(e);}
export function advanceUrban(previous){validate(previous);return validate(advanceMarket(previous));}
export function metrics(e){const road=roadMetrics(e),city=cityMetrics(e),market=marketMetrics(e);return {minute:market.minute,population:market.population,road,city,market,housing:housingMetrics(e),serviceGaps:serviceGaps(e),utility:utilityMetrics(e),governance:governanceMetrics(e),exchange:exchangeMetrics(e),institutions:institutionMetrics(e),planner:plannerMetrics(e),trade:tradeMetrics(e),cohort:cohortMetrics(e),feedback:feedback(e)};}
export function save(e){return JSON.stringify(validate(e));}
export function load(raw){if(typeof raw!=='string'||raw.length>=60000000)throw Error('H10_SAVE');return validate(JSON.parse(raw));}
