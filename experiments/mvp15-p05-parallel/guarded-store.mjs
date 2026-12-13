// Cooperative local Linux-only guard. Dedicated directories; never mix with unguarded B004 writers.
import {mkdirSync,openSync,closeSync,readFileSync,writeFileSync,readdirSync,existsSync,unlinkSync,fsyncSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const SELF=fileURLToPath(import.meta.url), marker='P05-GUARDED-V1',guard='GUARD',legacy='LOCK';
const ok=(b,m)=>{if(!b)throw Error(m)};
function syncDir(root){const fd=openSync(root,'r');try{fsyncSync(fd)}finally{closeSync(fd)}}
const [mode,rootArg,...args]=process.argv.slice(2);ok(rootArg,'ROOT_REQUIRED');const root=resolve(rootArg);
if(mode!=='_worker'){
  // Never initialize a legacy store; init must be explicitly selected.
  if(mode==='init')mkdirSync(root,{recursive:true});else ok(existsSync(join(root,marker)),'NOT_GUARDED');
  const r=spawnSync('flock',['-x','-n','-E','75','--no-fork',join(root,guard),process.execPath,SELF,'_worker',root,mode,...args],{stdio:'inherit',timeout:20000,killSignal:'SIGKILL'});
  if(r.error)throw r.error;if(r.signal){console.error('GUARDED_CHILD_SIGNAL',r.signal);process.exitCode=1}else process.exitCode=r.status??1;
}else{
  // Internal worker is trusted code, not a public RPC; callers must use outer command.
  const [action,...p]=args;const mp=join(root,marker);
  if(action==='init'){
    ok(readdirSync(root).every(n=>n===guard),'NONEMPTY_STORE');const fd=openSync(mp,'wx',0o600);try{writeFileSync(fd,marker);fsyncSync(fd)}finally{closeSync(fd)}syncDir(root);console.log(JSON.stringify({initialized:true}));
  }else{
    ok(readFileSync(mp,'utf8')===marker,'MARKER');
    const {SafeGenerations}=await import('./safe-generations.mjs');const {SocialPopulation}=await import('./social.mjs');const g=new SafeGenerations(root);
    if(action==='commit'){
      ok(p.length===2,'ARGS');const snapshot=JSON.parse(readFileSync(p[0],'utf8'));const pop=new SocialPopulation(snapshot);console.log(JSON.stringify(g.commit(pop,p[1]==='null'?null:p[1])));
    }else if(action==='head')console.log(JSON.stringify(g.head()));
    else if(action==='audit'){const h=g.head();ok(h&&h.current===p[0],'CAS');const pop=new SocialPopulation(g.load(h.current).snapshot());console.log(JSON.stringify({revision:pop.revision,worldId:pop.worldId,verified:!!pop.audit()}));}
    else if(action==='recover-lock'){
      // OS lock excludes other compliant workers; stale legacy lock is only removed on explicit validated CAS.
      const h=g.head();ok(h&&h.current===p[0],'CAS');ok(existsSync(join(root,legacy)),'NO_STALE_LOCK');const pop=new SocialPopulation(g.load(h.current).snapshot());pop.audit();unlinkSync(join(root,legacy));syncDir(root);console.log(JSON.stringify({recovered:true,current:h.current,revision:pop.revision}));
    }else throw Error('ACTION');
  }
}
