import test from "node:test";
import assert from "node:assert/strict";

const roomBox = (width, depth, kind = "living", label = "Living room") => ({
  id: "res-living", kind, label, bounds: { minX: 0, minY: 0, maxX: width, maxY: depth },
  contains: ([x, y]) => x > 0 && x < width && y > 0 && y < depth
});

const door = (id, x, y, axis) => ({
  id, axis, kind: "door", span: 950, bounds: axis === "x"
    ? { minX: x - 475, minY: y - 70, maxX: x + 475, maxY: y + 70 }
    : { minX: x - 70, minY: y - 475, maxX: x + 70, maxY: y + 475 }
});

const item = (id, kind, minX, minY, maxX, maxY, fields = {}) => ({
  id, kind, bounds: { minX, minY, maxX, maxY }, ...fields
});

const planner = async () => (await import("../src/residential-living.js")).designLiving;

test("furnished plans retain the CAD sofa, chairs, tables and their fitted positions", async () => {
  const designLiving = await planner();
  const room = roomBox(7200, 5400, "living", "Living and Dining");
  const drawing = { paths: [], items: [
    item("sofa", "sofa", 100, 800, 920, 2600, { angle: 90, size: { width: 1800, depth: 820 } }),
    item("coffee", "coffee table", 1600, 1350, 2180, 2050),
    item("chair", "chair", 1300, 3000, 2000, 3800, { seatStyle: "armchair" }),
    item("dining", "dining table", 4220, 1750, 5520, 2650),
    item("dining:chair:1", "chair", 4400, 1170, 4830, 1750, { seatStyle: "dining" }),
    item("dining:chair:2", "chair", 4890, 2650, 5320, 3230, { seatStyle: "dining" })
  ] };
  const initial = structuredClone(drawing);
  const concept = designLiving({ drawing, room });
  assert.equal(concept.condition, "furnished");
  assert.deepEqual(drawing, initial);
  assert.ok(concept.parts.some(part => part.role === "rug"));
  assert.ok(concept.parts.every(part => !part.cadId));
  assert.ok(concept.parts.every(part => !["sofa", "armchair", "coffee-table", "dining-table", "dining-chair"].includes(part.role)));
});

test("a bare living room offers different seating axes, each with an entry-to-exit route", async () => {
  const designLiving = await planner();
  const room = roomBox(5800, 4500);
  const openings = [door("entry", 900, 0, "x"), door("exit", 4900, 4500, "x")];
  const input = { drawing: { paths: [], items: [] }, room, openings };
  const first = designLiving(input);
  const second = designLiving({ ...input, alternative: 1 });
  const firstSofa = first.parts.find(part => part.role === "sofa");
  const secondSofa = second.parts.find(part => part.role === "sofa");
  assert.equal(first.condition, "bare");
  assert.ok(first.alternatives.length >= 2);
  assert.ok(firstSofa && secondSofa);
  assert.ok(Math.hypot(...firstSofa.position.map((value, index) => value - secondSofa.position[index])) > 1200);
  assert.notEqual(firstSofa.angle, secondSofa.angle);
  for (const layout of [first, second]) {
    assert.ok(layout.parts.some(part => part.role === "coffee-table"));
    assert.ok(layout.parts.some(part => part.role === "rug"));
    assert.equal(layout.circulation.widthMm, 800);
    assert.ok(layout.circulation.path[0][1] < 700);
    assert.ok(layout.circulation.path.at(-1)[1] > 3800);
    assert.ok(layout.circulation.path.every(room.contains));
  }
  assert.deepEqual(designLiving(input), first);
});

test("dining placement keeps the changed entrance-to-exit route clear with chairs pulled out", async () => {
  const designLiving = await planner();
  const room = roomBox(4500, 4400, "dining", "Dining room");
  const entry = door("entry", 760, 0, "x");
  const drawing = { paths: [], items: [] };
  const first = designLiving({ drawing, room, openings: [entry, door("exit", 770, 4400, "x")] });
  const changed = designLiving({ drawing, room, openings: [entry, door("exit", 3720, 4400, "x")] });
  for (const layout of [first, changed]) {
    const table = layout.parts.find(part => part.role === "dining-table");
    const chairs = layout.parts.filter(part => part.role === "dining-chair");
    assert.ok(table);
    assert.equal(chairs.length, 4);
    assert.equal(layout.circulation.chairPulloutMm, 450);
    for (const chair of chairs) {
      const radians = chair.angle * Math.PI / 180;
      const pulled = [chair.position[0] - 450 * Math.sin(radians), chair.position[1] + 450 * Math.cos(radians)];
      assert.ok(room.contains(pulled));
      for (const point of layout.circulation.path) {
        const [dx, dy] = point.map((value, index) => value - pulled[index]);
        const edgeX = Math.max(Math.abs(dx * Math.cos(radians) + dy * Math.sin(radians)) - chair.size[0] / 2, 0);
        const edgeY = Math.max(Math.abs(dx * Math.sin(radians) - dy * Math.cos(radians)) - chair.size[2] / 2, 0);
        assert.ok(Math.hypot(edgeX, edgeY) >= 399);
      }
    }
  }
  assert.ok(first.circulation.path.at(-1)[0] < 1200);
  assert.ok(changed.circulation.path.at(-1)[0] > 3300);
});

