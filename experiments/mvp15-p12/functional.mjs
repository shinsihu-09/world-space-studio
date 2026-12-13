// Additional functional-baseline audit, fixed protocol. Search sees only evaluator feedback.
import assert from 'node:assert/strict';import {mkdirSync,writeFileSync} from 'node:fs';import {evaluate,TASKS} from './evaluator.mjs';import {propose,choose} from './search.mjs';
mkdirSync('p12-evidence',{recursive:true});
const baselines={training:[1,1,0,0],ridge:[1,1,0,0],scarce:[1,0,2,1]},rows=[];
for(const seed of [149,151,157,163,167,173])for(const name of Object.keys(baselines)){
 const task=TASKS[name],design=baselines[name],baseline=evaluate(design,task);assert(baseline.safe&&baseline.delivered>0);
 let best={design:[...design],result:baseline},history=[{design:[...design],result:baseline}],energy=0,loans=0;
 for(let t=0;t<64;t++){const d=propose(seed,name,t,best.design,history);assert(d);const result=evaluate(d,task),improved=result.score>best.result.score;history.push({design:d,result,improved});energy+=30+result.energy;loans+=result.material;best=choose(best,d,result)}
 assert(best.result.score>baseline.score&&best.result.delivered>=baseline.delivered);
 rows.push({seed,task:name,baselineDesign:design,baseline,best,history,energy,loans})
}
const x={status:'P12_FUNCTIONAL_PASS',rows};writeFileSync('p12-evidence/functional.json',JSON.stringify(x,null,2));console.log(JSON.stringify({...x,rows:rows.map(({history,...r})=>r)}))
