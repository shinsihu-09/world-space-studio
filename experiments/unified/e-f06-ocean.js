// E-F06 independent two-cell mixed layer, snow and sea ice experiment.
// Water excludes salt. H is enthalpy relative to liquid water at 0 C.
// Pure ice, no brine entrapment, fixed geometry/depth at initialization.
import {getCellState,compensatedSum as sum} from './simulation-state.js';
import {directionToLatLon} from './world-core.js';
import {solar} from './f04-column.js';
const DT=60,DAY=86400,L=334000,CP=3990,CI=2100;
const check=(v,c)=>{if(!v)throw Error('E_F06_'+c);};
const tf=(w,s)=>-.054*1000*s/(w+s);
const hAt=(w,s,i)=>{const t=tf(w-i,s);return CP*(w-i+s)*t+i*(CI*t-L);};
export function phase(w,s,H){
 check([w,s,H].every(Number.isFinite)&&w>0&&s>=0&&s/(w+s)<.075,'STOCK');
 if(H>=hAt(w,s,0)){const T=H/(CP*(w+s));check(T<=45,'WARM_LIMIT');return {ice:0,T,salinityGKg:1000*s/(w+s)};}
 let lo=0,hi=Math.min(w*.8,w-s*(1/.075-1));
 check(hi>0&&H>=hAt(w,s,hi),'COLD_LIMIT');
 for(let k=0;k<48;k++){const m=(lo+hi)/2;if(hAt(w,s,m)>H)lo=m;else hi=m;}
 const ice=(lo+hi)/2,T=tf(w-ice,s);
 return {ice,T,salinityGKg:1000*s/(w-ice+s)};
}
function view(c){const p=phase(c.water,c.salt,c.H);return {id:c.id,areaM2:c.area,latitudeDeg:c.lat,longitudeDeg:c.lon,waterKg:c.water,saltKg:c.salt,enthalpyJ:c.H,iceKg:p.ice,temperatureC:p.T,salinityGKg:p.salinityGKg,iceEquivalentM:p.ice/(917*c.area)};}
function total(s){return {water:sum([s.snow,...s.cells.map(c=>c.water)]),salt:sum(s.cells.map(c=>c.salt)),H:sum([-L*s.snow,...s.cells.map(c=>c.H)])};}
const near=(a,b,scale)=>Math.abs(a-b)<=1e-8+1e-9*Math.max(1,scale,Math.abs(a),Math.abs(b));
function initialize(base,season){
 const g=base.grid,i=g.cellIndex.get('NZ/6/23/55'),land=g.cellIndex.get('NZ/7/48/111');
 check(g.cellCount===49152&&Number.isInteger(i)&&Number.isInteger(land)&&['winter','summer'].includes(season),'PROFILE');
 let j=-1;for(let e=0;e<g.edgeCount;e++){const a=g.edgeCells[2*e],b=g.edgeCells[2*e+1],k=a===i?b:b===i?a:-1;if(k>=0&&getCellState(base,k).elevation<0){j=k;break;}}
 check(j>=0&&getCellState(base,i).elevation<0&&getCellState(base,land).elevation>0,'COAST');
 const cells=[i,j].map(k=>{const a=g.areas[k],{lat,lon}=directionToLatLon(Array.from(g.centers.subarray(k*3,k*3+3))),mass=a*20*1025,salt=mass*.035,water=mass-salt,ice=a*200;return {id:g.cellIds[k],area:a,lat,lon,water,salt,H:hAt(water,salt,ice)};});
 const {lat,lon}=directionToLatLon(Array.from(g.centers.subarray(3*land,3*land+3))),landArea=g.areas[land];
 const s={season,landId:g.cellIds[land],landArea,landLat:lat,landLon:lon,snow:landArea*50,cells,seconds:0,ledger:{riverKg:0,riverHeatJ:0,snowfallKg:0,snowfallHeatJ:0,snowMeltKg:0,landHeatJ:0,oceanHeatJ:0,exchangeWaterKg:0,exchangeSaltKg:0,maxWaterResidualKg:0,maxSaltResidualKg:0,maxHeatResidualJ:0}};
 s.initial=total(s);return s;
}
function step(s){
 const prev=total(s),l=s.ledger,day=(s.season==='winter'?355:172)+Math.floor(s.seconds/DAY),sec=s.seconds%DAY+DT/2;
 const river=s.landArea*.25*DT/DAY,riverH=river*CP*2;
 const snowfall=s.season==='winter'?s.landArea*DT/DAY:0;
 s.snow+=snowfall;
 const landQ=Math.min(L*s.snow,Math.max(0,.5*1361*solar(sec,s.landLat,s.landLon,day)-180)*s.landArea*DT);
 const melt=landQ/L;s.snow-=melt;s.cells[0].water+=river+melt;s.cells[0].H+=riverH;
 l.riverKg+=river;l.riverHeatJ+=riverH;l.snowfallKg+=snowfall;l.snowfallHeatJ-=L*snowfall;l.snowMeltKg+=melt;l.landHeatJ+=landQ;
 let qheat=0;
 for(const c of s.cells){const p=phase(c.water,c.salt,c.H),albedo=.07+.45*Math.min(1,p.ice/(c.area*200));const q=(.5*(1-albedo)*1361*solar(sec,c.lat,c.lon,day)-180)*c.area*DT;c.H+=q;qheat+=q;}
 l.oceanHeatJ+=qheat;
 const [a,b]=s.cells,p=phase(a.water,a.salt,a.H),q=phase(b.water,b.salt,b.H);
 const liquidA=a.water-p.ice,liquidB=b.water-q.ice,m=Math.min(liquidA,liquidB)*(-Math.expm1(-DT/(10*DAY)));
 // Equal counterflows of liquid-water mass, salt and sensible enthalpy travel together.
 const saltA=m*a.salt/liquidA,saltB=m*b.salt/liquidB,heatA=CP*(m+saltA)*p.T,heatB=CP*(m+saltB)*q.T;
 a.salt+=saltB-saltA;b.salt+=saltA-saltB;a.H+=heatB-heatA;b.H+=heatA-heatB;
 l.exchangeWaterKg+=2*m;l.exchangeSaltKg+=saltA+saltB;s.seconds+=DT;
 for(const c of s.cells)phase(c.water,c.salt,c.H);
 const now=total(s),ew=sum([prev.water,river,snowfall]),eh=sum([prev.H,riverH,-L*snowfall,landQ,qheat]),escale=sum([Math.abs(prev.H),Math.abs(riverH),L*snowfall,landQ,Math.abs(qheat),...s.cells.map(c=>Math.abs(c.H))]);
 check(near(now.water,ew,prev.water)&&near(now.salt,prev.salt,prev.salt)&&near(now.H,eh,escale)&&s.snow>=0,'INTERVAL_BALANCE');
 l.maxWaterResidualKg=Math.max(l.maxWaterResidualKg,Math.abs(now.water-ew));l.maxSaltResidualKg=Math.max(l.maxSaltResidualKg,Math.abs(now.salt-prev.salt));l.maxHeatResidualJ=Math.max(l.maxHeatResidualJ,Math.abs(now.H-eh));
}
export function runOceanExperiment(base,season='winter',days=30){
 check(Number.isInteger(days)&&days>=1&&days<=30,'DURATION');
 const s=initialize(base,season),series=[],sample=()=>({seconds:s.seconds,snowKg:s.snow,cells:s.cells.map(view)});
 series.push(sample());
 for(let i=1;i<=days*1440;i++){step(s);if(i%1440===0)series.push(sample());}
 const now=total(s),l=s.ledger,w=now.water-sum([s.initial.water,l.riverKg,l.snowfallKg]),salt=now.salt-s.initial.salt,H=now.H-sum([s.initial.H,l.riverHeatJ,l.snowfallHeatJ,l.landHeatJ,l.oceanHeatJ]);
 check(near(w,0,s.initial.water)&&near(salt,0,s.initial.salt)&&near(H,0,sum([Math.abs(s.initial.H),Math.abs(l.riverHeatJ),Math.abs(l.snowfallHeatJ),l.landHeatJ,Math.abs(l.oceanHeatJ)])),'TOTAL_BALANCE');
 return {schema:'e-f06-ocean-ice-v1',season,days,steps:days*1440,seconds:s.seconds,landId:s.landId,initial:s.initial,final:now,series,ledger:l,residuals:{waterKg:w,saltKg:salt,heatJ:H},humanCount:0,activeWorldChanged:false,scope:'synthetic seasonal forcing on actual coastal cell geometry; 20m initial mixed layer, pure ice linear freezing point, assumed snow and runoff at 0/2C, no observed SST/salinity initialization, no atmosphere energy feedback or momentum/real currents; explicit open water and heat boundary; no extension of NOAA historical period'};
}
