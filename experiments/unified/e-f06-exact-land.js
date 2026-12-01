// Exact dyadic stock accounting: every finite IEEE754 amount is an integer multiple
// of 2^-1074. Number rate laws retain F05 coefficients. No balancing adjustments.
import {createChain} from './e-f05-catchment.js';
import {evolveVegetationCover,stripVegetationCover} from './vegetation.js';
import {DEFAULT_VEGETATION_CONFIG} from './vegetation-contract.js';
const FR=[.3,.3,.4], ROOT=[.6,.3,.1], DT=60, DAY=86400;
const check=(v,c)=>{if(!v)throw Error('E_EXACT_LAND_'+c)};
const buf=new DataView(new ArrayBuffer(8));
export function exact(x){check(Number.isFinite(x)&&x>=0,'AMOUNT');buf.setFloat64(0,x);const u=buf.getBigUint64(0)&((1n<<63n)-1n),e=Number(u>>52n),f=u&((1n<<52n)-1n);return e?((1n<<52n)|f)<<BigInt(e-1):f;}
export function number(x){if(x<0n)return -number(-x);if(x===0n)return 0;let shift=Math.max(0,x.toString(2).length-53),q=x>>BigInt(shift);if(shift){const r=x-(q<<BigInt(shift)),half=1n<<BigInt(shift-1);if(r>half||(r===half&&(q&1n)))q++;}return Number(q)*2**(shift-1074);}
const min=(...v)=>v.reduce((a,b)=>a<b?a:b),max0=x=>x>0n?x:0n,sum=a=>a.reduce((n,x)=>n+x,0n);
const stocks=['surface','ground','channel','rock','soil','mobile'];
const W=c=>sum([c.surface,c.ground,c.channel,...c.layers]),M=c=>sum([c.rock,c.soil,c.mobile]);
const total=s=>({water:sum(s.cells.map(W)),mineral:sum(s.cells.map(M))});
const caps=c=>FR.map(f=>exact(f*number(c.soil)/c.density*c.porosity/(1-c.porosity)));
const mm=(c,v)=>exact(v*c.area/1000);
const take=(o,k,q)=>{q=min(o[k],q);check(q>=0n,'NEGATIVE');o[k]-=q;return q;};
const keys=['rainM3','evapM3','transpirationM3','outletM3','outletKg','routedM3','routedKg','infiltrationM3','percolationM3','baseflowM3','weatheredKg','erodedKg','depositedKg'];
export function createExactLand(base){const s=createChain(base,'NZ/7/51/111','historical');for(const c of s.cells){for(const k of stocks)c[k]=exact(c[k]);c.layers=c.layers.map(exact);}s.ledger=Object.fromEntries(keys.map(k=>[k,0n]));s.initial=total(s);return s;}
export function exactInterval(s,forcing){
 const prev=total(s),f=Object.fromEntries(keys.map(k=>[k,0n])),out=[];
 for(let i=0;i<s.cells.length;i++){
  const c=s.cells[i],v=forcing[i],w0=W(c),m0=M(c),rain=mm(c,v.rain),demand=mm(c,v.demand);c.surface+=rain;f.rainM3+=rain;
  let cap=caps(c),e=0n,tr=0n;
  if(cap[0]>0n){
   const inf=take(c,'surface',min(max0(cap[0]-c.layers[0]),mm(c,4*(1+.8*c.cover)*(1-.8*number(c.layers[0])/number(cap[0]))*DT/3600)));c.layers[0]+=inf;f.infiltrationM3+=inf;
   for(let k=0;k<2;k++){const q=take(c.layers,k,min(max0(cap[k+1]-c.layers[k+1]),mm(c,[2,1][k]*number(c.layers[k])/number(cap[k])*DT/3600)));c.layers[k+1]+=q;}
   const q=take(c.layers,2,mm(c,.4*number(c.layers[2])/number(cap[2])*DT/3600));c.ground+=q;f.percolationM3+=q;
   const target=min(demand,exact(number(demand)*(1-c.cover)));e=take(c,'surface',target);e+=take(c.layers,0,target-e);
   for(let k=0;k<3;k++){const q=take(c.layers,k,min(max0(demand-e-tr),exact(number(demand)*c.cover*ROOT[k])));tr+=q;}
   c.cover=evolveVegetationCover(c.cover,number(c.soil)/c.density/(1-c.porosity)/c.area,c.layers.reduce((n,w,k)=>n+ROOT[k]*number(w)/number(cap[k]),0),DT,DEFAULT_VEGETATION_CONFIG);
  }else{e=take(c,'surface',demand);}
  f.evapM3+=e;f.transpirationM3+=tr;check(e+tr<=demand,'EVAP_LIMIT');
  const runoff=take(c,'surface',max0(c.surface-mm(c,1)));c.channel+=runoff;
  const base=take(c,'ground',exact(number(c.ground)*(-Math.expm1(-.05*DT/3600))));c.channel+=base;f.baseflowM3+=base;
  const weather=take(c,'rock',exact(c.area*1e-6*DT/DAY));c.soil+=weather;f.weatheredKg+=weather;
  const erode=min(c.soil,exact(number(runoff)*.02*(1-c.cover)));if(erode>0n){c.cover=stripVegetationCover(c.cover,number(erode),number(c.soil));c.soil-=erode;c.mobile+=erode;f.erodedKg+=erode;}
  const deposit=take(c,'mobile',exact(number(c.mobile)*(-Math.expm1(-.05*DT/3600))));c.soil+=deposit;f.depositedKg+=deposit;
  cap=caps(c);for(let k=0;k<3;k++){const extra=take(c.layers,k,max0(c.layers[k]-cap[k]));c.surface+=extra;}
  const fraction=(i<s.cells.length-1||s.terminal!==null)?-Math.expm1(-DT/3600):0;
  const q=take(c,'channel',exact(number(c.channel)*fraction)),p=take(c,'mobile',exact(number(c.mobile)*fraction));out.push({q,p});
  check(W(c)===w0+rain-e-tr-q&&M(c)===m0-p,'CELL_BALANCE');check([...stocks.map(k=>c[k]),...c.layers].every(x=>x>=0n)&&c.cover>=0&&c.cover<=1&&c.layers.every((w,k)=>w<=cap[k]),'STATE');
 }
 for(let i=0;i<out.length;i++){const {q,p}=out[i];if(i+1<s.cells.length){s.cells[i+1].channel+=q;s.cells[i+1].mobile+=p;f.routedM3+=q;f.routedKg+=p;}else{f.outletM3+=q;f.outletKg+=p;}}
 const n=total(s);check(n.water===prev.water+f.rainM3-f.evapM3-f.transpirationM3-f.outletM3&&n.mineral===prev.mineral-f.outletKg,'INTERVAL');
 for(const k of keys)s.ledger[k]+=f[k];s.seconds+=DT;
 const l=s.ledger;check(n.water===s.initial.water+l.rainM3-l.evapM3-l.transpirationM3-l.outletM3&&n.mineral===s.initial.mineral-l.outletKg,'CUMULATIVE');
 // Compare rounded exact totals at the original numerical tolerance; no change in threshold.
 const a=number(n.water),b=number(s.initial.water+l.rainM3-l.evapM3-l.transpirationM3-l.outletM3);check(Math.abs(a-b)<=1e-8+1e-12*Math.max(1,Math.abs(a),Math.abs(b)),'ORIGINAL_GATE');
 return {waterM3:number(f.outletM3),sedimentKg:number(f.outletKg)};
}
export function exactView(s){const t=total(s);const l=s.ledger,w=t.water-(s.initial.water+l.rainM3-l.evapM3-l.transpirationM3-l.outletM3),m=t.mineral-(s.initial.mineral-l.outletKg);return {totals:{waterM3:number(t.water),mineralKg:number(t.mineral)},ledger:Object.fromEntries(keys.map(k=>[k,number(l[k])])),seconds:s.seconds,waterResidualM3:number(w),mineralResidualKg:number(m),exactWaterResidual:w.toString(),exactMineralResidual:m.toString()};}
