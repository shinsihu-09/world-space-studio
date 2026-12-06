import assert from 'node:assert/strict';
import {audit,readSegment} from './audit-chain.mjs';
const [first,second]=process.argv.slice(2),a=readSegment(first),b=readSegment(second),identity=a.q.identity;
assert.equal(audit([a,b],identity).days,30);
const cases=[['wrong run',()=>audit([a,b],{...identity,run:'1'})],['missing first',()=>audit([b],identity)],['reversed',()=>audit([b,a],identity)],['missing log day',()=>{const t=structuredClone(b);t.log=t.log.replace(/^H11_CHAIN_DAY .*\n/m,'');audit([a,t],identity)}],['altered raw',()=>{const t=structuredClone(b);t.q.raw+=' ';audit([a,t],identity)}],['altered record',()=>{const t=structuredClone(b);t.q.records[1].population++;audit([a,t],identity)}],['false full completion',()=>audit([a,b],identity,{requireFull:true})]];
for(const [name,fn] of cases){assert.throws(fn);console.log('REJECTED',name);}
console.log('H11_AUDIT_FIXTURE_PASS',JSON.stringify({actualPositive:1,negative:cases.length}));
