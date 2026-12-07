// Transient structure-of-arrays view, rebuilt from the authoritative snapshot.
// Never stores mutable references to rows; preserves ID order and exact numeric values.
export function cognitionColumns(rows){
 const ids=new Map(),alive=new Uint8Array(rows.length),scale=new Float64Array(rows.length);
 for(let i=0;i<rows.length;i++){const r=rows[i];if(ids.has(r.id))throw Error('H2_DUPLICATE_ID');ids.set(r.id,i);alive[i]=r.alive?1:0;scale[i]=r.h07?.scale??NaN;}
 return {size:rows.length,has:id=>ids.has(id),alive:id=>alive[ids.get(id)]===1,scale:id=>scale[ids.get(id)]};
}
