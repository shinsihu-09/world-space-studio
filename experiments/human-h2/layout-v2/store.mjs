import assert from 'node:assert/strict';
// Isolated storage candidate: columns own a detached JSON snapshot; the engine
// retains exclusive authority over transitions. No rounding or reordering.
class Rows {
  constructor(rows) {
    this.length=rows.length; this.groups=[]; this.order=[];
    const shapes=new Map();
    for(const row of rows){
      assert.ok(row&&Object.getPrototypeOf(row)===Object.prototype,'plain row');
      const keys=Object.keys(row),shape=JSON.stringify(keys);let g=shapes.get(shape);
      if(!g){g={keys,rows:[]};shapes.set(shape,g);this.groups.push(g);}
      this.order.push([this.groups.indexOf(g),g.rows.length]);g.rows.push(row);
    }
    for(const g of this.groups){g.columns=g.keys.map(k=>{
      const v=g.rows.map(r=>r[k]);
      if(v.every(x=>typeof x==='number'&&Number.isFinite(x)))return Float64Array.from(v);
      if(v.every(x=>typeof x==='boolean'))return {bool:Uint8Array.from(v,Number)};
      return v;
    });delete g.rows;}
  }
  row(i){const [g,j]=this.order[i],{keys,columns}=this.groups[g];return Object.fromEntries(keys.map((k,n)=>[k,columns[n].bool?Boolean(columns[n].bool[j]):columns[n][j]]));}
  restore(){return Array.from({length:this.length},(_,i)=>this.row(i));}
  typedBytes(){return this.groups.reduce((s,g)=>s+g.columns.reduce((n,c)=>n+(ArrayBuffer.isView(c)?c.byteLength:c.bool?.byteLength??0),0),0);}
}
export function relationIndex(edges){
  const byId=new Map();
  for(let i=0;i<edges.length;i++){const {a,b}=edges[i];for(const id of a===b?[a]:[a,b]){if(!byId.has(id))byId.set(id,[]);byId.get(id).push(i);}}
  const ids=[...byId.keys()],positions=new Map(ids.map((id,i)=>[id,i])),offsets=new Uint32Array(ids.length+1);
  for(let i=0;i<ids.length;i++)offsets[i+1]=offsets[i]+byId.get(ids[i]).length;
  const indices=new Uint32Array(offsets.at(-1));for(let i=0;i<ids.length;i++)indices.set(byId.get(ids[i]),offsets[i]);
  return {incident(id){const i=positions.get(id);return i===undefined?[]:Array.from(indices.subarray(offsets[i],offsets[i+1]));},bytes:offsets.byteLength+indices.byteLength};
}
// Preserve legacy insertion order, including multiple household links.
export function indexedInitialEdges(people){
  const edges=[],groups=new Map(),pairs=new Map();
  function add(a,b,kind){edges.push({a,b,kind,trust:500});if(!pairs.has(a))pairs.set(a,new Set());if(!pairs.has(b))pairs.set(b,new Set());pairs.get(a).add(b);pairs.get(b).add(a);}
  for(const p of people){const prior=groups.get(p.household);if(prior)add(prior,p.id,'household');else groups.set(p.household,p.id);}
  for(const id of ['A','B']){const ps=people.filter(p=>p.cellId===id);for(let i=1;i<ps.length;i++)if(!pairs.get(ps[i-1].id)?.has(ps[i].id))add(ps[i-1].id,ps[i].id,'neighbor');}
  return edges;
}
export class ColumnSnapshot {
  #state;#life;#cog;#edges;#index;#id;
  constructor(raw){
    assert.equal(typeof raw,'string');const s=JSON.parse(raw);assert.equal(JSON.stringify(s),raw,'canonical save required');
    this.#life=new Rows(s.life.people);this.#cog=new Rows(s.life.cognition.people);this.#edges=new Rows(s.society.edges);
    this.#index=relationIndex(s.society.edges);this.#id=new Map();
    for(let i=0;i<s.life.people.length;i++){const id=s.life.people[i].id;assert.ok(!this.#id.has(id),'duplicate life ID');this.#id.set(id,i);}
    // Existing key positions are preserved by replacement, not delete/reinsert.
    s.life.people=null;s.life.cognition.people=null;s.society.edges=null;this.#state=s;
  }
  raw(){const s=structuredClone(this.#state);s.life.people=this.#life.restore();s.life.cognition.people=this.#cog.restore();s.society.edges=this.#edges.restore();return JSON.stringify(s);}
  inspect(id){const i=this.#id.get(id);if(i===undefined)return null;return structuredClone({person:this.#life.row(i),relations:this.#index.incident(id).map(j=>this.#edges.row(j))});}
  stats(){return {people:this.#life.length,cognition:this.#cog.length,relations:this.#edges.length,typedBytes:this.#life.typedBytes()+this.#cog.typedBytes()+this.#edges.typedBytes(),indexBytes:this.#index.bytes};}
}
