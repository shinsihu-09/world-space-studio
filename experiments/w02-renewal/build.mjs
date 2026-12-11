// W02 isolated profile generator. Run from repository root. Existing sources remain intact.
import {readFileSync,writeFileSync,existsSync,cpSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const base='preview/mvp/',dst='preview/w02-natural/';
const blobs={'environment.js':'3d63a291d3c5290b0f080ef72701d867632a215f','planet-water.js':'5e54d19836670b5fbf1f75d47dc4ef57e1fa1e67','planet-heat.js':'a56ef5e4993c655665ac4072ca83752a43ea7c11','biogeochemistry.js':'8eec868374ecfe6de97ba3d2dbb4f1f541bd6a64','food-web.js':'b8ac7d6ef76195d886cb391d10a27d5bed4372ac','disturbance.js':'138a814d1d1a4e5fd2d8ed596b82286905b82493','world-manager.js':'2ee66b28792201e4af1de4b138d2d420c2e5c293'};
const hash=p=>execFileSync('git',['hash-object',p],{encoding:'utf8'}).trim();
for(const [p,h] of Object.entries(blobs))assert.equal(hash(base+p),h,p);
for(const [p,h] of Object.entries({'mvp.html':'7afd9ac1f45484215141336b7839b72efeb382e6','mvp-ui.js':'7e8338457e490b1e66051164ba1ebd2d46a2392d','mvp-worker.js':'505fb2b099df9932533f4c40480aa5ba04df5118'}))assert.equal(hash('preview/'+p),h,p);
assert(!existsSync(dst),'refuse overwrite candidate');
cpSync(base,dst,{recursive:true});
const edit=(p,pairs,prefix='')=>{let s=readFileSync(p,'utf8');for(const [old,n] of pairs){assert.equal(s.split(old).length,2,p+' anchor '+old);s=s.replace(old,n);}writeFileSync(p,prefix+s);};
const rate="import {daily} from './rates.js';\n";
writeFileSync(dst+'rates.js',`// Illustrative daily fractions converted to per-minute fractions; no observed calibration.
export const daily=p=>{if(!Number.isFinite(p)||p<0||p>=1)throw Error('W02_RATE');return -Math.expm1(Math.log1p(-p)/1440);};
export const PROFILE_VERSION='w02-renewal-v1';
`);
edit(dst+'environment.js',[['state.areaM2*1e-5*60*lightFraction*moisture*cover','state.areaM2*(.01/1440)*lightFraction*moisture*cover']]);
edit(dst+'planet-water.js',[['baseflowFraction:.03,','baseflowFraction:daily(.03),']],rate);
edit(dst+'planet-heat.js',[[ "['land',.35],['air',.5],['ocean',.35]","['land',.85],['air',.5],['ocean',.35]"]]);
edit(dst+'biogeochemistry.js',[[ "fractionMove('mineralization','soil','atmosphere','available',.001)","fractionMove('mineralization','soil','atmosphere','available',daily(.03))"],["fractionMove('decomposition','litter','soil','soil',.01)","fractionMove('decomposition','litter','soil','soil',daily(.1))"],["fractionMove('mortality','plant','litter','litter',.002)","fractionMove('mortality','plant','litter','litter',daily(.02))"]],rate);
edit(dst+'food-web.js',[
 ['v.C[prey]*.2,v.C[consumer]*.3','v.C[prey]*daily(.2),v.C[consumer]*(.3/1440)'],
 ['v.C.aquaticProducer*.12*light*tFactor','v.C.aquaticProducer*(1.2/1440)*light*tFactor'],
 ["'available',.01);","'available',daily(.1));"],
 ["aquatic&&!wet?.1:.005","aquatic&&!wet?daily(.5):daily(.02)"],
 ["wet?.003:.1","wet?daily(.03):daily(.5)"],
 ["'dissolved','available',.02","'dissolved','available',daily(.1)"]
],rate);
edit(dst+'disturbance.js',[
 ["event==='fire'?.25+.25*draw:.1+.1*draw","event==='fire'?.25+.25*draw:daily(.1+.1*draw)"]
],rate);
edit(dst+'world-manager.js',[
 ["world-space-studio:mvp-v1","world-space-studio:w02-renewal-v1"],
 ["schema:'mvp-manager-v1'","schema:'w02-renewal-manager-v1'"],
 ["illustrative-lumped-model-v1","illustrative-lumped-renewal-v1"],
 [" check(m?.schema===PROFILE.schema&&clock(m.ticks)&&m.productionApproved===false,'STATE');"," check(m?.schema===PROFILE.schema&&clock(m.ticks)&&m.productionApproved===false,'STATE');\n check(m.mode==='synthetic-closed-loop'&&m.humans===undefined&&m.economy===undefined,'W02_NATURE_ONLY');"],
 [" const state=mode==='native-external-forcing'?createWorldCycle(earth):synthetic;"," check(mode==='synthetic-closed-loop'&&humanCount===0&&!village,'W02_NATURE_ONLY');\n const state=synthetic;"],
 ["format:'world-mvp-checkpoint-v1'","format:'world-w02-renewal-checkpoint-v1'"],
 ["envelope?.format==='world-mvp-checkpoint-v1'","envelope?.format==='world-w02-renewal-checkpoint-v1'"]
]);
cpSync('preview/mvp.html','preview/w02-natural.html');
cpSync('preview/mvp-ui.js','preview/w02-natural-ui.js');
cpSync('preview/mvp-worker.js','preview/w02-natural-worker.js');
let html=readFileSync('preview/w02-natural.html','utf8');
html=html.replace(/<option value="1">.*?<option value="v30">.*?<\/option>/,'');
writeFileSync('preview/w02-natural.html',html);
edit('preview/w02-natural.html',[
 ['MVP 12 · RELEASE CANDIDATE','W02 · ISOLATED RENEWAL CANDIDATE'],
 ['<h1>세계 통합 실험실</h1>','<h1>자율 자연환경 실험실</h1>'],
 ['href="./mvp.css"','href="./mvp.css"><link rel="stylesheet" href="./w02-natural.css"'],
 ['src="./mvp-ui.js"','src="./w02-natural-ui.js"']
]);
edit('preview/w02-natural-worker.js',[["import('./mvp/world-manager.js')","import('./w02-natural/world-manager.js')"]]);
edit('preview/w02-natural-ui.js',[
 ["'./mvp-worker.js'","'./w02-natural-worker.js'"],
 ["let observation=null,","let history=[];\nlet observation=null,"],
 [" observation=m.observation;"," observation=m.observation;\n if(['start','restore','local-load','local-previous'].includes(kind))history=[];\n if(observation.elements&&(!history.length||history.at(-1).tick!==observation.ticks)){history.push({tick:observation.ticks,plant:observation.elements.C.plant,herbivore:observation.elements.C.herbivore,predator:observation.elements.C.predator});if(history.length>1440)history.shift();}"],
 ["'합성 자율 생태계 · 단일 집계 지역 · 관측 실측값 아님 · 실제 지구는 별도 3D 관측실'","'W02 재생 후보 · 합성 집계 지역 · 관측 실측값 아님 · 기존 저장과 분리'"],
 [" if(view==='environment'){"," if(view==='world'){section('공간 구획 (실제 지리 아님)',[['대기','강수 ↔ 증발'],['지표·토양','침투 · 식생 · 분해'],['하천','유출 · 해양 유입'],['해양','증발 · 수생 먹이망']]);}\n if(view==='environment'){"],
 [" if(view==='agents'){"," if(view==='ecology'){const h=document.createElement('h2');h.textContent='최근 생물량 추이 (kg_C)';panel.append(h);const c=document.createElement('canvas');c.id='w02Biomass';c.width=640;c.height=180;c.setAttribute('aria-label','최근 식물 초식 포식 탄소량 추이');panel.append(c);const ctx=c.getContext('2d');const max=Math.max(1e-12,...history.flatMap(v=>[v.plant,v.herbivore,v.predator]));ctx.fillStyle='#ffffff';ctx.fillRect(0,0,640,180);ctx.font='13px sans-serif';ctx.fillStyle='#222222';ctx.fillText('max '+max.toPrecision(4)+' kg_C',8,16);for(const [k,col,label,x] of [['plant','#237849','식물',10],['herbivore','#a56819','초식',110],['predator','#a13939','포식',210]]){ctx.strokeStyle=col;ctx.fillStyle=col;ctx.fillText(label,x,174);ctx.beginPath();history.forEach((v,i)=>{const xx=10+620*i/Math.max(1,history.length-1),yy=150-125*v[k]/max;i?ctx.lineTo(xx,yy):ctx.moveTo(xx,yy);if(history.length===1)ctx.fillRect(xx,yy,2,2);});ctx.stroke();}const p=document.createElement('p');p.textContent='현재 세션 최근 '+history.length+'개 승인 표본 · 복원 시 그래프 초기화';panel.append(p);}\n if(view==='agents'){"],
 ["'world-mvp-'+observation.ticks","'world-w02-renewal-'+observation.ticks"]
]);
writeFileSync('preview/w02-natural.css','#w02Biomass{max-width:100%;height:auto;border:1px solid #aaa;display:block}\n');
mkdirSync('w02-renewal-evidence',{recursive:true});
writeFileSync('w02-renewal-evidence/rates.json',JSON.stringify({scope:'illustrative; no population floors or injections',stepSeconds:60,baseflowDaily:.03,plantPotentialKgCPerM2Day:.01,landEmissivity:.85,mineralizationDaily:.03,litterDecompositionDaily:.1,plantMortalityDaily:.02,preyDailyCap:.2,consumerDailyDemandPerKgC:.3,aquaticGrowthPerKgCDay:1.2,animalRespirationDaily:.1,animalMortalityDaily:.02,aquaticProducerMortalityDaily:.03,aquaticDecompositionDaily:.1,droughtDamageDailyRange:[.1,.2]},null,2));
console.log('W02_CANDIDATE_GENERATED');
