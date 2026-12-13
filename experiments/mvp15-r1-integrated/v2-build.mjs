import fs from 'node:fs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const root='experiments/mvp15-r1-integrated/'
function build(name,changes,tail=''){
 let s=fs.readFileSync(root+name+'.mjs','utf8')
 for(const [a,b] of changes){assert.equal(s.split(a).length,2,a);s=s.replace(a,()=>b)}
 fs.writeFileSync(root+'v2-'+name+'.generated.mjs',s+tail)
}
assert.equal(execFileSync('git',['hash-object',root+'layers-runtime.mjs'],{encoding:'utf8'}).trim(),'c6dfd4bb9b6002c6cefab450212205f81db23beb')
build('layers-source.generated',[['let at=0;const groups=',`assert.equal(n,1000000);CLASSES.forEach((c,i)=>counts[c]=[965001,6000,1800,180,20000,1200,360,60,5000,300,90,9][i]);
 let at=0;const groups=`]],"")
build('layers-runtime',[
 ['const s=structuredClone(previous)',`const s={...previous,groups:previous.groups.slice(),regions:previous.regions.map(r=>({...r})),controls:previous.controls.slice(),counts:{...previous.counts}}`],
 ['const stats={groupTransitions','const dirty=new Set();const stats={privateSteps:0,dirty:[],groupTransitions'],
 ['const key=JSON.stringify(g.profile);',`const key=JSON.stringify(g.profile);`],
 ['g.profile=profiles.get(key);add(g);','add({...g,profile:profiles.get(key)});'],
 ['const denied=g.denied;',`if(!dirty.has(id)){dirty.add(id);if(g.detail)g.detail=structuredClone(g.detail)}
    const denied=g.denied;`],
 ['stats.personActions+=k;schedule(g,g.next);',`stats.personActions+=k;
    // Between control barriers simple private actions commute with the regional ledger.
    const limit=Math.min(target,(s.controls[0]?.time??Infinity)-1);
    if(!g.cls.endsWith('-VI')&&!g.cls.endsWith('-I')&&s.regions[g.region].risk<7){
     while(g.next<=limit){
      const dt=g.next-g.last;
      const privateAction=g.thirst+dt>=60?g.water>0:g.hunger+dt>=90?g.food>0:
       g.fatigue+dt>=180||g.profile.ageDays+Math.floor(g.next/1440)<6570;
      if(!privateAction)break;
      stats.affineMinutes+=dt*k;stats.maxInterval=Math.max(stats.maxInterval,dt);
      layered(s,g,g.next,graph);
      stats.privateSteps++;stats.personActions+=k;
      if(g.cls.endsWith('-L'))stats.groupTransitions++;else stats.individualTransitions++;
     }
    }
    schedule(g,g.next);`],
 ['stats.organization=org.report();','stats.dirty=[...dirty];stats.organization=org.report();']
])
