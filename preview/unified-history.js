// Accepted physical intervals only; no UI-side grid scans or synthetic zeros.
// Time unit seconds. Hourly aggregates summarize evicted samples, not sums of stocks.
export const RAW_LIMIT=1440,ARCHIVE_LIMIT=720;
const spec=(id,label,unit,kind,scope,source)=>Object.freeze({id,label,unit,kind,scope,source});
export const METRICS=Object.freeze([
 spec('water','통합 물 저장량','m³','stock','world','native + regional ownership'),
 spec('surface','지표수','m³','stock','world','native stock / modeled density'),
 spec('soil','토양수','m³','stock','world','native stock / modeled density'),
 spec('rain','구간 강수','m³/60s','flow','world','native audited interval'),
 spec('evap','구간 증발','m³/60s','flow','world','native audited interval'),
 spec('mineral','광물 저장량','kg','stock','world','native stock'),
 spec('waterResidual','물 수지 오차','m³','diagnostic','world','combined balance'),
 spec('regionalWater','지역 물 재고','m³','stock','first-region','region bridge'),
 spec('moisture','모형 구획 토양수분','%','ratio','first-plot','native soil proxy'),
 spec('plant','식물 생물량','kg C','stock','first-plot','illustrative ecology'),
 spec('herbivore','초식 생물량','kg C','stock','first-plot','illustrative ecology'),
 spec('predator','포식 생물량','kg C','stock','first-plot','illustrative ecology'),
 spec('growth','구간 식물 성장','kg C/60s','flow','first-plot','illustrative ecology'),
 spec('alive','생존 인원','명','stock','village','rule-based agents'),
 spec('food','개인 식량 재고','kg C','stock','village','owned food inventory'),
 spec('production','구간 생산','회/60s','flow','village','accepted activity'),
 spec('trades','구간 교환','회/60s','flow','village','accepted activity'),
 spec('consumption','구간 소비','회/60s','flow','village','accepted activity'),
 spec('shortages','구간 부족','회/60s','flow','village','accepted activity'),
 spec('labor','구간 노동','인·분/60s','flow','village','accepted activity'),
 spec('carbonResidual','탄소 수지 오차','kg C','diagnostic','first-plot','ecology interval audit')
]);
const check=(v,c)=>{if(!v)throw Error('U08_'+c);};
const val=v=>Number.isFinite(v)?v:null;
export function sampleSnapshot(s){
 const r=s.regions?.[0],p=s.ecology?.plots?.[0],e=s.economy,counts=e?.last?.counts;
 const flow=k=>s.ledger?.rows.find(x=>x.kind===k)?.amount;
 const density=s.stocks?.densityKgPerM3;
 const values=[s.coupling.totalWaterM3,s.stocks?.pools.surface_water.amount/density,s.stocks?.pools.soil_water.amount/density,flow('rain')/density,flow('evaporation')/density,s.stocks?.mineralKg,s.coupling.residualM3,r?.inventoryWaterM3,p?.driver.soilSaturation*100,p?.biomassKgC.plant,p?.biomassKgC.herbivore,p?.biomassKgC.predator,p?.last?.growthKgC,e?.people.filter(h=>h.alive).length,e?.foodTotalsKg.C,counts?.production,counts?.trades,counts?.consumption,counts?.shortages,counts?.laborMinutes,p?.last?.residualKg.C].map(val);
 check(values.length===METRICS.length&&s.conserved&&Number.isSafeInteger(s.timeSeconds)&&s.timeSeconds>0&&s.timeSeconds%60===0&&s.ledger?.endTicks===s.tick,'SAMPLE');
 return {t:s.timeSeconds,revision:s.revision,values};
}
export function emptyHistory(){return {schema:'ws-history-v1',raw:[],archive:[],accepted:0,dropped:0};}
function aggregate(old,s){
 const hour=Math.floor((s.t-1)/3600)*3600;
 const prev=old.at(-1),same=prev?.hour===hour;
 const bucket=same?{...prev,stats:prev.stats.map(x=>x?{...x}:null)}:{hour,start:s.t,end:s.t,samples:0,stats:METRICS.map(()=>null)};
 bucket.end=s.t;bucket.samples++;
 for(let i=0;i<s.values.length;i++){const v=s.values[i];if(v===null)continue;const b=bucket.stats[i];bucket.stats[i]=b?{min:Math.min(b.min,v),max:Math.max(b.max,v),mean:b.mean+(v-b.mean)/(b.count+1),count:b.count+1}:{min:v,max:v,mean:v,count:1};}
 const a=same?[...old.slice(0,-1),bucket]:[...old,bucket];return {archive:a.slice(-ARCHIVE_LIMIT),dropped:a.length>ARCHIVE_LIMIT?a[0].samples:0};
}
export function appendHistory(h,s){
 check(s.t===(h.accepted+1)*60&&Number.isSafeInteger(s.revision)&&s.values.length===METRICS.length&&s.values.every(v=>v===null||Number.isFinite(v)),'ORDER');
 let raw=[...h.raw,{t:s.t,revision:s.revision,values:[...s.values]}],archive=h.archive,dropped=h.dropped;
 if(raw.length>RAW_LIMIT){const a=aggregate(archive,raw[0]);archive=a.archive;dropped+=a.dropped;raw=raw.slice(1);}
 return {...h,raw,archive,dropped,accepted:h.accepted+1};
}
export function historyView(h){return structuredClone(h);}
export function numericBytes(h){return 8*(h.raw.length*(METRICS.length+2)+h.archive.length*(METRICS.length*4+4)+2);}
export function metricSeries(h,id,window='full'){
 const i=METRICS.findIndex(m=>m.id===id);check(i>=0&&['1h','24h','full'].includes(window),'SERIES');
 const end=h.accepted*60,start=window==='1h'?Math.max(0,end-3600):window==='24h'?Math.max(0,end-86400):0;
 return {metric:METRICS[i],start,end,raw:h.raw.filter(s=>s.t>start).map(s=>({t:s.t,value:s.values[i]})),archive:h.archive.filter(b=>b.start>start).map(b=>({start:b.start,end:b.end,samples:b.samples,...(b.stats[i]??{min:null,max:null,mean:null,count:0})}))};
}
const esc=v=>'"'+String(v??'').replaceAll('"','""')+'"';
export function historyCSV(h,id,window='full'){
 const s=metricSeries(h,id,window),m=s.metric,rows=[['metric','unit','kind','scope','source','resolution','start_seconds','end_seconds','min','max','mean_or_value','valid_count','sample_count']];
 for(const b of s.archive)rows.push([m.id,m.unit,m.kind,m.scope,m.source,'hourly-summary',b.start,b.end,b.min,b.max,b.mean,b.count,b.samples]);
 for(const r of s.raw)rows.push([m.id,m.unit,m.kind,m.scope,m.source,'60s-raw',r.t-60,r.t,r.value,r.value,r.value,r.value===null?0:1,1]);
 return rows.map(r=>r.map(esc).join(',')).join('\n')+'\n';
}
