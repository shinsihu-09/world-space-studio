// P03 diagnostic only, based on the actual failed W11 precision branch.
// No physical rule, validator predicate, tolerance, schema or original source changed.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const pins={'experiments/w09-regions/world.mjs':'962882b447d40264527e5887bb297b4a1c2ac5e3','experiments/w09-recovery/build.mjs':'878ce336064e2c2ca059b4d37f7c13e214f5c6c8','experiments/w09-recovery/city.mjs':'69a756e67547ba6e41d3c81fbbe17f5c4cfc84c7'};
for(const [p,h] of Object.entries(pins))if(execFileSync('git',['hash-object',p],{encoding:'utf8'}).trim()!==h)throw Error('P03_PIN '+p);
const dir='experiments/w09-recovery/generated',out=dir+'/world-p03-diagnostic.mjs';
if(existsSync(out))throw Error('P03_EXISTS');
let s=readFileSync(dir+'/world.mjs','utf8');
function once(a,b){if(s.split(a).length!==2)throw Error('P03_ANCHOR '+a);s=s.replace(a,b);}
once('function validate(w){','let failed=null;\nexport function takeFailure(){const f=failed;failed=null;return f;}\nexport function inspectBalance(w){const actual=stock(w);return Object.fromEntries(keys.map(k=>{const a=actual[k],b=w.initial[k];return [k,{actual:a,initial:b,residual:a-b,tolerance:1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b)),pass:nn(b)&&close(a,b)}];}));}\nexport function rawTerms(w){return {revision:w.revision,cells:Object.fromEntries(ids.map(id=>{const o=E.observeWorld(w.cells[id]);return [id,{water:o.water,elements:o.elements}];})),people:w.life.people.map(p=>({id:p.id,cellId:p.cellId,foodKgC:p.foodKgC,waterM3:p.waterM3})),sites:w.life.sites.map(p=>({id:p.id,foodKgC:p.foodKgC,waterM3:p.waterM3})),city:Object.fromEntries(ids.map(id=>[id,{wasteKgC:w.city.zones[id].wasteKgC,sewerM3:w.city.zones[id].sewerM3}])),ratio:Object.fromEntries(bio.map(k=>[k,ratio(k)])),initial:w.initial};}\nfunction validate(w){');
once("check(w.initial&&keys.every(k=>nn(w.initial[k])&&close(stock(w)[k],w.initial[k])),'BALANCE');","if(!(w.initial&&keys.every(k=>nn(w.initial[k])&&close(stock(w)[k],w.initial[k])))){failed={revision:w.revision,balance:w.initial?inspectBalance(w):null,terms:w.initial?rawTerms(w):null,state:w,posts:w.last,receipts:w.life.last,regional:w.regions?.last,market:w.economy?.last};throw Error('W04_BALANCE');}");
writeFileSync(out,s);console.log('P03_DIAGNOSTIC_BUILD_PASS');
