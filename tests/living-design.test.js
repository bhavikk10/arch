import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { readDrawing } from "../src/drawing.js";
import { detectFigures, scopePlan } from "../src/drawing-figures.js";
import { detectOpenings } from "../src/openings.js";
import { roomDetailLinks } from "../src/room-detail-links.js";
import { buildLivingConcept, findLivingTvCandidates, livingFinishOptions, rankLivingConcepts } from "../src/living-design.js";
import { kitchenSchemes } from "../src/kitchen-design.js";

const fixturePath = new URL("../.browser-checks/second-studio-input.dxf", import.meta.url);
const hasLocalDrawing = existsSync(fixturePath);
const box = (minX, minY, maxX, maxY) => ({ minX, minY, maxX, maxY });
const trace = (id, { minX, minY, maxX, maxY }) => ({ id, role: "linework", layer: "fur", closed: true,
  points: [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]] });

function studioContext() {
  const fullDrawing = readDrawing(readFileSync(fixturePath, "utf8"));
  const { figures } = detectFigures(fullDrawing);
  const figure = figures.find(figure => figure.sheet === "F-01" && figure.role === "plan");
  const drawing = scopePlan(fullDrawing, figure);
  const room = roomDetailLinks(fullDrawing, figure, figures).find(room => room.kind === "living");
  return { drawing, room, openings: detectOpenings(drawing) };
}

function portableContext() {
  const room = { kind: "living", id: "living", bounds: box(0, 0, 5100, 8000),
    contains: ([x, y]) => x >= 0 && x <= 5100 && y >= 0 && y <= 8000 };
  const drawing = { paths: [trace("1EF2BE", box(2240.4, 3761.9, 3459.6, 3838.1)),
    trace("1EF2BF", box(2545.2, 3838.1, 3154.8, 3876.2))],
  items: [{ id: "sofa", kind: "sofa", bounds: box(2000, 450, 4100, 1250) }] };
  return { drawing, room, openings: [] };
}

const { drawing, room, openings } = hasLocalDrawing ? studioContext() : portableContext();
const candidates = () => findLivingTvCandidates(drawing, room, openings);

test("the local F-01 DXF keeps the paired marks as a TV and cabinet facing the seating", {
  skip: !hasLocalDrawing && "The local studio drawing is unavailable"
}, () => {
  const [candidate] = candidates();
  assert.equal(candidates().length, 1);
  assert.equal(candidate.mount, "cabinet");
  assert.equal(candidate.pathId, "1EF2BE");
  assert.deepEqual(candidate.sourceIds, ["1EF2BE", "1EF2BF"]);
  assert.equal(candidate.width, 1219.2);
  assert.ok(candidate.normal[1] < -.99);
  assert.ok(candidate.seatPoint[1] < candidate.point[1]);
  assert.equal(candidates()[0].id, candidate.id);
  assert.equal(buildLivingConcept(candidate, { conceptId: "oak" }), null);
  assert.equal(buildLivingConcept(candidate, { confirmedCandidateId: "other", conceptId: "oak" }), null);
});

