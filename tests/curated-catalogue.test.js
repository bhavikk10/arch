import test from "node:test";
import assert from "node:assert/strict";
import { curatedAssets, curatedSchemes, resolveSchemeAddition } from "../src/curated-catalogue.js";
test("catalogue retains scheme membership while shared payloads resolve once",()=>{
 assert.equal(curatedAssets.length,157);
 assert.equal(new Set(curatedAssets.map(a=>a.id)).size,157);
 assert.equal(new Set(curatedAssets.map(a=>a.hash)).size,149);
 for(const scheme of Object.values(curatedSchemes)){
  assert.equal(new Set(scheme.membership).size,scheme.inventory.files);
  assert.ok(scheme.finish.surfaces.main_floor && scheme.finish.surfaces.remaining_walls);
 }
});
test("optional support resolver omits undersized or locked supports",()=>{
 const addition={id:"bowl",support:"coffee table"};
 const lookup=()=>({size:{width:.13,depth:.12,height:.07}});
 const support={id:"t",kind:"coffee table",bounds:{minX:0,minY:0,maxX:300,maxY:300},size:{width:300,depth:300}};
 assert.equal(resolveSchemeAddition(addition,[support],lookup).support.id,"t");
 assert.ok(resolveSchemeAddition(addition,[{...support,locked:true}],lookup).reason);
 assert.ok(resolveSchemeAddition(addition,[{...support,size:{width:180,depth:180}}],lookup).reason);
});
