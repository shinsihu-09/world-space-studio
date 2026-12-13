import test from 'node:test';
import assert from 'node:assert/strict';
import {rankH07} from './out-resident/cognition.mjs';
import {K,read} from './base.mjs';
import {makeRankInput,packOptions,project,readOptions,updateRankInput,width} from './resident-wire.mjs';
import {cpuBudget,residentRoute} from './resident-route.mjs';

const world=(await K.restore(read('100-normal'))).snapshot();
const person=world.life.cognition.people.find(p=>p.alive);
const body=world.life.people.find(p=>p.id===person.id);
const site=world.life.sites.find(s=>s.id===body.cellId);
const neighbor=world.life.sites.find(s=>s.id!==body.cellId);
const ordinary={id:person.id,cellId:site.id,ageDays:body.ageDays,school:site.school,waterM3:body.waterM3,
  foodKgC:body.foodKgC,localWaterM3:site.waterM3,localFoodKgC:site.foodKgC,risk:site.risk,
  neighbor:{cellId:neighbor.id,risk:neighbor.risk},cash:10,fee:1,foodLotPrice:1,jobOffer:{open:true,wage:2}};

test('rank inputs and replies preserve exact values across mode, omission, null, and movement',()=>{
  const replica=makeRankInput(),row=new Float64Array(width),wire=new Float64Array(71);
  const omitted={...ordinary};
  delete omitted.cash;
  delete omitted.fee;
  delete omitted.foodLotPrice;
  delete omitted.jobOffer;
  const cases=[ordinary,omitted,{...ordinary,cash:null,neighbor:null,risk:null,localWaterM3:null},
    {...ordinary,cellId:neighbor.id,neighbor:{cellId:site.id,risk:0},risk:-0,foodKgC:-0,jobOffer:{open:false}}];
  for(const mode of ['rule','learned','adaptive']){
    for(const observation of cases){
      project(person,observation,row);
      updateRankInput(replica,row,0);
      const expected=rankH07(person,observation,mode);
      const options=rankH07(replica.p,replica.o,mode);
      assert.deepEqual(options,expected);
      assert.equal(packOptions(wire,0,options),1+options.length*7);
      assert.deepEqual(readOptions(wire,1,wire[0]),expected);
    }
  }
});

test('producer refreshes the sole changed belief and keeps prior slots intact',()=>{
  const replica=makeRankInput(),row=new Float64Array(width);
  project(person,ordinary,row);
  const next=structuredClone(person);
  next.h07.belief.seekFood.success++;
  next.h07.belief.seekFood.value=.05;
  project(next,ordinary,row,'seekFood');
  updateRankInput(replica,row,0);
  assert.deepEqual(rankH07(replica.p,replica.o,'adaptive'),rankH07(next,ordinary,'adaptive'));
  assert.throws(()=>project(person,{...ordinary,marketQuotes:[]},row),/UNSUPPORTED_INPUT/);
  assert.throws(()=>project(person,{...ordinary,cellId:'C'},row),/UNSUPPORTED_CELL/);
});

test('the automatic route requires accepted evidence on this host',()=>{
  assert.equal(residentRoute('100-normal',12).path,'serial');
  const cpu=cpuBudget();
  if(cpu.quota===null||cpu.quota<5)assert.equal(cpu.allowFour,false);
});
