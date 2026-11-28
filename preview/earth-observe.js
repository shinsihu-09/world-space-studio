// Read-only, on-demand inspection. No synthetic columns or inferred groundwater.
import {inspectSurfaceSubsurfaceObservation} from './engine/surface-subsurface-observation.js';
import {analyzeDrainage,getDrainageCell} from './engine/drainage-analysis.js';
let cachedState=null,cachedAnalysis=null;
export function observeEarth(state,id,kind='section'){
 if(typeof id!=='string'||!state.grid.cellIndex.has(id))throw Error('현재 물리 셀을 선택하세요.');
 if(kind==='section'){
  const o=inspectSurfaceSubsurfaceObservation(state,{selectedTileId:id});
  return {kind,id,source:o.source,surface:o.surface,columns:o.columns,summary:o.summary,scope:o.scope};
 }
 if(kind!=='drainage')throw Error('지원하지 않는 관측');
 if(cachedState!==state){cachedAnalysis=analyzeDrainage(state);cachedState=state;}
 const a=cachedAnalysis,c=getDrainageCell(a,id),i=c.index,flow=state.drainage.lastFlow,edges=[];
 for(let e=0;e<state.grid.edgeCount;e++){
  const left=state.grid.edgeCells[2*e],right=state.grid.edgeCells[2*e+1];if(left!==i&&right!==i)continue;
  const other=left===i?right:left;
  edges.push({id:state.grid.cellIds[other],inM3:flow?(left===i?flow.edgeReverse[e]:flow.edgeForward[e]):null,outM3:flow?(left===i?flow.edgeForward[e]:flow.edgeReverse[e]):null,receiver:e===c.receiverEdge});
 }
 const path=[id],seen=new Set([i]);let next=c.receiver;
 while(next>=0&&path.length<16&&!seen.has(next)){seen.add(next);path.push(state.grid.cellIds[next]);next=a.topology.receiver[next];}
 return {kind,id,source:{ticks:state.clock.ticks.toString(),revision:state.revision},receiverId:c.receiverId,potentialUpstreamArea:c.potentialUpstreamArea,potentialUpstreamCells:c.potentialUpstreamCells,basinIndex:c.basinIndex,basinCount:a.basinCount,flowAvailable:!!flow,edges,path,pathTruncated:next>=0};
}
