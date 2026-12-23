import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { assetCatalog } from "../src/asset-library.js";
import { detectFigures, scopePlan } from "../src/drawing-figures.js";
import { readDrawing } from "../src/drawing.js";
import * as design from "../src/floor-design.js";
import { interiorSchemes } from "../src/interior-schemes.js";
import { roomDetailLinks } from "../src/room-detail-links.js";

const box = (minX, minY, maxX, maxY) => ({ minX, minY, maxX, maxY });
const room = (id, kind, bounds) => ({ id, label: kind, kind, bounds, usable: true,
  contains: ([x, y]) => x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY,
  openings: [{ center: [bounds.minX + 700, bounds.minY] }] });

test("room and floor concepts retain drawn furniture and use stable names for movable additions", () => {
  const rooms = [room("living", "living", box(0, 0, 4400, 5000)), room("study", "study", box(4700, 0, 7800, 3600))];
  const sofa = { id: "existing", kind: "sofa", bounds: box(150, 1100, 900, 3400), angle: 90 };
  const input = { items: [sofa], paths: [] };
  const one = design.furnishPlan(input, rooms, { byRoom: { study: "soft" } }, []);
  assert.ok(one.proposals.some(item => item.kind === "desk"));
  assert.ok(one.proposals.every(item => item.roomId === "study"));
  const all = design.furnishPlan(input, rooms, { floor: "warm", byRoom: { study: "soft" } }, []);
  assert.ok(all.proposals.some(item => item.roomId === "living"));
  assert.ok(all.proposals.every(item => item.kind !== "sofa"));
  assert.deepEqual(input.items, [sofa]);
  assert.equal(all.styles.existing, "oak");
  assert.deepEqual(all.proposals.map(item => item.id), design.furnishPlan(input, rooms, { floor: "warm", byRoom: { study: "soft" } }, []).proposals.map(item => item.id));
  for (const item of all.proposals) {
    const bounds = item.bounds;
    const target = rooms.find(room => room.id === item.roomId);
    assert.ok(target.contains([bounds.minX, bounds.minY]) && target.contains([bounds.maxX, bounds.maxY]));
    assert.ok(Math.hypot(item.origin[0] - target.openings[0].center[0], item.origin[1] - target.openings[0].center[1]) >= 550);
  }
});

const footprints = ({ proposals }) => proposals.map(({ id, bounds, angle, assetId }) => ({ id, bounds, angle, assetId }));

test("interior schemes restyle multiple rooms and preserve the proposed footprints", () => {
  const rooms = [room("living", "living", box(0, 0, 4400, 5000)), room("bedroom", "bedroom", box(4700, 0, 8700, 4000)),
    room("study", "study", box(9000, 0, 12100, 3600))];
  const input = { items: [
    { id: "sofa", kind: "sofa", bounds: box(150, 1100, 900, 3400), angle: 90 },
    { id: "bed", kind: "bed", bounds: box(4850, 1450, 6350, 3500), angle: 0 },
    { id: "desk", kind: "desk", bounds: box(9750, 1200, 11000, 1850), angle: 0 }
  ], paths: [] };
  assert.deepEqual(Object.keys(design.floorConceptStyles), interiorSchemes.map(({ id }) => id));
  const concepts = interiorSchemes.map(({ id, name, maps }) => {
    assert.equal(design.getFloorConceptStyle(id).label, name);
    assert.equal(design.getFloorConceptStyle(id).maps.floor, maps.floor);
    const concept = design.furnishPlan(input, rooms, { floor: id }, assetCatalog);
    assert.deepEqual({ ...concept.styles }, { sofa: id, bed: id, desk: id });
    assert.deepEqual(concept.surfaceRegions.map(region => region.id).sort(), rooms.map(room => room.id).sort());
    for (const region of concept.surfaceRegions) {
      const source = rooms.find(room => room.id === region.id);
      assert.equal(region.style, id);
      assert.deepEqual(region.bounds, source.bounds);
      assert.equal(region.contains, source.contains);
    }
    assert.ok(rooms.every(room => concept.proposals.some(item => item.roomId === room.id && item.style === id)));
    return concept;
  });
  for (const concept of concepts.slice(1)) assert.deepEqual(footprints(concept), footprints(concepts[0]));
  for (const kind of ["sofa", "bed", "desk", "rug"]) {
    const materials = interiorSchemes.map(({ id }) => design.floorConceptMaterial(kind, id));
    assert.ok(materials.every(({ color, map }) => Number.isInteger(color) && map));
    assert.equal(new Set(materials.map(({ map, color }) => `${map}/${color}`)).size, interiorSchemes.length, kind);
  }
  assert.equal(design.floorConceptMaterial("stairs", "oak"), undefined);
});

