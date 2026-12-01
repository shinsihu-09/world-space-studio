// Read-only diagnostics from the last accepted native physical interval.
import {analyzeDrainage,getDrainageCell,getLakeNode} from './drainage-analysis.js';
import {compensatedSum as sum} from './simulation-state.js';
const check=(v,c)=>{if(!v)throw Error('F05_'+c);};
const cache=new WeakMap(),close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
export function inspectWatershed(state,id){
 const g=state.grid,f=state.fields,i=g.cellIndex.get(id);check(Number.isInteger(i),'CELL');
 let a=cache.get(state);if(!a){a=analyzeDrainage(state);cache.set(state,a);}
 const c=getDrainageCell(a,id),b=c.basin,flow=state.drainage?.lastFlow,indices=[];
 for(let k=0;k<g.cellCount;k++)if(a.topology.basinIndex[k]===c.basinIndex)indices.push(k);
 const inside=new Set(indices),edges=[];
 for(let e=0;e<g.edgeCount;e++){
  const l=g.edgeCells[e*2],r=g.edgeCells[e*2+1];if(inside.has(l)===inside.has(r))continue;
  const left=inside.has(l);edges.push({edge:e,inM3:flow?(left?flow.edgeReverse[e]:flow.edgeForward[e]):null,outM3:flow?(left?flow.edgeForward[e]:flow.edgeReverse[e]):null});
 }
 const area=sum(indices.map(k=>g.areas[k])),surface=sum(indices.map(k=>f.surfaceWater[k])),soil=sum(indices.map(k=>f.soilWater[k]));
 check(close(area,b.area)&&close(surface,b.surfaceWater)&&close(soil,b.soilWater),'BASIN_STOCK');
 let interval=null;
 if(flow){
  const initial=sum(indices.map(k=>flow.initialWaterByCell[k])),rain=sum(indices.map(k=>flow.rainByCell[k])),evap=sum(indices.map(k=>flow.evaporationByCell[k])),down=sum(indices.map(k=>flow.subsurfaceDownByCell?.[k]??0)),up=sum(indices.map(k=>flow.subsurfaceUpByCell?.[k]??0)),inflow=sum(edges.map(e=>e.inM3)),outflow=sum(edges.map(e=>e.outM3));
  const expected=sum([initial,rain,-evap,-down,up,inflow,-outflow]),actual=surface+soil;
  check(close(actual,expected)&&close(inflow,b.inflow)&&close(outflow,b.outflow),'BASIN_BALANCE');
  interval={initialM3:initial,rainM3:rain,evapM3:evap,downM3:down,upM3:up,inM3:inflow,outM3:outflow,expectedM3:expected,actualM3:actual,residualM3:actual-expected,toleranceM3:1e-8+1e-12*Math.max(1,Math.abs(actual),Math.abs(expected)),seconds:60,netBoundaryM3:outflow-inflow};
 }
 const path=[id],seen=new Set([i]);let next=c.receiver;
 while(next>=0&&path.length<64&&!seen.has(next)){seen.add(next);path.push(g.cellIds[next]);next=a.topology.receiver[next];}
 const lake=getLakeNode(a,c.lakeNodeId);
 const lakeView={nodeId:c.lakeNodeId,surfaceM3:lake.surfaceWater,capacityM3:lake.capacity,equivalentLevelM:lake.equivalentLevel,wetCellCount:lake.wetCellCount,spillOutM3:lake.spillOutflow};
 const cellEdges=[];
 for(let e=0;e<g.edgeCount;e++){const l=g.edgeCells[2*e],r=g.edgeCells[2*e+1];if(l!==i&&r!==i)continue;const left=l===i;cellEdges.push({neighborId:g.cellIds[left?r:l],inM3:flow?(left?flow.edgeReverse[e]:flow.edgeForward[e]):null,outM3:flow?(left?flow.edgeForward[e]:flow.edgeReverse[e]):null,topographicReceiver:e===c.receiverEdge});}
 return {schema:'f05-native-basin-diagnostic-v1',id,tick:String(state.clock.ticks),nativeRevision:state.revision,basinId:c.basinIndex,basinCount:a.basinCount,rootId:g.cellIds[b.rootCell],cellCount:indices.length,areaM2:area,surfaceM3:surface,soilM3:soil,sedimentKg:sum(indices.map(k=>f.sedimentMass[k])),suspendedKg:sum(indices.map(k=>f.suspendedSedimentMass[k])),potentialUpstreamAreaM2:c.potentialUpstreamArea,potentialUpstreamCells:c.potentialUpstreamCells,receiverId:c.receiverId,path,pathTruncated:next>=0,cellEdges,boundaryEdgeCount:edges.length,interval,lake:lakeView,groundwater:{status:'not-configured',amountM3:null},soilLayers:{status:'lumped-native-soil',count:null},scope:'current topographic basin on latest accepted native physical interval, not a surveyed watershed or measured river discharge; no duplicated stock; no configured groundwater or live soil layers'};
}
