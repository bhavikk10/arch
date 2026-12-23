import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveDesignBrief,rankDesignCases,matchDesignReferences,nativeCandidate} from '../src/coordinated-design.js';
import {applyCoordinatedChanges} from '../src/coordinated-options.js';

const room={kind:'living',bounds:{minX:0,minY:0,maxX:4200,maxY:8600}};
test('explicit choice, text and visual evidence enter the same deterministic brief',async()=>{
  const requests=[];
  const matches=await matchDesignReferences('walnut',[
    {image:'room-a'},{image:'room-b'},{image:'object',objectsOnly:true}
  ],async request=>{
    requests.push(request);
    return {results:request.type==='scheme'?[{id:'scheme-scheme-005',score:.82}]:
      [{assetIds:['local-81f1051420a69fe68441'],score:.88}]};
  });
  assert.equal(requests.filter(r=>r.type==='scheme').length,3);
  assert.equal(requests.filter(r=>r.type==='asset').length,4);
  assert.equal(matches.assets['local-81f1051420a69fe68441'],.88);
  const brief=resolveDesignBrief({text:'mid-century olive walnut',semantic:matches,budget:'essential'},room,{'cad-obj':{}});
  assert.equal(rankDesignCases(brief)[0].id,'walnut');
  assert.equal(brief.budget,'essential');
  assert.deepEqual(brief.lockedIds,['cad-obj']);
  assert.equal(rankDesignCases({...brief,chosen:'amber'})[0].id,'amber');
});
test('automatic choices reject wrong roles and defective catalogue assets',()=>{
  assert.equal(nativeCandidate('local-17271ff5d5d9965cf75b','coffee-table'),false);
  assert.equal(nativeCandidate('curated-living-v3-03','sofa'),false);
  assert.equal(nativeCandidate('curated-living-v3-01','sofa'),true);
});
test('a targeted replacement retains component ID and respects locks',()=>{
  const part={id:'room:coffee',role:'coffee-table',assetId:'curated-living-v3-05',quote:{kind:'furniture'}};
  const replacement={assetId:'curated-living-v3-06',size:[920,448,680]};
  const [changed]=applyCoordinatedChanges([part],{[part.id]:replacement});
  assert.equal(changed.id,part.id);
  assert.equal(changed.assetId,replacement.assetId);
  assert.equal(changed.quote.kind,'furniture');
  assert.equal(applyCoordinatedChanges([{...part,locked:true}],{[part.id]:replacement})[0].assetId,part.assetId);
});
