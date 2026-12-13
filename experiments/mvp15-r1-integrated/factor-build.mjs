import fs from 'node:fs';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';
const root='experiments/mvp15-r1-integrated/',detail='experiments/mvp15-a2-native-input/detail.mjs',engine='experiments/mvp15-a3-hocf/engine.mjs';
for(const [p,h] of [[detail,'6a42660ee20412457656ff307900902727ebd92d'],[engine,'d05f9f68d733d5b958f4ffe2d5981f37d33fe253'],['experiments/human-h07/cognition.mjs','0b22642a3f940dd045a811eb440d485b87d20e65'],['experiments/mvp15-p09/planner.mjs','188c36139d73cc0c55b3b49baa73aa4a3476230c']])assert.equal(execFileSync('git',['hash-object',p],{encoding:'utf8'}).trim(),h,p);
function once(s,a,b){assert.equal(s.split(a).length,2,'D12_FACTOR_ANCHOR '+a);return s.replace(a,()=>b)}
let d=fs.readFileSync(detail,'utf8');
d="import {createFactorRank} from './factor-rank.mjs';\n"+d;
d=once(d,"export function choose(g,regions,t){","const factor=createFactorRank({check:process.env.D12_FACTOR_ORACLE==='all'});\nexport const factorReport=()=>factor.report();\nfunction best(a){let x=a[0];for(let i=1;i<a.length;i++)if(a[i].score>x.score||a[i].score===x.score&&cmp(a[i].kind,x.kind)<0)x=a[i];return x}\nexport function choose(g,regions,t){");
d=once(d,"rankH07(p,o,'adaptive').filter(x=>supported.has(x.kind))","factor.rank(p,o).filter(x=>supported.has(x.kind))");
d=once(d,"const baseline=[...options].sort((a,b)=>b.score-a.score||cmp(a.kind,b.kind))[0].kind;","const baseline=best(options).kind;");
d=once(d,"const top=options.sort((a,b)=>b.score-a.score||cmp(a.kind,b.kind))[0],tr=top.p09??null;","const top=best(options),tr=top.p09??null;");
d=once(d,"d.blocked=Object.fromEntries(Object.entries(d.blocked).filter(([,v])=>v>t));if(!accepted)d.blocked[key]=t+3;","for(const k in d.blocked)if(d.blocked[k]<=t)delete d.blocked[k];if(!accepted)d.blocked[key]=t+3;");
fs.writeFileSync(root+'factor-detail.generated.mjs',d,{flag:'wx'});
let s=fs.readFileSync(engine,'utf8');
s=once(s,"import {Organization,Calendar} from './organization.mjs';","import {Organization,Calendar} from '../mvp15-a3-hocf/organization.mjs';");
s=once(s,"from '../mvp15-a2-native-input/detail.mjs';","from './factor-detail.generated.mjs';\nexport {factorReport} from './factor-detail.generated.mjs';");
// Compact exact delay; avoid per-action temporary array but preserve the same rule.
s=once(s,"const bounds=[cadence];if(g.thirst<60)bounds.push(60-g.thirst);if(g.hunger<90)bounds.push(90-g.hunger);if(g.fatigue<180)bounds.push(180-g.fatigue);\n return Math.max(1,Math.min(...bounds))","let bound=cadence;if(g.thirst<60)bound=Math.min(bound,60-g.thirst);if(g.hunger<90)bound=Math.min(bound,90-g.hunger);if(g.fatigue<180)bound=Math.min(bound,180-g.fatigue);\n return Math.max(1,bound)");
fs.writeFileSync(root+'factor-engine.generated.mjs',s,{flag:'wx'});console.log('D12_FACTOR_BUILD_PASS');
