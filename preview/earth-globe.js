// Independent display adapter. Uses the native cube-sphere coordinate contract;
// camera/relief/color are display-only and never sent to the physics Worker.
import {FACE_NAMES,parseTileId,faceUVToDirection,directionToTile,directionToLatLon,latLonToDirection} from './engine/world-core.js';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)), DEG=Math.PI/180;
export const LAYERS=['terrain','water','rainfall-interval','soil-moisture','surface-change','grid-size'];
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
export function layerColor(frame,i,layer,gain=1){
 const h=frame.terrain[i];let v;
 if(layer==='terrain')return h<0?mix([.035,.12,.24],[.12,.38,.54],clamp(1+h/8000,0,1)):mix([.24,.48,.23],[.9,.82,.66],clamp(h/5000,0,1));
 if(layer==='grid-size')return parseTileId(frame.ids[i]).level===7?[.24,.77,.62]:[.22,.36,.53];
 v=({water:frame.depth,'rainfall-interval':frame.rain,'soil-moisture':frame.soil,'surface-change':frame.change})[layer]?.[i];
 if(!Number.isFinite(v))return [.20,.23,.27];
 if(layer==='water'||layer==='rainfall-interval')return mix([.16,.20,.25],[.31,.86,1],clamp(Math.log1p(Math.max(0,v*gain)*1000)/Math.log(1001),0,1));
 if(layer==='soil-moisture')return mix([.72,.48,.24],[.16,.86,.69],Math.sqrt(clamp(v*gain,0,1)));
 return mix([.45,.51,.55],v<0?[1,.31,.19]:[.27,.82,1],clamp(Math.log1p(Math.abs(v*gain)/1e-6)/Math.log(100001),0,1));
}
// Build a uniform display tessellation at the maximum leaf level. Subdivided
// coarse leaves retain the same physical value. Shared cube corners receive
// the same averaged terrain height on every face, including face boundaries.
export function buildTopology(ids){
 const parsed=ids.map(parseTileId),level=Math.max(...parsed.map(x=>x.level));
 if(level>7||level<0)throw Error('Display grid outside supported range');
 const n=2**level,faceSize=n*n,owner=new Int32Array(6*faceSize).fill(-1),points=[],pointMap=new Map(),corners=new Uint32Array(6*(n+1)**2),patches=new Uint32Array(6*faceSize*4);
 for(let i=0;i<parsed.length;i++){const t=parsed[i],f=FACE_NAMES.indexOf(t.face),k=2**(level-t.level);for(let y=t.y*k;y<(t.y+1)*k;y++)for(let x=t.x*k;x<(t.x+1)*k;x++){const j=f*faceSize+y*n+x;if(owner[j]!==-1)throw Error('Overlapping display leaves');owner[j]=i;}}
 if(owner.includes(-1))throw Error('Incomplete display partition');
 for(let f=0;f<6;f++)for(let y=0;y<=n;y++)for(let x=0;x<=n;x++){
   const d=faceUVToDirection(FACE_NAMES[f],2*x/n-1,2*y/n-1),key=d.map(v=>Math.round(v*1e10)).join(',');let j=pointMap.get(key);if(j===undefined){j=points.length/3;pointMap.set(key,j);points.push(...d);}corners[f*(n+1)**2+y*(n+1)+x]=j;
 }
 for(let f=0;f<6;f++)for(let y=0;y<n;y++)for(let x=0;x<n;x++){const j=f*faceSize+y*n+x,k=f*(n+1)**2+y*(n+1)+x;patches.set([corners[k],corners[k+1],corners[k+n+2],corners[k+n+1]],4*j);}
 return {ids,level,n,owner,patches,points:new Float32Array(points),index:new Map(ids.map((id,i)=>[id,i]))};
}
export function makeGeometry(topology,frame,relief=1){
 const {points,owner,patches}=topology,m=points.length/3,sum=new Float64Array(m),count=new Uint8Array(m),out=new Float32Array(owner.length*18);
 for(let j=0;j<owner.length;j++){const h=frame.terrain[owner[j]];if(!Number.isFinite(h))throw Error('Invalid display height');for(let k=0;k<4;k++){const p=patches[j*4+k];sum[p]+=h;count[p]++;}}
 const radii=new Float32Array(m);for(let i=0;i<m;i++)radii[i]=1+clamp(sum[i]/count[i]/6371000*relief,-.12,.12);
 const order=[0,1,2,0,2,3];let at=0;for(let j=0;j<owner.length;j++)for(const k of order){const p=patches[j*4+k],r=radii[p];out[at++]=points[p*3]*r;out[at++]=points[p*3+1]*r;out[at++]=points[p*3+2]*r;}
 return out;
}
export function makeColors(topology,frame,layer,gain){const out=new Float32Array(topology.owner.length*18),palette=frame.ids.map((_,i)=>layerColor(frame,i,layer,gain));let at=0;for(const i of topology.owner){const c=palette[i];for(let k=0;k<6;k++){out.set(c,at);at+=3;}}return out;}
export function lookupCell(topology,direction){for(let level=topology.level;level>=0;level--){const id=directionToTile(direction,level);if(topology.index.has(id))return topology.index.get(id);}return null;}
export function cameraBasis(lon,lat){const c=latLonToDirection(lat,lon),l=lon*DEG,p=lat*DEG;return {front:c,east:[-Math.sin(l),0,Math.cos(l)],north:[-Math.sin(p)*Math.cos(l),Math.cos(p),-Math.sin(p)*Math.sin(l)]};}
function program(gl){const compile=(type,src)=>{const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};const p=gl.createProgram();gl.attachShader(p,compile(gl.VERTEX_SHADER,`attribute vec3 position;attribute vec3 color;uniform vec3 east,north,front;uniform vec2 scale;varying vec3 rgb;void main(){vec3 n=normalize(position);float z=dot(position,front);gl_Position=vec4(dot(position,east)*scale.x,dot(position,north)*scale.y,-z*.8,1.);float light=.50+.50*max(0.,dot(n,normalize(front+.32*north-.22*east)));rgb=color*light;}`));gl.attachShader(p,compile(gl.FRAGMENT_SHADER,`precision mediump float;varying vec3 rgb;void main(){gl_FragColor=vec4(rgb,1.);}`));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p;}
export function createEarthGlobe(canvas,{onStatus=()=>{},onSelect=()=>{},onAvailability=()=>{}}={}){
 let gl,p,buffers,frame=null,topology=null,lon=126,lat=29,zoom=1,relief=30,layer='terrain',gain=1,queued=false,lost=false;
 function initResources(){p=program(gl);buffers=[gl.createBuffer(),gl.createBuffer()];if(buffers.some(b=>!b))throw Error('GPU buffer allocation failed');gl.enable(gl.DEPTH_TEST);}
 try{gl=canvas.getContext('webgl',{alpha:false,antialias:true,depth:true,preserveDrawingBuffer:true});if(!gl)throw Error('WebGL 미지원');initResources();}catch(e){onStatus('3D 사용 불가 · 2D 전개도를 사용하세요.');return null;}
 const pointers=new Map();
 function upload(index,values,name){gl.bindBuffer(gl.ARRAY_BUFFER,buffers[index]);gl.bufferData(gl.ARRAY_BUFFER,values,gl.STATIC_DRAW);const attr=gl.getAttribLocation(p,name);gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,3,gl.FLOAT,false,0,0);}
 function draw(){queued=false;if(lost||!frame||canvas.hidden)return;const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;const dpr=Math.min(1.5,globalThis.devicePixelRatio||1,1200/Math.max(w,h));const dw=Math.max(1,Math.round(w*dpr)),dh=Math.max(1,Math.round(h*dpr));if(canvas.width!==dw)canvas.width=dw;if(canvas.height!==dh)canvas.height=dh;gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(.04,.07,.10,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(p);const b=cameraBasis(lon,lat),min=Math.min(w,h);for(const k of ['east','north','front'])gl.uniform3fv(gl.getUniformLocation(p,k),b[k]);gl.uniform2f(gl.getUniformLocation(p,'scale'),.86*zoom*min/w,.86*zoom*min/h);gl.drawArrays(gl.TRIANGLES,0,topology.owner.length*6);onStatus(`3D 표시 · ${frame.ids.length.toLocaleString()}개 계산 셀 · 화면 확대 ${zoom.toFixed(1)}배`);}
 function schedule(){if(!queued&&!lost){queued=true;requestAnimationFrame(draw);}}
 function update(next){const prior=frame;frame=next;if(lost)return;try{const changed=!topology||topology.ids.length!==next.ids.length||!topology.ids.every((id,i)=>id===next.ids[i]);if(changed)topology=buildTopology(next.ids);gl.useProgram(p);if(changed||!prior||prior.terrain.length!==next.terrain.length||!prior.terrain.every((h,i)=>h===next.terrain[i]))upload(0,makeGeometry(topology,frame,relief),'position');upload(1,makeColors(topology,frame,layer,gain),'color');schedule();}catch(e){onStatus('3D 표시 오류 · 2D 전개도를 사용하세요.');onAvailability(false);return false;}return true;}
 function center(a,b,c=zoom){lon=((a+540)%360+360)%360-180;lat=clamp(b,-84,84);zoom=clamp(c,.65,7);schedule();}
 function pick(event){if(!topology||!frame)return;const r=canvas.getBoundingClientRect(),radius=.43*Math.min(r.width,r.height)*zoom,e=(event.clientX-r.left-r.width/2)/radius,n=(r.top+r.height/2-event.clientY)/radius,ss=e*e+n*n;if(ss>1)return;const b=cameraBasis(lon,lat),z=Math.sqrt(1-ss),d=b.front.map((v,i)=>v*z+b.east[i]*e+b.north[i]*n),i=lookupCell(topology,d);if(i!==null)onSelect({index:i,...directionToLatLon(d),id:frame.ids[i],terrain:frame.terrain[i],depth:frame.depth[i],rain:frame.rain?.[i],soil:frame.soil?.[i],change:frame.change?.[i]});}
 canvas.addEventListener('pointerdown',e=>{if(pointers.size>=2||e.button>0)return;for(const q of pointers.values())q.tap=false;pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,tap:pointers.size===0,travel:0});canvas.setPointerCapture(e.pointerId);});
 canvas.addEventListener('pointermove',e=>{const q=pointers.get(e.pointerId);if(!q)return;q.travel+=Math.hypot(e.clientX-q.x,e.clientY-q.y);if(pointers.size===2){const other=[...pointers.values()].find(v=>v!==q),old=Math.hypot(q.x-other.x,q.y-other.y),next=Math.hypot(e.clientX-other.x,e.clientY-other.y);if(old>0)center(lon,lat,zoom*next/old);}else{const k=115/(Math.max(1,Math.min(canvas.clientWidth,canvas.clientHeight))*zoom);center(lon-(e.clientX-q.x)*k,lat+(e.clientY-q.y)*k);}q.x=e.clientX;q.y=e.clientY;});
 canvas.addEventListener('pointerup',e=>{const q=pointers.get(e.pointerId);pointers.delete(e.pointerId);if(q?.tap&&q.travel<=6)pick(e);});for(const name of ['pointercancel','lostpointercapture'])canvas.addEventListener(name,e=>pointers.delete(e.pointerId));
 canvas.addEventListener('wheel',e=>{e.preventDefault();center(lon,lat,zoom*(e.deltaY<0?1.16:1/1.16));},{passive:false});canvas.addEventListener('keydown',e=>{const actions={ArrowLeft:[lon-9,lat],ArrowRight:[lon+9,lat],ArrowUp:[lon,lat+9],ArrowDown:[lon,lat-9]};if(actions[e.key]){e.preventDefault();center(...actions[e.key]);}});
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true;pointers.clear();onStatus('3D 그래픽 컨텍스트 손실 · 2D 전개도 이용 가능');onAvailability(false);});canvas.addEventListener('webglcontextrestored',()=>{try{initResources();lost=false;topology=null;if(frame&&!update(frame))throw Error('Reupload failed');onStatus('3D 그래픽 복구 완료 · 3D로 전환할 수 있습니다.');onAvailability(true);schedule();}catch(e){lost=true;onStatus('3D 복구 실패 · 2D 전개도 이용 가능');onAvailability(false);}});
 new ResizeObserver(schedule).observe(canvas);
 return {update,reset:()=>center(126,29,1),korea:()=>center(128,35.5,4.6),zoomBy:f=>center(lon,lat,zoom*f),setLayer:(l,g=1)=>{if(!LAYERS.includes(l)||!Number.isFinite(g)||g<1||g>1e6)return;layer=l;gain=g;if(frame&&!lost){gl.useProgram(p);upload(1,makeColors(topology,frame,layer,gain),'color');schedule();}},setRelief:r=>{if(![1,30,100].includes(r))return;relief=r;if(frame&&!lost){gl.useProgram(p);upload(0,makeGeometry(topology,frame,relief),'position');schedule();}}};
}
