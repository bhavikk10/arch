import test from 'node:test';
import assert from 'node:assert/strict';
import {solve} from '../solver/server.mjs';
import {refine} from '../src/optimise.js';
test('CP-SAT avoids incompatible choices and returns distinct feasible alternatives',async()=>{
 const r=await solve({scores:[[10,8],[9,3]],blocked:[[0,0,1,0]],limit:4});
 assert.deepEqual(r.solutions,[[1,0],[0,1],[1,1]]);
});
test('continuous search adjusts off-grid positions',()=>{
 const r=refine([0,0],([x,y])=>-((x-132.7)**2)-(y+45.2)**2,240,120);
 assert.ok(r.score> -1);
});
import {optimiseFloor} from '../src/floor-layout-options.js';
test('floor CP-SAT swaps the less preferred room when the winners overlap',async()=>{
 const rooms=['a','b'].map((id,k)=>({id,options:[0,1].map(i=>({items:[{roomId:id,position:[i*(k?2000:-2000),0],width:600,depth:600}]}))}));
 const plans=await optimiseFloor(rooms,'high',[],solve);
 assert.equal(plans.length,3);
 assert.ok(plans.every(p=>p.solver==='CP-SAT'&&!p.conflicts.length));
 assert.equal(plans[0].score,-1);
});
test('independent anchor problems retain feasible alternatives when another anchor fails',async()=>{
 const {batch}=await solve({batch:[{scores:[[1],[]]},{scores:[[1,2],[1]],blocked:[[0,1,1,0]]}]});
 assert.deepEqual(batch.map(r=>r.solutions),[[],[[0,0]]]);
});
test('portfolio keeps the strongest layout and rewards different features',async()=>{
 const r=await solve({portfolio:[[10,['a']],[9.99,['a']],[9.98,['b']]],limit:2});
 assert.deepEqual(r.indices,[0,2]);
});
import {searchLayouts} from '../src/layout-search.js';
test('room refinement rebuilds from surviving families and rechecks every move',()=>{
 const result=searchLayouts({candidates:[0,1],evaluate:x=>x>4?null:{key:x%2,value:x,score:x},rebuild:function*(x){yield x+2;yield 10}});
 assert.equal(result.options[0],4);
 assert.ok(result.refined>0);
});

test('an interactive anchor batch rejects when its process deadline expires',async()=>{
 await assert.rejects(solve({batch:[],deadlineMs:1}),error=>error.killed===true);
});

test('a spent batch budget preserves one result slot per anchor',async()=>{
 const {batch}=await solve({seconds:0,batch:[{scores:[[1]]},{scores:[[2]]}]});
 assert.deepEqual(batch.map(entry=>entry.solutions),[[],[]]);
});
