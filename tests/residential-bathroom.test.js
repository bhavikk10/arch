import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { readDrawing } from "../src/drawing.js";
import { detectFigures, scopePlan } from "../src/drawing-figures.js";
import { detectOpenings } from "../src/openings.js";
import { roomDetailLinks } from "../src/room-detail-links.js";
import { designBathroom } from "../src/residential-bathroom.js";

const box = (minX, minY, maxX, maxY) => ({ minX, minY, maxX, maxY });
const room = { id: "bath-a", kind: "bathroom", label: "Bathroom", bounds: box(0, 0, 1800, 3600),
  contains: ([x, y]) => x >= 0 && x <= 1800 && y >= 0 && y <= 3600 };

test("a window can border the low curbless floor while the shower hardware fits on a clear wall", () => {
  const source = new URL("../references/planner-v2/independent/innerscene-2bhk.dxf", import.meta.url);
  const full = readDrawing(readFileSync(source,"utf8"));
  const { figures } = detectFigures(full);
  const figure = figures.find(item => item.label === "Floor plan in drawing block");
  const drawing = scopePlan(full,figure);
  const bathroom = roomDetailLinks(full,figure,figures).find(item => item.label === "Bathroom");
  const result = designBathroom({ drawing, room:bathroom, openings:detectOpenings(drawing), wallHeight:2700 });
  assert.ok(result.alternatives.length >= 2);
  assert.equal(result.planningStatus,"review");
  const roles = new Set(result.parts.map(part=>part.role));
  for (const role of ["concept-vanity","concept-wc","concept-shower","rain-shower"]) assert.ok(roles.has(role),role);
});

test("reviewing the en-suite window enables low fixtures without reusing the unreviewed search", () => {
  const source = new URL("../references/planner-v2/independent/innerscene-2bhk.dxf", import.meta.url);
  const full = readDrawing(readFileSync(source,"utf8"));
  const { figures } = detectFigures(full);
  const figure = figures.find(item => item.label === "Floor plan in drawing block");
  const drawing = scopePlan(full,figure);
  const ensuite = roomDetailLinks(full,figure,figures).find(item => item.label === "En-Suite");
  const openings = detectOpenings(drawing);
  const window = openings.find(opening=>opening.kind==="window" && opening.bounds.minX > ensuite.bounds.maxX &&
    opening.bounds.minX < ensuite.bounds.maxX+170 && opening.bounds.minY < ensuite.bounds.maxY &&
    opening.bounds.maxY > ensuite.bounds.minY);
  assert.ok(window);
  const input = { drawing, room:ensuite, openings, wallHeight:2700, alternativeCache:new Map() };
  const unresolved = designBathroom(input);
  assert.equal(unresolved.alternatives.length,0);
  assert.ok(unresolved.notes.some(note=>note.includes("sill")));
  const reviewed = designBathroom({...input,reviews:{[window.id]:{confirmed:true,sill:900,height:900}}});
  assert.ok(reviewed.alternatives.length>=2);
  assert.equal(reviewed.planningStatus,"review");
});

const items = [
  { id: "basin-a", kind: "washbasin", bounds: box(1300, 620, 1750, 1180) },
  { id: "wc-a", kind: "toilet", bounds: box(1190, 1510, 1780, 1890) },
  { id: "shower-tap", name: "Faucet - Bathroom front", kind: "faucet", bounds: box(1740, 2870, 1800, 3030) }
];
const divider = { id: "wet-divider", layer: "f-sanitary", shape: "LINE", points: [[0, 2310], [1800, 2310]] };
const glazing = { id: "window-a", kind: "window", axis: "x", bounds: box(480, 3600, 1080, 3700), span: 600 };

function withDoor(hinge, from, to) {
  const points = Array.from({ length: 19 }, (_, index) => {
    const theta = (from + (to - from) * index / 18) * Math.PI / 180;
    return [hinge[0] + 750 * Math.cos(theta), hinge[1] + 750 * Math.sin(theta)];
  });
  const door = { id: "bath-door", layer: "A-Door", shape: "ARC", points };
  return { drawing: { items: structuredClone(items), paths: [structuredClone(divider), door] },
    room: { ...room, openings: [{ pathId: door.id, center: hinge[0] === 0 ? [375, 0] : [1800, 650] }] },
    openings: [glazing] };
}

