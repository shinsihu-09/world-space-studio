// Run from an isolated verified W02 source archive directory.
// Inputs: last-valid.json and failure.json from diagnostic artifact.
import fs from 'node:fs';
import * as E from './preview/w02-natural/world-manager.js';
const checkpoint=JSON.parse(JSON.parse(fs.readFileSync('last-valid.json','utf8')).payload);
const f=JSON.parse(fs.readFileSync('failure.json','utf8'));
const rows={};
for(const id of ['A','B']){
 const a=await E.restoreWorldManager(checkpoint.cells[id]),o=E.observeWorld(a);
 const b=E.advanceWorldManager(a,{event:undefined}),p=E.observeWorld(b);
 if(JSON.stringify(o.elements)!==JSON.stringify(f.previousTerms.cells[id].elements))throw Error('input terms mismatch '+id);
 rows[id]={pre:o.elements,afterNature:p.elements,failed:f.failedTerms.cells[id].elements,posts:f.posts.filter(x=>x.unit==='kg_N'&&(x.from.includes(':'+id+':')||x.to.includes(':'+id+':')))};
}
console.log(JSON.stringify(rows,null,2));
