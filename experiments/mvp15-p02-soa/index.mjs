// Private array identity, never keyed by a potentially reused ID alone.
const maps=new WeakMap();
export function bind(rows,map){maps.set(rows,map)}
export function index(rows){return maps.get(rows)??new Map(rows.map(p=>[p.id,p]))}
