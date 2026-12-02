// Experimental signed interlayer Darcy-inspired flux, not full Richards solution.
// Fixed assumptions: FC=33 kPa, WP=1500 kPa, rho*g=9806.65 N/m3,
// piecewise retention, conductivity Ksat*(theta/sat)^5 (not measured).
// Source: FAO https://www.fao.org/4/y4263e/y4263e0i.htm ; SWAP https://tmp.swap.alterra.nl/manual/02_soil_water_flow.html
export const CAPILLARY_CONTRACT={id:'e-f05-capillary-v1',fcKPa:33,wpKPa:1500,headCapMm:1e7,conductivityExponent:5,positive:'downward',scope:'illustrative total-head pair flux; bottom drainage unchanged; no groundwater capillary return'};
const FC_HEAD=33000/9.80665,WP_HEAD=1500000/9.80665;
export function pressureHead(w,p){
 const t=w/p.thicknessMm;
 if(t>=p.fc)return -FC_HEAD*Math.max(0,(p.sat-t)/(p.sat-p.fc));
 const log=Math.log(FC_HEAD)+(p.fc-t)/(p.fc-p.wp)*Math.log(WP_HEAD/FC_HEAD);
 return -Math.exp(Math.min(Math.log(CAPILLARY_CONTRACT.headCapMm),log));
}
export function pairFlux(upper,lower,a,b,dt){
 if(![upper,lower,dt].every(Number.isFinite)||dt<=0||dt>1||upper<0||lower<0||upper>a.sat*a.thicknessMm||lower>b.sat*b.thicknessMm)throw Error('CAPILLARY_PAIR_INPUT');
 const distance=(a.thicknessMm+b.thicknessMm)/2;
 const gradient=q=>(pressureHead(upper-q,a)-pressureHead(lower+q,b))/distance+1;
 const g=gradient(0);
 if(Math.abs(g)<1e-12)return 0;
 const ka=a.ksatMmH*(upper/(a.sat*a.thicknessMm))**5,kb=b.ksatMmH*(lower/(b.sat*b.thicknessMm))**5;
 const k=ka>0&&kb>0?2/(1/ka+1/kb):0;
 const sign=Math.sign(g);
 const limit=sign>0?Math.min(upper,b.sat*b.thicknessMm-lower):Math.min(lower,a.sat*a.thicknessMm-upper);
 let hi=Math.min(limit,k*Math.abs(g)*dt),lo=0;
 if(!(hi>0))return 0;
 if(sign*gradient(sign*hi)<0){for(let j=0;j<48;j++){const mid=(lo+hi)/2;if(sign*gradient(sign*mid)>0)lo=mid;else hi=mid;}return sign*lo;}
 return sign*hi;
}
// All stocks and flows in mm water per unit land area, rates in mm/hour.
const sum=a=>a.reduce((s,x)=>s+x,0);
const finite=x=>Number.isFinite(x)&&x>=0;
// Prescribed head finite reservoir, no observed water table and no external recharge.
export function boundaryFlux(w,ground,p,depthMm,dt,allowReturn){
 if(![w,ground,depthMm,dt].every(Number.isFinite)||w<0||w>p.sat*p.thicknessMm||ground<0||depthMm<0||dt<=0||dt>1||typeof allowReturn!=='boolean')throw Error('GROUND_BOUNDARY_INPUT');
 const cap=p.sat*p.thicknessMm,dist=p.thicknessMm/2+depthMm;
 const gradient=q=>1+pressureHead(w-q,p)/dist;
 const g=gradient(0),sign=Math.sign(g);
 if(!sign||(!allowReturn&&sign<0))return 0;
 const a=p.ksatMmH*(w/cap)**5,b=p.ksatMmH,conductivity=a>0&&b>0?2/(1/a+1/b):0;
 let lo=0,hi=Math.min(sign>0?w:Math.min(ground,cap-w),conductivity*Math.abs(g)*dt);
 if(!(hi>0))return 0;
 if(sign*gradient(sign*hi)<0){for(let j=0;j<48;j++){const m=(lo+hi)/2;if(sign*gradient(sign*m)>0)lo=m;else hi=m;}return sign*lo;}
 return sign*hi;
}
export function groundStep(old,profile,{rainMm,demandMm,cover,dtHours},boundary=null){
 if(boundary!==null&&(!Number.isFinite(boundary.depthMm)||boundary.depthMm<0||typeof boundary.allowReturn!=='boolean'))throw Error('GROUND_BOUNDARY_INPUT');
 const n=profile.length;
 if(n<1||old.layers.length!==n||![old.surface,old.ground,...old.layers,rainMm,demandMm,cover,dtHours].every(finite)||cover>1||dtHours<=0||dtHours>1)throw Error('RETENTION_INPUT');
 const p=profile.map(({thicknessMm,wp,fc,sat,ksatMmH,root})=>{
  if(![thicknessMm,wp,fc,sat,ksatMmH,root].every(finite)||thicknessMm<=0||!(wp<fc&&fc<sat&&sat<=1))throw Error('RETENTION_PROFILE');
  return {cap:sat*thicknessMm,fc:fc*thicknessMm,wp:wp*thicknessMm,k:ksatMmH,root};
 });
 if(Math.abs(sum(p.map(x=>x.root))-1)>1e-12||old.layers.some((x,i)=>x>p[i].cap))throw Error('RETENTION_CAPACITY');
 let surface=old.surface+rainMm,ground=old.ground,w=old.layers.slice(),transp=0,evap=0,vertical=[];
 const initial=old.surface+old.ground+sum(w);
 const inf=Math.min(surface,p[0].cap-w[0],p[0].k*dtHours);surface-=inf;w[0]+=inf;
 for(let i=0;i<n;i++){
  const a=p[i],excess=Math.max(0,w[i]-a.fc),relative=excess/(a.cap-a.fc);
  const q=i+1<n?pairFlux(w[i],w[i+1],profile[i],profile[i+1],dtHours):(boundary===null?Math.min(excess,a.k*relative**2*dtHours):boundaryFlux(w[i],ground,profile[i],boundary.depthMm,dtHours,boundary.allowReturn));
  w[i]-=q;if(i+1<n)w[i+1]+=q;else ground+=q;vertical.push(q);
 }
 const target=demandMm*(1-cover),se=Math.min(surface,target);surface-=se;
 // WP is a plant-uptake threshold, not a universal evaporation floor.
 const a=p[0],soilStress=Math.min(1,w[0]/a.fc),soilEvap=Math.min(w[0],(target-se)*soilStress);
 w[0]-=soilEvap;evap=se+soilEvap;
 for(let i=0;i<n;i++){
  const a=p[i],avail=Math.max(0,w[i]-a.wp),stress=Math.min(1,avail/(a.fc-a.wp));
  const q=Math.min(avail,demandMm*cover*a.root*stress);w[i]-=q;transp+=q;
 }
 const runoff=Math.max(0,surface-1);surface-=runoff;
 const baseflow=ground*(-Math.expm1(-.05*dtHours));ground-=baseflow;
 const unmet=Math.max(0,demandMm-evap-transp),final=surface+ground+sum(w);
 const residual=final-(initial+rainMm-evap-transp-runoff-baseflow);
 if(![surface,ground,...w,evap,transp,unmet,runoff,baseflow].every(finite)||!vertical.every(Number.isFinite)||w.some((x,i)=>x>p[i].cap+1e-10)||Math.abs(residual)>1e-8+1e-12*Math.max(initial+rainMm,final,1)||evap+transp>demandMm+1e-10)throw Error('RETENTION_BALANCE');
 return {surface,ground,layers:w,inf,vertical,evap,transp,unmet,runoff,baseflow,residual};
}
