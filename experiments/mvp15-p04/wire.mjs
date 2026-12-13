import {createHash} from 'node:crypto';
export const digest=x=>createHash('sha256').update(JSON.stringify(x,(_,v)=>typeof v==='bigint'?v+'n':v)).digest('hex');