test("valid options provide distinct editable, measurable assemblies without changing the plan", () => {
  const [candidate] = candidates();
  const before = JSON.stringify({ items: drawing.items, paths: drawing.paths, openings });
  const ranked = rankLivingConcepts(candidate, { direction: "dramatic", budget: "premium", priority: "display" });
  assert.equal(ranked[0].id, "graphite");
  assert.deepEqual(ranked.map(x => x.id).sort(), kitchenSchemes({}).map(x => x.id).sort());
  assert.equal(rankLivingConcepts(candidate, { budget: "economy", priority: "circulation" })[0].id, "ash");
  const options = ranked.map(({ id }) => buildLivingConcept(candidate, { confirmedCandidateId: candidate.id, conceptId: id }));
  assert.equal(new Set(options.map(option => JSON.stringify(option.dimensions))).size, 1);
  assert.equal(new Set(options.map(option => option.finishes.cabinet.id)).size, ranked.length);
  for (const option of options) {
    const parts = new Set(option.components.map(part => part.id));
    assert.equal(parts.size, option.components.length);
    assert.ok(option.quantities.some(row => row.unit === "m²" && row.quantity > 0));
    assert.ok(option.quantities.some(row => row.unit === "each" && row.quantity === 1));
    assert.ok(option.quantities.every(row => parts.has(row.componentId)));
    assert.ok(option.components.every(part => part.id.startsWith("living:")));
    const display = option.components.find(part => part.kind === "screen");
    const cabinet = option.components.find(part => part.kind === "cabinet");
    assert.deepEqual(option.components.map(part => part.kind), ["cabinet", "screen"]);
    assert.equal(display.offset, 0);
    assert.equal(display.bottom, cabinet.height);
    assert.equal(display.width, candidate.width);
    assert.ok(option.components.every(part => part.projection + part.depth <= option.dimensions.depth));
    const tower = option.components.find(part => part.kind === "tower");
    if (tower) assert.ok(display.width / 2 < tower.offset - tower.width / 2);
  }
  const editing = { confirmedCandidateId: candidate.id, conceptId: "oak", wallHeight: 2400 };
  const standard = buildLivingConcept(candidate, editing);
  const changed = buildLivingConcept(candidate, { ...editing, finishes: { panel: "walnut", upholstery: "olive" }, dimensions: { width: 1600, depth: 300, height: 500 } });
  assert.equal(changed.finishes.panel.id, "walnut");
  assert.equal(changed.finishes.upholstery.label, livingFinishOptions.upholstery.olive.label);
  assert.equal(changed.dimensions.width, 1600);
  assert.equal(changed.dimensions.depth, 300);
  assert.equal(changed.dimensions.height, 500);
  assert.deepEqual(changed.components.map(part => part.id), standard.components.map(part => part.id));
  assert.equal(changed.quantities.find(row => row.id.endsWith(":top")).quantity, .48);
  assert.equal(buildLivingConcept(candidate, { ...editing, conceptId: "walnut" }).conceptId, "graphite");
  assert.equal(JSON.stringify({ items: drawing.items, paths: drawing.paths, openings }), before);
});

test("unlabelled domestic space still requires corroborating drawing evidence", () => {
  const unlabelled = { ...room, kind: "unknown", label: "Unlabelled room" };
  assert.equal(findLivingTvCandidates(drawing, unlabelled, openings)[0].pathId, "1EF2BE");
  const isolated = { ...drawing, paths: drawing.paths.filter(path => path.id !== "1EF2BF") };
  assert.deepEqual(findLivingTvCandidates(isolated, unlabelled, openings), []);
  assert.deepEqual(findLivingTvCandidates({ ...drawing, items: [] }, unlabelled, openings), []);
});

test("a wall-backed mark uses the drawn wall and site limits constrain oversized edits", () => {
  const candidateBounds = { minX: 1500, minY: 20, maxX: 2700, maxY: 85 };
  const contained = { kind: "unknown", id: "room", bounds: { minX: 0, minY: 0, maxX: 4200, maxY: 4600 },
    contains: ([x, y]) => x >= 0 && x <= 4200 && y >= 0 && y <= 4600 };
  const wall = { id: "wall", role: "wall", points: [[0, 0], [4200, 0]] };
  const sofa = { id: "sofa", kind: "sofa", angle: 180, bounds: { minX: 1200, minY: 3500, maxX: 3000, maxY: 4300 } };
  const screen = { ...trace("screen", candidateBounds), layer: "Furniture" };
  const [wallCandidate] = findLivingTvCandidates({ items: [sofa], paths: [screen, wall] }, contained, []);
  assert.equal(wallCandidate.mount, "wall");
  assert.equal(wallCandidate.wallId, wall.id);
  assert.deepEqual(wallCandidate.wallPoint, [2100, 0]);
  assert.ok(wallCandidate.normal[1] > .99);
  assert.deepEqual(wallCandidate.bounds, candidateBounds);
  const selection = { confirmedCandidateId: wallCandidate.id, conceptId: "walnut", wallHeight: 2300,
    dimensions: { width: 4700, depth: 1800, height: 6000 } };
  const layout = buildLivingConcept(wallCandidate, selection);
  assert.ok(layout.dimensions.width <= wallCandidate.maxWidth);
  assert.ok(layout.dimensions.depth <= wallCandidate.maxDepth);
  assert.ok(layout.components.every(part => part.bottom + part.height <= 2300));
  assert.ok(layout.warnings.some(warning => /fit|limit/i.test(warning)));
});
