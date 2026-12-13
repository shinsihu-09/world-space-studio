import fs from 'node:fs'
import os from 'node:os'
import {randomFillSync,createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const root=fs.mkdtempSync(os.tmpdir()+'/d12-io-'),now=()=>performance.now()
try{
 for(const bytes of [11178173,11196398]){
  const src=randomFillSync(Buffer.alloc(bytes)),copy=Buffer.alloc(bytes)
  const sha=x=>createHash('sha256').update(x).digest('hex')
  for(let i=0;i<3;i++){
   let t=now()
   for(let j=0;j<32;j++)copy.set(src)
   const ms=(now()-t)/32
   const start=now(),fd=fs.openSync(root+'/next','wx')
   fs.writeFileSync(fd,copy);const written=now()
   fs.fsyncSync(fd);fs.closeSync(fd);fs.renameSync(root+'/next',root+'/head')
   const dir=fs.openSync(root,'r');fs.fsyncSync(dir);fs.closeSync(dir)
   const durable=now(),saved=fs.readFileSync(root+'/head'),read=now()
   assert.equal(sha(src),sha(saved))
   console.log(JSON.stringify({bytes,ms,copyGBs:bytes/ms/1e6,write:written-start,sync:durable-written,durable:durable-start,read:read-durable}))
  }
 }
}finally{fs.rmSync(root,{recursive:true})}
