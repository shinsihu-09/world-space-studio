// Predefined two heldout tasks, six seeds, no target recipe available to proposer.
import assert from 'node:assert/strict';import {mkdirSync,writeFileSync} from 'node:fs';import {evaluate,BASE,TASKS} from './evaluator.mjs';import {propose,choose} from './search.mjs';
mkdirSync('p12-evidence',{recursive:true});
const rows=[];
for(const seed of [101,103,107,109,113,127])for(const name of ['ridge','scarce']){
 const task=TASKS[name],baseline=evaluate(BASE,task);let best={design:[...BASE],result:baseline},history=[],energy=0,loans=0;
 for(let t=0;t<48;t++){const d=propose(seed,name,t,best.design,history);assert(d);const r=evaluate(d,task),improved=r.score>best.result.score;history.push({design:d,result:r,improved});energy+=30+r.energy;loans+=r.material;best=choose(best,d,r)}
 assert(history.some(x=>!x.result.safe));assert(history.some(x=>!x.improved));assert(best.result.delivered>baseline.delivered);assert(best.result.safe);
 rows.push({seed,task:name,baseline,best,energy,loanKg:loans,returnedKg:loans,workMinutes:history.length,history});
}
const out={status:'P12_HELDOUT_PASS',rows,scope:'fictional tool bench; two heldout environments; 48 feedback-driven trials each'};writeFileSync('p12-evidence/heldout.json',JSON.stringify(out,null,2));console.log(JSON.stringify({...out,rows:rows.map(({history,...r})=>r)}))
