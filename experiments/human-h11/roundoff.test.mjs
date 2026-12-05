import test from 'node:test';
import assert from 'node:assert/strict';
import {recordConsumption,regionalReturns} from '../human-h10/utility.mjs';
const opening={generated:358.36220000055994,processed:358.36219999999776,backlog:7.167877402736167e-15}; // Actual day-4 zone A waste row, run 47513682647.
const zero=()=>({generated:0,processed:0,backlog:0});
function setup(){return {life:{people:[{id:'H1',cellId:'A'}],last:Array.from({length:100},()=>({agentId:'H1',accepted:true,kind:'eat',amount:.003})),consumed:{foodKgC:opening.backlog,waterM3:0}},h10:{utility:{zones:{A:{waste:{...opening},sewer:zero()},B:{waste:zero(),sewer:zero()}}}},city:{zones:['A','B'].map(id=>({id,outage:false,powerOn:true,capacity:{waste:2000,sewer:1},used:{waste:0,sewer:0},service:{waste:{demand:0,served:0,denied:0},sewer:{demand:0,served:0,denied:0}}}))}};}
test('H11 day-4 actual opening row: sequential receipts vs bulk processing, unchanged 1e-9 flow tolerance',()=>{
 const e=setup(),r=e.h10.utility.zones.A.waste,old={...opening};let failedAt=null,max=0;
 for(let i=1;i<=2000;i++){
  for(const z of e.city.zones)z.used={waste:0,sewer:0};
  for(const a of e.life.last){e.life.consumed.foodKgC+=a.amount;old.generated+=a.amount;old.backlog+=a.amount;}
  recordConsumption(e);const result=regionalReturns(e);assert.ok(result.c<=e.life.consumed.foodKgC);e.life.consumed.foodKgC-=result.c;old.processed+=old.backlog;old.backlog=0;
  if(failedAt===null&&Math.abs(old.generated-old.processed)>1e-9)failedAt=i;
  const residual=r.generated-(r.processed+r.backlog);max=Math.max(max,Math.abs(residual));assert.ok(Math.abs(residual)<=1e-9);assert.ok(r.backlog>=0);assert.ok(Math.abs(r.backlog-e.life.consumed.foodKgC)<=1e-9);
 }
 assert.equal(failedAt,782);assert.ok(Math.abs(old.generated-old.processed)>1e-9);assert.ok(Math.abs(r.generated-(opening.generated+600))<=1e-10);assert.ok(Math.abs(r.processed-(opening.processed+600))<=1e-10);
 console.log('H11_ROUNDOFF_FIXTURE',JSON.stringify({failedAt,oldResidual:old.generated-old.processed,newResidual:r.generated-(r.processed+r.backlog),max,carry:r.roundoff}));
});
