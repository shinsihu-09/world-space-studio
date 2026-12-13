// Test-only preload: kill the actual writer at HEAD rename before/after publication.
import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';import {basename} from 'node:path';
const phase=process.env.P05_CRASH_PHASE;
if(phase&&process.argv[2]==='_worker'){
 const original=fs.renameSync;fs.renameSync=function(a,b){if(basename(b)!=='HEAD')return original(a,b);if(phase==='before')process.kill(process.pid,'SIGKILL');const result=original(a,b);if(phase==='after')process.kill(process.pid,'SIGKILL');return result};syncBuiltinESMExports();
}