const part = (design, kind) => design.parts.find(item => item.id === `residential:bath-a:${kind}`);

test("a drawn divider and wet outlet anchor the shower while the vanity stays on the CAD basin axis", () => {
  const baseline = withDoor([0, 0], 0, 90);
  const original = structuredClone(baseline.drawing);
  const design = designBathroom(baseline);
  const vanity = part(design, "vanity");
  const mirror = part(design, "mirror");
  const light = part(design, "mirror-light");
  const mixer = part(design, "basin-mixer");
  const screen = part(design, "shower-screen");
  assert.ok(vanity?.primitives.some(primitive => primitive.material === "ceramic"));
  assert.deepEqual(vanity.quote.replacesCadIds, ["basin-a"]);
  assert.deepEqual([vanity.position[1], mirror.position[1], light.position[1], mixer.position[1]], [900, 900, 900, 900]);
  assert.ok(mirror.lift > mixer.lift);
  assert.ok(light.light.power > 0 && light.position[0] >= mixer.position[0]);
  assert.equal(screen.position[1], 2310);
  assert.ok(screen.position[0] - screen.size[0] / 2 >= 650);
  assert.ok(part(design, "wet-floor").quote.evidence.includes("wet-divider"));
  assert.ok(design.notes.join(" ").includes("shower-tap"));
  assert.ok(design.parts.flatMap(item => item.quote?.replacesCadIds ?? []).every(id => id === "basin-a"));
  assert.deepEqual(baseline.drawing, original);
  assert.deepEqual(design.parts, designBathroom(baseline).parts);
  assert.ok(room.contains(design.camera.position));
});

test("a moved inward door leaves the CAD basin intact and removes colliding new vanity work from the quote", () => {
  const baseline = designBathroom(withDoor([0, 0], 0, 90));
  const revised = withDoor([1800, 275], 90, 180);
  const design = designBathroom(revised);
  assert.ok(part(baseline, "vanity")?.quote);
  assert.equal(part(design, "vanity"), undefined);
  assert.equal(part(design, "basin-mixer"), undefined);
  assert.equal(part(design, "mirror"), undefined);
  assert.equal(part(design, "mirror-light"), undefined);
  assert.deepEqual(part(design, "shower-screen").position, part(baseline, "shower-screen").position);
  assert.deepEqual(revised.drawing.items, items);
  assert.match(design.notes.join(" "), /door swing/i);
});

test("a powder room with an established basin faucet receives no second mixer or conjectural shower", () => {
  const input = withDoor([0, 0], 0, 90);
  input.room.label = "Powder Rm.";
  input.drawing.items = [...items.slice(0, 2), { id: "basin-tap", kind: "faucet", bounds: box(1700, 860, 1760, 940) }];
  const design = designBathroom(input);
  assert.ok(part(design, "vanity"));
  assert.equal(part(design, "basin-mixer"), undefined);
  assert.equal(part(design, "wet-floor"), undefined);
  assert.equal(part(design, "shower-screen"), undefined);
  assert.ok(design.notes.join(" ").includes("basin-tap"));
});

test("a compact side-entry shower can reduce its depth to clear the drawn door swing", () => {
  const input = withDoor([0, 49], 0, 90);
  input.drawing.paths = [input.drawing.paths[1]];
  input.room.openings[0].center = [0, 379];
  input.room.bounds = box(0, 0, 1485, 1710);
  input.room.contains = ([x, y]) => x >= 0 && x <= 1485 && y >= 0 && y <= 1710;
  input.drawing.paths[0].points = input.drawing.paths[0].points.map(([x, y]) => [x * .88, 49 + (y - 49) * .88]);
  input.drawing.items = [
    { id: "short-basin", kind: "washbasin", bounds: box(69, 1209, 640, 1626) },
    { id: "short-wc", kind: "toilet", bounds: box(986, 997, 1346, 1598) },
    { id: "short-supply", kind: "faucet", bounds: box(1400, 353, 1491, 554) }
  ];
  input.openings = [];
  const design = designBathroom(input);
  const floor = part(design, "wet-floor");
  assert.ok(floor);
  assert.ok(floor.position[0] - floor.size[0] / 2 > 675);
  assert.ok(floor.position[0] + floor.size[0] / 2 < 1485);
  assert.ok(part(design, "shower-screen"));
  assert.ok(design.notes.join(" ").includes("short-supply"));
});

