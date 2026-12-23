import test from 'node:test';
import assert from 'node:assert/strict';
import { relativeSeparations, translateGroup } from '../src/layout-combinations.js';

const box=(x,y,width=800,depth=800)=>({position:[x,y],width,depth,right:[1,0],front:[0,-1]});

test('an overlap can be resolved by splitting the required movement between both groups',()=>{
  const sofa=box(0,0);
  const dining=box(720,0);
  const moves=relativeSeparations([sofa],[dining],[[1,0],[0,1]],{clearance:15,maxMove:350});
  assert.equal(moves.length,1);
  assert.ok(moves[0][0]>95 && moves[0][0]<100);
  const group={parts:[{id:'table',position:[720,0]},{id:'chair',position:[790,50],parent:'table'}],shapes:[dining]};
  const moved=translateGroup(group,[moves[0][0]/2,0]);
  assert.equal(moved.parts[1].parent,'table');
  assert.ok(Math.abs(moved.parts[1].position[0]-moved.parts[0].position[0]-70)<.001);
  assert.deepEqual(group.shapes[0].position,[720,0]);
});

test('separation skips a second obstacle along the same direction and respects the repair radius',()=>{
  const obstacles=[box(0,0),box(1200,0)];
  const dining=box(720,0);
  assert.deepEqual(relativeSeparations(obstacles,[dining],[[1,0]],{clearance:15,maxMove:750}),[]);
  assert.ok(relativeSeparations(obstacles,[dining],[[1,0]],{clearance:15,maxMove:1600})[0][0]>1295);
});

test('the usable-capacity frontier excludes inaccessible and dominated arrangements',async()=>{
 const { capacityFrontier }=await import('../src/layout-combinations.js');
 const plans=[
   {id:'base',lounge:6,dining:4,missing:0},
   {id:'review',lounge:9,dining:8,missing:1},
   {id:'hosting',lounge:6,dining:6,missing:0},
   {id:'wide',lounge:8,dining:5,missing:0},
   {id:'dining first',lounge:2,dining:8,missing:0}
 ];
 assert.deepEqual(capacityFrontier(plans,p=>p).map(p=>p.id),['hosting','wide','dining first']);
});