test("stored floor and room choices resolve to the canonical IDs, including room overrides in shared areas", () => {
  const rooms = [room("living", "living", box(0, 0, 4500, 5000)),
    { ...room("study", "study", box(2800, 0, 4500, 3600)), shared: true }];
  const input = { items: [{ id: "chair", kind: "chair", bounds: box(3400, 1200, 3900, 1750) }], paths: [] };
  const concept = design.furnishPlan(input, rooms, { floor: "warm", byRoom: { study: "soft" } }, []);
  assert.equal(concept.styles.chair, "sage");
  assert.equal(concept.surfaceRegions.find(region => region.contains([3500, 1500])).style, "sage");
  for (const [legacy, canonical] of [["warm", "oak"], ["soft", "sage"], ["contrast", "graphite"]]) {
    assert.equal(design.normalizeFloorConceptStyle(legacy), canonical);
    assert.equal(design.getFloorConceptStyle(legacy), design.getFloorConceptStyle(canonical));
  }
  assert.equal(design.normalizeFloorConceptStyle("toString"), undefined);
  const fallback = design.furnishPlan(input, rooms, { floor: "ash", byRoom: { study: "unknown" } }, []);
  assert.ok(fallback.surfaceRegions.every(region => region.style === "ash"));
});

test("unlabelled uses and a narrow staircase get no automatic furniture", () => {
  const rooms = [room("a", "unknown", box(0, 0, 3500, 4500)), room("b", "stairs", box(3700, 0, 5400, 5500))];
  assert.deepEqual(design.furnishPlan({ items: [], paths: [] }, rooms, { floor: "warm" }, []).proposals, []);
});

test("a whole-plan scheme restyles recognized furniture when room boundaries are unavailable", () => {
  const input = { items: [{ id: "chair", kind: "chair", bounds: box(300, 300, 800, 800) },
    { id: "stairs", kind: "stairs", bounds: box(1000, 0, 3000, 1200) }], paths: [] };
  const concept = design.furnishPlan(input, [], { floor: "contrast" }, []);
  assert.deepEqual({ ...concept.styles }, { chair: "graphite" });
  assert.deepEqual(concept.surfaceRegions, []);
  assert.deepEqual(concept.proposals, []);
  assert.deepEqual({ ...design.furnishPlan(input, [], {}, []).styles }, {});
});

test("prayer concepts fit inside the drawing's frontage and reserve an approach into the shared area", () => {
  const target = { ...room("prayer", "prayer", box(0, 0, 1295, 1080)), shared: true, anchor: [45, 382], openings: [] };
  const input = { items: [], paths: [
    { role: "wall", layer: "wall", points: [[-21, -10], [-21, 2708]] },
    { role: "wall", layer: "wall", points: [[-21, -10], [2011, -10]] },
    { role: "linework", layer: "fur", points: [[437, -10], [437, 1082]] },
    { role: "linework", layer: "win-cill", points: [[-21, 1082], [437, 1082]] },
    { role: "linework", layer: "col", points: [[-135, 879], [94, 879], [94, 1107], [-135, 1107]], closed: true }
  ] };
  for (const [style, variant] of [["warm", "open"], ["soft", "slatted"], ["contrast", "lattice"], ["ash", "slatted"], ["cherry", "lattice"]]) {
    const { proposals, results } = design.furnishPlan(input, [target], { byRoom: { prayer: style } }, []);
    assert.equal(proposals.length, 1);
    assert.equal(results[0].count, 1);
    const [proposal] = proposals;
    assert.equal(proposal.id, "proposal:prayer:pooja");
    assert.equal(proposal.pooja.variant, variant);
    assert.equal(proposal.angle, 270);
    assert.deepEqual(proposal.size, { width: 720, depth: 300 });
    assert.ok(proposal.bounds.maxX < 437);
    assert.ok(proposal.clearance.maxX - proposal.bounds.maxX >= 650);
    assert.ok(target.contains([proposal.clearance.maxX, proposal.clearance.minY]));
  }
  const obstructed = { ...input, items: [{ id: "existing", kind: "cabinet", bounds: box(0, 0, 1295, 1080) }] };
  assert.deepEqual(design.furnishPlan(obstructed, [target], { floor: "warm" }, []).proposals, []);
});

