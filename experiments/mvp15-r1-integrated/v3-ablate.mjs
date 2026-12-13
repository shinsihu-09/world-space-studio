import fs from 'node:fs'
import assert from 'node:assert/strict'
const root='experiments/mvp15-r1-integrated/'
const read=n=>fs.readFileSync(root+n+'.generated.mjs','utf8')
function write(n,s){fs.writeFileSync(root+n+'.generated.mjs',s)}
function sub(s,a,b){assert.equal(s.split(a).length,2);return s.replace(a,()=>b)}
const trial=read('v3-trial'),base=read('v2-layers-runtime'),candidate=read('v3-runtime')
write('only-graph',sub(base,'./layers-graph.mjs','./v3-graph.generated.mjs'))
write('only-ir',sub(candidate,'./v3-graph.generated.mjs','./layers-graph.mjs'))
for(const [mode,run] of Object.entries({graph:'only-graph',ir:'only-ir',both:'v3-runtime',reference:'v2-layers-runtime'})){
 const t=sub(trial,'./v3-runtime.generated.mjs','./'+run+'.generated.mjs')
 write('ab-'+mode,sub(t,t.slice(t.indexOf("assert(['individual'")),`assert.equal(mode,'${mode}');assert.equal('layeredCalls' in stats,${['ir','both'].includes(mode)})`))
}
