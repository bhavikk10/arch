import test from 'node:test';
import assert from 'node:assert/strict';
import {seatPatterns} from '../src/dining-capacity.js';
test('eight seats can use table ends or four per side',()=>{
 const p=seatPatterns(2340,1020,460,8);
 assert.deepEqual(p.map(x=>x.ends.length),[0,2]);
 assert.ok(p.every(x=>2*x.offsets.length+x.ends.length===8));
 assert.equal(seatPatterns(1500,750,541,8).length,0);
 assert.equal(seatPatterns(1800,900,460,5).length,2);
});

test('a wall end excludes the inaccessible end chair and a bench contributes its own capacity', async()=>{
  const { diningSeatArrangements } = await import('../src/dining-capacity.js');
  const wall = diningSeatArrangements(1800, 900, 460, 5, { blockedEnd: 1 });
  assert.ok(wall.length > 0);
  assert.ok(wall.every(layout => layout.ends.every(end=>end!==1) &&
    layout.sides.flatMap(side=>side.offsets).length+layout.ends.length===5));
  const bench = diningSeatArrangements(1900, 900, 460, 6, { benchWidth:1650 });
  assert.ok(bench.some(layout => layout.benchSeats===3 && layout.sides[0].side===1 &&
    layout.sides[0].offsets.length===3 && layout.ends.length===0));
  assert.deepEqual(diningSeatArrangements(1200,750,460,8,{benchWidth:1050}),[]);
});
