// Compensated additions for physical carbon pools, with optional per-field carry.
// Carry is rounding metadata, never an extra stock or a correction to the opening balance.
const fields=['soil','seed','crop','grainWarehouse','animalWarehouse','feed','animal'];
export function enableCarbonPrecision(e){e.carbonRoundoff??=Object.fromEntries(fields.map(k=>[k,0]));for(const s of [...e.life.sites,e.life.consumed])s.carbonRoundoff??={foodKgC:0};for(const m of e.markets)m.carbonRoundoff??={grain:0,animal:0};e.civil.carbonRoundoff??={pollutionKgC:0};return e;}
export function validCarbon(o,keys,owner=o){const c=owner.carbonRoundoff;return c===undefined||(c&&Object.keys(c).length===keys.length&&keys.every(k=>Number.isFinite(c[k])&&Math.abs(c[k])<=Number.EPSILON*Math.max(1,o[k])));}
export function addCarbon(o,k,d,owner=o){const plain=o[k]+d,c=owner.carbonRoundoff;if(!c){o[k]=plain;return;}if(!Number.isFinite(d)||!Number.isFinite(plain)||plain<0||!Object.hasOwn(c,k))throw Error('H11_CARBON_TRANSFER');if(d===0)return;const y=d-c[k],next=o[k]+y;if(plain===0||next<0){o[k]=plain;c[k]=0;return;}c[k]=(next-o[k])-y;o[k]=next;}
