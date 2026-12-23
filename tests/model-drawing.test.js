import test from "node:test";
import assert from "node:assert/strict";
import { modelPoint, modelBounds, generateModelDrawing, modelDrawingDxf } from "../src/model-drawing.js";
import { readDrawing } from "../src/drawing.js";

const settings = { up: "y", quarterTurns: 0, millimetres: 1000 };
const face = [[0, 0, 0], [6.4, 0, 0], [6.4, 2.7, 0], [0, 2.7, 0]];
const triangles = [face[0], face[1], face[2], face[0], face[2], face[3]].flat();
const model = { triangles, edges: [face[0], face[1], face[1], face[2], face[2], face[3], face[3], face[0]].flat() };

test("model coordinates respect units, Y-up/Z-up, and the selected plan rotation", () => {
  assert.deepEqual(modelPoint(2, 3, -4, settings), [2000, 4000, 3000]);
  assert.deepEqual(modelPoint(2, 3, 4, { ...settings, up: "z", quarterTurns: 1, millimetres: 10 }), [-30, 20, 40]);
  assert.equal(modelBounds(triangles, settings).maxZ, 2700);
});

test("floor sections merge the two halves of a measured wall into an editable vector segment", () => {
  const cut = generateModelDrawing(model, settings, "plan", 1200);
  assert.deepEqual(cut, [[[0, 0], [6400, 0]]]);
  assert.deepEqual(generateModelDrawing(model, settings, "plan", 3300), []);
  const imported = readDrawing(modelDrawingDxf(cut, "plan"));
  assert.equal(imported.units.code, 4);
  assert.equal(imported.paths[0].layer, "MODEL-CUT");
  assert.equal(imported.bounds.maxX - imported.bounds.minX, 6400);
});

test("orthographic projections preserve the measured dimensions of the source edges", () => {
  const elevation = generateModelDrawing(model, settings, "front", 0);
  assert.equal(elevation.length, 4);
  const imported = readDrawing(modelDrawingDxf(elevation, "front"));
  assert.deepEqual(imported.bounds, { minX: 0, minY: 0, maxX: 6400, maxY: 2700 });
  assert.equal(imported.paths[0].layer, "MODEL-ELEVATION");
});
