// Overlay verified repair A on both P02 native and SoA engines.
// Original builders and all public files remain untouched.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const dir='experiments/w09-recovery/generated',soa='experiments/mvp15-p02-soa',own='experiments/mvp15-p03-integrated';
const pins={ [own+'/city.mjs']:'69a756e67547ba6e41d3c81fbbe17f5c4cfc84c7',[own+'/boundary-carry.mjs']:'a94ad10813731501bf2732050718fbbd9a35fcc0',[soa+'/kernel.mjs']:'d849056e7a66949078037952a321cffff710e78f',[soa+'/transform.mjs']:'5961bd2517b49e623da5dbc49a90db73e6648dd1'};
for(const [p,h] of Object.entries(pins))assert.equal(execFileSync('git',['hash-object',p],{encoding:'utf8'}).trim(),h,p);
const sha=s=>createHash('sha256').update(s).digest('hex');
const read=p=>fs.readFileSync(p,'utf8');
const manifest=JSON.parse(read(soa+'/layout.json'));
assert.equal(sha(read(dir+'/world-p02.mjs')),manifest.files['world-p02.mjs']);
assert.equal(sha(read(soa+'/out/world-p02.mjs')),'a9b9add3a1d0d6de5feaeef0ea962336242113331fc92388f9efc25786b86034');
assert(!fs.existsSync(soa+'/out-p03'),'output exists');
function once(s,a,b){assert.equal(s.split(a).length,2,'P03_ANCHOR '+a);return s.replace(a,()=>b);}
function patch(s,city){
 s="import {opening as openCarry,validateCarry,transfer} from '../../mvp15-p03-integrated/boundary-carry.mjs';\n"+s;
 s=once(s,city,"'../../mvp15-p03-integrated/city.mjs'");
 s=once(s,"const SCHEMA='ws-w09-energy-world-v1'","const SCHEMA='ws-p03-soa-boundary-a-v1'");
 s=once(s,"check(keys.every(k=>nn(w.initial[k])&&close(stocks[k],w.initial[k])),'BALANCE');","if(!keys.every(k=>nn(w.initial[k])&&close(stocks[k],w.initial[k]))){const error=Error('W04_BALANCE');error.evidence={revision:w.revision,stocks,initial:{...w.initial},residual:Object.fromEntries(keys.map(k=>[k,stocks[k]-w.initial[k]])),posts:structuredClone(w.last)};throw error;}\n validateCarry(w);");
 s=once(s,'w.initial=stock(w);return validate(w);','w.initial=stock(w);w.boundaryRoundoff=openCarry();return validate(w);');
 s=once(s,'s.plant-=q;posts.push','transfer(s,"plant",-q,next.boundaryRoundoff[a.id],e+":plant");posts.push');
 s=once(s,'pl.water.river-=x;L.addSiteWater','transfer(pl.water,"river",-x,next.boundaryRoundoff[a.id],"water:river");L.addSiteWater');
 s=once(s,'s.litter+=x;posts.push','transfer(s,"litter",x,next.boundaryRoundoff[id],k+":litter");posts.push');
 s=once(s,'b.heat.planet.water.surface+=water;next.counts.waterReturnedM3+=water;','transfer(b.heat.planet.water,"surface",water,next.boundaryRoundoff[id],"water:surface");next.counts.waterReturnedM3+=water;');
 return s;
}
fs.writeFileSync(dir+'/world-p03.mjs',patch(read(dir+'/world-p02.mjs'),"'../city.mjs'"));
fs.cpSync(soa+'/out',soa+'/out-p03',{recursive:true});
fs.writeFileSync(soa+'/out-p03/world-p02.mjs',patch(read(soa+'/out/world-p02.mjs'),"'../../w09-recovery/city.mjs'"));
let k=read(soa+'/out/kernel.mjs');
k=once(k,"'../../w09-recovery/generated/world-p02.mjs'","'../../w09-recovery/generated/world-p03.mjs'");
k=once(k,"'city','cells','technology'","'city','cells','boundaryRoundoff','technology'");
fs.writeFileSync(soa+'/out-p03/kernel.mjs',k);
console.log('P03_INTEGRATED_BUILD_PASS');
