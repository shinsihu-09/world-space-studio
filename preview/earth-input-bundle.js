import {EARTH_INPUTS} from './earth-model.js';
const MAGIC=new TextEncoder().encode('WSEARTH1');
export const BUNDLE_BYTES=MAGIC.length+EARTH_INPUTS.reduce((s,a)=>s+a.bytes,0);
// Fixed lengths and order; no filename/path extraction, JSON wrapper, or decompression.
// Worker still verifies every original SHA-256 before parsing or changing state.
export function decodeEarthBundle(buffer){if(!(buffer instanceof ArrayBuffer)||buffer.byteLength!==BUNDLE_BYTES)throw Error('지구 입력 묶음 크기 불일치');const bytes=new Uint8Array(buffer);if(!MAGIC.every((v,i)=>bytes[i]===v))throw Error('지구 입력 묶음 형식 불일치');let offset=MAGIC.length;return EARTH_INPUTS.map(a=>{const out={name:a.name,bytes:buffer.slice(offset,offset+a.bytes)};offset+=a.bytes;return out;});}
