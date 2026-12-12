// Reproducible static candidate, no operational deployment.
// Run the pinned W02 and W09 generators before packaging.
import {readFileSync,writeFileSync,mkdirSync,existsSync,statSync} from 'node:fs';
import {resolve,relative,dirname,join,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const root=process.cwd(),out=resolve('w12-release'),entry='experiments/w12-workspace/index.html';
if(existsSync(out))throw Error('RELEASE_OUTPUT_EXISTS');
const pins={'experiments/w12-workspace/index.html':'6de489bb5f2a94a265d834ea0e0dddc88b5488b0','experiments/w12-workspace/checkpoints.mjs':'7114ea69af227abc37eec624222bf370cbd2653f','experiments/w12-workspace/ui.mjs':'0964de7234335bebd8c0721cc3ad39adc8f8d439'};
for(const [p,sha] of Object.entries(pins))if(execFileSync('git',['hash-object',p],{encoding:'utf8'}).trim()!==sha)throw Error('RELEASE_PIN '+p);
const seen=new Set(),excludedNative=new Set(),sha=b=>createHash('sha256').update(b).digest('hex');
function copy(file){
 const full=resolve(root,file),rel=relative(root,full);
 if(rel.startsWith('..')||isAbsolute(rel)||!(/^(experiments|preview)\//.test(rel)))throw Error('RELEASE_PATH '+file);
 if(seen.has(rel))return;
 // W02 is explicitly synthetic-only; native Earth climate payloads are external to this package.
 // Exclude only the native data directory's JSON resources, not any executable module.
 if(/^preview\/engine\/data\/[^/]+\.json$/.test(rel)){excludedNative.add(rel);return;}
 if(!existsSync(full)||!statSync(full).isFile())throw Error('RELEASE_MISSING '+rel);
 seen.add(rel);let data=readFileSync(full);
 if(rel===entry){
   const old='href="../../preview/unified.html"';
   let s=data.toString('utf8');if(s.split(old).length!==2)throw Error('EARTH_LINK');
   s=s.replace(old,'href="https://shinsihu-09.github.io/world-space-studio/unified.html"').replace('격리 통합 후보','100명 검증 범위 · 배포 후보');
   // The browser must not allow start before the module graph has initialized.
   const script='<script type="module" src="./ui.mjs"></script>';
   if(s.split(script).length!==2||s.split('<button id="start">').length!==2)throw Error('BOOT_ANCHOR');
   s=s.replace('<button id="start">','<button id="start" disabled>').replace('<p id="status" role="status">대기</p>','<p id="status" role="status">엔진 준비 중</p>');
   // Scan original module path first; change entry to generated bootstrap afterwards.
   data=Buffer.from(s);
 }
 const text=data.toString('utf8');
 if(/\.(m?js|html|css)$/.test(rel)){
   for(const match of text.matchAll(/["']((?:\.\.?\/)[^"'\s<>]+?\.(?:mjs|js|css|json|wasm|png|svg|webp|woff2?))["']/g)){
     const dep=relative(root,resolve(dirname(full),match[1]));copy(dep);
   }
 }
 if(rel===entry)data=Buffer.from(data.toString('utf8').replace('<script type="module" src="./ui.mjs"></script>','<script type="module" src="./boot.mjs"></script>'));
 const target=join(out,rel);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,data);
}
copy(entry);
const bootPath='experiments/w12-workspace/boot.mjs';
writeFileSync(join(out,bootPath),`const status=document.getElementById('status');
document.documentElement.dataset.engineReady='loading';
try {
 await import('./ui.mjs');
 document.documentElement.dataset.engineReady='true';
 status.textContent='대기';
} catch(error) {
 document.documentElement.dataset.engineReady='error';
 status.textContent='엔진 준비 오류: '+String(error?.message??error);
 document.getElementById('start').disabled=true;
 console.error('W12_BOOT_FAILURE',error);
}
`);
seen.add(bootPath);
writeFileSync(join(out,'index.html'),'<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>World Space Studio</title><meta http-equiv="refresh" content="0; url=experiments/w12-workspace/index.html"><p><a href="experiments/w12-workspace/index.html">자율 세계 작업 공간</a></p></html>');
writeFileSync(join(out,'package.json'),'{"private":true,"type":"module"}\n');
const source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const readme='World Space Studio — isolated 100-person release candidate\nSource: '+source+'\nRun: python -m http.server 8765 (from extracted directory)\nOpen http://localhost:8765/\nSave format: ws-w11-comparison-v1; W09 energy single-world import supported.\n1000-person long-run blocked; legacy Earth saves stay in original workspace.\nNo PWA/offline installation guarantee, no public deployment, no real device verification.\nVerify: sha256sum -c SHA256SUMS\nRollback: keep prior release files and browser origin, export JSON before switching.\n';
writeFileSync(join(out,'README.txt'),readme);
const files=[...seen,'index.html','package.json','README.txt'].sort().map(path=>({path,bytes:statSync(join(out,path)).size,sha256:sha(readFileSync(join(out,path)))}));
writeFileSync(join(out,'manifest.json'),JSON.stringify({schema:'wss-release-manifest-v1',source,openingPopulationMax:100,stepMicroseconds:'60000000',excludedNativeData:[...excludedNative].sort(),files},null,2)+'\n');
writeFileSync(join(out,'SHA256SUMS'),[...files,{path:'manifest.json',sha256:sha(readFileSync(join(out,'manifest.json')))}].map(x=>x.sha256+'  '+x.path).join('\n')+'\n');
console.log(JSON.stringify({result:'W12_PACKAGE_PASS',source,files:files.length,excludedNativeData:[...excludedNative].sort(),bytes:files.reduce((s,x)=>s+x.bytes,0)}));
