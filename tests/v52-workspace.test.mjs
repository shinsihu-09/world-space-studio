import test from 'node:test';
import assert from 'node:assert/strict';
import {TOOL_GROUPS,PANEL_REGISTRY,normalizePrefs,nextTab} from '../preview/unified-workspace.js';
test('V5.2 registry unique group and tool IDs, no duplicate commands',()=>{assert.equal(new Set(TOOL_GROUPS.map(g=>g.id)).size,TOOL_GROUPS.length);const ids=TOOL_GROUPS.flatMap(g=>g.controls);assert.equal(new Set(ids).size,ids.length);assert.equal(PANEL_REGISTRY.length,5);});
test('V5.2 preferences tolerate corrupt and missing data and preserve explicit false',()=>{assert.deepEqual(normalizePrefs(null),{tabs:[true,true,true,true,true],inspector:true,history:true,active:0});assert.deepEqual(normalizePrefs({tabs:[false,true],history:false,inspector:false,active:99}),{tabs:[false,true,true,true,true],history:false,inspector:false,active:0});assert.equal(nextTab([0,3,4],0,'ArrowRight'),3);assert.equal(nextTab([0,3,4],4,'ArrowRight'),0);assert.equal(nextTab([],0,'End'),null);});
