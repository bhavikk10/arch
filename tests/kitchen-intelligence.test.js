import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import * as design from "../src/kitchen-design.js";
import { readDrawing } from "../src/drawing.js";
import { detectFigures, scopePlan } from "../src/drawing-figures.js";
import { interiorSchemes } from "../src/interior-schemes.js";
import { detectOpenings } from "../src/openings.js";
import { roomDetailLinks } from "../src/room-detail-links.js";

const layout = Object.freeze({ aisle: 1450, sink: { id: "sink" }, hob: { x: 1800, y: 2900 } });

test("an approximate shared kitchen boundary can trim run ends and retain full appliance access", () => {
  const file = new URL("../references/planner-v2/independent/cadkit-apartment.dxf", import.meta.url);
  const full = readDrawing(readFileSync(file,"utf8"));
  const { figures } = detectFigures(full);
  const figure = { id:"reviewed-apartment", role:"plan", label:"Reviewed apartment plan", bounds:full.bounds };
  const drawing = scopePlan(full,figure);
  const room = roomDetailLinks(full,figure,figures).find(item=>item.kind==="kitchen");
  const { options } = design.searchKitchenLayouts(drawing,room.bounds,{room,openings:detectOpenings(drawing)});
  assert.equal(options[0]?.caseName,"U-shaped runs");
  assert.equal(new Set(options[0].runs.map(run=>run.side)).size,3);
  const entry = room.openings[0];
  const entranceWall = options[0].runs.filter(run=>run.side==="right");
  assert.ok(entranceWall.some(run=>run.maxY<=entry.center[1]-entry.span/2));
  assert.ok(entranceWall.some(run=>run.minY>=entry.center[1]+entry.span/2));
  assert.ok(options.some(option=>option.caseName==="L-shaped runs"));
  assert.ok(options.some(option=>option.caseName==="Parallel runs"));
  for (const option of options) {
    assert.ok(option.aisle >= 1000);
    assert.ok(option.stations.prep >= 450);
    assert.ok(option.stations.water && option.stations.hob && option.stations.fridge);
  }
});

test("kitchen search uses a shorter wall span when the longest is interrupted", () => {
  const envelope = { minX: 0, maxX: 2100, minY: 0, maxY: 5400,
    faces: { left: { spans: [[0, 3050], [3350, 5400]] }, right: { spans: [] } } };
  const drawing = { paths: [], items: [] };
  const door = { kind: "door", bounds: { minX: -110, maxX: 0, minY: 470, maxY: 2610 } };
  const result = design.kitchenLayout(drawing, envelope, { openings: [door] });
  assert.ok(result);
  assert.deepEqual(result.runs.map(run => [run.side, run.minY, run.maxY]), [["left", 3350, 5400]]);
});

test("whole-floor kitchen searches for usable complete layouts around the room's door", () => {
  const bounds = { minX: 0, maxX: 4400, minY: 0, maxY: 3300 };
  const room = { id: "kitchen", bounds, contains: ([x, y]) => x >= 0 && x <= 4400 && y >= 0 && y <= 3300 };
  const drawing = { paths: [], items: [] };
  const opening = { kind: "door", bounds: { minX: 1350, maxX: 2550, minY: -110, maxY: 0 } };
  const result = design.kitchenForRoom({ drawing, room, openings: [opening], effort: "high" });
  assert.ok(result.refined>0,"free appliance positions should be refined");
  assert.ok(result?.alternatives.length > 1);
  const alternative = design.kitchenForRoom({ drawing, room, openings: [opening], effort: "high", alternative: 1 });
  for (const option of [result, alternative]) {
    for (const role of ["kitchen-worktop", "kitchen-hob", "kitchen-sink", "kitchen-fridge"]) {
      assert.ok(option.parts.some(part => part.role === role), role);
    }
    assert.ok(option.parts.every(({ bounds: box }) => box.minY >= 900 || box.maxX <= 1350 || box.minX >= 2550));
  }
  assert.notDeepEqual(result.parts.map(part => part.position), alternative.parts.map(part => part.position));
});

test("a sink-aligned linked detail fixes the fridge bay and hob on the floor plan", () => {
  const room = { id: "kitchen", bounds: { minX: 0, minY: 0, maxX: 3600, maxY: 4200 } };
  const sink = { id: "floor-sink", name: "sink", bounds: { minX: 3090, maxX: 3510, minY: 1890, maxY: 2590 } };
  const outer = { minX: 10000, minY: 10000, maxX: 13820, maxY: 14420 };
  const inner = { minX: 10110, minY: 10110, maxX: 13710, maxY: 14310 };
  const outline = ({ minX, minY, maxX, maxY }) => ({ role: "wall", closed: true,
    points: [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]] });
  const detailDrawing = { bounds: outer, paths: [outline(outer), outline(inner)],
    items: [{ ...sink, id: "detail-sink", bounds: { minX: 13200, maxX: 13620, minY: 12000, maxY: 12700 } }],
    notes: [{ text: "Space for Refrigerator", point: [10300, 10600] }, { text: "Hob", point: [12000, 14040] }],
    dimensions: [{ start: [10110, 10110], end: [10110, 10900] }] };
  const result = design.kitchenForRoom({ drawing: { items: [sink], paths: [] }, detailDrawing, room });
  assert.deepEqual(result.parts.find(part => part.role === "kitchen-fridge")?.position, [305, 395]);
  assert.deepEqual(result.parts.find(part => part.role === "kitchen-hob")?.position, [1890, 3900]);
  assert.ok(!result.parts.some(part => part.role === "kitchen-sink"));
});

