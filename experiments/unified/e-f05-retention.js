// Conceptual FC-limited gravity drainage, not Richards equation.
// All stocks and flows in mm water per unit land area, rates in mm/hour.
const sum=a=>a.reduce((s,x)=>s+x,0);
const finite=x=>Number.isFinite(x)&&x>=0;
export function retentionStep(old,profile,{rainMm,demandMm,cover,dtHours}){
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
  const q=Math.min(excess,a.k*relative**2*dtHours,i+1<n?Math.min(p[i+1].k*dtHours,p[i+1].cap-w[i+1]):Infinity);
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
 if(![surface,ground,...w,evap,transp,unmet,runoff,baseflow,...vertical].every(finite)||w.some((x,i)=>x>p[i].cap+1e-10)||Math.abs(residual)>1e-8+1e-12*Math.max(initial+rainMm,final,1)||evap+transp>demandMm+1e-10)throw Error('RETENTION_BALANCE');
 return {surface,ground,layers:w,inf,vertical,evap,transp,unmet,runoff,baseflow,residual};
}