test("a narrow dining room rejects a table whose chairs would cut off the through route", async () => {
  const designLiving = await planner();
  const room = roomBox(2350, 4100, "dining", "Dining room");
  const openings = [door("entry", 1150, 0, "x"), door("exit", 1150, 4100, "x")];
  const layout = designLiving({ drawing: { paths: [], items: [] }, room, openings });
  assert.ok(layout.parts.every(part => !["dining-table", "dining-chair"].includes(part.role)));
  assert.ok(layout.notes.some(note => /chairs|clearance/i.test(note)));
});

test("a bare open-plan room fits both groups and grounds the dining group near its CAD label", async () => {
  const designLiving = await planner();
  const room = roomBox(8600, 5200, "living", "Living / Dining");
  const drawing = { paths: [], items: [], annotationNotes: [
    { text: "Living room", point: [1900, 2900] }, { text: "Dining", point: [6600, 2600] }
  ] };
  const openings = [door("entry", 1000, 0, "x"), door("exit", 7500, 0, "x")];
  const layout = designLiving({ drawing, room, openings });
  assert.ok(layout.parts.find(part => part.role === "sofa").position[0] < 4300);
  assert.ok(layout.parts.find(part => part.role === "dining-table").position[0] > 4300);
  assert.ok(layout.parts.some(part => part.role === "pendant"));
  assert.ok(layout.circulation.path.length > 2);
});

test("a verified living window receives curtains only while its clear return fits", async () => {
  const designLiving = await planner();
  const room = roomBox(5700, 4400);
  const window = { id: "window", kind: "window", axis: "x", span: 1300,
    bounds: { minX: 2200, maxX: 3500, minY: -90, maxY: 0 } };
  const drawing = { paths: [], items: [] };
  const input = { drawing, room, openings: [window] };
  const curtains = designLiving({ ...input, reviews: { window: { confirmed: true, sill: 600, height: 1500 } } });
  assert.ok(curtains.parts.some(part => part.role === "curtain"));
  assert.ok(designLiving(input).parts.every(part => part.role !== "curtain"));
  const restricted = { ...room, contains: ([x, y]) => room.contains([x, y]) && (y > 350 || x > 2180 && x < 3520) };
  assert.ok(designLiving({ ...input, room: restricted, reviews: { window: { confirmed: true, sill: 600, height: 1500 } } })
    .parts.every(part => part.role !== "curtain"));
});

test("furnished spaces retain a local preview when an existing obstruction prevents a through route", async () => {
  const designLiving = await planner();
  const room = roomBox(5600, 4400);
  const openings = [door("entry", 850, 0, "x"), door("exit", 4700, 4400, "x")];
  const drawing = { paths: [], items: [
    item("sofa", "sofa", 1600, 100, 3400, 920, { angle: 0, size: { width: 1800, depth: 820 } }),
    item("cabinet", "cabinet", 4010, 3650, 5400, 4390)
  ] };
  const concept = designLiving({ drawing, room, openings });
  assert.equal(concept.circulation, undefined);
  assert.ok(room.contains(concept.camera.position));
  assert.ok(room.contains(concept.camera.target));
});

test("a compact lobby can include a table while retaining its door-to-door route", async () => {
  const designLiving = await planner();
  const room = { ...roomBox(3900, 3200, "living", "Lobby"), suggestedLounge:true };
  const openings = [door("entry", 3150, 0, "x"), door("exit", 3150, 3200, "x")];
  const result = designLiving({ drawing:{ paths:[],items:[] }, room, openings, presentation:"automatic" });
  assert.ok(result.parts.some(piece=>piece.role==="side-table" || piece.role==="coffee-table"));
  assert.ok(result.circulation?.path.length > 1);
});

test("floor generation runs coordinated search for standalone lobbies and dining rooms", async () => {
  const {designLiving, auditAmberEdits} = await import("../src/residential-living.js");
  for (const [room,openings,needed,excluded] of [
    [{...roomBox(3900,3200,"living","Lobby"),suggestedLounge:true},
      [door("entry",3150,0,"x"),door("exit",3150,3200,"x")],"sofa","dining-table"],
    [roomBox(4500,4400,"dining","Dining room"),
      [door("entry",760,0,"x"),door("exit",770,4400,"x")],"dining-table","sofa"]
  ]) {
    const result=designLiving({drawing:{paths:[],items:[]},room,openings,presentation:"floor-auto",effort:"low"});
    assert.equal(result.resolvedPresentation,"case:coordinated");
    assert.ok(result.parts.some(part=>part.role===needed));
    assert.ok(result.parts.every(part=>part.role!==excluded));
    assert.equal(auditAmberEdits(result,result.parts,room).feasible,true);
  }
});
