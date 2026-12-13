import fs from 'node:fs'
const root='experiments/mvp15-r1-integrated/'
const read=n=>fs.readFileSync(root+n+'.generated.mjs','utf8')
const emit=(n,s)=>fs.writeFileSync(root+n+'.generated.mjs',s)
emit('q-table',read('v3-runtime').replace('v3-graph.generated','q-graph.generated'))
emit('q-clock',read('q-runtime').replace('q-graph.generated','v3-graph.generated'))
for(const [m,path] of Object.entries({ref:'v3-runtime',table:'q-table',clock:'q-clock',joint:'q-runtime'})){
 const t=read('q-trial').replace('q-runtime.generated',path+'.generated').replace("mode==='fourth'?Q","mode==='"+m+"'?Q")
 emit('q-'+m+'-trial',t.slice(0,t.indexOf("assert(['individual'"))+"assert.equal(mode,'"+m+"');assert.equal('vectorRows' in stats,"+['clock','joint'].includes(m)+")")
}
