import test from "node:test";
import assert from "node:assert/strict";
import { designBedroom } from "../src/bedroom-design.js";

const bed = { id: "bed", kind: "bed", angle: 0, size: { width: 1600, depth: 2000 },
  bounds: { minX: 700, maxX: 2300, minY: 100, maxY: 2100 }, origin: [1500,1100] };
const box = (minX, minY, maxX, maxY) => ({ minX, minY, maxX, maxY });
const rectangle = (id, bounds) => ({ id, role: "wall", closed: true, points: [
  [bounds.minX,bounds.minY], [bounds.maxX,bounds.minY], [bounds.maxX,bounds.maxY], [bounds.minX,bounds.maxY]
] });
const room = {id:"room",kind:"bedroom",bounds:box(0,0,3000,4000), contains: ([x,y]) => x>=0&&x<=3000&&y>=0&&y<=4000, openings: [] };
const space = (items=[bed], wall=[rectangle("head",box(-100,-120,3100,0))]) => ({items,paths:wall});
const list = (role) => role.map(i=>[i.id,i.assetId]);
const generated = room => designBedroom({ drawing:space(),room,ceiling:2800 });

test("places a wall-mounted field across the measured CAD bed with paired tables and lights", () => {
  const result=generated(room);
  assert.equal(result.bed.id,"bed");
  assert.equal(result.pieces.find(i=>i.role==="headwall").wallId,"head");
  assert.equal(result.pieces.filter(i=>i.role==="bedside").length,2);
  assert.equal(result.pieces.filter(i=>i.role==="reader").length,2);
  assert.deepEqual(list(result.pieces),list(generated(room).pieces));
});

test("uses one dressing side if the reviewed bed sits next to a return", () => {
  const close = {...bed,bounds:box(165,100,1765,2100),origin:[965,1100]};
  const result=designBedroom({drawing:space([close]),room,ceiling:2800});
  assert.deepEqual(result.pieces.filter(i=>i.role==="bedside").map(i=>i.side),[1]);
  assert.deepEqual(result.pieces.filter(i=>i.role==="reader").map(i=>i.side),[1]);
  assert.deepEqual(close.bounds,box(165,100,1765,2100));
});

test("a head-wall opening prevents building the field across it", () => {
  const opening = {id:"window",kind:"window",axis:"x",bounds:box(735,-120,2240,0),span:1505};
  const result=designBedroom({drawing:space(),room,ceiling:2800,openings:[opening],reviews:{window:{confirmed:true,height:1100,sill:700}}});
  assert.equal(result.pieces.some(i=>i.role==="headwall"),false);
  assert.match(result.notes.join(" "),/window/i);
});

test("curtain stack respects the adjacent door and wardrobe swing", () => {
  const right=rectangle("right",box(3000,-100,3120,4100));
  const opening={id:"window",kind:"window",axis:"y",bounds:box(3000,2220,3120,3310),span:1090};
  const adjacent={id:"door",kind:"door",axis:"y",bounds:box(3000,3315,3120,3980)};
  const args={drawing:space([bed],[rectangle("head",box(-100,-120,3100,0)),right]),room,ceiling:2800,
    openings:[opening,adjacent],reviews:{window:{confirmed:true,height:1200,sill:800}}};
  const result=designBedroom(args);
  assert.equal(result.pieces.find(i=>i.role==="curtain")?.stacks.length,1);
  const cabinet={id:"wardrobe",kind:"cabinet",bounds:box(2430,1550,2990,2210)};
  const blocked=designBedroom({...args,drawing:{...args.drawing,items:[bed,cabinet]}});
  assert.equal(blocked.pieces.some(i=>i.role==="curtain"),false);
  assert.match(blocked.notes.join(" "),/stack/i);
});

test("a confirmed high-sill window creates a selectable workspace when the chair approach fits", () => {
  const window = {id:"workspace-window",kind:"window",bounds:box(1000,3960,2000,4040)};
  const input = {drawing:space(),room,ceiling:2800,openings:[window],
    reviews:{[window.id]:{confirmed:true,sill:900,height:1100}}};
  assert.deepEqual(designBedroom(input).layouts,["Storage and relaxation","Window workspace"]);
  const option = designBedroom({...input,layout:1});
  assert.ok(option.pieces.some(i=>i.role==="desk"));
  assert.ok(option.pieces.some(i=>i.role==="desk-chair"));
  assert.equal(option.bed.id,"bed");
});

test("proposes a bed for a bare room with usable side and foot space", () => {
  const result=designBedroom({drawing:space([]),room,ceiling:2800});
  assert.ok(result.pieces.some(piece=>piece.role==="bed" && !piece.cadId));
});


test("mounts the TV at a recessed wall face inside the room bounding box", () => {
  const recessed = { ...room, contains: ([x,y]) => x>=0 && x<=3000 && y>=0 && y<=3830 };
  const opposite = rectangle("opposite",box(0,3830,3000,3950));
  const result = designBedroom({drawing:space([bed],[opposite]),room:recessed,ceiling:2800});
  assert.equal(result.pieces.find(piece=>piece.role==="tv")?.position[1], 3765);
});

test("full layout search can move a proposed bed to a furnished head wall", () => {
  const wide = { ...room, bounds: box(0, 0, 4000, 4000),
    contains: ([x,y]) => x >= 0 && x <= 4000 && y >= 0 && y <= 4000 };
  const right = rectangle("right", box(4000, -100, 4120, 4100));
  const input = { drawing: space([], [right]), room: wide, ceiling: 2800 };
  const quick = designBedroom({ ...input, effort: "low" });
  const result = designBedroom({ ...input, effort: "high" });
  assert.ok(result.checked > quick.checked);
  assert.ok(result.score >= quick.score);
  assert.equal(result.pieces.find(piece => piece.role === "headwall")?.wallId, "right");
  assert.ok(result.pieces.some(piece => piece.role === "tv"));
  assert.ok(result.pieces.some(piece => piece.role === "media-console"));
});


test("a proposed bed favors a different head wall when doors flank its best furnishing position", () => {
  const wide = { ...room, bounds: box(0, 0, 5000, 4200),
    contains: ([x,y]) => x >= 0 && x <= 5000 && y >= 0 && y <= 4200 };
  const head = rectangle("head", box(-100, -120, 5100, 0));
  const input = { drawing: space([], [head]), room: wide, ceiling: 2800 };
  const doors = [{kind:"door",bounds:box(750,-80,1450,0)}, {kind:"door",bounds:box(3550,-80,4250,0)}];
  assert.equal(designBedroom(input).bed.angle, 0);
  assert.notEqual(designBedroom({...input,openings:doors}).bed.angle, 0);
});
