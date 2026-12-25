'use strict';
const { test }=require('node:test');
const assert=require('node:assert/strict');
const { plan,firstFit }=require('../src/planner');
const source=require('../sample.json');
test('example and decision points in the demo',()=>{
 const pinned=structuredClone(source);pinned.jobs[0].pin=true;
 const cases=[[source,66,566],[pinned,32,552],[{...pinned,speed:992},32,570],[{...pinned,speed:991},28],[{...pinned,speed:819},24,559],[{...source,speed:819},58]];
 for(const [scenario,hours,seconds] of cases){
    const p=plan(scenario);
    assert.equal(p.saved,60*hours);
    if(seconds)assert.equal(p.used,seconds);
 }
 assert.equal(firstFit(source).saved,20*60);
 assert.equal(plan({...pinned,speed:512}).ok,false);
 assert.deepEqual(plan(source).queue.map(j=>j.id),['Vela','Oriole','Vector','Prism']);
});
test('reject ambiguous names in the handoff',()=>{
 for(const name of ['Atlas ','Ａtlas','At\nlas','At\u200Blas','At\u202Elas']){
   const bad=structuredClone(source);bad.jobs[1].id=name;
   assert.throws(()=>plan(bad));
 }
});
