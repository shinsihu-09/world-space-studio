import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
assert.equal(process.env.WS_DISPOSABLE_PROFILE,'7day');
const path='standalone/assets-manifest.json',m=JSON.parse(await readFile(path,'utf8')),sha=b=>createHash('sha256').update(b).digest('hex');
async function edit(p,a,b){const old=await readFile('preview/'+p);assert.equal(sha(old),m[p],p);const s=old.toString('utf8');assert.equal(s.split(a).length,2,p+' '+a);const next=s.replace(a,b);await writeFile('preview/'+p,next);m[p]=sha(next);}
const f='engine/f05-watershed.js',bytes=await readFile('experiments/unified/f05-watershed.js');assert.ok(!m[f]);await writeFile('preview/'+f,bytes);m[f]=sha(bytes);
await edit('unified-core.js',"import {compareWeatherReference} from './engine/f04-reference-evaluation.js';","import {compareWeatherReference} from './engine/f04-reference-evaluation.js';\nimport {inspectWatershed} from './engine/f05-watershed.js';");
await edit('unified-core.js',"   if(q.kind==='weatherCompare'){","   if(q.kind==='basinObserve')return {basinObserve:inspectWatershed(physical,q.cellId)};\n   if(q.kind==='weatherCompare'){");
await edit('unified-workspace.js',"'uFallback','uObserve'","'uFallback','uObserve','eBasinObserve'");
await edit('unified.html','V7 F04 · 열·대기 실험 후보','V7 F05 · 유역 관측 후보');
await edit('unified.html','<details id="uWeatherDetails">','<details id="eBasinDetails"><summary>유역·하천·토양 관측</summary><button id="eBasinObserve" disabled>선택 셀 유역 관측</button><p id="eBasinStatus" role="status">관측 대기</p><div id="eBasinResults"></div><p class="muted">최근 수락된 물리 구간의 실제 장부입니다. 지형 기준 잠재 유로는 측정된 하천과 다릅니다. 토양은 단일 혼합층이며 지하수는 미구성입니다. 지역 재고 이동 전 물리 상태를 표시합니다.</p></details><details id="uWeatherDetails">');
await edit('unified-ui.js','let spatialReport=null;','let spatialReport=null,basinReport=null;');
await edit('unified-ui.js'," $('uHeatTrial').disabled=disabled||!snapshot;"," $('uHeatTrial').disabled=disabled||!snapshot;\n $('eBasinObserve').disabled=disabled||!snapshot||!selected;\n const basin=basinReport&&basinReport.id===selected&&basinReport.tick===snapshot?.tick&&basinReport.worldRevision===snapshot?.revision?basinReport:null;\n $('eBasinStatus').textContent=busy&&pending==='basinObserve'?'유역 분석 중':basin?'물리 시각 '+Number(basin.tick)/1e6+'초 · '+(basin.interval?'유역 수지 통과':'구간 장부 없음'):'관측 대기';\n const fmt=x=>x==null?'—':Number(x).toPrecision(6);\n rows('eBasinResults',basin?[['유역 출구/저점',basin.rootId],['유역 면적 km²',fmt(basin.areaM2/1e6)],['유역 셀',basin.cellCount],['지표/토양수 m³',fmt(basin.surfaceM3)+' / '+fmt(basin.soilM3)],['토사/부유사 kg',fmt(basin.sedimentKg)+' / '+fmt(basin.suspendedKg)],['잠재 상류 면적 km²',fmt(basin.potentialUpstreamAreaM2/1e6)],['하류 셀',basin.receiverId??'저점'],['강수/증발 m³',fmt(basin.interval?.rainM3)+' / '+fmt(basin.interval?.evapM3)],['경계 유입/유출 m³',fmt(basin.interval?.inM3)+' / '+fmt(basin.interval?.outM3)],['유역 물 수지 잔차 m³',fmt(basin.interval?.residualM3)],['호소 등가 수위 m',fmt(basin.lake.equivalentLevelM)],['지하수','미구성'],['토양','단일 혼합층'],['잠재 하류 경로',basin.path.join(' → ')+(basin.pathTruncated?' …':'')]]:[],'결과 없음');");
await edit('unified-ui.js',"function select(id){selected=id;","function select(id){basinReport=null;selected=id;");
await edit('unified-ui.js',"  if(m.restored){spatialReport=null;","  if(m.restored){basinReport=null;spatialReport=null;");
await edit('unified-ui.js',"  if(m.spatialTrial){","  if(m.basinObserve){basinReport={...m.basinObserve,worldRevision:snapshot?.revision};activateTab(0,false,true);$('eBasinDetails').open=true;}\n  if(m.spatialTrial){");
await edit('unified-ui.js',"$('uObserve').onclick=()=>send('observe',{cellId:selected});","$('uObserve').onclick=()=>send('observe',{cellId:selected});\n$('eBasinObserve').onclick=()=>{basinReport=null;send('basinObserve',{cellId:selected});};");
await edit('unified-ui.js',"spatialReport=null;stop();paintedFrame=null;","basinReport=null;spatialReport=null;stop();paintedFrame=null;");
await edit('unified.css','#uWeatherDetails{max-width:100%;','#eBasinDetails{max-width:100%;overflow-wrap:anywhere;font-size:.82rem}#eBasinDetails summary{min-height:44px;cursor:pointer}#eBasinResults .data-row{overflow-wrap:anywhere;gap:8px}\n#uWeatherDetails{max-width:100%;');
// E-only disposable browser namespace. No production or H store is opened.
await edit('unified-store.js',"world-space-studio:unified-noaa7d-v1","world-space-studio:parallel-e:noaa7d-v1");
await edit('unified-workspace.js',"ws-editor-workspace-v1","ws-editor-workspace-parallel-e-v1");
await writeFile(path,JSON.stringify(m,null,2)+'\n');console.log('F05_BASIN_PROFILE_BUILT',Object.keys(m).length);
