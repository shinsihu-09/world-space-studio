// Controlled observation intervention only; no invented coordinates, altered stocks or new actions.
export function restrictObservation(observation,mode){
 if(mode==='transparent')return observation;
 if(mode!=='withhold-A-neighbor')throw Error('P07_MASK_MODE');
 if(!observation||!Array.isArray(observation.people))throw Error('P07_MASK_INPUT');
 return {...observation,people:observation.people.map(p=>p.cellId==='A'?{...p,neighbor:null}:p)};
}
