// Lossless transport of repeated topology and bounded history; solver unchanged.
import {appendHistory} from './unified-history.js';
const keys=['terrain','depth','rain','soil','change'];
const check=(v,c)=>{if(!v)throw Error('F03_TRANSPORT_'+c);};
export function encodeTransport(result,previous=null,enabled=true){
 const s=result.snapshot,f=result.frame,world=s?.worldId??previous?.worldId??null,prior=!result.restored&&world===previous?.worldId?previous:null;
 let packet={...result},historyMode='none',topologyReused=false;
 if(s?.history){
  const h=s.history,a=prior?.accepted;
  if(enabled&&a===h.accepted){packet.snapshot={...s,history:null};packet.historyPatch={baseAccepted:a,sample:null};historyMode='reuse';}
  else if(enabled&&a===h.accepted-1){packet.snapshot={...s,history:null};packet.historyPatch={baseAccepted:a,sample:h.raw.at(-1)};historyMode='append';}
  else historyMode='full';
 }
 if(f&&enabled&&prior?.ids?.length===f.ids.length&&prior.ids.every((id,i)=>id===f.ids[i])){
  packet.frame={...f,ids:null};packet.topologyReuse={cells:f.ids.length};topologyReused=true;
 }
 const next={worldId:world,accepted:s?.history?.accepted??prior?.accepted??null,ids:f?.ids??prior?.ids??null};
 if(s||f)packet.transport={historyMode,topologyReused};
 return {packet,next};
}
export function decodeTransport(packet,previousSnapshot,previousFrame){
 const out={...packet};
 if(packet.historyPatch){
  const h=previousSnapshot?.history,p=packet.historyPatch;
  check(h&&previousSnapshot.worldId===packet.snapshot?.worldId&&h.accepted===p.baseAccepted,'HISTORY_BASE');
  out.snapshot={...packet.snapshot,history:p.sample?appendHistory(h,p.sample):h};
 }
 if(packet.topologyReuse){const f=packet.frame;check(previousFrame?.ids?.length===packet.topologyReuse.cells&&keys.every(k=>f[k]?.length===previousFrame.ids.length),'TOPOLOGY_BASE');out.frame={...f,ids:previousFrame.ids};}
 return out;
}
export function wireBytes(packet){
 const f=packet.frame,meta={...packet,frame:f?{ids:f.ids,time:f.time}:undefined};
 return new TextEncoder().encode(JSON.stringify(meta)).byteLength+(f?keys.reduce((n,k)=>n+f[k].byteLength,0):0);
}
