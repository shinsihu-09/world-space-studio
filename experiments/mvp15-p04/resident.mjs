import {randomUUID} from 'node:crypto';
import {Pool,guard} from './pool.mjs';
import {cpuBudget,residentRoute} from './resident-route.mjs';
import {restore as candidate} from './out-resident/kernel.mjs';
import {restore as reference} from '../mvp15-p02-soa/out-p03/kernel.mjs';
import {digest,maxPeople,project,readOptions,requireResident,width} from './resident-wire.mjs';

const now=()=>performance.now();

export async function residentSession(raw,workers) {
  requireResident(workers!==4||cpuBudget().allowFour,'CPU_QUOTA');
  let kernel=await candidate(raw),serial=false,busy=false,committedEpoch=null;
  const stats={epochs:0,reset:0,stageMs:0,decodeMs:0,stagingBytes:0,returnBytes:0,coordinatorMs:0,lastFallback:null};
  const pool=new Pool(workers,{worker:'./resident-worker.mjs',hash:digest});
  let owner=randomUUID(),revision=null,roster=[];
  const row=new Float64Array(width);
  const shards=Array.from({length:workers},()=>({
    mirror:new Float64Array(Math.ceil(maxPeople/workers)*width),
    scratch:new Float64Array(Math.ceil(maxPeople/workers)*width*2),
    steps:new Float64Array(Math.ceil(maxPeople/workers))
  }));

  function invalidate(){
    owner=randomUUID();
    revision=null;
    roster=[];
  }

  async function rank(state,observation,options,fault) {
    const start=now();
    if(!state.h07||state.h11Cohort||observation.mode!=='h01')return null;
    const rev=observation.revision;
    const people=state.people;
    // Existing slots remain stable for appends. Reorder/removal forces a full new generation.
    const reset=revision===null||rev!==revision+1||roster.length>people.length||
      roster.some((id,i)=>id!==people[i].id);
    requireResident(people.length<=maxPeople,'CAPACITY');
    const observed=new Map(observation.people.map(o=>[o.id,o]));
    const idempotentRoster=new Set(people.map(p=>p.id));
    requireResident(people.length===observed.size&&people.length===idempotentRoster.size,'IDS');
    const rows=[];
    for(let slot=0;slot<workers;slot++){
      const {mirror,scratch,steps}=shards[slot];
      let local=0,used=0;
      for(let index=slot;index<people.length;index+=workers,local++){
        const person=people[index];
        const view=observed.get(person.id);
        requireResident(view,'OBSERVATION');
        // Inactive rows retain stale private fields until resync or reactivation.
        // The live flag gates every read of those fields.
        const opening=index>=roster.length, address=local*width, h=person.h07;
        // updateH07 is the sole writer of existing beliefs. It updates only decision.kind.
        // On opening, discontinuity, or reactivation, read all beliefs.
        const continuing=!reset&&!opening&&mirror[address]===1&&person.alive&&
          h?.steps===steps[local]+1&&h.decision;
        if(continuing)row.set(mirror.subarray(address,address+width));
        project(person,view,row,continuing?h.decision.kind:null);
        steps[local]=h?.steps??0;
        for(let field=0;field<(person.alive||reset||opening?width:1);field++){
          const column=address+field;
          const value=!person.alive&&field!==0?0:row[field];
          if(reset||opening||!Object.is(mirror[column],value)){
            mirror[column]=value;
            scratch[used++]=column;
            scratch[used++]=value;
          }
        }
      }
      const delta=scratch.slice(0,used);
      stats.stagingBytes+=delta.byteLength;
      rows.push({id:'rank-'+slot,slot,owner,revision:rev,mode:state.h07.mode,
        count:local,cost:local,reset,delta,hash:digest(delta),transfer:[delta.buffer]});
    }
    stats.stageMs+=now()-start;
    const results=await pool.batch(rows,rev,'rank',{signal:options.signal,fault});
    const decodeStart=now(),ranked=new Map();
    for(let slot=0;slot<workers;slot++){
      const buffer=results[slot];
      let offset=0;
      stats.returnBytes+=buffer.byteLength;
      for(let index=slot;index<people.length;index+=workers){
        const p=people[index],count=buffer[offset++];
        requireResident(Number.isInteger(count)&&count<=10&&count>=(p.alive?1:0)&&
          (p.alive||count===0)&&offset+count*7<=buffer.length,'RESULT_COUNT');
        if(count)ranked.set(p.id,readOptions(buffer,offset,count));
        offset+=count*7;
      }
      requireResident(offset===buffer.length,'RESULT_LENGTH');
    }
    revision=rev;
    for(let i=0;i<people.length;i++)roster[i]=people[i].id;
    roster.length=people.length;
    stats.epochs++;
    stats.reset+=+reset;
    stats.decodeMs+=now()-decodeStart;
    return ranked;
  }

  return Object.freeze({
    async run(count,options={}){
      requireResident(!busy,'BUSY');
      guard(options.signal);
      busy=true;
      const start=now(),dispatchStart=pool.stats.wall+stats.stageMs+stats.decodeMs;
      let tick=0;
      try{
        if(serial){
          const serialDraft=await reference(await kernel.save());
          serialDraft.run(count);
          guard(options.signal);
          kernel=serialDraft;
        }else{
          await kernel.run(count,0,(s,o)=>rank(s,o,options,++tick===(options.tick??1)?options.fault:null),
            ()=>guard(options.signal));
          committedEpoch=revision;
        }
      }catch(error){
        invalidate();
        await pool.close();
        if(!options.retry||options.signal?.aborted||['RESOURCE','CANCEL'].includes(error.message))throw error;
        const exact=await reference(await kernel.save());
        exact.run(count);
        guard(options.signal);
        kernel=exact;
        serial=true;
        stats.lastFallback=error.message;
      }finally{
        stats.coordinatorMs+=now()-start-(pool.stats.wall+stats.stageMs+stats.decodeMs-dispatchStart);
        busy=false;
      }
    },
    save(){requireResident(!busy,'BUSY');return kernel.save();},
    snapshot(){requireResident(!busy,'BUSY');return kernel.snapshot();},
    summary(){requireResident(!busy,'BUSY');return kernel.summary();},
    diagnostics(){
      return {route:serial?'serial fallback':'resident',queue:pool.busy?workers:0,
        active:pool.slots.filter(slot=>Boolean(slot.on)).length,workerStatus:pool.slots.map(slot=>slot.dead?'exited':slot.on?'working':'idle'),
        committedEpoch,...stats,pool:structuredClone(pool.stats)};
    },
    async close(){requireResident(!busy,'BUSY');await pool.close();invalidate();}
  });
}

// Only the explicitly forced test path can use an unaccepted candidate.
// The normal runner opens the path selected from matching measurement evidence.
export async function openResidentRoute(raw,caseName,count,calibration=[],forcedWorkers=0){
  const decision=residentRoute(caseName,count,calibration);
  const selected=forcedWorkers||decision.workers;
  if(selected)return residentSession(raw,selected);
  let kernel=await reference(raw),busy=false,revision=kernel.summary().revision;
  return Object.freeze({
    async run(ticks,{signal}={}){
      requireResident(!busy,'BUSY');
      busy=true;
      try{
        guard(signal);
        const next=await reference(await kernel.save());
        next.run(ticks);
        guard(signal);
        kernel=next;
        revision=next.summary().revision;
      }finally{busy=false;}
    },
    save(){requireResident(!busy,'BUSY');return kernel.save();},
    summary(){requireResident(!busy,'BUSY');return kernel.summary();},
    diagnostics(){return {route:'serial',reason:'PAIRED_GATE',decision,queue:0,active:0,
      workerStatus:[],committedEpoch:revision?revision-1:null};},
    async close(){}
  });
}
