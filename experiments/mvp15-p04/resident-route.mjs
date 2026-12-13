import {availableParallelism,freemem,hostname} from 'node:os';
import {readFileSync} from 'node:fs';
import {cap} from './pool.mjs';

export function cpuBudget() {
  let quota=null;
  try{
    const [amount,period]=readFileSync('/sys/fs/cgroup/cpu.max','utf8').trim().split(/\s+/);
    if(amount==='max')quota=Infinity;
    else if(Number(amount)>0&&Number(period)>0)quota=Number(amount)/Number(period);
  }catch{}
  const logical=availableParallelism();
  return {logical,quota,allowFour:logical>=5&&quota!==null&&quota>=5};
}

export function residentRoute(caseName,count,calibration=[],{ready=0,waitMs=0}={}) {
  const cpu=cpuBudget(),ram=Math.min(freemem()*.7,cap-process.memoryUsage.rss());
  const options=calibration.filter(row=>row.case===caseName&&row.node===process.version&&
    row.host===hostname()&&row.cpu===cpu.logical&&row.quota===(cpu.quota===Infinity?'max':cpu.quota)).map(row=>{
    const serial=count/240*row.serialMedian;
    const estimate=count/240*row.candidateMedian+(ready===row.n?0:row.startup)+waitMs;
    const eligible=row.wins>=2&&row.wallGain>=.05&&row.p95Growth<=.10&&
      row.sampledGrowth<=.10&&row.rssGrowth<=.10&&row.exact&&row.n<cpu.logical&&
      (row.n!==4||cpu.allowFour)&&row.extraBytes<ram&&estimate<=serial*.95;
    return {n:row.n,estimate,serial,eligible};
  });
  const selected=options.filter(o=>o.eligible).sort((a,b)=>a.estimate-b.estimate)[0];
  return {workers:selected?.n??0,path:selected?'resident':'serial',cpu,ram,options};
}