const floorFixture = new URL("../.browser-checks/second-studio-input.dxf", import.meta.url);
test("the fitted floor kitchen is checked without adding duplicate appliances or cabinets", {
  skip: !existsSync(floorFixture)
}, () => {
  const full = readDrawing(readFileSync(floorFixture, "utf8"));
  const { figures } = detectFigures(full);
  const figure = figures.find(figure => figure.sheet === "F-01" && figure.role === "plan");
  const drawing = scopePlan(full, figure);
  const room = roomDetailLinks(full, figure, figures).find(room => room.kind === "kitchen");
  const result = design.kitchenForRoom({ drawing, room, openings: detectOpenings(drawing), effort: "low" });
  assert.deepEqual(result.alternatives, ["Fitted CAD kitchen"]);
  assert.deepEqual(result.parts, []);
  assert.ok(result.notes.some(note => note.includes("1168 mm")));
});

const detailFixture = new URL("../.browser-checks/studio-kitchen/normalized.dxf", import.meta.url);
test("the kitchen detail retains all three labelled bays and the measured sink and hob", {
  skip: !existsSync(detailFixture)
}, () => {
  const full = readDrawing(readFileSync(detailFixture, "utf8"));
  const figure = detectFigures(full).figures.find(figure => figure.label === "K-01 · Plan");
  const drawing = scopePlan(full, figure);
  const result = design.kitchenLayout(drawing, design.kitchenEnvelope(drawing), { openings: detectOpenings(drawing) });
  assert.deepEqual(result.tallUnits.map(unit => unit.kind).sort(), ["crockery", "fridge", "pantry"]);
  assert.equal(result.sinkRun, "right");
  assert.equal(result.hob.side, "top");
});

test("ranks distinct kitchen schemes against the brief on the same screened layout", () => {
  const timber = design.rankKitchenSchemes(layout, { direction: "warm", cabinetry: "timber" });
  const dark = design.rankKitchenSchemes(layout, { direction: "dramatic", cabinetry: "painted" });
  assert.equal(timber[0].id, "oak");
  assert.equal(dark[0].id, "graphite");
  assert.equal(timber[0].matched.length, 2);
  assert.equal(new Set(dark.map(scheme => scheme.id)).size, interiorSchemes.length);
  assert.equal(new Set(dark.map(scheme => JSON.stringify(scheme.maps))).size, interiorSchemes.length);
  assert.ok(dark.every(scheme => scheme.layout === layout));
  assert.deepEqual(design.rankKitchenSchemes({ ...layout, aisle: 420 }, {}), []);
  assert.deepEqual(design.rankKitchenSchemes(null, {}), []);
});

test("a walnut upper edit cannot move the model or change base cabinetry, and invalid finishes are ignored", () => {
  const [oak, sage] = design.kitchenSchemes(layout);
  const applied = design.kitchenFinishes(oak, { upper: "europeanWalnut", base: "tile", hardware: "brass" });
  assert.equal(applied.layout, layout);
  assert.equal(applied.upperFinish.map, "europeanWalnut");
  assert.equal(applied.baseFinish.map, oak.maps.front);
  assert.equal(applied.finishes.handle, 0xb09261);
  assert.equal(design.kitchenFinishes(sage, {}).upperFinish.map, "plaster");
  assert.equal(oak.maps.front, "oak");
});

test("the bare first-floor kitchen checks both corner fridge approaches and offers fitted storage options", {
  skip: !existsSync(floorFixture)
}, () => {
  const full = readDrawing(readFileSync(floorFixture, "utf8"));
  const { figures } = detectFigures(full);
  const figure = figures.find(figure => figure.label === "First floor plan");
  const drawing = scopePlan(full, figure);
  const room = roomDetailLinks(full, figure, figures).find(room => room.kind === "kitchen");
  const input = {drawing, room, openings:detectOpenings(drawing), effort:"high"};
  const original = design.kitchenForRoom(input);
  assert.equal(original.alternatives[0],"Fitted CAD kitchen");
  assert.ok(original.alternatives.includes("Closed storage and display shelf"));
  assert.deepEqual(original.parts, []);
  assert.ok(original.notes.some(note => note.includes("1168 mm")));
  for (const label of ["Open shelf","Wall cabinet"]) {
    const index=original.alternatives.indexOf(label);
    assert.ok(index>0);
    const option = design.kitchenForRoom({...input,alternative:index});
    assert.deepEqual(option.parts.map(part => part.label), [label]);
  }
  const paired=design.kitchenForRoom({...input,alternative:original.alternatives.indexOf("Closed storage and display shelf")});
  assert.deepEqual(paired.parts.map(part=>part.label),["Wall cabinet","Open shelf"]);
  assert.notDeepEqual(paired.parts[0].position,paired.parts[1].position);
  // Free a measured cabinet footprint and verify that the candidate generator
  // can use the newly available wall while preserving the appliance positions.
  const cabinets=drawing.items.filter(item=>item.name==="Kitchen base cabinets");
  const hasPrepOption=cabinets.some(cabinet=>{
    const modified={...drawing,items:drawing.items.filter(item=>item!==cabinet)};
    return design.kitchenForRoom({...input,drawing:modified}).alternatives.includes("Additional prep counter");
  });
  assert.ok(hasPrepOption);
});
