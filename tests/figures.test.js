import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readDrawing } from "../src/drawing.js";
import { detectFigures, scopePlan, suggestCeiling, defaultCeiling } from "../src/drawing-figures.js";
import { kitchenEnvelope, kitchenLayout, kitchenSchemes, roomWallShell } from "../src/kitchen-design.js";
import { interiorSchemes } from "../src/interior-schemes.js";

const line = (id, a, b, layer = "WALL") => ({ id, points: [a, b], layer, role: layer === "WALL" ? "wall" : "linework" });
const loop = (x, y, w, h, id, layer = "WALL") => ({ ...line(id, [x, y], [x + w, y], layer), closed: true,
  points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
const room = [loop(0, 0, 2920, 3960, "exterior"), loop(110, 110, 2700, 3740, "interior")];
const notes = [
  { id: "plan", point: [800, -320], text: "PLAN" },
  { id: "el", point: [6200, -320], text: "ELEVATION AA" },
  { id: "ceiling", point: [6200, 2910], text: "False-Ceiling" }
];
const drawing = {
  paths: [...room, loop(5600, 0, 3200, 2900, "elevation"),
    loop(-950, -1100, 11000, 5900, "sheet", "sheet"), line("annotation", [500, 500], [9900, 500], "DIM")],
  items: [{ id: "sink", kind: "unknown", name: "sink4", origin: [2400, 2400],
    bounds: { minX: 2220, minY: 1900, maxX: 2660, maxY: 2700 }, paths: [] }],
  notes, dimensions: [{ id: "height", start: [5800, 0], end: [5800, 2794], text: "<> / as per site" }],
  viewBounds: { minX: -950, minY: -1100, maxX: 10050, maxY: 4800 }, wallLayers: ["WALL"], omissions: []
};

test("a unit override does not turn the sample plan into separate drawing figures", () => {
  const sample = readFileSync(new URL("../public/sample-room.dxf", import.meta.url), "utf8");
  assert.equal(detectFigures(readDrawing(sample, 1)).requiresReview, false);
});

test("full-size inserted detail drawings get their own review bounds with unconfirmed roles", () => {
  const details = [0, 4500, 9000].map((offset, index) => ({ id: `detail-${index}`, layer: "DIM", paths: Array.from({ length: 30 }),
    bounds: { minX: offset, minY: 0, maxX: offset + 3500, maxY: 2500 } }));
  const result = detectFigures({ ...drawing, notes: [], paths: [], items: [], referenceBlocks: details });
  assert.equal(result.requiresReview, true);
  assert.deepEqual(result.figures.map(figure => [figure.blockId, figure.role]), details.map(item => [item.id, "unknown"]));
});

test("named model-space views get distinct roles and only the selected plan contributes geometry", () => {
  const result = detectFigures(drawing);
  assert.equal(result.requiresReview, true);
  const plan = result.figures.find(figure => figure.role === "plan");
  const elevation = result.figures.find(figure => figure.role === "elevation");
  assert.equal(plan.label, "Plan");
  assert.equal(elevation.label, "Elevation AA");
  const scope = scopePlan(drawing, plan);
  assert.deepEqual(scope.paths.map(path => path.id), ["exterior", "interior"]);
  assert.deepEqual(scope.items.map(item => item.id), ["sink"]);
  assert.equal(scope.bounds.maxX - scope.bounds.minX, 2920);
  assert.equal(suggestCeiling(drawing, [elevation]).value, 2794);
  assert.equal(suggestCeiling(drawing, [elevation]).siteCheck, true);
  assert.equal(suggestCeiling(drawing, []).value, defaultCeiling);
});

test("furnishing styles share the same checked layout and fixed sink but change the finishes", () => {
  const { figures } = detectFigures(drawing);
  const scope = scopePlan(drawing, figures.find(figure => figure.role === "plan"));
  const envelope = kitchenEnvelope(scope);
  assert.equal(envelope.maxX - envelope.minX, 2700);
  const layout = kitchenLayout(scope, envelope, { confirmedSink: true });
  assert.equal(layout.sink.id, "sink");
  assert.equal(layout.aisle, 1480);
  assert.ok(layout.runs.every(run => run.maxX <= envelope.maxX && run.minX >= envelope.minX));
  const schemes = kitchenSchemes(layout);
  assert.equal(schemes.length, interiorSchemes.length);
  assert.equal(new Set(schemes.map(({ maps }) => [maps.front, maps.worktop, maps.floor, maps.backsplash].join("/"))).size, interiorSchemes.length);
  assert.ok(schemes.every(scheme => scheme.layout === layout));
  const [first, second] = schemes;
  assert.equal(first.layout, second.layout);
  assert.notEqual(first.finishes.front, second.finishes.front);
});

test("a small kitchen switches to a single cabinet run instead of blocking the aisle", () => {
  const envelope = { minX: 0, maxX: 1850, minY: 0, maxY: 3200 };
  const layout = kitchenLayout({ paths: [], items: [], dimensions: [] }, envelope);
  assert.equal(layout.runs.length, 1);
  assert.equal(layout.aisle, 1240);
});

test("labelled appliance bays and the back-wall hob adapt the case to the measured kitchen plan", () => {
  const scoped = scopePlan(drawing, { bounds: { minX: 0, minY: 0, maxX: 2920, maxY: 3960 } });
  scoped.notes = [
    { text: "Space for Refrigerator", point: [220, 600] },
    { text: "Crockery Tall Unit with Glass Shutter", point: [2570, 490] },
    { text: "Tall Unit / Pantry Unit", point: [2550, 990] },
    { text: "Cooking Hob with Chimney above", point: [1350, 3610] }
  ];
  scoped.dimensions = [
    { start: [110, 110], end: [110, 1010] }, { start: [2810, 110], end: [2810, 560] },
    { start: [2810, 580], end: [2810, 1190] }
  ];
  const result = kitchenLayout(scoped, kitchenEnvelope(scoped));
  assert.equal(result.caseName, "U-shaped runs");
  assert.deepEqual(result.tallUnits.map(unit => unit.kind).sort(), ["crockery", "fridge", "pantry"]);
  assert.equal(result.runs.find(run => run.side === "left").minY, 1010);
  assert.equal(result.runs.find(run => run.side === "right").minY, 1190);
  assert.equal(result.sinkRun, "right");
  assert.equal(result.hob.side, "top");
  assert.equal(result.aisle, 1480);
});

test("unlabelled separate rectangles require review and nested outlines leave the room empty inside", () => {
  const source = { ...drawing, paths: [...room, loop(5600, 0, 3200, 2900, "second")], notes: [] };
  const result = detectFigures(source);
  assert.equal(result.requiresReview, true);
  assert.ok(result.figures.every(figure => figure.role === "unknown"));
  const scoped = scopePlan(source, { bounds: { minX: 0, minY: 0, maxX: 2920, maxY: 3960 } });
  const shell = roomWallShell(scoped, kitchenEnvelope(scoped));
  assert.equal(shell.paths.length, 4);
  assert.equal(shell.skip.size, 2);
  assert.ok(shell.paths.every(points => Math.max(...points.map(point => point[0])) <= 110
    || Math.min(...points.map(point => point[0])) >= 2810 || Math.max(...points.map(point => point[1])) <= 110
    || Math.min(...points.map(point => point[1])) >= 3850));
});

test("an explicit ceiling dimension outranks a larger slab dimension and furnishing rejects a blocked aisle", () => {
  const source = { ...drawing, dimensions: [...drawing.dimensions,
    { start: [5800, 0], end: [5800, 3200], text: "Floor to structure" },
    { start: [5800, 0], end: [5800, 2780], text: "Floor to ceiling" }] };
  const elevation = detectFigures(source).figures.find(figure => figure.role === "elevation");
  assert.equal(suggestCeiling(source, [elevation]).value, 2780);
  const plan = detectFigures(source).figures.find(figure => figure.role === "plan");
  const scoped = scopePlan(source, plan);
  const envelope = kitchenEnvelope(scoped);
  scoped.paths.push(line("wall in aisle", [1300, 950], [1350, 3100]));
  assert.equal(kitchenLayout(scoped, envelope), null);
});
test("labels a second-floor furniture plan and joins separated wall runs under its title", () => {
  const wall = (id, x) => ({ id, role: "wall", layer: "A-Wall", closed: true,
    points: [[x, 0], [x + 2200, 0], [x + 2200, 6000], [x, 6000]] });
  const drawing = { viewBounds: { minX: 0, minY: -400, maxX: 4700, maxY: 6000 },
    paths: [wall("a", 0), wall("b", 2500)], notes: [
      { id: "title", text: "SECOND FLOOR PLAN (Furniture Layout)", point: [200, -400] }
    ] };
  const { figures } = detectFigures(drawing);
  assert.equal(figures[0].label, "Second floor plan (furniture layout)");
  assert.equal(figures[0].bounds.maxX, 4700);
});
