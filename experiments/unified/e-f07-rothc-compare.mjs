// Independently written carbon-only kernel based on documented RothC equations.
// Monthly time step, t C/ha. No import into native/experimental F07 runtime.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
const x=JSON.parse(await readFile('e-f07-rothc-evidence/upstream.json','utf8'));
const K=[10,.3,.66,.02], sum=a=>a.reduce((s,v)=>s+v,0);
const near=(a,b)=>Math.abs(a-b)<=1e-10+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
function month(p,r){
 const rate=r.rateModifiers.reduce((a,b)=>a*b,1),remaining=p.slice(0,4).map((v,i)=>v*Math.exp(-rate*K[i]/12));
 const lost=sum(p.slice(0,4).map((v,i)=>v-remaining[i]));
 const ratio=1.67*(1.85+1.60*Math.exp(-.0786*r.clayPct)),retained=lost/(1+ratio),carbon=r.plantInputTCperHa,manure=r.manureInputTCperHa,dpm=r.dpmRpmRatio/(1+r.dpmRpmRatio);
 const next=[remaining[0]+carbon*dpm+.49*manure,remaining[1]+carbon*(1-dpm)+.49*manure,remaining[2]+.46*retained,remaining[3]+.54*retained+.02*manure,p[4]];
 const co2=lost-retained;assert.ok(next.every(v=>Number.isFinite(v)&&v>=0)&&near(sum(next)+co2,sum(p)+carbon+manure));return {next,co2};
}
const cases=[];
for(const c of x.cases){let p=c.initialTCperHa.slice(),max=0,maxBalance=0,resp=0;const t=performance.now();for(const r of c.rows){const a=month(p,r);max=Math.max(max,...a.next.map((v,i)=>Math.abs(v-r.poolsTCperHa[i])),Math.abs(a.co2-r.co2TCperHa));assert.ok(a.next.every((v,i)=>near(v,r.poolsTCperHa[i]))&&near(a.co2,r.co2TCperHa));maxBalance=Math.max(maxBalance,Math.abs(sum(a.next)+a.co2-sum(p)-r.plantInputTCperHa-r.manureInputTCperHa));resp+=a.co2;p=a.next;}cases.push({name:c.name,months:c.rows.length,finalPoolsTCperHa:p,co2TCperHa:resp,maxDifferenceTCperHa:max,maxBalanceTCperHa:maxBalance,jsMs:performance.now()-t,pythonSeconds:c.pythonSeconds});}
assert.ok(cases.find(c=>c.name==='wet').co2TCperHa>cases.find(c=>c.name==='dry').co2TCperHa);
const report={cases,sourceCommit:x.commit,scope:'Numerical equation/units compatibility against actual pinned RothC functions; shared upstream rate modifiers, not independent climate validation. F07 two-pool CNP unchanged; different pool topology and N/P, water ownership prevent direct drop-in. No observational skill claim.'};
await writeFile('e-f07-rothc-evidence/comparison.json',JSON.stringify(report,null,2));console.log('E_F07_ROTHC_COMPARE_PASS',JSON.stringify(report));
