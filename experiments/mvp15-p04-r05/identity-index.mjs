// Non-authoritative exact index. Key is the immutable committed array identity,
// not revision alone (forks and restores can share revision but not content).
const cache=new WeakMap();let builds=0,hits=0,fallback=0,entries=0;
export function lookup(rows,id,field='id'){
 const linear=()=>{fallback++;return rows.find(x=>x[field]===id)};
 if(typeof id!=='string'||!Array.isArray(rows)||!Object.isFrozen(rows)||!['id','worker'].includes(field))return linear();
 let fields=cache.get(rows);
 if(!fields){fields=new Map();cache.set(rows,fields)}
 let m=fields.get(field);
 if(m===false)return linear();
 if(!m){m=new Map();for(const r of rows){
   const d=r&&Object.getOwnPropertyDescriptor(r,field);
   if(!r||!Object.isFrozen(r)||!d||!Object.hasOwn(d,'value')||typeof d.value!=='string'){fields.set(field,false);return linear()}
   if(!m.has(d.value))m.set(d.value,r);
  }
  fields.set(field,m);builds++;entries+=m.size;
 }
 hits++;return m.get(id)
}
export function counters(){return {builds,hits,fallback,entries}}
