// Bounded local experimental branch. Never promote this profile to fixed Earth.
import {validateEarthText,encodeEarth,EARTH_MAX_BYTES} from '../earth-persistence.js';
import {exportState} from '../model.js';
import {splitRainRows} from './w3-adaptive-candidate.js';
import {refineSimulationRegion} from './spatial-regrid.js';
import {auditTrialTransition} from './w3-remesh-trial.js';
import {auditNativeGrid} from './w1-grid-audit.js';
import {auditNativeTransition} from './w1-conservation-audit.js';
import {buildIntervalLedger} from './w2-interval-ledger.js';
import {prepareExperimentalConservativeContext} from './global-climate-forcing.js';
import {GLOBAL_CLIMATE_DAY_TICKS,GLOBAL_CLIMATE_END_TICKS} from './global-climate-contract.js';
import {advanceReferenceLandscape} from './erosion.js';
import {compensatedSum} from './simulation-state.js';
export const ADAPTIVE_SCHEMA='w3-local-replay-v1',MAX_BRANCH_STEPS=3;
const fail=x=>{throw Error('ADAPTIVE_REPLAY_'+x);};
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-10*Math.max(1,Math.abs(a),Math.abs(b));
async function hash(s){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');}
async function physicalDigest(state){const cp=await exportState(state);delete cp.integrity;for(const o of [cp.simulation.hydrology.lastRun,cp.simulation.erosion.lastRun,cp.simulation.lastStep])if(o)delete o.processingMs;return hash(JSON.stringify(cp));}
function validSteps(n){if(!Number.isInteger(n)||n<1||n>MAX_BRANCH_STEPS)fail('STEPS');}
async function execute(baseText,parent,steps){validSteps(steps);if(typeof parent!=='string'||! /^(PX|NX|PY|NY|PZ|NZ)\/6\/\d+\/\d+$/.test(parent))fail('PARENT');const base=await validateEarthText(baseText);if(!base.grid.cellIndex.has(parent)||base.clock.ticks+BigInt(steps)*60000000n>GLOBAL_CLIMATE_END_TICKS)fail('PROFILE');let s=refineSimulationRegion(base,parent);auditTrialTransition(base,s,parent,true);auditNativeGrid(s.grid);const {rows}=splitRainRows(base,s,parent);const forcingDigest=await hash(JSON.stringify([s.grid.cellIds,rows]));const intervals=[];for(let i=0;i<steps;i++){const start=s.clock.ticks,end=start+60000000n;if(start/GLOBAL_CLIMATE_DAY_TICKS!==(end-1n)/GLOBAL_CLIMATE_DAY_TICKS)fail('INTERVAL');const ctx=prepareExperimentalConservativeContext(s.grid,s.provenance.rainfallInput,start,end,rows);const next=advanceReferenceLandscape(s,{seconds:60},{rainfallContext:ctx});const a=auditNativeTransition(s,next);if(!a.ok||a.localWater.status!=='checked')fail('AUDIT');const ledger=buildIntervalLedger(s,next),r=rows[Number(start/GLOBAL_CLIMATE_DAY_TICKS)],rain=next.drainage.lastFlow.rainByCell;for(let j=0;j<r.length;j++)if(!near(r[j]*s.grid.areas[j]*60,rain[j]*1000))fail('RAIN_CELL');const expected=compensatedSum(r.map((v,j)=>v*s.grid.areas[j]*60)),actual=compensatedSum(rain)*1000;if(!near(expected,actual))fail('RAIN_TOTAL');intervals.push({start:String(start),end:String(end),rainKg:actual,rainResidualKg:actual-expected,waterResidualM3:a.water.residual,postings:ledger.postings,physicalDigest:await physicalDigest(next)});s=next;}return {state:s,forcingDigest,intervals};}
export async function createAdaptiveCapsule(baseText,parent,steps=1){const r=await execute(baseText,parent,steps);const capsule={schema:ADAPTIVE_SCHEMA,baseText,baseDigest:await hash(baseText),parent,steps,forcingDigest:r.forcingDigest,intervals:r.intervals};return {capsule,summary:summary(capsule,r.state)};}
function summary(c,s){return {mode:'isolated-local-experiment',parent:c.parent,steps:c.steps,cells:s.grid.cellCount,ticks:String(s.clock.ticks),intervals:c.intervals,forcingDigest:c.forcingDigest};}
export async function replayAdaptiveCapsule(c){if(!c||c.schema!==ADAPTIVE_SCHEMA||Object.keys(c).sort().join(',')!=='baseDigest,baseText,forcingDigest,intervals,parent,schema,steps'||typeof c.baseText!=='string'||c.baseText.length>EARTH_MAX_BYTES||!Array.isArray(c.intervals)||c.intervals.length!==c.steps)fail('SCHEMA');validSteps(c.steps);if(await hash(c.baseText)!==c.baseDigest)fail('BASE_DIGEST');const r=await execute(c.baseText,c.parent,c.steps);if(r.forcingDigest!==c.forcingDigest||JSON.stringify(r.intervals)!==JSON.stringify(c.intervals))fail('HISTORY');return {capsule:c,summary:summary(c,r.state)};}
export async function extendAdaptiveCapsule(c){validSteps(c.steps+1);await replayAdaptiveCapsule(c);return createAdaptiveCapsule(c.baseText,c.parent,c.steps+1);}
export async function startAdaptiveCapsule(state,parent){return createAdaptiveCapsule(await encodeEarth(state),parent);}
