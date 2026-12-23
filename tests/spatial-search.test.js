import test from 'node:test';
import assert from 'node:assert/strict';
import {explore,diverse} from '../src/spatial-search.js';
test('repair can cross a lower scoring intermediate and preserve different families',()=>{
 const out=explore({seeds:[0],key:String,expand:x=>[x+1,x],evaluate:x=>({x,score:x===2?10:-x}),family:r=>r.x%2,budget:6,width:3});
 assert.equal(out.best[0].x,2);
 assert.equal(out.checked,6);
 assert.deepEqual(diverse([2,4,1],x=>x%2),[2,1,4]);
});
