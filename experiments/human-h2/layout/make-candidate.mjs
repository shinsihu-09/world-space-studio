import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {fileURLToPath} from 'node:url';import assert from 'node:assert/strict';
const here=path.dirname(fileURLToPath(import.meta.url));const root=path.resolve(here,'../../..');
const blob=b=>crypto.createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex');
const specs=[
 ['human-h01/life.mjs','7b675fa99a468ab76e6c6869c00a634610520bcb',[['const t=structuredClone(previous),s=', 'const t=cloneState(previous),s=']], 'cloneState'],
 ['human-h02/economy.mjs','1b81e6f3b8aa9197b0468fe23c892490b53c269c',[['const e=structuredClone(previous);e.lastTrades=', 'const e=cloneState(previous);e.lastTrades=']], 'cloneState'],
 ['human-f10/policy.mjs','585d88171cb29b4a6ea832d8b4aebb383ba63972',[['const result=structuredClone(s);result.tick=', 'const result=cloneState(s);result.tick=']], 'cloneState'],
 ['human-h08/population.mjs','8e45bd52781f4fe02e1dc3888a3baa199ea705f7',[["for(const p of e.life.people){const q=e.life.cognition.people.find(x=>x.id===p.id);if(q.alive)check(q.h07.scale===scale(p.ageDays),'AGE_SCALE');}","const cols=cognitionColumns(e.life.cognition.people);for(const p of e.life.people){check(cols.has(p.id),'AGE_SCALE');if(cols.alive(p.id))check(cols.scale(p.id)===scale(p.ageDays),'AGE_SCALE');}"]], 'cognitionColumns'],
 ['human-h06/civilization.mjs','c9537e5036e8a922ddacf398c1da0c0264c619c2',[["function cityShortage(e){return sum(e.city.zones.map(z=>Math.max(0,e.life.people.filter(p=>p.cellId===z.id&&e.life.cognition.people.find(q=>q.id===p.id)?.alive).length-z.beds)));}","function cityShortage(e){const cols=cognitionColumns(e.life.cognition.people);return sum(e.city.zones.map(z=>Math.max(0,e.life.people.filter(p=>p.cellId===z.id&&cols.alive(p.id)).length-z.beds)));}"]], 'cognitionColumns']
];
export function makeCandidate(out){
 out=path.resolve(out);assert.ok(!fs.existsSync(out),'existing output forbidden');fs.mkdirSync(out,{recursive:true});
 for(const name of fs.readdirSync(path.join(root,'experiments')).filter(x=>/^human-(f10|h0[1-9]|h1[01])$/.test(x)))fs.cpSync(path.join(root,'experiments',name),path.join(out,name),{recursive:true});
 fs.mkdirSync(path.join(out,'layout'));for(const name of ['clone.mjs','index.mjs'])fs.copyFileSync(path.join(here,name),path.join(out,'layout',name));
 const manifest=[];for(const [name,expected,replacements,helper] of specs){const dest=path.join(out,name),raw=fs.readFileSync(dest);assert.equal(blob(raw),expected,`baseline mismatch ${name}`);let s=raw.toString();for(const [a,b] of replacements){assert.equal(s.split(a).length,2,`unique patch ${name}`);s=s.replace(a,b)}s=`import {${helper}} from '../layout/${helper==='cloneState'?'clone':'index'}.mjs';\n`+s;fs.writeFileSync(dest,s);manifest.push({name,baseline:expected,candidate:blob(Buffer.from(s))});}
 fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(manifest,null,2));return out;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(makeCandidate(process.argv[2]));
