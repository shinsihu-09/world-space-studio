// Build isolated versioned repair A on the original failure engine.
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const pins={'experiments/w09-regions/world.mjs':'962882b447d40264527e5887bb297b4a1c2ac5e3','experiments/w09-recovery/build.mjs':'878ce336064e2c2ca059b4d37f7c13e214f5c6c8','experiments/w09-recovery/city.mjs':'69a756e67547ba6e41d3c81fbbe17f5c4cfc84c7'};
for(const [p,h] of Object.entries(pins))if(execFileSync('git',['hash-object',p],{encoding:'utf8'}).trim()!==h)throw Error('P03_PIN '+p);
const dir='experiments/w09-recovery/generated',out=dir+'/world-p03-a.mjs';
if(existsSync(out))throw Error('P03_EXISTS');
let s=readFileSync(dir+'/world.mjs','utf8');
function once(a,b){if(s.split(a).length!==2)throw Error('P03_ANCHOR '+a);s=s.replace(a,b);}
s="import {opening as openCarry,validateCarry,transfer} from '../../mvp15-p03/boundary-carry.mjs';\nimport * as Legacy from './world.mjs';\n"+s;
once("const SCHEMA='ws-w11-precise-world-v1'","const SCHEMA='ws-p03-boundary-a-v1'");
once("check(w.initial&&keys.every(k=>nn(w.initial[k])&&close(stock(w)[k],w.initial[k])),'BALANCE');","check(w.initial&&keys.every(k=>nn(w.initial[k])&&close(stock(w)[k],w.initial[k])),'BALANCE');\n validateCarry(w);");
once('w.initial=stock(w);return validate(w);','w.initial=stock(w);w.boundaryRoundoff=openCarry();return validate(w);');
once('s.plant-=q;posts.push','transfer(s,"plant",-q,next.boundaryRoundoff[a.id],e+":plant");posts.push');
once('pl.water.river-=x;L.addSiteWater','transfer(pl.water,"river",-x,next.boundaryRoundoff[a.id],"water:river");L.addSiteWater');
once('s.litter+=x;posts.push','transfer(s,"litter",x,next.boundaryRoundoff[id],k+":litter");posts.push');
once('b.heat.planet.water.surface+=water;next.counts.waterReturnedM3+=water;','transfer(b.heat.planet.water,"surface",water,next.boundaryRoundoff[id],"water:surface");next.counts.waterReturnedM3+=water;');
s+="\n// Explicit migration only from a fully validated legacy checkpoint; never rebase mass.\nexport async function migrateLegacy(raw){const w=await Legacy.restore(raw);w.schema=SCHEMA;w.boundaryRoundoff=openCarry();return validate(w);}\n";
writeFileSync(out,s);console.log('P03_A_BUILD_PASS');
