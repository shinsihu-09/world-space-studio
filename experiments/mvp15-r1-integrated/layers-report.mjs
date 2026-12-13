import assert from 'node:assert/strict';
import fs from 'node:fs';
const out='layers-evidence/',report={format:'W-D12-01',cases:[],goal:10000};
const historical={normal:'1feaaab04ea5b99cb553af3ede3826c3f465640d57a1504892c79acb7d60c0ec',shortage:'44d0ebfe2564584879dfb983311296408dfd48893a408b4106f8bc4a521256ce'};
const distribution=xs=>{const [min,median,max]=xs.sort((a,b)=>a-b);assert(xs.length===3&&Number.isFinite(min)&&Number.isFinite(max));return {min,median,max}};
const summary=rows=>Object.fromEntries('prep init compute save total includingInput pack compactTotal restore unpack verify continueMs runRSS peak canonicalBytes compactBytes'.split(' ').map(k=>[k,distribution(rows.map(r=>r[k]))]));
const modes=['individual','factor','layers'];
for(const scenario of ['normal','shortage']){
 const records=[];
 for(const trial of [1,2,3])for(const mode of modes){
  const x=JSON.parse(fs.readFileSync(out+[scenario,trial,mode].join('-')+'.json'));
  assert(x.trial===trial&&x.scenario===scenario&&x.mode===mode&&x.cpu<=4&&x.active===1000000);
  assert.equal(x.stats.personActions,x.counts.accepted+x.counts.denied);
  if(mode==='individual')assert(x.stats.individualAudit&&x.stats.transitionCalls===x.stats.personActions);
  if(mode==='layers')assert(x.stats.fallback===0&&x.stats.decisions===x.detail.calls);
  records.push(x);
 }
 const first=records[0],candidate=records[2];
 for(const r of records)for(const k of ['source','seed','host','model','node','cpu','initialSha','finalSha','nextSha','ledger','counts','classes','detail'])assert.deepEqual(r[k],first[k],k);
 const results=Object.fromEntries(modes.map(m=>[m,summary(records.filter(x=>x.mode===m))]));
 const gain={},targetMs={},overFactor={};
 for(const k of ['compute','total','includingInput','compactTotal']){
  gain[k]=results.individual[k].median/results.layers[k].median;
  targetMs[k]=results.individual[k].median/report.goal;
  overFactor[k]=results.factor[k].median/results.layers[k].median;
 }
 const pass=gain.compute>=report.goal&&gain.total>=report.goal;
 const detailMs=Object.fromEntries(Object.keys(candidate.stats.ms).map(k=>[k,distribution(records.filter(x=>x.mode==='layers').map(x=>x.stats.ms[k]))]));
 const row={scenario,seed:first.seed,cpu:first.cpu,host:first.host,node:first.node,model:first.model,results,gain,overFactor,targetMs,pass,
  historicalMatch:first.finalSha===historical[scenario],initial:first.initialSha,final:first.finalSha,next:first.nextSha,ledger:first.ledger,classes:first.classes,
  stats:candidate.stats,detailMs,counts:first.counts,detail:first.detail,verifiedPairs:3};
 report.cases.push(row);console.log(JSON.stringify({scenario,gain,overFactor,targetMs,pass,historicalMatch:row.historicalMatch}));
}
assert.equal(report.cases[0].host,report.cases[1].host);
report.targetMet=report.cases.every(x=>x.pass&&x.historicalMatch);
fs.writeFileSync(out+'report.json',JSON.stringify(report,null,2));
