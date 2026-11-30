// Candidate-only UI refinement; run after the verified seven-day generator.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
assert.equal(process.env.WS_DISPOSABLE_PROFILE,'7day');
const sha=b=>createHash('sha256').update(b).digest('hex');
const path='standalone/assets-manifest.json',manifest=JSON.parse(await readFile(path,'utf8'));
async function edit(p,a,b){const old=await readFile('preview/'+p);assert.equal(sha(old),manifest[p]);const s=old.toString('utf8');assert.equal(s.split(a).length,2,p);const next=s.replace(a,b);await writeFile('preview/'+p,next);manifest[p]=sha(next);}
await edit('unified.html','<p id="uTimeMode" class="muted">자료 모드 미선택</p>','<p id="uTimeMode" class="muted">자료 모드 미선택</p><details id="uForcingDetails"><summary>기상 자료 및 실행 모드</summary><p id="uForcingIdentity" class="muted">초기화 후 확인</p><p id="uForcingHash" class="muted">SHA-256: —</p><p>과거 자료 재현: 지원<br>가상 시나리오: 미지원<br>자율 기상 예측: 미지원</p><p>7일판 저장은 5일판과 분리되며 기존 5일 파일은 이 판에서 복원하지 않습니다.</p></details>');
await edit('unified-ui.js'," const t=snapshot?.timeWindow;"," const t=snapshot?.timeWindow;\n $('uForcingIdentity').textContent=t?'NOAA NCEP-DOE R2 · '+t.datasetId+' · 일평균 재분석 · UTC':'초기화 후 확인';\n $('uForcingHash').textContent=t?'SHA-256: '+t.assetSha256:'SHA-256: —';");
await edit('unified.css','#uTimeWindow{flex:1 1 100%}','#uTimeWindow{flex:1 1 100%}\n#uForcingDetails{max-width:100%;overflow-wrap:anywhere;font-size:.82rem;line-height:1.4}#uForcingDetails summary{cursor:pointer;min-height:44px;display:flex;align-items:center}#uForcingHash{overflow-wrap:anywhere;word-break:break-all}');
await writeFile(path,JSON.stringify(manifest,null,2)+'\n');
console.log('F01_PROVENANCE_UI_BUILT',JSON.stringify(Object.fromEntries(['unified.html','unified-ui.js','unified.css'].map(p=>[p,manifest[p]]))));
