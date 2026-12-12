// Reuse the exact W10 generated reference and optimized engines; preserve earlier branches.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,existsSync,copyFileSync} from 'node:fs';
const src='experiments/w10-scale/generated',out='experiments/w09-recovery/generated';
if(existsSync(out))throw Error('RECOVERY_OUTPUT_EXISTS');
execFileSync(process.execPath,['experiments/w10-scale/build.mjs'],{stdio:'inherit'});
mkdirSync(out,{recursive:true});
copyFileSync(src+'/life.mjs',out+'/life.mjs');
for(const file of ['reference.mjs','world.mjs']){
 let s=readFileSync(src+'/'+file,'utf8');
 for(const [a,b] of [["'../../w07-society/market.mjs'","'../market.mjs'"],["'../../w09-regions/regions.mjs'","'../regions.mjs'"],["'../../w07-society/city.mjs'","'../city.mjs'"],['ws-w10-world-v1','ws-w11-precise-world-v1']]){
  if(s.split(a).length!==2)throw Error('RECOVERY_ANCHOR '+a);s=s.replace(a,b);
 }
 writeFileSync(out+'/'+file,s);
}
console.log('W09_RECOVERY_BUILD_PASS');
