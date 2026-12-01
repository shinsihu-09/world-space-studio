import { readFile, readdir, lstat, mkdir, writeFile, mkdtemp, rename, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)), src=join(root,'preview'), dest=join(root,'public-build');
const manifest=JSON.parse(await readFile(join(root,'standalone/assets-manifest.json'),'utf8'));
const expected=Object.keys(manifest).sort();
const allowed=p=>/^(index\.html|style\.css|ui\.js|model\.js|calculate\.js|persistence\.js|earth-model\.js|earth-persistence\.js|earth-worker\.js|earth-ui\.js|earth-globe\.js|earth-observe\.js|earth-preview\.js|earth-input-bundle\.js|earth-public-inputs\.js|data\/earth-public-[0-4]\.js|earth\.html|unified\.html|unified\.css|unified\.webmanifest|unified-icon\.svg|unified-(?:core|worker|ui|region|ecology|village|checkpoint|store|history|workspace|transport)\.js|mvp\.html|mvp\.css|mvp-ui\.js|mvp-worker\.js|mvp\/(?:environment|world-cycle|planet-water|planet-heat|biogeochemistry|food-web|disturbance|world-manager|humans|economy)\.js|engine\/[a-z0-9-]+\.js)$/.test(p);
async function list(dir,prefix=''){const result=[];for(const e of await readdir(dir,{withFileTypes:true})){const p=prefix+e.name;if(e.isDirectory())result.push(...await list(join(dir,e.name),p+'/'));else if(e.isFile())result.push(p);else throw Error(`Non-regular asset: ${p}`);}return result.sort();}
if(expected.some(p=>!allowed(p))||JSON.stringify(await list(src))!==JSON.stringify(expected))throw Error('Asset allowlist mismatch');
const staging=await mkdtemp(join(root,'.build-stage-'));
try{for(const p of expected){const b=await readFile(join(src,p));if(createHash('sha256').update(b).digest('hex')!==manifest[p])throw Error(`Asset digest mismatch: ${p}`);const out=join(staging,p);await mkdir(resolve(out,'..'),{recursive:true});await writeFile(out,b,{flag:'wx'});}await rm(dest,{recursive:true,force:true});await rename(staging,dest);console.log(`Verified ${expected.length} assets; no private input, account API or evidence files in public-build.`);}finally{await rm(staging,{recursive:true,force:true});}
