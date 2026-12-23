import test from 'node:test';
import assert from 'node:assert/strict';
import {unifiedAssets,retrieveAssets} from '../src/unified-catalogue.js';
import {assetCatalog,getLibraryAsset} from '../src/asset-library.js';
const candidate=(id,width,status='approved')=>({id,label:'Walnut coffee table',kinds:['coffee table'],roomTypes:['living'],size:{width,depth:.6},frontAxis:'+Z',mount:'floor',review:{status},attributes:{},schemeMemberships:[]});
test('retrieval enforces fit and approval before text ranking',()=>{
 const records=[candidate('large',2),candidate('fit',1),candidate('unreviewed',.8,'provisional'),{...candidate('unknown',.8),frontAxis:null}];
 assert.deepEqual(retrieveAssets({query:'walnut',maxWidth:1.2,roomType:'living'},records).map(a=>a.id),['fit']);
});
test('duplicate records do not multiply shortlist choices',()=>{
 assert.equal(retrieveAssets({},[candidate('a',1),{...candidate('b',1),exactDuplicateOf:'a'}]).length,1);
});
test('unified records are discoverable through the existing loader identity',()=>{
 for(const a of unifiedAssets.filter(a=>!a.review.status.includes('rejected'))){assert.ok(getLibraryAsset(a.id),a.id);}
 assert.equal(new Set(assetCatalog.map(a=>a.id)).size,assetCatalog.length);
 for(const a of unifiedAssets){assert.match(a.version,/^[a-f0-9]{12}$/);assert.ok(['approved','provisional','rejected'].includes(a.review.status));}
});
