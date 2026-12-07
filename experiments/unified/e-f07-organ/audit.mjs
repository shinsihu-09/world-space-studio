import {api} from './organ.mjs';
import fs from 'node:fs';
function audit(api){
 const check=(v,m)=>{if(!v)throw Error(m)}, js=JSON.stringify;
 const cases=[],max={C:0,N:0,P:0,water:0};let restart=0,steps=0;
 for(const climate of ["dry","wet","seasonal"])for(const clip of [0,15,30])for(const nAdd of [0,.0028])for(const remob of [false,true]){
  let s=api.init({climate,clip,nAdd,remob}),series=[api.metrics(s)];
  for(let day=1;day<=90;day++){
   const before=js(s),next=api.step(s);check(js(s)===before,"mutation");s=next;series.push(api.metrics(s));steps++;
   for(const k of Object.keys(max))max[k]=Math.max(max[k],s.maxResidual[k]);
   if(day===45){let replay=JSON.parse(js(s));for(let j=46;j<=90;j++)replay=api.step(replay);restart+=45;check(replay.day===90,"restart duration");s.replayExpected=undefined;series.replay=js(replay)}
  }
  check(series.replay===js(s),"restart exact");delete series.replay;
  check(remob||s.ledger.shootReserveN===0&&s.ledger.shootReserveC===0,"disabled path");
  check(s.ledger.uptakeN>0,"uptake");
  cases.push({options:s.options,series,final:api.metrics(s),residual:s.maxResidual});
 }
 const tests=[];
 function pass(name,fn){fn();tests.push(name)}
 function reject(fn){let bad=false;try{fn()}catch{bad=true}check(bad,"invalid accepted")}
 pass("bad options",()=>reject(()=>api.init({clip:14})));
 pass("negative forcing",()=>reject(()=>api.step(api.init(),{rain:-1,light:1,temp:18,demand:1})));
 pass("corrupt stock",()=>{const s=api.init();s.stock.N.leaf=-1;reject(()=>api.step(s))});
 pass("corrupt positive stock",()=>{const s=api.init();s.stock.N.leaf+=.1;reject(()=>api.step(s))});
 pass("zero nitrogen donor",()=>{const s=api.init();for(const p of Object.keys(s.stock.N))s.stock.N[p]=0;s.initial.N=0;const n=api.step(s);check(n.ledger.uptakeN===0&&n.ledger.shootReserveN===0&&n.ledger.shootNewN===0,"zero N")});
 pass("no root uptake",()=>{const s=api.init();s.stock.C.air+=s.stock.C.root;s.stock.C.root=0;const n=api.step(s);check(n.ledger.uptakeN===0,"no root")});
 pass("dark no soil uptake without mobile carbon",()=>{const n=api.step(api.init(),{rain:0,light:0,temp:18,demand:4});check(n.ledger.gpp===0&&n.ledger.uptakeN===0,"dark")});
 pass("empty reserves",()=>{const s=api.init();for(const k of ["C","N"])for(const p of ["rootReserve","crownReserve"]){s.stock[k][k==="C"?"air":"mineral"]+=s.stock[k][p];s.stock[k][p]=0}const n=api.step(s);check(n.ledger.shootReserveN===0&&n.ledger.shootReserveC===0,"empty")});
 pass("zero water",()=>{const s=api.init();s.water=0;s.initial.water=0;const n=api.step(s,{rain:0,light:15,temp:18,demand:4});check(n.ledger.gpp===0&&n.ledger.uptakeN===0&&n.water===0,"dry")});
 pass("nitrogen fertilizer exact input",()=>{const s=api.step(api.init({nAdd:.0028}));check(s.ledger.Ninput===.0028,"N input")});
 pass("repeated harvest conserved",()=>{let s=api.init({clip:15});for(let i=0;i<30;i++)s=api.step(s);check(s.ledger.harvestC===s.stock.C.harvest&&s.stock.C.harvest>0,"harvest")});
 pass("remobilization active",()=>check(cases.filter(c=>c.options.remob).some(c=>c.final.shootReserveN>0&&c.final.shootReserveC>0),"path inactive"));
 const report={scope:"synthetic daily single herb functional type; no isotope equivalence; no model scoring",cases:cases.length,steps,restartSteps:restart,tests,maxResidual:max,reference:{source:"Yang et al. 2023, Zenodo 8132465, prior exposed 40 observations",remobilizedNShareRange:[.1496431849,.9401766015],note:"reference only; modeled gross pathway differs from isotope-derived attribution"},results:cases};
 return report;
}
const r=audit(api);const out=JSON.stringify(r);const stored=JSON.parse(fs.readFileSync(new URL('./result.json',import.meta.url),'utf8'));const compare=(a,b)=>{if(typeof a==='number'){if(Math.abs(a-b)>1e-12+1e-12*Math.abs(a))throw Error('numeric drift');}else if(a&&typeof a==='object'){if(JSON.stringify(Object.keys(a))!==JSON.stringify(Object.keys(b)))throw Error('keys');for(const k of Object.keys(a))compare(a[k],b[k]);}else if(a!==b)throw Error('value drift');};compare(r,stored);console.log(JSON.stringify({cases:r.cases,steps:r.steps,restartSteps:r.restartSteps,tests:r.tests,maxResidual:r.maxResidual}));
