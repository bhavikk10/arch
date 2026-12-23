import test from "node:test";
import assert from "node:assert/strict";
import { auditFloorFurniture, searchLayouts } from "../src/layout-search.js";

test("all effort modes accept only passing candidates and can retain the same best passing result", () => {
  const candidates=Array.from({length:100},(_,i)=>({key:i,family:i%8}));
  for (const effort of ["low","medium","high"]) {
    const result=searchLayouts({candidates,effort,evaluate(candidate) {
      return candidate.key<=25 ? {value:candidate.key,score:candidate.key} : null;
    }});
    assert.equal(result.options[0],25);
  }
});

test("whole-floor audit flags a collision between two rooms and ignores overlaps within one assembly", () => {
  const a={roomId:"living",position:[0,0],width:1800,depth:800,label:"Sofa"};
  const b={roomId:"hall",position:[700,120],angle:30,width:600,depth:580,label:"Bench"};
  assert.deepEqual(auditFloorFurniture([a,{...a,label:"Cushion"},b]).map(x=>x.items),[["Sofa","Bench"],["Cushion","Bench"]]);
  assert.deepEqual(auditFloorFurniture([a,{...b,position:[1800,0]}]),[]);
});

test("trace separates duplicates from failed and surviving candidates",()=>{
 const events=[];
 const result=searchLayouts({candidates:[1,1,2,3,4].map(key=>({key})),effort:"low",trace:e=>events.push(e),evaluate:({key})=>key===2?{reason:"door"}:{score:key,value:key}});
 assert.deepEqual(result.options,[4]);
 assert.equal(events.at(-1).duplicates,1);
 assert.equal(events.at(-1).passing,3);
 assert.equal(events.find(e=>e.outcome==="failed").reason,"door");
});

test("room search diagnostics retain per-check counts without keeping candidate geometry", async () => {
  const { collectLayoutDiagnostics } = await import("../src/layout-search.js");
  const diagnostic = collectLayoutDiagnostics();
  const input = {
    candidates: [1, 1, 2, 3, 4].map(key => ({ key, payload: "large geometry" })),
    effort: "low",
    evaluate: ({ key }) => key === 2 ? { reason: "door" } : { score: key, value: key }
  };
  assert.deepEqual(searchLayouts({ ...input, trace: diagnostic.trace, stageName: "living" }), searchLayouts(input));
  const [stage] = diagnostic.stages;
  assert.equal(stage.name, "living");
  assert.equal(stage.checked, 4);
  assert.equal(stage.duplicates, 1);
  assert.equal(stage.passing, 3);
  assert.equal(stage.distinct, 3);
  assert.equal(stage.selected, 1);
  assert.deepEqual({ ...stage.failures }, { door: 1 });
  assert.ok(!JSON.stringify(stage).includes("large geometry"));
});
