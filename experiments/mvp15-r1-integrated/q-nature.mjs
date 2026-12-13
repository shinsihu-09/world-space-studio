import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const root='experiments/mvp15-r1-integrated/'
function read(name,pin){
 const path=root+name+'.mjs'
 if(pin)assert.equal(execFileSync('git',['hash-object',path],{encoding:'utf8'}).trim(),pin)
 return fs.readFileSync(path,'utf8')
}
function swap(s,a,b){assert.equal(s.split(a).length,2,a);return s.replace(a,()=>b)}
const src='preview/w02-natural/',dst='preview/q-natural/'
fs.cpSync(src,dst,{recursive:true})
function patch(name,pin,field,anchor,old,next){
 const path=src+name+'.js'
 assert.equal(execFileSync('git',['hash-object',path],{encoding:'utf8'}).trim(),pin)
 const s=swap(swap(fs.readFileSync(path,'utf8'),anchor,'const reduce=postIndex(postings);'+anchor),old,next)
 fs.writeFileSync(dst+name+'.js',`import {segments} from '../../${root}q-segment.mjs';const postIndex=segments('${field}');\n`+s)
}
assert.equal(execFileSync('git',['hash-object','preview/engine/simulation-state.js'],{encoding:'utf8'}).trim(),'14481e22182c541bfd7370d012d4dc6a3c33cac0')
patch('planet-water','a81325f788f4c93b201be239a03b7ffeabe36388','amountM3','const start=total(state.water),end=total(w)',
'sum(postings.filter(x=>x.to===k).map(x=>x.amountM3)),outgoing=sum(postings.filter(x=>x.from===k).map(x=>x.amountM3))',
"reduce(undefined,k,'to'),outgoing=reduce(undefined,k,'from')")
patch('biogeochemistry','81af148851c11a5a7429f181deb6d15319e8bcde','amount','const end=validate(next),residualKg={}',
'sum(postings.filter(x=>x.element===k&&x.to===p).map(x=>x.amount)),outgoing=sum(postings.filter(x=>x.element===k&&x.from===p).map(x=>x.amount))',
"reduce(k,p,'to'),outgoing=reduce(k,p,'from')")
let live=read('v3-live','3b9d080cc6c5aaba5bca387477044fbfb0367d35')
live=live.replaceAll('w02-natural','q-natural').replace('const s=fs.readFileSync(name,\'utf8\')',"const s=fs.readFileSync(name,'utf8').replaceAll('w02-natural','q-natural')").replaceAll('live.generated','qlive-world.generated')
live=live.replace('const cpu=process.cpuUsage()', 'const cpu=process.cpuUsage()').replace('const workers=count','const launch=performance.now();const workers=count').replace('const pool={async','const startMs=performance.now()-launch;const pool={async').replace('usage,critical','usage,startMs,rss:process.resourceUsage().maxRSS*1024,critical')
fs.writeFileSync(root+'q-live.generated.mjs',live)
