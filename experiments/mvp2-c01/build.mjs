// C01: exact optimization candidate. Generated adjacent to the verified baseline.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const pins={'experiments/w09-regions/world.mjs':'962882b447d40264527e5887bb297b4a1c2ac5e3','experiments/w09-recovery/build.mjs':'8f9a19e5b0cc2059fad5c7c492c70f4773cdbb33','experiments/w10-scale/build.mjs':'4c20d6e201ce14003749ad3920f93a2117de6df9'};
for(const [path,sha] of Object.entries(pins))if(execFileSync('git',['hash-object',path],{encoding:'utf8'}).trim()!==sha)throw Error('C01_SOURCE_PIN '+path);
const src='experiments/w09-recovery/generated/world.mjs',out='experiments/w09-recovery/generated/world-c01.mjs';
if(existsSync(out))throw Error('C01_OUTPUT_EXISTS');
const old=" check(w.initial&&keys.every(k=>nn(w.initial[k])&&close(stock(w)[k],w.initial[k])),'BALANCE');";
const next=" // Evaluate the same pure stock reduction once for the four independent checks.\n check(w.initial,'BALANCE');const stocks=stock(w);\n check(keys.every(k=>nn(w.initial[k])&&close(stocks[k],w.initial[k])),'BALANCE');";
const s=readFileSync(src,'utf8');
if(s.split(old).length!==2)throw Error('C01_ANCHOR');
writeFileSync(out,s.replace(old,next));
console.log('C01_BUILD_PASS');
