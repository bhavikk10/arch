import test from "node:test";
import assert from "node:assert/strict";
import { interiorWallFaces, rankElevations, elevationPreview, clipElevationSegment } from "../src/elevation-assignment.js";

const rectangle = (minX, minY, maxX, maxY) => [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]];
const bounds = { minX: 0, minY: 0, maxX: 3200, maxY: 4200 };
const plan = { bounds, items: [], paths: [
  { role: "wall", points: rectangle(0, 0, 3200, 4200), closed: true },
  { role: "wall", points: rectangle(100, 100, 3100, 4100), closed: true },
  { role: "linework", layer: "DIM", points: [[2000, 2130], [1720, 2000], [1720, 2260]], closed: true }
], notes: [{ text: "E-21", point: [1750, 2130] }, { text: "Sink", point: [2800, 1850] }] };
const view = (id, label, left, width) => ({ id, label, role: "elevation", bounds: { minX: left, minY: 0, maxX: left + width, maxY: 2700 } });
const east = view("one", "Elevation E-21", 5000, 4000);
const north = view("two", "Elevation F-03", 12000, 3000);
const full = { items: [], paths: [
  { role: "wall", points: rectangle(5000, 0, 9000, 2700), closed: true },
  { role: "linework", points: [[5300, 850], [5600, 850]], closed: false },
  { role: "wall", points: rectangle(12000, 0, 15000, 2700), closed: true }
], notes: [{ text: "Sink", point: [5450, 900] }] };

test("interior faces keep plan-space endpoints and IDs independent of path order", () => {
  const faces = interiorWallFaces(plan);
  assert.equal(faces.length, 4);
  assert.deepEqual(faces, interiorWallFaces({ ...plan, paths: [...plan.paths].reverse() }));
  assert.deepEqual(faces.find(face => face.side === "right").start, [3100, 4100]);
  assert.deepEqual(faces.find(face => face.side === "right").end, [3100, 100]);
});

test("elevation assignment ranks a numbered marker by direction and preserves scale on flip", () => {
  const faces = interiorWallFaces(plan);
  const right = faces.find(face => face.side === "right");
  const [match] = rankElevations(full, plan, [north, east], right);
  assert.equal(match.figure.id, east.id);
  assert.ok(match.evidence.some(text => text.includes("E-21")));
  const top = faces.find(face => face.side === "top");
  assert.equal(rankElevations(full, plan, [east, north], top)[0].figure.id, north.id);
  assert.equal(rankElevations(full, plan, [east], top)[0].suggested, false);
  const detail = match.profile.paths[1];
  assert.deepEqual(elevationPreview(match.profile, right, false, 2700).paths[1], detail.map(([x, y]) => [x, y]));
  assert.deepEqual(elevationPreview(match.profile, right, true, 2700).paths[1], detail.map(([x, y]) => [4000 - x, y]));
});

test("fixture position takes precedence over an offset CAD label", () => {
  const measured = { ...plan, items: [{ name: "sink4", bounds: { minX: 2600, maxX: 3100, minY: 1600, maxY: 2100 } }],
    notes: [{ text: "Sink unit", point: [850, 1850] }] };
  const faces = interiorWallFaces(measured);
  const evidence = side => rankElevations(full, measured, [east], faces.find(face => face.side === side))[0].evidence;
  assert.ok(evidence("right").some(text => text.includes("include sink")));
  assert.ok(!evidence("left").some(text => text.includes("include sink")));
});

test("wall previews clip the CAD datum and trim linework above the room without stretching it", () => {
  assert.deepEqual(clipElevationSegment([-500, 0], [4200, 0], 3734, 2794), [[0, 0], [3734, 0]]);
  assert.deepEqual(clipElevationSegment([340, 2680], [340, 3048], 3734, 2794), [[340, 2680], [340, 2794]]);
  assert.equal(clipElevationSegment([100, 3000], [200, 3000], 3734, 2794), null);
});