const studioPath = new URL("../.browser-checks/second-studio-input.dxf", import.meta.url);

test("the shared schemes furnish studio plans F-01 and F-02 without moving their proposals", {
  skip: !existsSync(studioPath) && "The local studio drawing is unavailable"
}, () => {
  const drawing = readDrawing(readFileSync(studioPath, "utf8"));
  const { figures } = detectFigures(drawing);
  for (const [sheet, required] of [["F-01", ["kitchen", "living", "study"]], ["F-02", ["bedroom", "prayer", "utility"]]]) {
    const figure = figures.find(figure => figure.sheet === sheet && figure.role === "plan");
    const plan = scopePlan(drawing, figure);
    const rooms = roomDetailLinks(drawing, figure, figures);
    const legacy = design.furnishPlan(plan, rooms, { floor: "warm" }, assetCatalog);
    assert.ok(legacy.proposals.length && Object.keys(legacy.styles).length, sheet);
    for (const { id } of interiorSchemes) {
      const concept = design.furnishPlan(plan, rooms, { floor: id }, assetCatalog);
      assert.deepEqual(footprints(concept), footprints(legacy), `${sheet} ${id}`);
      assert.ok(concept.proposals.every(proposal => proposal.style === id), `${sheet} ${id}`);
      assert.ok(Object.values(concept.styles).every(style => style === id), `${sheet} ${id}`);
      assert.ok(required.every(kind => rooms.some(room => room.kind === kind && concept.surfaceRegions.some(region => region.id === room.id))), sheet);
      assert.ok(concept.surfaceRegions.every(region => region.style === id && rooms.find(room => room.id === region.id).kind !== "stairs"), sheet);
    }
  }
});

test("pooja renderer keeps its storage, platform, screen and task light inside the editable assembly footprint", async () => {
  const THREE = await import("three");
  const { poojaMeshes } = await import("../src/pooja-scene.js");
  const target = { ...room("prayer", "prayer", box(0, 0, 2200, 1600)), openings: [] };
  for (const style of ["warm", "soft", "contrast"]) {
    const [proposal] = design.furnishPlan({ items: [], paths: [] }, [target], { floor: style }, []).proposals;
    const meshes = poojaMeshes(proposal, proposal.height / 1000);
    const group = new THREE.Group();
    group.add(...meshes);
    const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
    assert.ok(Math.abs(size.x * 1000 - proposal.size.width) < .1);
    assert.ok(Math.abs(size.y * 1000 - proposal.height) < .1);
    assert.ok(Math.abs(size.z * 1000 - proposal.size.depth) < .1);
    assert.ok(meshes.every(mesh => mesh.userData.id === proposal.id));
    assert.ok(meshes.some(mesh => mesh.name === "Prayer platform"));
    assert.ok(meshes.some(mesh => mesh.name === "Closed storage"));
    assert.ok(meshes.some(mesh => mesh.name === "Warm LED task light"));
    assert.equal(meshes.some(mesh => mesh.name.endsWith("screen")), style !== "warm");
  }
});

test("specialised rooms keep their floor finish without contributing generic proposals", () => {
  const rooms = [room("living", "living", box(0, 0, 4500, 5000)),
    { ...room("study", "study", box(2800, 0, 4500, 3600)), shared: true }];
  const drawing = {items:[],paths:[]};
  const concept = design.furnishPlan(drawing, rooms, {floor:"oak"}, [], new Set(["living"]));
  const studyOnly = design.furnishPlan(drawing, rooms.slice(1), {floor:"oak"});
  assert.deepEqual(concept.proposals, studyOnly.proposals);
  assert.equal(concept.surfaceRegions.length, 2);
});
