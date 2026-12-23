import assert from "node:assert/strict";
import test from "node:test";
import { presentationDecisions, presentationDisplay, presentationLight, presentationFinish, presentationWallFinish, decoratedV3 } from "../src/living-presentation.js";

const item = (id, kind, width, depth, extra = {}) =>
  ({id, kind, size:{width, depth}, bounds:{minX:0,minY:0,maxX:width,maxY:depth}, ...extra});
const dimensions = { sofa_03:[2730,930], sofa_02:[1810,820], dining_table:[2260,1390],
  "studio-dining-oak-table":[1728,864], modern_coffee_table_01:[1050,650], coffee_table_round_01:[720,720] };
const asset = id => dimensions[id] && {size:{width:dimensions[id][0]/1000,depth:dimensions[id][1]/1000}};

test("chair trace distinguishes measured fit fallback, CAD preservation and a scoped approval",()=>{
  const chair=item("T:chair:1","chair",432,350);
  const lookup=id=>({"trial-v3-10":{width:.541,depth:.594},"interior_38785":{width:.490,depth:.471}}[id]
    ? {size:{"trial-v3-10":{width:.541,depth:.594},"interior_38785":{width:.490,depth:.471}}[id]} : undefined);
  const trace=options=>presentationDecisions([chair],{mode:"v3-trial",lookup,...options})[chair.id];
  assert.equal(trace().requested,"trial-v3-10");
  assert.equal(trace().assetId,"interior_38785");
  assert.equal(trace().status,"fallback");
  assert.equal(trace({approvedIds:[chair.id]}).assetId,"trial-v3-10");
  assert.equal(trace({approvedIds:[chair.id],protectedIds:new Set([chair.id])}).status,"preserved");
});

test("the decorated room reuses the pendant quote ID and uses one dome on a fitting CAD support",()=>{
  const pendant={id:"residential:room:pendant",role:"pendant",position:[120,260],lift:1700,
    quote:{kind:"lighting",name:"Opal dining pendant"}};
  const table={...item("side","side table",480,460),modelCenter:[65,80],height:505};
  const parts=decoratedV3([pendant],[table],"room",()=>({size:{width:.446,height:.528,depth:.446}}));
  assert.equal(parts.length,2);
  assert.equal(parts[0].id,pendant.id);
  assert.equal(parts[0].assetId,"studio-lighting-pendant");
  assert.equal(parts[0].quote.name,"Brass dining pendant");
  assert.deepEqual(parts[1].position,table.modelCenter);
  assert.equal(parts[1].lift,505);
  assert.equal(parts[1].supportId,"side");
});

test("finish sets swap wall and floor together and exclude neighboring walls", () => {
  const oak = presentationFinish("oak-ivory"), stone = presentationFinish("stone-clay");
  assert.notEqual(oak.floor.map,stone.floor.map);
  assert.notEqual(oak.wall.map,stone.wall.map);
  assert.equal(presentationFinish("original"),null);
  const room = { contains: ([x,y]) => x > 0 && x < 4000 && y > 0 && y < 4900 };
  const records = [{room,finish:oak}];
  assert.equal(presentationWallFinish([[0,100],[0,4800]],records),oak.wall);
  assert.equal(presentationWallFinish([[-500,100],[-500,4800]],records),undefined);
});

test("fits display choices to measured footprints and respects explicit or locked CAD models", () => {
  const items = [item("live","sofa",1980,870),item("locked","sofa",1980,870),
    item("custom","sofa",1980,870),item("too-small","sofa",800,550)];
  const selected = presentationDisplay(items,{mode:"curated", lookup:asset, protectedIds:new Set(["locked","custom"])});
  assert.deepEqual(Object.keys(selected),["live"]);
  assert.equal(selected.live.assetId,"sofa_02");
  assert.deepEqual(presentationDisplay(items,{mode:"current",lookup:asset}),{});
});

test("compares asset upgrades under fixed lighting before introducing the revised recipe", () => {
  const items = [item("table","dining table",1728,864)];
  const curated = presentationDisplay(items,{mode:"curated",lookup:asset});
  const upgraded = presentationDisplay(items,{mode:"upgraded",lookup:asset});
  const automatic = presentationDisplay(items,{mode:"automatic",lookup:asset});
  assert.equal(curated.table.assetId,"dining_table");
  assert.equal(upgraded.table.assetId,"studio-dining-oak-table");
  assert.deepEqual(automatic,upgraded);
  assert.equal(presentationLight("upgraded"),undefined);
  assert.equal(presentationLight("automatic"),"living-presentation");
});

test("the local trial prefers a compatible model and falls back outside its fit range", () => {
  const models = id => id === "trial-v3-01" ? {size:{width:2.36,depth:.944}} : asset(id);
  const matched = presentationDisplay([item("wide","sofa",2120,900),item("compact","sofa",1420,820)],
    { mode:"v3-trial", lookup:models });
  assert.equal(matched.wide.assetId,"trial-v3-01");
  assert.equal(matched.compact.assetId,"sofa_02");
  assert.equal(presentationLight("v3-trial"),presentationLight("automatic"));
});
