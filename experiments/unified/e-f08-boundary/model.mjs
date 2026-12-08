// Isolated synthetic habitat boundary prototype; no local reactions.
function makeModel(){
 const V="F08-boundary-027", dt=3, ticks=720, P=["producer","decomposer","detritus","dissolved"], G=["herbivore","predator"], H=["land","fresh","coast"], Q=[[100,15,3],[500,75,15]], nodes=[
  {id:"L0",habitat:"land",areaM2:1000,volumeM3:null},{id:"L1",habitat:"land",areaM2:600,volumeM3:null},
  {id:"F0",habitat:"fresh",areaM2:null,volumeM3:100},{id:"F1",habitat:"fresh",areaM2:null,volumeM3:150},
  {id:"C0",habitat:"coast",areaM2:null,volumeM3:300},{id:"C1",habitat:"coast",areaM2:null,volumeM3:450}];
 const edges=[[0,1,8000],[1,0,6000],[2,3,9000],[3,2,7000],[4,5,10000],[5,4,8000],[1,2,4000],[3,4,5000]].map(([a,b,rate],i)=>({id:i,a,b,rate,boundary:nodes[a].habitat!==nodes[b].habitat}));
 const regimes=["closed","within","connected"], cases=["baseline","land-pulse","sparse-consumers","empty-land"], clone=x=>JSON.parse(JSON.stringify(x)), sum=a=>a.reduce((x,y)=>x+y,0);
 const assert=(ok,msg)=>{if(!ok)throw Error(msg)}, int=x=>Number.isSafeInteger(x)&&x>=0, arr=(n,f)=>Array.from({length:n},(_,i)=>f(i)), v3=()=>[0,0,0], stocks=()=>arr(4,v3), animals=()=>[0,0];
 const active=(e,r)=>r==="connected"||r==="within"&&!e.boundary;
 const allowed=(e,p)=>!e.boundary||p>=2;
 const denominator=i=>nodes[i].areaM2??nodes[i].volumeM3;
 function initial(name){
  assert(cases.includes(name),"CASE");
  return nodes.map((n,i)=>{
   const scale=[12,3,6,2,8,4][i], s=arr(4,p=>[100000,20000,5000].map((x,k)=>x*scale*(p+1)));
   const c=[80*scale,8*scale];
   if(name==="land-pulse"&&i===1){s[2]=s[2].map(x=>x*25);s[3]=s[3].map(x=>x*25)}
   if(name==="sparse-consumers"){c[0]=i%2;c[1]=i%3===0?1:0}
   if(name==="empty-land"&&i<2){return {s:stocks(),c:animals()}}
   return {s,c};
  })
 }
 function mass(p,k){return sum(p.s.map(v=>v[k]))+sum(p.c.map((n,g)=>n*Q[g][k]))}
 function init(name="baseline",regime="connected"){
  assert(regimes.includes(regime),"REGIME");
  const s={version:V,case:name,regime,tick:0,patches:initial(name),flux:edges.map(()=>stocks()),moves:edges.map(()=>animals())};validate(s);return s
 }
 function validate(s){
  assert(s&&s.version===V&&cases.includes(s.case)&&regimes.includes(s.regime)&&int(s.tick)&&s.tick<=ticks,"SCHEMA");
  assert(Array.isArray(s.patches)&&s.patches.length===6&&Array.isArray(s.flux)&&s.flux.length===edges.length&&Array.isArray(s.moves)&&s.moves.length===edges.length,"SHAPE");
  const vec=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(int);
  const mat=a=>Array.isArray(a)&&a.length===4&&a.every(v=>vec(v,3));
  for(const p of s.patches)assert(p&&mat(p.s)&&vec(p.c,2),"STOCK");
  for(const e of edges){assert(mat(s.flux[e.id])&&vec(s.moves[e.id],2),"LEDGER_SHAPE");
   for(let p=0;p<4;p++)if(s.tick===0||p<2||!active(e,s.regime)||!allowed(e,p))assert(s.flux[e.id][p].every(x=>x===0),"FORBIDDEN_FLUX");
   if(s.tick===0||!active(e,s.regime)||e.boundary)assert(s.moves[e.id].every(x=>x===0),"FORBIDDEN_MOVE");
  }
  const base=initial(s.case);
  for(let i=0;i<6;i++){
   for(let p=0;p<4;p++)for(let k=0;k<3;k++){
    let expected=base[i].s[p][k];for(const e of edges){const sign=e.b===i?1:e.a===i?-1:0;expected+=sign*s.flux[e.id][p][k]}
    assert(int(expected)&&s.patches[i].s[p][k]===expected,"PATCH_STOCK_LEDGER");
   }
   for(let g=0;g<2;g++){let expected=base[i].c[g];for(const e of edges)expected+=(e.b===i?1:e.a===i?-1:0)*s.moves[e.id][g];assert(int(expected)&&s.patches[i].c[g]===expected,"PATCH_COUNT_LEDGER")}
  }
  for(let k=0;k<3;k++)assert(sum(s.patches.map(p=>mass(p,k)))===sum(base.map(p=>mass(p,k))),"GLOBAL_CNP");
  for(let g=0;g<2;g++)assert(sum(s.patches.map(p=>p.c[g]))===sum(base.map(p=>p.c[g])),"GLOBAL_COUNT");
  return true
 }
 function quota(x,ppm){assert(int(x)&&int(ppm)&&ppm<=1000000&&Number.isSafeInteger(x*ppm),"QUOTA");return Math.floor(x*ppm/1000000)}
 function step(s){
  validate(s);assert(s.tick<ticks,"TIME_END");
  const out=clone(s);out.tick++;
  const req=edges.map(()=>stocks()), mov=edges.map(()=>animals());
  for(const e of edges){if(!active(e,s.regime))continue;const from=s.patches[e.a],to=s.patches[e.b];
   for(let p=0;p<4;p++){if(!allowed(e,p))continue;
    // living sessile stocks are not transported; only detritus and dissolved material
    if(p<2)continue;
    const ppm=p===2?Math.floor(e.rate/2):e.rate;
    for(let k=0;k<3;k++)req[e.id][p][k]=quota(from.s[p][k],ppm);
   }
   if(!e.boundary)for(let g=0;g<2;g++){
    // same habitat only: compare food proxy with dimensionally identical denominator
    const f=g===0?from.s[0][0]:from.c[0]*Q[0][0],t=g===0?to.s[0][0]:to.c[0]*Q[0][0];
    if(t*denominator(e.a)>f*denominator(e.b))mov[e.id][g]=quota(from.c[g],g===0?30000:20000);
   }
  }
  // Simultaneous donor budgets: all requests derived from the pre-tick state.
  for(let i=0;i<6;i++){const outgoing=edges.filter(e=>e.a===i);
   for(let p=0;p<4;p++)for(let k=0;k<3;k++)assert(sum(outgoing.map(e=>req[e.id][p][k]))<=s.patches[i].s[p][k],"DONOR_STOCK");
   for(let g=0;g<2;g++)assert(sum(outgoing.map(e=>mov[e.id][g]))<=s.patches[i].c[g],"DONOR_COUNT");
  }
  for(const e of edges){
   for(let p=0;p<4;p++)for(let k=0;k<3;k++){const x=req[e.id][p][k];out.patches[e.a].s[p][k]-=x;out.patches[e.b].s[p][k]+=x;out.flux[e.id][p][k]+=x}
   for(let g=0;g<2;g++){const x=mov[e.id][g];out.patches[e.a].c[g]-=x;out.patches[e.b].c[g]+=x;out.moves[e.id][g]+=x}
  }
  validate(out);return out
 }
 function metrics(s){
  return {tick:s.tick,day:s.tick/8,patches:s.patches.map((p,i)=>({id:nodes[i].id,habitat:nodes[i].habitat,denominator:denominator(i),densityUnit:nodes[i].habitat==="land"?"kg/m²":"kg/m³",producerKg:p.s[0][0]/1e6,decomposerKg:p.s[1][0]/1e6,herbivore:p.c[0],predator:p.c[1],CNPkg:arr(3,k=>mass(p,k)/1e6),carbonDensity:mass(p,0)/1e6/denominator(i)})),boundaryKg:edges.filter(e=>e.boundary).map(e=>({from:nodes[e.a].id,to:nodes[e.b].id,CNPkg:arr(3,k=>sum(s.flux[e.id].map(v=>v[k]))/1e6)})),moves:sum(s.moves.flat()),globalCNPkg:arr(3,k=>sum(s.patches.map(p=>mass(p,k)))/1e6)}
 }
 return {V,dt,ticks,P,G,H,nodes,edges,regimes,cases,Q,init,validate,step,metrics,quota};
}
export const model=makeModel();
