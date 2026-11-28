/** Explicit opt-in network of touching fixed trial subsurface columns. */
import { applySimulationTransaction, validateSimulationState } from './simulation-state.js';
import { getSubsurfaceHeadDiagnostics } from './subsurface-head-flow.js';
import { getSubsurfaceNetworkGeometry } from './subsurface-network-geometry.js';
import { SUBSURFACE_NETWORK_FLOW_MODEL_VERSION, DEFAULT_SUBSURFACE_NETWORK_FLOW_CONFIG, validateSubsurfaceNetworkFlowConfig, freezeSubsurfaceFlow } from './subsurface-flow-contract.js';
export { DEFAULT_SUBSURFACE_NETWORK_FLOW_CONFIG } from './subsurface-flow-contract.js';
export { getSubsurfaceNetworkGeometry } from './subsurface-network-geometry.js';
function sharedConfig(flow) {
  if (!flow || flow.schemaVersion < 2) return {};
  return Object.fromEntries(Object.keys(DEFAULT_SUBSURFACE_NETWORK_FLOW_CONFIG).filter(key=>Object.hasOwn(flow.config,key)).map(key=>[key,flow.config[key]]));
}
export function configureSubsurfaceNetworkFlow(state, input = DEFAULT_SUBSURFACE_NETWORK_FLOW_CONFIG) {
  validateSimulationState(state); if (!state.subsurface) throw new RangeError('Subsurface network requires an initialized fixed column bank.');
  validateSubsurfaceNetworkFlowConfig(input);
  const config = validateSubsurfaceNetworkFlowConfig({...DEFAULT_SUBSURFACE_NETWORK_FLOW_CONFIG,...sharedConfig(state.subsurfaceFlow),...input});
  const next = applySimulationTransaction(state,{seconds:0,label:'지하 열 측방 수두 교환 조건 적용'});
  const result = {...next,subsurfaceFlow:freezeSubsurfaceFlow({schemaVersion:3,modelVersion:SUBSURFACE_NETWORK_FLOW_MODEL_VERSION,config,lastRun:null})};
  validateSimulationState(result); return Object.freeze(result);
}
export function getSubsurfaceNetworkDiagnostics(state) {
  validateSimulationState(state); if (!state.subsurface) throw new RangeError('Subsurface network requires an initialized fixed column bank.');
  const configured = state.subsurfaceFlow?.schemaVersion === 3, config = validateSubsurfaceNetworkFlowConfig({...DEFAULT_SUBSURFACE_NETWORK_FLOW_CONFIG,...sharedConfig(state.subsurfaceFlow)});
  const geometry = getSubsurfaceNetworkGeometry(state,{claimPreparation:false}), heads = getSubsurfaceHeadDiagnostics(state).columns;
  const links = geometry.links.map(link=>{
    const conductanceM2PerS = config.lateralConductivityMmPerHour/3_600_000*link.sharedBoundaryLengthM*link.verticalOverlapM/link.centerDistanceM;
    const headDifferenceM = (state.subsurface.topElevationM[link.aColumnIndex]-state.subsurface.topElevationM[link.bColumnIndex])+(heads[link.aColumnIndex][link.layer].pressureHeadM-heads[link.bColumnIndex][link.layer].pressureHeadM), potentialFlowM3PerS = conductanceM2PerS*headDifferenceM;
    if (![conductanceM2PerS,headDifferenceM,potentialFlowM3PerS].every(Number.isFinite)) throw new RangeError('Subsurface network diagnostic overflow.');
    return Object.freeze({id:link.id,layer:link.layer,aColumnId:link.aColumnId,bColumnId:link.bColumnId,sharedSideLengthM:link.sharedBoundaryLengthM,overlapThicknessM:link.verticalOverlapM,centerDistanceM:link.centerDistanceM,conductanceM2PerS,headDifferenceM,potentialFlowM3PerS});
  });
  return Object.freeze({modelVersion:SUBSURFACE_NETWORK_FLOW_MODEL_VERSION,configured,enabled:configured&&config.enabled,columnCount:state.subsurface.columnIds.length,candidatePairCount:geometry.candidatePairCount,touchingPairCount:geometry.touchingPairCount,disconnectedVerticalPairCount:geometry.disconnectedVerticalPairCount,linkCount:links.length,links:Object.freeze(links)});
}
