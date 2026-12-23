import assert from "node:assert/strict";
import test from "node:test";
import { recogniseCadStairs } from "../src/cad-stairs.js";
import { designStairs } from "../src/residential-stairs.js";

const path = (id, points, layer = "A-STAIR", role = "linework", closed = false) => ({ id, points, layer, role, closed });
const byRole = (parts, role) => parts.filter(part => part.role === role);

function model({ direction = "UP", point = [450, -65], width = 900, sides = [] } = {}) {
  const treads = [0, 250, 500, 750].map(y => path(`t${y}`, [[0, y], [width, y]]));
  const annotationNotes = direction ? [{ text: direction, point, kind: "text" }] : [];
  const paths = [...treads, ...sides];
  const items = recogniseCadStairs(paths, annotationNotes);
  const [stair] = items;
  const room = { id: `room:${stair.id}`, kind: "stairs", point: stair.entryPoint ?? stair.origin, bounds: stair.bounds };
  return { drawing: { items, paths, annotationNotes }, room, stair };
}

test("retains measured tread outlines and quotes their plan area and finish thickness assumption", () => {
  const { stair, ...input } = model();
  const { parts, notes } = designStairs(input);
  const finish = byRole(parts, "stair-tread-finish");
  assert.deepEqual(finish.map(part => part.polygon), stair.stairSteps.map(step => step.outline));
  assert.deepEqual(finish.map(part => Math.round(part.lift + part.thickness)), [170, 340, 510]);
  assert.equal(finish[0].quote.quantity, .675);
  assert.equal(finish[0].quote.unit, "m²");
  assert.match(notes.join(" "), /riser.*assum|assum.*riser/i);
  assert.equal(new Set(parts.map(part => part.id)).size, parts.length);
});

test("preserves signed elevations, reversed travel, and the current CAD object height", () => {
  const { stair, ...input } = model({ direction: "DN", point: [450, 815] });
  const { parts, camera } = designStairs({ ...input, brief: { stairHeights: { [stair.id]: 600 } } });
  const finish = byRole(parts, "stair-tread-finish");
  assert.deepEqual(finish.map(part => part.position[1]), [625, 375, 125]);
  assert.deepEqual(finish.map(part => Math.round(part.lift + part.thickness)), [-200, -400, -600]);
  assert.ok(camera.position[1] > 750);
  assert.ok(camera.target[1] < 500);
  assert.ok(camera.targetHeight < 0);
});

test("uses a confirmed plan connection for a measured landing and leaves that connection open", () => {
  const landing = path("landing", [[0, 750], [900, 750], [900, 1750], [0, 1750]], "A-LANDING", "linework", true);
  const guardEdge = path("guard", [[900, 0], [900, 750]], "A-STAIR-GUARD");
  const wall = path("wall", [[0, 0], [0, 1750]], "A-WALL", "wall");
  const { stair, ...input } = model({ sides: [landing, guardEdge, wall] });
  const { parts } = designStairs(input);
  const [finish] = byRole(parts, "stair-landing-finish");
  assert.deepEqual(finish.polygon, landing.points);
  assert.equal(Math.round(finish.lift + finish.thickness), 510);
  assert.equal(finish.quote.quantity, .9);
  assert.equal(finish.quote.unit, "m²");
  assert.ok(byRole(parts, "stair-skirting").length > 0);
  assert.ok(byRole(parts, "stair-handrail").length > 0);
  const [light] = byRole(parts, "stair-step-light");
  assert.ok(byRole(parts, "stair-step-light").every(part => part.optional));
  assert.ok(light.light.color.every(channel => channel >= 0 && channel <= 1));
  assert.equal(light.light.direction[0], 0);
  assert.notEqual(light.light.direction[2], 0);
  const guards = byRole(parts, "stair-guard");
  assert.ok(guards.length > 0);
  assert.ok(guards.every(part => part.position[0] === 900));
  const [firstBaluster] = guards.flatMap(part => part.primitives).filter(primitive => primitive.name === "Guard baluster");
  assert.ok(firstBaluster.offset[1] >= firstBaluster.size[1] / 2);
  assert.equal(guards[0].quote.quantity, .75);
  assert.match(guards[0].quote.evidence, /plan length/i);
  assert.strictEqual(input.drawing.items[0], stair);
});

test("withholds rail and step-light geometry where travel direction or wall access is unresolved", () => {
  const wall = path("wall", [[0, 0], [0, 750]], "A-WALL", "wall");
  const { stair, ...unknown } = model({ direction: null, sides: [wall] });
  const preview = designStairs(unknown);
  assert.equal(byRole(preview.parts, "stair-tread-finish").length, 3);
  assert.deepEqual(preview.parts.map(part => part.role), ["stair-tread-finish", "stair-tread-finish", "stair-tread-finish"]);
  assert.match(preview.notes.join(" "), /direction/i);
  assert.match(preview.notes.join(" "), /headroom/i);
  assert.equal(stair.stairSteps[0].rise, null);

  const input = model({ sides: [wall] });
  const opening = { id: "side-door", kind: "door", bounds: { minX: -100, minY: 0, maxX: 0, maxY: 750 }, span: 750 };
  const { parts } = designStairs({ ...input, openings: [opening] });
  assert.equal(byRole(parts, "stair-handrail").length, 0);
  assert.equal(byRole(parts, "stair-skirting").length, 0);
  assert.equal(byRole(parts, "stair-step-light").length, 0);
});

test("does not assign a distant recognized flight to an unrelated Staircase label", () => {
  const { drawing } = model();
  const room = { id: "unrelated-label", point: [450, 2500], bounds: { minX: 0, minY: 1500, maxX: 900, maxY: 3500 } };
  const { parts, notes } = designStairs({ drawing, room });
  assert.deepEqual(parts, []);
  assert.match(notes.join(" "), /treads|geometry/i);
});

test("keeps a drawn landing open where it connects to a second flight", () => {
  const landing = path("landing", [[0, 750], [900, 750], [900, 1750], [0, 1750]], "A-LANDING", "linework", true);
  const conflictingRail = path("guard", [[900, 750], [900, 1750]], "A-GUARD");
  const secondTreads = [900, 1150, 1400, 1650].map(x => path(`second${x}`, [[x, 750], [x, 1750]]));
  const { drawing, room } = model({ sides: [landing, conflictingRail, ...secondTreads] });
  assert.equal(drawing.items.length, 2);
  const { parts } = designStairs({ drawing, room });
  assert.equal(byRole(parts, "stair-landing-finish").length, 1);
  assert.equal(byRole(parts, "stair-guard").length, 0);
});

test("withholds rail projections when the measured stair is too narrow for the reserved travel width", () => {
  const wall = path("wall", [[0, 0], [0, 750]], "A-WALL", "wall");
  const { parts, notes } = designStairs(model({ width: 760, sides: [wall] }));
  assert.equal(byRole(parts, "stair-handrail").length, 0);
  assert.ok(byRole(parts, "stair-skirting").length > 0);
  assert.match(notes.join(" "), /clearance/i);
});
