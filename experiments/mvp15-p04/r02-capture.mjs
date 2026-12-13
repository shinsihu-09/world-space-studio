// Capture real P03 proposal inputs without touching the accepted engine.
// Instrumented copy is not an operational candidate.
import {K,read,check,sha,assert,fs,cases} from './base.mjs';
import {createHash} from 'node:crypto';
const src='experiments/mvp15-p02-soa/out-p03',dst='experiments/mvp15-p02-soa/out-p04-r02';
assert(!fs.existsSync(dst));
for(const line of fs.readFileSync('experiments/mvp15-p04/pins','utf8').trim().split('\n')){
 const [hash,name]=line.split(/ +/);
 assert.equal(createHash('sha256').update(fs.readFileSync(src+'/'+name)).digest('hex'),hash,name);
}
fs.cpSync(src,dst,{recursive:true});
const file=dst+'/policy-c02.mjs';let s=fs.readFileSync(file,'utf8');
const anchor='export function propose(s,observation,cohortStats=null){';
assert.equal(s.split(anchor).length,2);
s=s.replace(anchor,()=>anchor+'\n globalThis.__p04R02Capture?.(s,observation);');
fs.writeFileSync(file,s);
const C=await import('../mvp15-p02-soa/out-p04-r02/kernel.mjs');
const {propose}=await import('../mvp15-p02-soa/out-p03/policy-c02.mjs');
fs.mkdirSync('p04-r02-data',{recursive:true});
fs.mkdirSync('p04-r02-evidence',{recursive:true});
for(const c of cases){
 const raw=read(c),ref=await K.restore(raw),inst=await C.restore(raw);
 const rows=[];let capture=null;
 globalThis.__p04R02Capture=(s,o)=>{
  if(capture!==null)return;
  assert(s.h07&&!s.h11Cohort,'R02_UNSUPPORTED_COHORT');
  const expected=propose(s,o);
  capture=JSON.parse(JSON.stringify({s,o}));
  assert.deepEqual(propose(capture.s,capture.o),expected,'capture roundtrip');
  capture.expected=expected;
 };
 try{
  for(let i=0;i<12;i++){
   capture=null;inst.run(1);ref.run(1);
   assert(capture,'missing real input');
   assert.equal(await inst.save(),await ref.save(),'capture changes world');
   const data=JSON.stringify(capture);
   fs.writeFileSync('p04-r02-data/'+c+'-'+i+'.json',data);
   rows.push({i,revision:capture.o.revision,people:capture.s.people.length,intents:capture.expected.length,inputHash:sha(data),worldHash:sha(await inst.save())});
  }
 }finally{delete globalThis.__p04R02Capture;}
 const r={kind:'R02_CAPTURE',c,rows,ledger:check(inst,parseInt(c))};
 fs.writeFileSync('p04-r02-evidence/'+c+'-capture.json',JSON.stringify(r));console.log(JSON.stringify({kind:r.kind,c,rows:rows.length,first:rows[0],last:rows.at(-1)}));
}
