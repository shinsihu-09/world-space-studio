import fs from 'node:fs';
import {base,trace} from './origin.mjs';
function audit(base,trace){
 const assert=(v,m)=>{if(!v)throw Error(m)},js=JSON.stringify;
 let baselineSteps=0,protocolSteps=0,restartSteps=0,max={ancestryResidualC:0,ancestryResidualN:0,retainedResidualC:0,retainedResidualN:0},results=[];
 const record=m=>{for(const k of Object.keys(max))max[k]=Math.max(max[k],m[k]);return m};
 for(const climate of ["dry","wet","seasonal"])for(const clip of [0,15,30])for(const nAdd of [0,.0028])for(const remob of [false,true]){
  const options={climate,clip,nAdd,remob};let x=trace.init(options),s=base.init(options);
  assert(js(s)===js(x.physical),"INIT");
  for(let d=1;d<=90;d++){const old=js(x);s=base.step(s);x=trace.step(x);assert(js(x.physical)===js(s)&&old!==js(x),"BASELINE");record(trace.metrics(x));baselineSteps++}
 }
 for(const clip of [15,30])for(const nAdd of [0,.0028])for(const remob of [false,true]){
  let x=trace.init({climate:"wet",clip,nAdd,remob},true);
  const series=[record(trace.metrics(x))],before0=js(x);
  assert(x.physical.stock.C.leaf===0,"FULL_CLIP");
  let replay=null;
  for(let d=1;d<=60;d++){const old=js(x),prev=x;x=trace.step(x);assert(js(prev)===old,"MUTATION");series.push(record(trace.metrics(x)));protocolSteps++;
   if(d===30){replay=JSON.parse(js(x));for(let j=31;j<=60;j++){replay=trace.step(replay);restartSteps++}}
  }
  assert(js(x)===js(replay),"RESTART");
  const ratio=(a,b)=>b>0?a/b:null;
  const windows=[[0,30],[30,60]].map(([a,b])=>{const p=series[a],q=series[b],delta=k=>q[k]-p[k];return {start:a,end:b,harvestC:delta("harvestC"),harvestN:delta("harvestN"),oldCShare:ratio(delta("oldHarvestC"),delta("harvestC")),oldNShare:ratio(delta("oldHarvestN"),delta("harvestN")),retainedCShare:ratio(delta("retainedHarvestC"),delta("harvestC")),retainedNShare:ratio(delta("retainedHarvestN"),delta("harvestN")),grossReserveNShare:ratio(delta("grossReserveN"),delta("grossReserveN")+delta("grossMobileN"))}});
  results.push({options:x.physical.options,series,windows});
 }
 const tests=[];
 function reject(name,f){let rejected=false;try{f()}catch{rejected=true}assert(rejected,name);tests.push(name)}
 reject("negative tag",()=>{const x=trace.init();x.tag.N.root=-1;trace.step(x)});
 reject("excess tag",()=>{const x=trace.init();x.tag.C.air=10;trace.step(x)});
 reject("unbalanced tag",()=>{const x=trace.init();x.tag.C.root*=.5;trace.step(x)});
 reject("retained outside plant",()=>{const x=trace.init();x.retained.N.mineral=.001;trace.step(x)});
 reject("invalid forcing",()=>trace.step(trace.init(),{rain:-1,light:1,temp:20,demand:1}));
 const zero=trace.step(trace.init({climate:"wet",clip:15,nAdd:0,remob:false},true));
 assert(zero.physical.ledger.gpp===0&&zero.physical.stock.C.leaf===0,"zero leaf no regrowth without reserve");tests.push("zero leaf no spontaneous carbon");
 const active=trace.step(trace.init({climate:"wet",clip:15,nAdd:0,remob:true},true));
 assert(active.physical.ledger.gpp===0&&active.physical.stock.C.leaf>0&&active.tag.C.leaf>0,"reserve regenerates leaf");tests.push("reserve enables initial leaf regeneration");
 return {scope:"Synthetic protocol-boundary diagnostic, not replication or isotope model",baselineSteps,protocolSteps,restartSteps,tests,max,results};
}
const r=audit(base,trace), stored=JSON.parse(fs.readFileSync(new URL('./result.json',import.meta.url),'utf8'));
function compare(a,b){if(typeof a==='number'){if(typeof b!=='number'||Math.abs(a-b)>1e-12+1e-12*Math.abs(a))throw Error('drift');}else if(a&&typeof a==='object'){if(!b||JSON.stringify(Object.keys(a))!==JSON.stringify(Object.keys(b)))throw Error('keys');for(const k of Object.keys(a))compare(a[k],b[k]);}else if(a!==b)throw Error('value');}compare(r,stored);console.log(JSON.stringify({baselineSteps:r.baselineSteps,protocolSteps:r.protocolSteps,restartSteps:r.restartSteps,max:r.max,tests:r.tests}));
