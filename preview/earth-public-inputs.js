import p0 from './data/earth-public-0.js';
import p1 from './data/earth-public-1.js';
import p2 from './data/earth-public-2.js';
import p3 from './data/earth-public-3.js';
import p4 from './data/earth-public-4.js';
import {decodeEarthBundle,BUNDLE_BYTES} from './earth-input-bundle.js';
// Only the five reviewed public scientific derived rasters. No user data.
export async function publicEarthInputs(){
 const b64=[p0,p1,p2,p3,p4].join('');
 const compressed=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
 if(typeof DecompressionStream!=='function')throw Error('자동 데이터 압축 해제를 지원하지 않는 브라우저');
 const reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
 const bytes=new Uint8Array(BUNDLE_BYTES);let offset=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;if(offset+value.length>bytes.length)throw Error('공개 입력 크기 초과');bytes.set(value,offset);offset+=value.length;}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 if(offset!==bytes.length)throw Error('공개 입력 길이 오류');return decodeEarthBundle(bytes.buffer);
}
