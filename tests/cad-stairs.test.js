import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { recogniseCadStairs } from "../src/cad-stairs.js";
import { readDrawing } from "../src/drawing.js";
import { detectFigures, containsPoint } from "../src/drawing-figures.js";

const line = (id, points, layer = "A-STAIR") => ({ id, layer, points, closed: false });

test("unannotated treads retain their measured footprint without an assumed ascent", () => {
  const paths = [0, 250, 500, 750].map(y => line(`t${y}`, [[-300, y], [500, y]]));
  const [stairs] = recogniseCadStairs(paths);
  assert.equal(stairs.stairDirection, "unknown");
  assert.equal(stairs.stairSteps.length, 3);
  assert.ok(stairs.stairSteps.every(step => step.rise === null));
  assert.deepEqual(stairs.bounds, { minX: -300, minY: 0, maxX: 500, maxY: 750 });
});

test("a DN annotation at the start of a straight run gives negative relative elevations", () => {
  const paths = [0, 250, 500, 750].map(y => line(`t${y}`, [[-300, y], [500, y]]));
  const [stairs] = recogniseCadStairs(paths, [{ point: [100, -65], text: "DN", kind: "text" }]);
  assert.equal(stairs.stairDirection, "down");
  assert.ok(stairs.stairSteps[0].rise < 0);
  assert.ok(stairs.stairSteps[2].rise < stairs.stairSteps[0].rise);
  assert.deepEqual(stairs.entryPoint, [100, 0]);
});

test("adjacent winders follow the source corner around a column", () => {
  const paths = [
    ...[0, 250, 500, 750].map(y => line(`t${y}`, [[0, y], [800, y]])),
    line("outer-winder", [[0, 0], [800, -400]]),
    line("inner-winder", [[0, 0], [400, -800]]),
    line("end", [[0, 0], [0, -800]]),
    line("wall-east", [[800, 750], [800, -700]], "wall"),
    line("wall-north", [[0, -800], [700, -800]], "wall"),
    { ...line("column", [[700, -700], [900, -700], [900, -900], [700, -900]], "col"), closed: true }
  ];
  const [stair] = recogniseCadStairs(paths, [{ point: [0, -500], text: "UP" }]);
  assert.equal(stair.stairDirection, "up");
  assert.equal(stair.stairSteps.length, 6);
  const [winder] = stair.stairSteps.filter(step => step.outline.length > 4);
  assert.ok(winder.outline.some(([x, y]) => x === 700 && y === -700));
  assert.ok(!winder.outline.some(([x, y]) => x === 800 && y === -800));
});

test("studio plans recover the turns and use the plan-specific directions", t => {
  const source = new URL("../.browser-checks/second-studio-input.dxf", import.meta.url);
  let dxf;
  try { dxf = readFileSync(source, "utf8"); } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (!dxf) return t.skip("Studio DXF is not present");
  const drawing = readDrawing(dxf);
  const stairs = recogniseCadStairs(drawing.paths, drawing.annotationNotes);
  const plans = detectFigures(drawing).figures.filter(figure => figure.role === "plan");
  for (const [label, direction, minimumSteps, minimumWidth] of [
    ["First floor plan", "up", 13, 1300], ["CB-3", "down", 14, 1600],
    ["F-01", "up", 12, 1000], ["F-02", "down", 13, 1600]
  ]) {
    const plan = plans.find(figure => figure.sheet === label || figure.label === label);
    const matches = stairs.filter(item => containsPoint(plan.bounds, item.origin));
    assert.equal(matches.length, 1, label);
    const [stair] = matches;
    assert.equal(stair.stairDirection, direction, label);
    assert.ok(stair.stairSteps.length >= minimumSteps, label);
    assert.ok(stair.bounds.maxX - stair.bounds.minX > minimumWidth, label);
    assert.ok(stair.bounds.maxY - stair.bounds.minY > 2800, label);
    assert.ok(stair.stairSteps.some(step => step.outline.length === 3), label);
    assert.ok(stair.stairSteps.every(step => direction === "up" ? step.rise >= 0 : step.rise <= 0), label);
    assert.ok(stair.entryPoint[0] < stair.origin[0], label);
    const straightRun = stair.stairSteps.flatMap(({ outline }) => {
      const [x, y] = outline.reduce(([x, y], point) => [x + point[0] / outline.length, y + point[1] / outline.length], [0, 0]);
      return x > stair.bounds.maxX - 560 && y > stair.bounds.minY + 830 && y < stair.bounds.maxY - 830 ? [y] : [];
    });
    assert.ok(straightRun.length >= 4, label);
    assert.ok(straightRun.slice(1).every((y, index) => direction === "up" ? y < straightRun[index] : y > straightRun[index]), label);
  }
});
