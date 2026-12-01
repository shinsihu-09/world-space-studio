// Geometry adapter: all native stocks m3, retention kernel stocks mm.
// Illustrative coefficients, not a global SSURGO/Enon map assignment.
import {retentionStep} from './e-f05-retention.js';
export const RETENTION_GEOMETRY_CONTRACT=Object.freeze({id:'e-f05-native-retention-assumed-v1',fractions:Object.freeze([.3,.3,.4]),roots:Object.freeze([.6,.3,.1]),fcOverSat:.65,wpOverSat:.30,ksatMmH:Object.freeze([4,2,.4]),source:'native geometry and illustrative hydraulic coefficients; Enon station reference not assigned to cells'});
const sum=a=>a.reduce((s,v)=>s+v,0),finite=x=>Number.isFinite(x)&&x>=0;
const close=(a,b)=>Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b));
export function geometryProfile(c){
 if(![c.area,c.soil,c.density,c.porosity].every(finite)||!(c.area>0&&c.soil>0&&c.density>0&&c.porosity>0&&c.porosity<1))throw Error('E_RETENTION_GEOMETRY');
 const g=RETENTION_GEOMETRY_CONTRACT,depth=c.soil/c.density/(1-c.porosity)/c.area*1000;
 if(!Number.isFinite(depth)||depth<=0)throw Error('E_RETENTION_DEPTH');
 return g.fractions.map((f,i)=>({thicknessMm:depth*f,wp:c.porosity*g.wpOverSat,fc:c.porosity*g.fcOverSat,sat:c.porosity,ksatMmH:g.ksatMmH[i],root:g.roots[i]}));
}
export function nativeRetention(c,rainMm,demandMm,dtHours){
 const profile=geometryProfile(c),scale=c.area/1000;
 if(![c.surface,c.ground,...c.layers,rainMm,demandMm].every(finite)||c.layers.length!==3)throw Error('E_RETENTION_STOCK');
 let surface=c.surface/scale,ground=c.ground/scale;
 const layers=c.layers.map((x,i)=>{
  const w=x/scale,cap=profile[i].sat*profile[i].thicknessMm;
  if(w>cap){if(!close(x,cap*scale))throw Error('E_RETENTION_CAPACITY_MAPPING');surface+=w-cap;return cap;}
  return w;
 });
 const a=retentionStep({surface,ground,layers},profile,{rainMm,demandMm,cover:c.cover,dtHours});
 const result={surface:a.surface*scale,ground:a.ground*scale,layers:a.layers.map(x=>x*scale),infiltrationM3:a.inf*scale,percolationM3:a.vertical[2]*scale,verticalM3:a.vertical.map(x=>x*scale),evapM3:a.evap*scale,transpirationM3:a.transp*scale,runoffM3:a.runoff*scale,baseflowM3:a.baseflow*scale,unmetM3:a.unmet*scale};
 const before=c.surface+c.ground+sum(c.layers)+rainMm*scale,after=result.surface+result.ground+sum(result.layers)+result.evapM3+result.transpirationM3+result.runoffM3+result.baseflowM3;
 if(!close(before,after)||!close(demandMm*scale,result.evapM3+result.transpirationM3+result.unmetM3))throw Error('E_RETENTION_NATIVE_BALANCE');
 return {...result,residualM3:after-before};
}
