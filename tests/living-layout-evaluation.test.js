import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateLivingUse, measureVisibility, sightlineVolumes } from '../src/living-layout-evaluation.js';

const footprint = part => ({
  position: part.position, width: part.size[0], depth: part.size[2],
  right: [1, 0], front: [0, -1]
});

test('an entry ray detects the chair back while a ray above it stays clear', () => {
  const chair = {id:'chair',role:'dining-chair',position:[0,0],size:[540,1100,500]};
  const volumes = sightlineVolumes([chair],footprint);
  const origin = {point:[0,1500],height:1550};
  const targets = [{point:[0,-1000],height:450},{point:[0,-1000],height:1500}];
  const result = measureVisibility(origin,targets,volumes);
  assert.equal(result.considered,2);
  assert.equal(result.visible,1);
  assert.deepEqual(result.blockers,[{id:'chair',rays:1}]);
});

test('a connected room route can still miss the approach to one active dining seat', () => {
  const chair = {id:'chair',role:'dining-chair',position:[0,0],size:[540,850,500]};
  const base = {parts:[chair],doors:[],windows:[],wallHeight:2700,room:{contains:()=>true},footprint};
  const blocked = evaluateLivingUse({...base,route:{accessible:[[1800,1000]]}});
  const accessible = evaluateLivingUse({...base,route:{accessible:[[0,1200]]}});
  assert.equal(blocked.diningAccess[0].reachable,false);
  assert.equal(accessible.diningAccess[0].reachable,true);
  assert.ok(blocked.penalty > accessible.penalty);
});

test('a screen is evaluated from each seat with its own viewing angle', () => {
  const sofa = {id:'sofa',role:'sofa',position:[0,2000],size:[1800,900,800]};
  const chair = {id:'reading',role:'armchair',position:[1500,0],size:[650,850,600]};
  const screen = {id:'screen',role:'television',position:[0,0],size:[1000,600,55],lift:950};
  const result = evaluateLivingUse({
    parts:[sofa,chair,screen],doors:[],windows:[],wallHeight:2700,
    room:{contains:()=>true},footprint
  });
  assert.deepEqual(result.screenViews,[
    {seat:'sofa',offAxis:0,visible:true}, {seat:'reading',offAxis:90,visible:true}
  ]);
});
test('a nearby route across a solid partition cannot certify a chair',()=>{
  const chair={id:'chair',role:'dining-chair',position:[0,0],size:[540,850,500]};
  const wall=footprint({position:[0,850],size:[4000,2000,100]});
  const result=evaluateLivingUse({parts:[chair],doors:[],windows:[],wallHeight:2700,
    room:{contains:()=>true},footprint,obstacles:[wall],route:{accessible:[[0,1200]]}});
  assert.equal(result.diningAccess[0].reachable,false);
});

test('a single open bench end records the seating order and approach path',()=>{
  const bench={id:'bench',role:'dining-bench',position:[0,0],size:[1420,850,600]};
  const result=evaluateLivingUse({parts:[bench],doors:[],windows:[],wallHeight:2700,
    room:{contains:([x])=>x>=-720},footprint,route:{accessible:[[1100,0]]}});
  assert.equal(result.diningAccess.length,2);
  assert.match(result.diningAccess[0].method,/Slide in first/);
  assert.ok(result.diningAccess.every(seat=>seat.path?.length>=2));
});
