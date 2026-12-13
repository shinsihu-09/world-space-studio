// Resource evidence only; does not launch another failed R04 trial.
import os from 'node:os';import {readFileSync} from 'node:fs';import {join,dirname} from 'node:path';
const read=p=>{try{return readFileSync(p,'utf8').trim()}catch{return null}};
export function probe(){
 const base='/sys/fs/cgroup',line=read('/proc/self/cgroup')?.split('\n').find(s=>s.startsWith('0::')),rel=line?.slice(3),mount=read('/proc/self/mountinfo')?.split('\n').find(s=>s.includes(' - cgroup2 '));
 let quota=null,paths=[],complete=false;
 if(rel&&rel.startsWith('/')&&!rel.split('/').includes('..')&&mount){
  const f=mount.split(' '),root=f[3],mp=f[4];
  if(mp===base&&(root==='/'||rel===root||rel.startsWith(root+'/'))){
   let p=join(base,root==='/'?rel:rel.slice(root.length));quota=Infinity;complete=true;
   while(true){const raw=read(join(p,'cpu.max'));paths.push({path:p,raw});
    if(raw===null){complete=false;break}const [a,b]=raw.split(/\s+/);if(a!=='max'){if(!(Number(a)>0&&Number(b)>0)){complete=false;break}quota=Math.min(quota,Number(a)/Number(b))}
    if(p===base)break;const q=dirname(p);if(q===p||!q.startsWith(base)){complete=false;break}p=q;
   }
   // A delegated mount cannot prove ancestor constraints outside its visible root.
   if(root!=='/')complete=false;
  }
 }
 const logical=os.availableParallelism(),effective=complete?Math.min(logical,quota):null;
 return {node:process.version,host:os.hostname(),logical,quota:quota===Infinity?'max':quota,paths,complete,effective,allowFour:complete&&effective>=5,memoryMax:read(base+'/memory.max'),freeMem:os.freemem()};
}
if(import.meta.url===new URL(process.argv[1],'file:').href){const x=probe();console.log(JSON.stringify(x,null,2));if(process.argv.includes('--require-four')&&!x.allowFour)process.exitCode=42}
