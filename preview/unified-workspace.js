// Registry of real DOM controls; no duplicate simulation commands.
export const TOOL_GROUPS=Object.freeze([
 {id:'file',label:'파일',glyph:'▤',controls:['uStart','uBundle','uSave','uRestore','uPrevious','uExport','uImport','uCancelRestore','uReset']},
 {id:'observe',label:'관측',glyph:'⊕',controls:['uGlobeReset','uPlus','uMinus','uFallback','uObserve']},
 {id:'environment',label:'환경',glyph:'◎',controls:['uLayer']},
 {id:'run',label:'실행',glyph:'▷',controls:['uRunLimit','uRunDelay','uTimeWindow']},
 {id:'region',label:'지역',glyph:'▧',controls:['uRegionCreate','uAmount','uWithdraw','uReturn','uEcoStart','uVillageStart']},
 {id:'view',label:'보기',glyph:'▥',controls:['uViewOptions']}
].map(x=>Object.freeze({...x,controls:Object.freeze(x.controls)})));
export const PANEL_REGISTRY=Object.freeze(['환경','생태계','인간','경제','장부']);
export const PREF_KEY='ws-editor-workspace-v1';
export function normalizePrefs(p){
 const tabs=Array.isArray(p?.tabs)?PANEL_REGISTRY.map((_,i)=>p.tabs[i]!==false):PANEL_REGISTRY.map(()=>true);
 return {tabs,inspector:p?.inspector!==false,history:p?.history!==false,active:Number.isInteger(p?.active)&&p.active>=0&&p.active<tabs.length?p.active:0};
}
export function nextTab(visible,i,key){
 if(!visible.length)return null;
 const at=visible.indexOf(i);
 return key==='Home'?visible[0]:key==='End'?visible.at(-1):key==='ArrowRight'?visible[(at+1+visible.length)%visible.length]:key==='ArrowLeft'?visible[(at-1+visible.length)%visible.length]:null;
}
export function createWorkspace({onLayout=()=>{}}={}){
 const $=id=>document.getElementById(id),root=document.querySelector('.workspace'),drawer=$('uToolDrawer'),items=$('uToolItems'),nav=$('uToolGroups'),rail=document.querySelector('.tool-rail'),tabs=PANEL_REGISTRY.map((_,i)=>$('tab-'+i));
 let prefs=normalizePrefs(null),group=null;
 try{prefs=normalizePrefs(JSON.parse(localStorage.getItem(PREF_KEY)??'null'));}catch{}
 const persist=()=>{try{localStorage.setItem(PREF_KEY,JSON.stringify(prefs));}catch{}};
 const controls=new Map(),buttons=new Map();
 const container=(node)=>node.closest('label')??node;
 // Move, rather than clone, the existing elements: listeners, state, IDs and accessible labels survive.
 for(const id of ['uStep','uRun','uPause'])document.querySelector('.quick-run').insertBefore($(id),$('uAuto'));
 const runBox=document.createElement('div');runBox.className='controls';
 const makeSelect=(id,label,choices)=>{const l=document.createElement('label'),s=document.createElement('select');l.textContent=label+' ';s.id=id;for(const [value,name] of choices){const o=document.createElement('option');o.value=value;o.textContent=name;s.append(o);}l.append(s);runBox.append(l);return s;};
 const limit=makeSelect('uRunLimit','자동 진행 범위',[['end','자료 끝까지'],['60','1시간'],['1440','24시간']]),delay=makeSelect('uRunDelay','계산 사이 대기',[['100','0.1초'],['500','0.5초'],['1000','1초']]);
 runBox.hidden=true;document.querySelector('.command-deck').append(runBox);
 const options=document.createElement('div');options.id='uViewOptions';options.className='view-options';options.hidden=true;document.querySelector('.command-deck').append(options);
 const check=(id,label,get,set)=>{const l=document.createElement('label'),e=document.createElement('input');e.type='checkbox';e.id=id;e.checked=get();e.onchange=()=>{set(e.checked);apply();};l.append(e,document.createTextNode(label));options.append(l);return e;};
 const inspector=check('uShowInspector','측정 패널',()=>prefs.inspector,v=>prefs.inspector=v),history=check('uShowHistory','그래프 패널',()=>prefs.history,v=>prefs.history=v),checks=PANEL_REGISTRY.map((label,i)=>check('uShowTab'+i,label,()=>prefs.tabs[i],v=>prefs.tabs[i]=v));
 const reset=document.createElement('button');reset.type='button';reset.id='uResetLayout';reset.textContent='기본 배치 복원';reset.onclick=()=>{prefs=normalizePrefs(null);apply();};options.append(reset);
 function apply(){
  const visible=prefs.tabs.map((v,i)=>v?i:-1).filter(i=>i>=0);if(!visible.includes(prefs.active))prefs.active=visible[0]??0;
  root.classList.toggle('no-inspector',!prefs.inspector);root.classList.toggle('no-history',!prefs.history);
  document.querySelector('.inspector').hidden=!prefs.inspector;document.querySelector('.history-panel').hidden=!prefs.history;
  tabs.forEach((t,i)=>{t.hidden=!prefs.tabs[i];const active=prefs.inspector&&prefs.tabs[i]&&prefs.active===i;t.setAttribute('aria-selected',String(active));t.tabIndex=active?0:-1;$('panel-'+i).hidden=!active;});
  $('uNoTabs').hidden=visible.length>0;document.querySelector('.tabs').style.removeProperty('grid-template-columns');
  inspector.checked=prefs.inspector;history.checked=prefs.history;checks.forEach((e,i)=>e.checked=prefs.tabs[i]);persist();onLayout();
 }
 function activateTab(i,focus=false,reveal=false){if(!Number.isInteger(i)||!tabs[i])return;if(reveal){prefs.inspector=true;prefs.tabs[i]=true;}if(!prefs.tabs[i])return;prefs.active=i;apply();if(focus)tabs[i].focus();}
 tabs.forEach((t,i)=>{t.onclick=()=>activateTab(i);t.onkeydown=e=>{const n=nextTab(prefs.tabs.map((v,j)=>v?j:-1).filter(j=>j>=0),i,e.key);if(n!==null){e.preventDefault();activateTab(n,true);}};});
 // All registered nodes stay attached to the document, even while their category is closed.
 for(const g of TOOL_GROUPS){
  const pane=document.createElement('div');pane.id='tools-'+g.id;pane.className='controls tool-category';pane.hidden=true;items.append(pane);
  for(const id of g.controls){const node=$(id);if(!node)throw Error('Missing tool '+id);const el=container(node);if(controls.has(id))throw Error('Duplicate tool '+id);controls.set(id,el);el.classList.remove('tool-source');el.hidden=false;pane.append(el);}
  const button=document.createElement('button');button.type='button';button.id='group-'+g.id;button.setAttribute('aria-controls',pane.id);button.setAttribute('aria-expanded','false');button.title=g.label+' 도구';const glyph=document.createElement('span');glyph.setAttribute('aria-hidden','true');glyph.textContent=g.glyph;button.append(glyph,document.createTextNode(g.label));button.onclick=()=>open(group===g.id?null:g.id);nav.append(button);buttons.set(g.id,button);
 }
 function open(id){group=TOOL_GROUPS.some(g=>g.id===id)?id:null;drawer.hidden=!group;for(const g of TOOL_GROUPS){$('tools-'+g.id).hidden=g.id!==group;buttons.get(g.id).setAttribute('aria-expanded',String(g.id===group));}if(group)$('uToolTitle').textContent=TOOL_GROUPS.find(g=>g.id===group).label+' 도구';onLayout();}
 $('uToolClose').onclick=()=>{const old=group;open(null);buttons.get(old)?.focus();};
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&group){const old=group;open(null);buttons.get(old)?.focus();}});
 apply();open('file');
 return {activateTab,open,limit:()=>limit.value==='end'?Infinity:Number(limit.value),delay:()=>Number(delay.value),getPrefs:()=>normalizePrefs(prefs)};
}
