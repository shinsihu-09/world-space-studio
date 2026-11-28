'use strict';
/**
 * WS-T002: standalone, deterministic spherical cell-topology auditor.
 * Zero third-party dependencies; Node.js >= 18.
 *
 * ADAPTER CONTRACT (not the World Studio native data format):
 * mesh.cells: [{ id: string|number, level: integer, areaM2: number }]
 * mesh.directedFaces: [{ segmentId: string|number, fromCellId, toCellId, lengthM }]
 * Every shared physical interface segment MUST occur as TWO directed face records:
 *   A -> B and B -> A, same segmentId, matching lengthM.
 * When a coarse side touches two fine cells, it is represented by two DISTINCT
 * segment IDs (and each segment has two reciprocal records).
 *
 * WARNING: If the real engine stores unique undirected edges, simply generating
 * both reciprocal records in an adapter CANNOT verify engine reciprocity.
 * That must be checked independently at the original data source.
 *
 * No geometry is inferred from a picture; no claim of physical hydrology.
 */
const EARTH_MEAN_RADIUS_M = 6371008.8;
const EARTH_SURFACE_M2 = 4 * Math.PI * EARTH_MEAN_RADIUS_M ** 2;

function finitePositive(x) { return typeof x === 'number' && Number.isFinite(x) && x > 0; }
function compensatedSum(values) {
  let sum=0, correction=0;
  for (const v of values) {
    const y=v-correction, next=sum+y;
    correction=(next-sum)-y; sum=next;
  }
  return sum;
}
function canonicalId(value) {
  if ((typeof value !== 'string' && typeof value !== 'number') || String(value).length===0 ||
      (typeof value === 'number' && !Number.isSafeInteger(value))) return null;
  return typeof value + ':' + String(value);
}
function auditMesh(mesh, opts={}) {
  const allCells=mesh?.cells, allFaces=mesh?.directedFaces;
  if (!Array.isArray(allCells) || !Array.isArray(allFaces)) {
    throw new TypeError('Expected mesh.cells and mesh.directedFaces arrays');
  }
  const errors=[], warnings=[], issueCounts={}, MAX_ISSUES=40;
  let totalErrors=0, totalWarnings=0;
  function issue(code, detail, level='error') {
    issueCounts[code]=(issueCounts[code]||0)+1;
    const target=level==='warning'?warnings:errors;
    if(level==='warning') totalWarnings++; else totalErrors++;
    if(target.length<MAX_ISSUES)target.push({code,detail});
  }
  const expectedLevels=opts.expectedLevelCounts || null;
  const maxLevelJump=opts.maxLevelJump ?? 1;
  const lengthRelTol=opts.lengthRelTol ?? 1e-10;
  const areaRelTol=opts.areaRelTol ?? 1e-3;
  for(const [key,value] of Object.entries({maxLevelJump,lengthRelTol,areaRelTol})) {
    if (typeof value!=='number' || !Number.isFinite(value) || value<0)throw new TypeError('Invalid '+key);
  }
  const cellById=new Map(), levelCounts={};
  let areaValues=[];
  for (let i=0;i<allCells.length;i++) {
    const cell=allCells[i];
    const id=canonicalId(cell?.id);
    if(id===null) { issue('INVALID_CELL_ID',{index:i}); continue; }
    if(cellById.has(id)) { issue('DUPLICATE_CELL',{id:cell.id,index:i}); continue; }
    if(!Number.isInteger(cell.level)||cell.level<0)issue('INVALID_CELL_LEVEL',{id:cell.id,level:cell.level});
    if(!finitePositive(cell.areaM2))issue('INVALID_CELL_AREA',{id:cell.id,areaM2:cell.areaM2});
    else areaValues.push(cell.areaM2);
    cellById.set(id,cell);
    levelCounts[cell.level]=(levelCounts[cell.level]||0)+1;
  }
  if(Number.isInteger(opts.expectedCellCount)&&cellById.size!==opts.expectedCellCount) {
    issue('CELL_COUNT',{actual:cellById.size,expected:opts.expectedCellCount});
  }
  if(expectedLevels) {
    const names=new Set([...Object.keys(levelCounts),...Object.keys(expectedLevels)]);
    for(const name of names) {
      if ((levelCounts[name]||0)!==(expectedLevels[name]||0))issue('LEVEL_COUNT',{
        level:name,actual:levelCounts[name]||0,expected:expectedLevels[name]||0});
    }
  }
  const summedAreaM2=compensatedSum(areaValues);
  const expectedArea=opts.expectedPlanetAreaM2 ?? null;
  if(expectedArea!==null) {
    if(!finitePositive(expectedArea))throw new TypeError('Invalid expectedPlanetAreaM2');
    if(areaValues.length===cellById.size && Math.abs(summedAreaM2-expectedArea)>expectedArea*areaRelTol) {
      issue('PLANET_AREA',{actual:summedAreaM2,expected:expectedArea,relativeError:(summedAreaM2-expectedArea)/expectedArea});
    }
  }
  const segmentFaces=new Map();
  for(let i=0;i<allFaces.length;i++){
    const f=allFaces[i],segment=canonicalId(f?.segmentId);
    const from=canonicalId(f?.fromCellId),to=canonicalId(f?.toCellId);
    if(segment===null){issue('INVALID_SEGMENT_ID',{index:i});continue;}
    if(from===null||to===null||!cellById.has(from)||!cellById.has(to)){
      issue('UNKNOWN_ENDPOINT',{index:i,segmentId:f.segmentId});continue;
    }
    if(from===to){issue('SELF_INTERFACE',{index:i,segmentId:f.segmentId});continue;}
    if(!finitePositive(f.lengthM)) {issue('INVALID_INTERFACE_LENGTH',{index:i,segmentId:f.segmentId});continue;}
    if(!segmentFaces.has(segment))segmentFaces.set(segment,[]);
    segmentFaces.get(segment).push({from,to,lengthM:f.lengthM,originalId:f.segmentId});
  }
  if(Number.isInteger(opts.expectedInterfaceCount)&&segmentFaces.size!==opts.expectedInterfaceCount){
    issue('INTERFACE_COUNT',{actual:segmentFaces.size,expected:opts.expectedInterfaceCount});
  }
  const neighbors=new Map([...cellById.keys()].map(id=>[id,[]]));
  const coarseFineCells=new Set(),pairSegments=new Map();
  let acceptedInterfaces=0,coarseFineInterfaces=0,totalInterfaceLengthM=0;
  for(const faces of segmentFaces.values()){
    const f=faces[0];
    if(faces.length!==2){issue('MISSING_OR_EXTRA_RECIPROCAL',{segmentId:f.originalId,faces:faces.length});continue;}
    const rev=faces[1];
    if(f.from!==rev.to||f.to!==rev.from){
      issue('BAD_RECIPROCAL',{segmentId:f.originalId});continue;
    }
    if(Math.abs(f.lengthM-rev.lengthM)>Math.max(f.lengthM,rev.lengthM)*lengthRelTol){
      issue('MISMATCHED_FACE_LENGTH',{segmentId:f.originalId,first:f.lengthM,second:rev.lengthM});continue;
    }
    acceptedInterfaces++;
    totalInterfaceLengthM+=f.lengthM;
    neighbors.get(f.from).push(f.to);neighbors.get(f.to).push(f.from);
    const a=cellById.get(f.from),b=cellById.get(f.to);
    if(Number.isInteger(a.level)&&Number.isInteger(b.level)){
      const diff=Math.abs(a.level-b.level);
      if(diff>maxLevelJump)issue('LEVEL_JUMP',{segmentId:f.originalId,levels:[a.level,b.level]});
      if(diff>0){coarseFineInterfaces++;coarseFineCells.add(f.from);coarseFineCells.add(f.to);}
    }
    const pair=f.from<f.to?f.from+'\0'+f.to:f.to+'\0'+f.from;
    pairSegments.set(pair,(pairSegments.get(pair)||0)+1);
  }
  const multiSegmentPairs=[...pairSegments].filter(([pair,n])=>n>1).length;
  if(multiSegmentPairs>0 && opts.flagMultipleSegments!==false){
    issue('MULTIPLE_SEGMENTS_SAME_PAIR',{pairCount:multiSegmentPairs},'warning');
  }
  let connectedComponents=0,largestComponent=0;
  const visited=new Set();
  for(const id of cellById.keys()){
    if(visited.has(id))continue;
    connectedComponents++; let size=0;const stack=[id];visited.add(id);
    while(stack.length){
      const x=stack.pop();size++;
      for(const y of neighbors.get(x))if(!visited.has(y)){visited.add(y);stack.push(y);}
    }
    if(size>largestComponent)largestComponent=size;
  }
  if(opts.requireConnected!==false&&connectedComponents>1){
    issue('DISCONNECTED_MESH',{connectedComponents,largestComponent});
  }
  const isolatedCells=[...neighbors.values()].filter(xs=>xs.length===0).length;
  const results={
    cellCount:cellById.size,levelCounts,summedAreaM2,
    uniqueInterfaces:segmentFaces.size,acceptedInterfaces,faceRecords:allFaces.length,
    coarseFineInterfaces,coarseFineCells:coarseFineCells.size,
    connectedComponents,largestComponent,isolatedCells,
    totalInterfaceLengthM,multiSegmentPairs
  };
  return {ok:totalErrors===0, errors,warnings,issueCounts,results,
    totalErrors,totalWarnings,issuesTruncated:totalErrors>errors.length||totalWarnings>warnings.length};
}
export {auditMesh,EARTH_MEAN_RADIUS_M,EARTH_SURFACE_M2};
