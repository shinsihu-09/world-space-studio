// E-owned conservative ET allocator. m3 per interval; illustrative stress, not a native calibration.
const finite=x=>Number.isFinite(x)&&x>=0;
export function allocateStressET({surface,layers,caps,demand,cover,threshold=.35,roots=[.6,.3,.1]}){
 if(![surface,demand,cover,threshold,...layers,...caps,...roots].every(finite)||cover>1||threshold<=0||threshold>1||layers.length!==3||caps.length!==3||roots.length!==3||Math.abs(roots.reduce((a,b)=>a+b,0)-1)>1e-12||layers.some((x,i)=>x>caps[i]+1e-8+1e-12*caps[i]))throw Error('E_ET_INPUT');
 const next=layers.slice(),stress=i=>caps[i]>0?Math.min(1,next[i]/(caps[i]*threshold)):0;
 const target=demand*(1-cover),surfaceEvap=Math.min(surface,target);surface-=surfaceEvap;
 const soilEvap=Math.min(next[0],(target-surfaceEvap)*stress(0));next[0]-=soilEvap;
 const transpirationByLayer=next.map((x,i)=>Math.min(x,demand*cover*roots[i]*stress(i)));
 for(let i=0;i<3;i++)next[i]-=transpirationByLayer[i];
 const evap=surfaceEvap+soilEvap,tr=transpirationByLayer.reduce((a,b)=>a+b,0),unmet=Math.max(0,demand-evap-tr);
 if(![surface,...next,evap,tr,unmet].every(finite)||Math.abs(demand-evap-tr-unmet)>1e-8+1e-12*demand)throw Error('E_ET_BALANCE');
 return {surface,layers:next,evap,tr,unmet,surfaceEvap,soilEvap,transpirationByLayer};
}
