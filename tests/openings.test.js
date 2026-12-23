import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readDrawing } from "../src/drawing.js";
import { detectOpenings, openingDefaults, openingParts, openingHeightIssue } from "../src/openings.js";
import { cameraForSheet, createSheet, restoreSheet, saveSheetView } from "../src/sheet-model.js";

const drawing = readDrawing(readFileSync(new URL("../public/sample-room.dxf", import.meta.url), "utf8"));

test("paired CAD sill edges and both jambs recover the narrow window of a line-drawn wall", () => {
  const path = (id, layer, points) => ({ id, layer, points, role: layer === "WALL" ? "wall" : "linework" });
  const paths = [path("w1", "WALL", [[500, 0], [500, 114.3]]), path("w2", "WALL", [[881, 0], [881, 114.3]]),
    path("s1", "win-cill", [[500, 0], [881, 0]]), path("s2", "win-cill", [[500, 114.3], [881, 114.3]])];
  const scope = { viewBounds: {}, paths };
  const result = detectOpenings(scope);
  assert.equal(result.length, 1);
  assert.equal(result[0].kind, "window");
  assert.equal(result[0].span, 381);
  assert.deepEqual(detectOpenings({ ...scope, paths: paths.slice(1) }), []);
});

test("sample opening annotations corroborate one door and two measured glazing gaps", () => {
  const original = structuredClone(drawing);
  const openings = detectOpenings(drawing);
  const pairs = openings.map(opening => [opening.kind, opening.span]);
  assert.deepEqual(pairs, [["door", 920], ["window", 2360], ["window", 1540]]);
  assert.equal(new Set(openings.map(opening => opening.id)).size, 3);
  assert.ok(openings.every(opening => opening.sourceIds.length));
  assert.deepEqual(drawing, original);
  const withoutSymbols = { ...drawing, paths: drawing.paths.filter(path => !/GLAZ|DOOR/.test(path.layer)) };
  assert.deepEqual(detectOpenings(withoutSymbols), []);
});

test("a wall crossing a candidate gap prevents an opening proposal", () => {
  const filler = { id: "B1", role: "wall", layer: "WALL", closed: true,
    points: [[620, -10], [1540, -10], [1540, 170], [620, 170]] };
  const obstructed = detectOpenings({ ...drawing, paths: [...drawing.paths, filler] });
  assert.ok(obstructed.every(opening => opening.kind !== "door"));
});

test("confirmed windows fill the upper and lower gaps while preserving the measured plan span", () => {
  const window = detectOpenings(drawing)[1];
  const review = { ...openingDefaults(window.kind), confirmed: true, sill: 850, height: 1150 };
  assert.equal(openingHeightIssue(window, review, 2700), "");
  const parts = openingParts(window, review, 2700);
  assert.deepEqual(parts.slice(0, 2).map(part => [part.bottom, part.top, part.bounds]), [
    [0, 850, window.bounds], [2000, 2700, window.bounds]
  ]);
  assert.ok(parts.some(part => part.style === "glass"));
  assert.deepEqual(openingParts(window, { ...review, confirmed: false }, 2700), []);
  assert.deepEqual(openingParts(window, review, 1900), []);
  assert.match(openingHeightIssue(window, review, 1900), /wall height/i);
  assert.equal(window.span, 2360);
});

test("two named sheet cameras save and restore independently and migrate the original single camera", () => {
  const first = { position: [1, 2, 3], target: [0, 0, 0], units: 4 };
  const second = { position: [-1, 2, 4], target: [0, 0, 1], units: 4 };
  let draft = saveSheetView(createSheet("sample-room.dxf"), 0, "Entry", first);
  draft = saveSheetView(draft, 1, "Glazing", second);
  assert.deepEqual(draft.views.map(view => view.name), ["Entry", "Glazing"]);
  const restored = restoreSheet("sample-room.dxf", { ...draft, activeView: 1 });
  assert.deepEqual(cameraForSheet(restored), second);
  assert.deepEqual(cameraForSheet({ ...restored, activeView: 0 }), first);
  assert.deepEqual(cameraForSheet(restoreSheet("sample-room.dxf", { camera: first })), first);
});
