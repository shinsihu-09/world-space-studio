import * as B from '../w09-recovery/generated/world-p03.mjs';
import * as K from '../mvp15-p02-soa/out-p03/kernel.mjs';
import fs from 'node:fs';
import os from 'node:os';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
export const sha=s=>createHash('sha256').update(s).digest('hex'),cases=['100-normal','100-shortage','100-shock','1000-normal'];
export const file=c=>'p04-data/'+c+'.json';
export const read=c=>fs.readFileSync(file(c),'utf8');
export {K,B,assert,fs,os};
export function check(k,n){
 const w=k.snapshot(),m=B.metrics(w);
 assert.equal(m.population,n+m.births-m.deaths);
 assert.equal(m.regions.regions.A.population+m.regions.regions.B.population,m.population);
 for(const x of [m.economy.currencyResidual,m.economy.creditResidual,m.city.materialResidual,m.city.energyResidualJ])assert.equal(x,0);
 for(const r of [m.balance,...Object.values(m.regions.residual)])for(const key of ['water','C','N','P'])assert(Math.abs(r[key])<1e-6);
 assert.equal(Object.values(w.boundaryRoundoff).flatMap(Object.values).length,16);
 return {population:m.population,trades:m.economy.counts.trades,balance:m.balance,carry:w.boundaryRoundoff,actions:k.summary().transactions};
}
