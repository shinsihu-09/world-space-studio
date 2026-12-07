import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {makeCandidate} from '../layout/make-candidate.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
const blob=b=>createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
export function makeV2(out){
 const dir=makeCandidate(out);const p=path.join(dir,'human-h05/society.mjs'),raw=fs.readFileSync(p);assert.equal(blob(raw),'6713f8526abe45020593ce043ac150cb37b7c506');const src=raw.toString(),start=src.indexOf('function edges(e){'),end=src.indexOf('\nfunction residual(e)',start);assert.ok(start>=0&&end>start);const patched="import {indexedInitialEdges} from '../layout-v2/store.mjs';\n"+src.slice(0,start)+'function edges(e){return indexedInitialEdges(e.life.people);}'+src.slice(end);fs.writeFileSync(p,patched);fs.mkdirSync(path.join(dir,'layout-v2'));fs.copyFileSync(path.join(here,'store.mjs'),path.join(dir,'layout-v2/store.mjs'));fs.writeFileSync(path.join(dir,'manifest-v2.json'),JSON.stringify({file:'human-h05/society.mjs',base:blob(raw),candidate:blob(Buffer.from(patched))}));return dir;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(makeV2(process.argv[2]));
