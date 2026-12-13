import {create} from '../mvp15-cloud-dispatch/session.mjs'
import fs from 'node:fs'
const s=await create({n:100,scenario:'normal',seed:37})
function diff(a,b,path=''){
 if(a===b)return
 if(typeof a==='string'&&typeof b==='string'&&a.startsWith('{')&&b.startsWith('{'))return diff(JSON.parse(a),JSON.parse(b),path)
 if(a&&b&&typeof a==='object'&&typeof b==='object'){
  for(const k of new Set([...Object.keys(a),...Object.keys(b)])){
   if(/sha|hash/i.test(k))continue
   const x=diff(a[k],b[k],path+'.'+k);if(x)return x
  }
 }else return [path,String(a).slice(0,80),String(b).slice(0,80)]
}
for(let i=0;i<24;i++){
 s.advance(i);const x=(await s.save()).world,file='native-'+i
 if(process.version.startsWith('v22'))fs.writeFileSync(file,x)
 else {const y=fs.readFileSync(file,'utf8');if(x!==y)console.log(i+1,diff(y,x))}
}
