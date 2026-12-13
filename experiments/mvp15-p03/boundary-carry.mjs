// Compensate rounding in actual physical boundary transfers only.
// The compensation is arithmetic carry, not a physical reservoir or an adjustment
// to initial mass, stock(), or any validator tolerance.
export const poolKeys=Object.freeze(['C:plant','N:plant','P:plant','C:litter','N:litter','P:litter','water:river','water:surface']);
export function opening(){return Object.fromEntries(['A','B'].map(id=>[id,Object.fromEntries(poolKeys.map(k=>[k,0]))]));}
export function validateCarry(w){
 const a=w.boundaryRoundoff;
 if(!a||Object.keys(a).sort().join('|')!=='A|B')throw Error('P03_CARRY_REGIONS');
 for(const id of ['A','B']){
  const r=a[id];if(!r||Object.keys(r).sort().join('|')!==[...poolKeys].sort().join('|'))throw Error('P03_CARRY_KEYS');
  for(const k of poolKeys){
   const element=k.split(':')[0],bound=8*Number.EPSILON*Math.max(1,w.initial[element]);
   if(!Number.isFinite(r[k])||Math.abs(r[k])>bound)throw Error('P03_CARRY_VALUE '+id+' '+k);
  }
 }
}
// Safe even if the natural engine changes the pool between boundary postings.
// Never use a carried correction to authorize a withdrawal larger than the
// currently representable physical stock. If applying carry would make the
// result negative, preserve that carry and use the uncompensated legal transfer.
// No clamping or correction of the mass ledger is performed.
export function transfer(pool,field,delta,carry,key){
 const x=pool[field],c=carry[key];
 if(!Number.isFinite(x)||x<0||!Number.isFinite(delta)||!Number.isFinite(c)||x+delta<0)throw Error('P03_TRANSFER');
 const y=delta-c,v=x+y;
 if(Number.isFinite(v)&&v>=0){
  carry[key]=(v-x)-y;pool[field]=v;
 }else{
  const raw=x+delta;
  if(!Number.isFinite(raw))throw Error('P03_TRANSFER_OVERFLOW');
  // Error-free transform of x + delta (TwoSum), including near-exhaustion.
  const b=raw-x,err=(x-(raw-b))+(delta-b);
  carry[key]=c-err;pool[field]=raw;
 }
}
