import test from 'node:test';
import assert from 'node:assert/strict';
import {sizes,rankModels,profiles,allocate} from '../src/furniture-domains.js';
import {fitPlannedModel} from '../src/asset-library.js';
import {Box3, BoxGeometry, Group, Mesh, Vector3} from 'three';
test('size domains preserve joint dimensions and exclude rejected assets',()=>{
 assert.ok(sizes('desk').some(([w,,d])=>w<=850&&d<=400));
 assert.ok(profiles.size>80);
 const p={role:'armchair',size:[750,850,750]};
 const records=['good','bad','large'].map((id,i)=>({id,label:id,kinds:['armchair'],size:{width:i===2?2:.75,height:.85,depth:.75},review:{status:i===1?'rejected':'approved'},frontAxis:'+Z',mount:'floor',license:'CC0'}));
 assert.deepEqual(rankModels(p,records,{bad:1,large:1}).map(x=>x.id),['good']);
});

test("planning resolves roles to functional families and keeps authored shape evidence", async () => {
 const { furnitureFamily, livingCapacity, localFootprintBoxes }=await import("../src/furniture-domains.js");
 assert.equal(furnitureFamily({role:"dining-chair"}).operation.pullbackMm,450);
 assert.equal(furnitureFamily({role:"media-console"}).function,"media");
 assert.equal(furnitureFamily({role:"desk-chair"}).function,"work");
 assert.equal(livingCapacity({role:"sofa",size:[2000,850,850]}),3);
 assert.equal(livingCapacity({role:"armchair"}),1);
 assert.deepEqual(localFootprintBoxes({role:"sofa",assetId:"curated-scheme-005-01"}),
   [[0,-.19,1,.62],[.35,.31,.30,.38]]);
 assert.deepEqual(localFootprintBoxes({role:"sofa",assetId:"unknown"}),[[0,0,1,1]]);
 assert.ok(sizes("nightstand").length>0);
});

test("a sideways catalogue front ranks and renders in the reserved furniture envelope", () => {
 const part={role:"armchair",size:[720,850,850]};
 const record={id:"sideways",label:"Armchair",kinds:["armchair"],size:{width:.85,height:.85,depth:.72},
  review:{status:"approved"},frontAxis:"+X",mount:"floor",license:"CC0"};
 assert.equal(rankModels(part,[record],{sideways:1})[0]?.id,"sideways");
 const group=new Group();
 group.add(new Mesh(new BoxGeometry(.85,.85,.72)));
 fitPlannedModel(group,record.size,part.size,record.frontAxis);
 const front=new Vector3(1,0,0).applyQuaternion(group.quaternion);
 assert.ok(front.distanceTo(new Vector3(0,0,1))<1e-9);
 const size=new Box3().setFromObject(group).getSize(new Vector3());
 assert.ok(size.distanceTo(new Vector3(.72,.85,.85))<1e-6);
 assert.throws(()=>fitPlannedModel(group,{...record.size,width:1.25},part.size,record.frontAxis),/loaded model dimensions/i);
});

test("visual matching can substitute a licensed nightstand while retaining the plan and explicit edits",async()=>{
 const original={id:"bedside",role:"bedside",assetId:"studio-open-nightstand",position:[200,300],
   width:340,height:516,depth:340,angle:90};
 const search=async()=>[{assetIds:["studio-drum-table"],score:1}];
 const result={pieces:[original]};
 await allocate([{result}],{},search);
 assert.equal(result.pieces[0].assetId,"studio-drum-table");
 assert.deepEqual(result.pieces[0].position,original.position);
 assert.equal(result.pieces[0].width,original.width);
 assert.equal(result.pieces[0].angle,original.angle);
 assert.equal(JSON.parse(JSON.stringify(result)).pieces[0].visualProxy.frontAxis,"+Z");
 const edited={pieces:[original]};
 await allocate([{result:edited}],{edits:{bedside:{yaw:15}}},search);
 assert.equal(edited.pieces[0].assetId,original.assetId);
});
