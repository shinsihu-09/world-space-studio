// R03E2-C1: fixed-capacity two-pool candidate, no groundwater or morphodynamics.
import {earthSurfaceInput,solveSurfaceTrial} from './lts-surface.js';
import {depthError} from './lts-convergence.js';
import {createMaterialResponse} from '../../preview/engine/material-properties.js';
const check=(v,c)=>{if(!v)throw Error('LTS_SOIL_'+c);};
export function earthSoilInput(state){
  const input=earthSurfaceInput(state),g=state.grid,f=state.fields,h=state.hydrology.config;
  check(!state.provenance.evaporationInput&&!state.subsurface?.columnIds?.length&&!state.subsurfaceCavityStorage?.profiles?.some(p=>p.cavities.length),'PROFILE');
  const response=createMaterialResponse(state);
  const capacity=Float64Array.from(f.sedimentMass,(v,i)=>f.porosity[i]*(v/(f.solidDensity[i]*(1-f.porosity[i]))));
  const evaporationRate=new Float64Array(g.cellCount).fill(h.evaporationMmPerHour/3_600_000);
  const infiltrationRate=Float64Array.from(g.areas,(_,i)=>h.infiltrationMmPerHour/3_600_000*(response?response.infiltrationFactor[i]:1));
  return {...input,safety:h.safetyFactor,slopeFloor:h.slopeFloor,soil:{initial:f.soilWater,capacity,evaporationRate,infiltrationRate}};
}
export function compareEarthSoilTrial(state){
  const g=state.grid,input=earthSoilInput(state);
  const mixed=solveSurfaceTrial(g,input),reference=solveSurfaceTrial(g,{...input,quantum:1.875,period:new Float64Array(g.cellCount).fill(1.875)});
  return {mode:'isolated-fixed-capacity-two-pool',mixed:mixed.summary,uniform1875:reference.summary,surfaceError:depthError(g,mixed.water,reference.water),soilError:depthError(g,mixed.soilWater,reference.soilWater),productionApproved:false};
}
