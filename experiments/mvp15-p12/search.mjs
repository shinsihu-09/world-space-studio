import {createHash} from 'node:crypto';
const u=(...a)=>parseInt(createHash('sha256').update(JSON.stringify(a)).digest('hex').slice(0,8),16);
export function propose(seed,series,trial,best,history){
 const known=new Set(history.map(x=>x.design.join(','))),pool=[];
 // Enumerate single mutations of best known design; random restarts avoid local traps.
 for(let i=0;i<4;i++)for(let v=0;v<(i===3?3:4);v++)if(v!==best[i]){const d=best.slice();d[i]=v;if(!known.has(d.join(',')))pool.push(d)}
 if(pool.length&&trial%5!==4)return pool[u(seed,series,trial,'mutation')%pool.length];
 for(let i=0;i<192;i++){const k=(u(seed,series,trial,'restart')+i)%192,d=[k%4,Math.floor(k/4)%4,Math.floor(k/16)%4,Math.floor(k/64)];if(!known.has(d.join(',')))return d}
 return null
}
export function choose(best,design,result){return result.score>best.result.score?{design:[...design],result:{...result}}:best}
