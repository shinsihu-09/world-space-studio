// Isolated F09 compound disturbance research, derived from pinned spatial-fire candidate.
// Landlab FlowAccumulator concept: donor-to-receiver routing; no external package code copied.
// Synthetic daily storage model, not a hydraulic flood or real fire forecast.
// Reference: Landlab CA disturbance/vegetation framework, doi:10.1029/2021WR031179.
// Coefficients below are synthetic daily-scale assumptions, not fire behavior calibration.
export const CONTRACT=Object.freeze({schema:'e-f09-compound-v1',areaM2:100,organicCNP:{C:1,N:.05,P:.005},chemicalMJPerKgC:40,capacityMm:80,days:365,scope:'synthetic compound drought, flood, fire and vegetation-water feedback; no native coupling'});
export const CLIMATES=Object.freeze({dry:{rainMm:1.2,seasonality:.78,heat:1.25},temperate:{rainMm:3,seasonality:.42,heat:1},wet:{rainMm:6,seasonality:.25,heat:.8}});
const check=(x,m)=>{if(!x)throw Error('E_F09_SPATIAL_'+m)};
const nn=x=>Number.isFinite(x)&&x>=0;
const near=(a,b,s)=>Math.abs(a-b)<=1e-8+1e-10*Math.max(1,s);
function kadd(l,k,x){const y=x-(l.comp[k]??0),t=l[k]+y;l.comp[k]=(t-l[k])-y;l[k]=t;}
function random(seed,day,i){let x=(seed^Math.imul(day+1,0x9e3779b1)^Math.imul(i+1,0x85ebca6b))>>>0;x=Math.imul(x^(x>>>16),0x7feb352d);x=Math.imul(x^(x>>>15),0x846ca68b);return ((x^(x>>>16))>>>0)/4294967296;}
export function neighbors(i,w,h){const x=i%w,y=Math.floor(i/w);return [x>0?i-1:-1,x<w-1?i+1:-1,y>0?i-w:-1,y<h-1?i+w:-1].filter(j=>j>=0);}
export function totals(s){let living=0,litter=0,water=0,inorganic=0,n=0,p=0;for(const c of s.cells){living+=c.living;litter+=c.litter;water+=c.soil+c.pond;inorganic+=c.inorganic;n+=c.inorganicN;p+=c.inorganicP;}const organic=living+litter;return {living,litter,water,C:organic+inorganic,N:organic*.05+n,P:organic*.005+p,energyMJ:organic*40};}
export function createWorld({width=20,height=20,climate='dry',seed=1,ignition=true,barrier=false,drought=false,flood=false,feedback=true,route=true}={}){
 check(Number.isInteger(width)&&Number.isInteger(height)&&width>=3&&height>=3&&width*height<=10000,'GRID');check(Object.hasOwn(CLIMATES,climate)&&Number.isInteger(seed)&&seed>=0&&seed<=0xffffffff&&typeof ignition==='boolean'&&[barrier,drought,flood,feedback,route].every(x=>typeof x==='boolean'),'CONFIG');
 const cells=Array.from({length:width*height},(_,i)=>{const blocked=barrier&&i%width===Math.floor(width/2);return {blocked,pond:0,floodedC:0,soil:45+15*random(seed,0,i),living:blocked?0:18+12*random(seed,1,i),litter:5,inorganic:80,inorganicN:4,inorganicP:.4,active:false,everBurned:false,burnedC:0};});
 const s={schema:CONTRACT.schema,width,height,climate,seed,ignition,barrier,drought,flood,feedback,route,day:0,humanCount:0,cells,ledger:{comp:{rain:0,evap:0,drainage:0,routed:0},rain:0,evap:0,drainage:0,routed:0,floodedC:0,floodCellDays:0,droughtCellDays:0,production:0,decomposition:0,combustion:0,lightMJ:0,heatMJ:0,ignitions:0}};s.initial=totals(s);return s;
}
export function stepWorld(prev,override=null){
 check(prev&&prev.schema===CONTRACT.schema&&prev.humanCount===0&&Number.isInteger(prev.day)&&prev.day>=0&&prev.day<365&&prev.cells.length===prev.width*prev.height,'STATE');
 const s=structuredClone(prev),d=s.day+1,c=CLIMATES[s.climate],l=s.ledger,season=Math.sin(2*Math.PI*(d-90)/365),light=21+7*season;
 if(override!==null)check(override&&nn(override.rain)&&nn(override.evap)&&typeof override.ignite==='boolean','OVERRIDE');
 const rain=override?override.rain:c.rainMm*(1-c.seasonality*season)*(s.drought&&d>=80&&d<120?.25:1)+(s.flood&&d===170?95:0),demand=override?override.evap:light*.13*c.heat;
 const incoming=new Float64Array(s.cells.length);
 for(const [i,cell] of s.cells.entries()){
  for(const key of ['soil','pond','living','litter','inorganic','inorganicN','inorganicP','burnedC','floodedC'])check(nn(cell[key]),'STOCK');
  const prior=cell.soil+cell.pond,available=prior+rain,drain=Math.max(0,available-80),potential=demand*(s.feedback?(.65+.35*Math.min(1,cell.living/40)):1),evap=Math.min(available-drain,potential);
  cell.soil=available-drain-evap;const mobile=s.route?drain*.5:drain;cell.pond=drain-mobile;
  const receiver=s.route&&i+s.width<s.cells.length?i+s.width:-1;
  if(receiver<0)kadd(l,"drainage",mobile);else{incoming[receiver]+=mobile;kadd(l,"routed",mobile);}
  kadd(l,"rain",rain);kadd(l,"evap",evap);
  check(Math.abs(cell.soil+cell.pond-prior-rain+evap+mobile)<=1e-10,"LOCAL_WATER");
 }
 // Routing uses a single donor snapshot; received water cannot move twice in one day.
 for(const [i,cell] of s.cells.entries()){
  cell.pond+=incoming[i];
  if(cell.soil<15)l.droughtCellDays++;
  if(cell.pond>20){l.floodCellDays++;const damage=cell.living*Math.min(.35,(cell.pond-20)/200);cell.living-=damage;cell.litter+=damage;cell.floodedC+=damage;l.floodedC+=damage;}
 }
 // Synchronous snapshot: newly ignited cells cannot propagate in the same step.
 const active=prev.cells.map((x,i)=>x.active&&!s.cells[i].blocked&&s.cells[i].soil<15&&s.cells[i].pond===0),eligible=x=>!x.blocked&&x.soil<15&&x.pond===0&&x.living+x.litter>=1;
 const initialIdx=Math.floor(s.height/2)*s.width+Math.floor(s.width/4);
 const ignite=override?override.ignite:s.ignition&&d===150;
 for(let i=0;i<s.cells.length;i++){
  const cell=s.cells[i];const count=neighbors(i,s.width,s.height).filter(j=>active[j]).length;
  const exposure=1-(1-.55)**count;
  const starts=eligible(cell)&&!cell.everBurned&&!prev.cells[i].active&&((ignite&&i===initialIdx)||(count>0&&random(s.seed,d,i)<exposure));
  cell.active=starts;if(starts)l.ignitions++;
  if(active[i]&&!cell.blocked){
   const liveLoss=cell.living*.45,litterLoss=cell.litter*.6,burn=liveLoss+litterLoss;cell.living-=liveLoss;cell.litter-=litterLoss;cell.inorganic+=burn;cell.inorganicN+=burn*.05;cell.inorganicP+=burn*.005;cell.burnedC+=burn;cell.everBurned=cell.everBurned||burn>0;l.combustion+=burn;l.heatMJ+=burn*40;
  }
  // A nonburning patch can recover only from existing inorganic stock and supplied light.
  const growth=cell.blocked||active[i]||starts||cell.pond>20?0:Math.min(cell.inorganic,cell.inorganicN/.05,cell.inorganicP/.005,light/40,Math.max(0,40-cell.living)*.02*Math.min(1,cell.soil/25));
  const senescence=cell.living*.005;cell.living+=growth-senescence;cell.litter+=senescence;cell.inorganic-=growth;cell.inorganicN-=growth*.05;cell.inorganicP-=growth*.005;l.production+=growth;l.lightMJ+=growth*40;
  const decay=cell.litter*.01*Math.min(1,cell.soil/25);cell.litter-=decay;cell.inorganic+=decay;cell.inorganicN+=decay*.05;cell.inorganicP+=decay*.005;l.decomposition+=decay;l.heatMJ+=decay*40;
  check(['soil','pond','living','litter','inorganic','inorganicN','inorganicP'].every(k=>nn(cell[k])),'NONNEGATIVE');
 }
 s.day=d;const t=totals(s),a=s.initial;const residual={water:t.water-a.water-l.rain+l.evap+l.drainage,C:t.C-a.C,N:t.N-a.N,P:t.P-a.P,energyMJ:t.energyMJ-a.energyMJ-l.lightMJ+l.heatMJ};
 for(const k of Object.keys(residual)){const scale=k==='water'?a.water+l.rain:k==='energyMJ'?a.energyMJ+l.lightMJ+l.heatMJ:a[k];check(k==='water'?Math.abs(residual[k])<=1e-8:near(residual[k],0,scale),'BALANCE_'+k)}
 return {state:s,residual};
}