test("retain-basin option leaves original services and the drawn shower divider in place", () => {
  const input=withDoor([0,0],0,90);
  const fitted=designBathroom(input);
  const option=designBathroom({...input,alternative:1});
  assert.ok(fitted.alternatives.includes("Retain CAD basin"));
  assert.equal(part(option,"vanity"),undefined);
  assert.deepEqual(part(option,"shower-screen"),part(fitted,"shower-screen"));
});

test("proposes a fixture group for a bare bathroom and flags service review", () => {
  const result=designBathroom({drawing:{items:[],paths:[]},room});
  assert.deepEqual(result.parts.slice(0,3).map(part=>part.role),["concept-vanity","concept-wc","concept-shower"]);
  const [width, , depth] = part(result, "concept-shower").size;
  const showerShare = width * depth / (1800 * 3600);
  assert.ok(showerShare >= .2 && showerShare <= .3);
  assert.ok(result.parts.some(part=>part.role==="rain-shower"));
  assert.ok(result.parts.some(part=>part.role==="vanity-mirror"));
  assert.match(result.notes.join(" "),/Plumbing and waterproofing require review/);
});

test("a compact empty bathroom searches for a fixture group clear of a real entry", () => {
  const input = { drawing: { items: [], paths: [] }, room: { ...room, bounds: box(0, 0, 1600, 2250),
    contains: ([x, y]) => x >= 0 && x <= 1600 && y >= 0 && y <= 2250,
    openings: [{ pathId: "entry", center: [1170, 0], span: 725 }] }, effort: "low" };
  const result = designBathroom(input);
  assert.ok(part(result, "concept-vanity"));
  assert.ok(part(result, "concept-wc"));
  assert.ok(part(result, "concept-shower"));
  assert.equal(result.alternatives.length, 1);
});

test("deeper bathroom search returns distinct selectable fixture layouts", () => {
  const input = { drawing: { items: [], paths: [] }, room, effort: "high" };
  const result = designBathroom(input);
  assert.ok(result.refined>0,"bare fixtures should be refined");
  assert.ok(result.alternatives.length >= 3);
  const other = designBathroom({ ...input, alternative: result.alternatives.length - 1 });
  const shape = design => design.parts.slice(0, 3).map(({ position, size }) => [position, size]);
  assert.notDeepEqual(shape(result), shape(other));
});

test("a bathroom requested for accessible use requires a clear accessible entry", () => {
  const drawing = { items: [], paths: [] };
  const accessibleRoom = { ...room, bounds: box(0, 0, 2800, 3300), accessible: true,
    contains: ([x, y]) => x >= 0 && x <= 2800 && y >= 0 && y <= 3300 };
  const opening = { pathId: "entry", center: [1800, 0] };
  const design = span => designBathroom({ drawing, effort: "low", room: { ...accessibleRoom, openings: [{ ...opening, span }] } });
  assert.ok(part(design(1000), "concept-wc"));
  const narrow = design(740);
  assert.equal(narrow.parts.length, 0);
  assert.match(narrow.condition, /bathroom needs review/i);
});

test("a small bare powder room reserves space for a basin and WC without a shower", () => {
  const powder = { ...room, label:"Powder Rm.", bounds:box(0,0,1450,1750),
    contains:([x,y])=>x>=0&&x<=1450&&y>=0&&y<=1750,
    openings:[{pathId:"door",center:[725,0],span:800}]};
  const result=designBathroom({room:powder,drawing:{items:[],paths:[]}});
  assert.deepEqual(result.parts.slice(0,2).map(part=>part.role),["concept-vanity","concept-wc"]);
  assert.ok(!result.parts.some(part=>part.role==="concept-shower"));
});
