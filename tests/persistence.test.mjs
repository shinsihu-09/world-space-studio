import test from 'node:test';import assert from 'node:assert/strict';
import {start,step,exportState} from '../preview/model.js';
import {restoreText,inspectText,MAX_INSPECT_BYTES,encodeState,recoverRecord,nextRecord,MAX_FILE_BYTES} from '../preview/persistence.js';
const token='11111111-1111-1111-1111-111111111111',token2='22222222-2222-2222-2222-222222222222';
const initial=await encodeState(start(2)), advanced=await encodeState(step(start(2)));
const edit=(text,fn)=>{const cp=JSON.parse(text);fn(cp);return JSON.stringify(cp);};
function physical(cp){delete cp.integrity;delete cp.simulation.hydrology.lastRun.processingMs;delete cp.simulation.erosion.lastRun.processingMs;delete cp.simulation.lastStep.processingMs;return cp;}
for(const level of [2,3,4,5])test(`CP36 level ${level} restored and continued exactly`,async()=>{const s=step(start(level)),text=await encodeState(s);const r=await restoreText(text);assert.equal(await encodeState(r),text);assert.deepEqual(physical(await exportState(step(r,20))),physical(await exportState(step(s,20))));});
for(const [label,fn] of [['version',x=>x.version=35],['world seed',x=>x.world.seed++],['provenance',x=>x.simulation.provenance.forcingVersion='external'],['grid',x=>x.simulation.grid.level=7],['subsurface',x=>x.simulation.subsurface={}],['digest',x=>x.integrity.value='0'.repeat(64)],['changed stock',x=>x.simulation.fields.surfaceWater[0]++],['unknown field',x=>x.extra='x']])test(`reject ${label}`,async()=>assert.rejects(restoreText(edit(advanced,fn))));
test('reject invalid JSON and excessive depth',async()=>{await assert.rejects(restoreText('{'));await assert.rejects(restoreText('['.repeat(49)+'0'+']'.repeat(49)),/깊/);});
test('reject oversized input before parsing',async()=>assert.rejects(restoreText('x'.repeat(MAX_FILE_BYTES+1)),/크기/));
test('atomic record generations and conflict',()=>{const a=nextRecord(null,null,initial,null,token);const b=nextRecord(a,token,advanced,initial,token2);assert.equal(b.previous,initial);assert.equal(b.current,advanced);assert.throws(()=>nextRecord(b,token,initial,advanced,token),/다른 탭/);assert.equal(a.current,initial);});
test('new and current recovery',async()=>{assert.equal((await recoverRecord(null)).state,null);const r=await recoverRecord(nextRecord(null,null,advanced,initial,token));assert.equal(r.state.clock.ticks,60000000n);assert.equal(r.recovered,false);});
test('corrupt latest fallback',async()=>{const r=await recoverRecord(nextRecord(null,null,'bad',initial,token));assert.equal(r.recovered,true);assert.equal(r.previous,initial);assert.equal(r.state.clock.ticks,0n);});
test('both corrupt or metadata invalid fail closed',async()=>{await assert.rejects(recoverRecord(nextRecord(null,null,'bad','bad',token)),/두 저장본/);await assert.rejects(recoverRecord({schema:2,token,current:initial}),/메타데이터/);});

test('read-only inspection identifies preview-compatible CP36',async()=>{const r=await inspectText(advanced);assert.equal(r.cells,96);assert.equal(r.ticks,'60000000');assert.equal(r.previewCompatible,true);assert.equal(r.integrity,JSON.parse(advanced).integrity.value);});
test('inspection rejects tampering, invalid version and excessive depth',async()=>{await assert.rejects(inspectText(edit(advanced,x=>x.simulation.fields.surfaceWater[0]++)));await assert.rejects(inspectText(edit(initial,x=>x.version=35)));await assert.rejects(inspectText('['.repeat(49)+'0'+']'.repeat(49)));});
test('inspection bounds before native parse',async()=>{await assert.rejects(inspectText('x'.repeat(MAX_INSPECT_BYTES+1)),/크기/);await assert.rejects(inspectText(edit(initial,x=>x.simulation.grid.cellCount=49171)),/격자/);});
