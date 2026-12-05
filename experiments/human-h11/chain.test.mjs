import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {initial,runSegment,restoreEnvelope} from './chain.mjs';
import {advanceUrban,save} from '../human-h10/urban.mjs';
test('H11 chain actual split run, hash validation, unchanged state and restart',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'h11-chain-')),id={source:'fixture',run:'fixture',n:10,scenario:'outage-adaptive-cargo-individual-v1'};
 try{
  let direct=initial(10);for(let i=0;i<60;i++)direct=advanceUrban(direct);
  const a=runSegment({identity:id,start:0,end:30,outDir:path.join(dir,'a'),interval:15,log:()=>{}});
  const input=path.join(dir,'a','checkpoint.json'),before=fs.readFileSync(input,'utf8');
  const b=runSegment({identity:id,start:30,end:60,input,outDir:path.join(dir,'b'),interval:15,log:()=>{}});
  assert.equal(save(direct),b.raw);assert.equal(b.records.length,5);assert.equal(b.records[2].head,a.head);assert.equal(fs.readFileSync(input,'utf8'),before);
  assert.throws(()=>restoreEnvelope(b,id,59));assert.throws(()=>restoreEnvelope(b,{...id,run:'other'},60));
  const bad=structuredClone(b);bad.raw+=' ';assert.throws(()=>restoreEnvelope(bad,id,60));
  const broken=structuredClone(b);broken.records[1].population++;assert.throws(()=>restoreEnvelope(broken,id,60));
  console.log('H11_CHAIN_FIXTURE',JSON.stringify({minute:60,records:b.records.length,head:b.head,equal:true}));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
