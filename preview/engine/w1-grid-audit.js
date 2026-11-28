// Independent, opt-in native geometry oracle. Does not call native neighbor/area validation.
import * as t002 from './w1-t002.js';
const faces=['PX','NX','PY','NY','PZ','NZ'];
const fail=(code,detail)=>{throw Object.assign(new Error(`${code}: ${detail}`),{code});};
const require=(ok,code,detail)=>{if(!ok)fail(code,detail);};
const point=(f,u,v,n)=>({PX:[n,v,-u],NX:[-n,v,u],PY:[u,n,-v],NY:[u,-n,v],PZ:[u,v,n],NZ:[-u,v,-n]})[f];
const unit=p=>{const h=Math.hypot(...p);return p.map(x=>x/h);};
const angle=(a,b)=>2*Math.atan2(Math.hypot(...a.map((x,i)=>x-b[i])),Math.hypot(...a.map((x,i)=>x+b[i])));
const pair=(a,b)=>a<b?`${a}:${b}`:`${b}:${a}`;
const solid=(u,v)=>Math.atan2(u*v,Math.sqrt(1+u*u+v*v));
const rel=(a,b)=>Math.abs(a-b)/Math.max(Math.abs(b),Number.MIN_VALUE);
export function auditNativeGrid(g){
 const t=performance.now(),N=g?.cellCount,E=g?.edgeCount,L=g?.level,R=g?.radius;
 require(Number.isInteger(L)&&L>=0&&L<=7&&Number.isInteger(N)&&N>=6&&N<=6*4**L&&Number.isInteger(E)&&E>=2*N&&E<=4*N&&Number.isFinite(R)&&R>=1e5&&R<=1e9,'HEADER','unsupported grid');
 const leaf=g.topology==='cube-sphere-leaf-fv-v1';require(leaf||g.topology==='cube-sphere-fv-v1','TOPOLOGY',g.topology);
 for(const [key,len] of Object.entries({cellIds:N,areas:N,centers:N*3,edgeCells:E*2,edgeLengths:E,centerDistances:E,edgeIds:E,cellEdges:E*2,neighbors:E*2,edgeSigns:E*2,...(leaf?{cellOffsets:N+1,cellLevels:N,cellSides:E*2}:{})}))require(g[key]?.length===len,'ARRAY_LENGTH',key);
 require(g.cellIndex instanceof Map&&g.cellIndex.size===N,'CELL_INDEX','size');
 if(leaf)require(g.cellOffsets[0]===0&&g.cellOffsets[N]===2*E,'CSR','endpoints');else require(E===2*N,'UNIFORM_EDGE_COUNT',E);
 const n=2**L,owner=faces.map(()=>new Int32Array(n*n).fill(-1)),segments=new Map(),expected=new Map(),levels=[],centers=[],cells=[],directed=[];
 let maxAreaRel=0,maxCenterError=0,maxLengthRel=0,maxDistanceRel=0,minArea=Infinity,maxArea=0,seams=0,mixed=0,split=0;
 const add=(a,b,i,s)=>{const ka=a.join(','),kb=b.join(','),k=ka<kb?`${ka}|${kb}`:`${kb}|${ka}`;const old=segments.get(k);if(!old){segments.set(k,{i,s,length:R*angle(unit(a),unit(b))});return;}require(!old.closed&&old.i!==i,'SEGMENT_INCIDENCE',k);old.closed=true;const p=pair(i,old.i),first=Math.min(i,old.i),second=Math.max(i,old.i),sa=i===first?s:old.s,sb=i===first?old.s:s;const q=expected.get(p);if(q){require(q.sa===sa&&q.sb===sb,'SIDE_ORACLE',p);q.length+=old.length;}else expected.set(p,{a:first,b:second,sa,sb,length:old.length});};
 for(let i=0;i<N;i++){
  const id=g.cellIds[i],m=/^(PX|NX|PY|NY|PZ|NZ)\/(0|[1-9]\d*)\/(0|[1-9]\d*)\/(0|[1-9]\d*)$/.exec(id);require(m,'CELL_ID',id);const [f,l,x,y]=[m[1],+m[2],+m[3],+m[4]],size=2**l;
  require(l<=L&&x<size&&y<size&&g.cellIndex.get(id)===i&&(!leaf?l===L:g.cellLevels[i]===l),'CELL_INDEX',id);levels.push(l);
  const k=n/size,x0=x*k,y0=y*k,x1=x0+k,y1=y0+k,oc=owner[faces.indexOf(f)];
  for(let yy=y0;yy<y1;yy++)for(let xx=x0;xx<x1;xx++){const j=yy*n+xx;require(oc[j]===-1,'PARTITION_OVERLAP',id);oc[j]=i;}
  const u0=2*x0/n-1,u1=2*x1/n-1,v0=2*y0/n-1,v1=2*y1/n-1,area=R*R*(solid(u1,v1)-solid(u0,v1)-solid(u1,v0)+solid(u0,v0));
  const ar=g.areas[i],ae=rel(ar,area);require(Number.isFinite(ar)&&ar>0&&ae<=1e-10,'CELL_AREA',id);maxAreaRel=Math.max(maxAreaRel,ae);minArea=Math.min(minArea,ar);maxArea=Math.max(maxArea,ar);
  const c=unit(point(f,(u0+u1)/2,(v0+v1)/2,1)),err=Math.hypot(...c.map((v,j)=>v-g.centers[3*i+j]));require(err<=1e-12,'CELL_CENTER',id);centers.push(c);maxCenterError=Math.max(maxCenterError,err);cells.push({id,level:l,areaM2:ar});
  const p=(xx,yy)=>point(f,2*xx-n,2*yy-n,n);
  for(let a=x0;a<x1;a++){add(p(a,y1),p(a+1,y1),i,0);add(p(a,y0),p(a+1,y0),i,2);}
  for(let a=y0;a<y1;a++){add(p(x1,a),p(x1,a+1),i,1);add(p(x0,a),p(x0,a+1),i,3);}
 }
 require(owner.every(a=>a.every(x=>x>=0)),'PARTITION_GAP','face coverage');require([...segments.values()].every(s=>s.closed),'OPEN_SEGMENT','unpaired');require(expected.size===E,'EDGE_COUNT',`${expected.size}/${E}`);require(Math.max(...levels)===L&&(!leaf||Math.min(...levels)===g.minLevel),'LEVEL_RANGE','header');
 const seen=new Set(),edgeSeen=new Uint8Array(E),sideCount=new Uint8Array(N*4);
 for(let e=0;e<E;e++){const a=g.edgeCells[2*e],b=g.edgeCells[2*e+1],k=pair(a,b),q=expected.get(k);require(a<b&&q&&!seen.has(k),'EDGE_GEOMETRY',e);seen.add(k);require(g.edgeIds[e]===[g.cellIds[a],g.cellIds[b]].sort().join('|'),'EDGE_ID',e);const le=rel(g.edgeLengths[e],q.length),de=rel(g.centerDistances[e],R*angle(centers[a],centers[b]));require(le<=1e-10&&de<=1e-10,'EDGE_METRIC',e);maxLengthRel=Math.max(maxLengthRel,le);maxDistanceRel=Math.max(maxDistanceRel,de);require(Math.abs(levels[a]-levels[b])<=1,'BALANCE',e);if(levels[a]!==levels[b])mixed++;if(g.cellIds[a].slice(0,2)!==g.cellIds[b].slice(0,2))seams++;}
 for(let i=0;i<N;i++){const start=leaf?g.cellOffsets[i]:4*i,end=leaf?g.cellOffsets[i+1]:4*i+4;require(Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&end<=2*E&&end-start>=4&&end-start<=8,'CSR',i);if(end-start>4)split++;const local=new Set();for(let p=start;p<end;p++){const e=g.cellEdges[p],j=g.neighbors[p],s=leaf?g.cellSides[p]:p-start;require(Number.isInteger(e)&&e>=0&&e<E&&!local.has(e)&&s>=0&&s<4,'INCIDENCE',p);local.add(e);const a=g.edgeCells[e*2],b=g.edgeCells[e*2+1],q=expected.get(pair(a,b));require((i===a&&j===b&&g.edgeSigns[p]===1&&s===q.sa)||(i===b&&j===a&&g.edgeSigns[p]===-1&&s===q.sb),'INCIDENCE',p);edgeSeen[e]++;sideCount[4*i+s]++;directed.push({segmentId:g.edgeIds[e],fromCellId:g.cellIds[i],toCellId:g.cellIds[j],lengthM:g.edgeLengths[e]});}}
 require(edgeSeen.every(v=>v===2)&&sideCount.every(v=>v===1||v===2),'SIDE_COVERAGE','incidences');
 const audit=t002.auditMesh({cells,directedFaces:directed},{expectedPlanetAreaM2:4*Math.PI*R*R,areaRelTol:1e-10,expectedCellCount:N,expectedInterfaceCount:E});require(audit.ok,'T002',JSON.stringify(audit.issueCounts));
 return {ok:true,cells:N,edges:E,atomicSegments:segments.size,seams,mixedInterfaces:mixed,splitCells:split,components:audit.results.connectedComponents,areaM2:audit.results.summedAreaM2,areaRelError:rel(audit.results.summedAreaM2,4*Math.PI*R*R),minArea,maxArea,maxAreaRel,maxCenterError,maxLengthRel,maxDistanceRel,elapsedMs:performance.now()-t};
}
