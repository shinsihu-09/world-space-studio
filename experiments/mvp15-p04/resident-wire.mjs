import {createHash} from 'node:crypto';

export const kinds = ['drink','eat','rest','work','seekWater','seekFood','shelter','observe','move','study'];
export const width = 68;
export const maxPeople = 2048;
const obsKeys = ['ageDays','waterM3','foodKgC','localWaterM3','localFoodKgC','risk','cash','fee','foodLotPrice'];
const core = 8;
const memory = core + 30;
const obs = memory + 12;
const units = [null,'m3','kg_C','edge'];
const cells = [undefined,'A','B'];

export function requireResident(value, reason) {
  if (!value) throw new Error('R04_'+reason);
}

export function digest(result) {
  requireResident(result instanceof Float64Array, 'WIRE_TYPE');
  return createHash('sha256').update(new Uint8Array(result.buffer,result.byteOffset,result.byteLength)).digest('hex');
}

function number(x) {
  if (x === undefined) return Infinity;
  if (x === null) return -Infinity;
  requireResident(Number.isFinite(x), 'NUMBER');
  return x;
}
const decode = x => x === Infinity ? undefined : x === -Infinity ? null : x;
const cell = id => {
  const code = cells.indexOf(id);
  requireResident(code > 0, 'UNSUPPORTED_CELL');
  return code;
};

// Producer writes individual scalars directly from the private decision inputs.
export function project(p,o,row,changedBelief=null) {
  const h = p.h07;
  row[0] = +p.alive;
  if (!p.alive) return;
  requireResident(o&&h&&o.marketQuotes===undefined&&
    (o.mealDemandLimited===true||o.mealDemandLimited===false||o.mealDemandLimited===undefined)&&
    typeof o.school==='boolean'&&(o.jobOffer==null||typeof o.jobOffer.open==='boolean'), 'UNSUPPORTED_INPUT');
  row[1]=p.health;
  row[2]=p.skill;
  row[3]=h.scale;
  row[4]=h.trait.riskAversion;
  row[5]=h.trait.patience;
  row[6]=h.stress;
  row[7]=h.energy.deficit;
  for (let i=0;i<kinds.length;i++) {
    if(changedBelief!==null&&kinds[i]!==changedBelief)continue;
    const b=h.belief[kinds[i]],j=core+i*3;
    row[j]=b.success;
    row[j+1]=b.failure;
    row[j+2]=b.value;
  }
  for (let i=0;i<12;i++) {
    const m=h.memory[i];
    row[memory+i]=m?1+kinds.indexOf(m.kind)+16*cell(m.site)+64*Number(m.accepted):0;
  }
  row[obs]=h.water.deficit;
  row[obs+1]=h.rest.deficit;
  row[obs+2]=cell(o.cellId);
  row[obs+3]=+o.school;
  row[obs+4]=+Boolean(o.mealDemandLimited);
  row[obs+5]=o.neighbor?cell(o.neighbor.cellId):0;
  row[obs+6]=number(o.neighbor?.risk);
  row[obs+7]=o.jobOffer?(o.jobOffer.open?2:1):0;
  row[obs+8]=number(o.jobOffer?.wage);
  for(let i=0;i<obsKeys.length;i++) row[obs+9+i]=number(o[obsKeys[i]]);
}

// One worker-local object per slot. No authoritative or cross-thread references.
export function makeRankInput() {
  return {
    p:{h07:{trait:{},energy:{},water:{},rest:{},belief:Object.fromEntries(kinds.map(k=>[k,{}])),memory:[]}},
    o:{}, mem:Array.from({length:12},()=>({})), neighbor:{}, offer:{}
  };
}

export function updateRankInput(input,v,d) {
  const {p,o,mem,neighbor,offer}=input,h=p.h07;
  p.health=v[d+1];p.skill=v[d+2];h.scale=v[d+3];h.trait.riskAversion=v[d+4];h.trait.patience=v[d+5];h.stress=v[d+6];h.energy.deficit=v[d+7];
  for(let i=0;i<kinds.length;i++){
    const b=h.belief[kinds[i]],j=d+core+3*i;
    b.success=v[j];b.failure=v[j+1];b.value=v[j+2];
  }
  h.memory.length=0;
  for(let i=0;i<12;i++){
    const code=v[d+memory+i];
    if(!code)break;
    const m=mem[i],value=code-1;
    m.kind=kinds[value&15];m.site=cells[(value>>4)&3];m.accepted=Boolean(value&64);
    requireResident(m.kind&&m.site,'MEMORY');
    h.memory.push(m);
  }
  const j=d+obs;
  h.water.deficit=v[j];h.rest.deficit=v[j+1];o.cellId=cells[v[j+2]];o.school=Boolean(v[j+3]);o.mealDemandLimited=Boolean(v[j+4]);
  neighbor.cellId=cells[v[j+5]];neighbor.risk=decode(v[j+6]);o.neighbor=neighbor.cellId?neighbor:null;
  offer.open=v[j+7]===2;offer.wage=decode(v[j+8]);o.jobOffer=v[j+7]?offer:undefined;
  for(let i=0;i<obsKeys.length;i++)o[obsKeys[i]]=decode(v[j+9+i]);
}

export function packOptions(buffer, offset, options) {
  buffer[offset++]=options.length;
  for(const a of options){
    buffer[offset++]=kinds.indexOf(a.kind);buffer[offset++]=a.base;buffer[offset++]=a.amount;
    buffer[offset++]=units.indexOf(a.unit);buffer[offset++]=a.destination?cell(a.destination):0;
    buffer[offset++]=a.expected;buffer[offset++]=a.score;
  }
  return offset;
}

export function readOptions(buffer, offset, count) {
  const result=[];
  for(let i=0;i<count;i++){
    const kind=kinds[buffer[offset++]],base=buffer[offset++],amount=buffer[offset++];
    const unit=units[buffer[offset++]],destination=cells[buffer[offset++]];
    const expected=buffer[offset++],score=buffer[offset++];
    requireResident(kind&&unit!==undefined&&[base,amount,expected,score].every(Number.isFinite), 'RESULT');
    result.push({kind,base,amount,unit,...(destination?{destination}:{}),expected,score});
  }
  return result;
}
