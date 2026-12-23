import test from "node:test";
import assert from "node:assert/strict";
import { classifyFurnitureBlock, recogniseCadLinework } from "../src/cad-symbols.js";

const line = (start, end, layer = "Furniture", id) => ({ points: [start, end], closed: false, layer, role: "linework", id });
const edges = (x0, y0, x1, y1) => [
  line([x0, y0], [x1, y0]), line([x1, y0], [x1, y1]),
  line([x1, y1], [x0, y1]), line([x0, y1], [x0, y0])
];
function item(kind, paths, id = "insert") {
  const xs = paths.flatMap(path => path.points.map(p => p[0]));
  const ys = paths.flatMap(path => path.points.map(p => p[1]));
  const bounds = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
  return { id, kind, name: kind, layer: "Furniture", bounds, paths, angle: 0, origin: [0, 0],
    size: { width: bounds.maxX - bounds.minX, depth: bounds.maxY - bounds.minY } };
}
const circle = (cx, cy, r, id) => ({
  ...line([cx, cy], [cx, cy], "Furniture", id), closed: true, shape: "CIRCLE",
  points: Array.from({ length: 36 }, (_, i) => [cx + r * Math.cos(i * Math.PI / 18), cy + r * Math.sin(i * Math.PI / 18)])
});
const living = [{ text: "Living Room", point: [1000, 1000] }];

test("uses the paired upholstery seams to put the backs of opposing seats on opposite physical sides", () => {
  const make = mirror => [
    ...edges(0, 0, 800, 800),
    line([mirror ? 595 : 205, 100], [mirror ? 595 : 205, 700]),
    line([mirror ? 620 : 180, 100], [mirror ? 620 : 180, 700])
  ];
  const west = classifyFurnitureBlock(item("chair", make(false)), living);
  const east = classifyFurnitureBlock(item("chair", make(true)), living);
  assert.equal(west.angle, -90);
  assert.equal(east.angle, 90);
});

test("splits a composite bed into a west-headed bed and two independent nightstands", () => {
  const inst = item("bed", [
    ...edges(65, 620, 1980, 2300),
    line([0, 530], [0, 2390]),
    ...edges(0, 0, 520, 530), circle(260, 265, 200), circle(260, 265, 150),
    ...edges(0, 2390, 520, 2920), circle(260, 2655, 200), circle(260, 2655, 150)
  ]);
  const bed = classifyFurnitureBlock(inst, []);
  const parts = recogniseCadLinework([], [bed], []);
  assert.equal(bed.angle, -90);
  assert.ok(Math.abs(bed.size.width - 1680) < .01);
  assert.ok(Math.abs(bed.size.depth - 1980) < .01);
  assert.deepEqual(parts.map(part => part.kind), ["side table", "side table"]);
});

test("extracts dining chairs from beyond the tabletop perimeter and turns them toward the table", () => {
  const chair = (x, y) => [...edges(x, y, x + 400, y + 330), line([x + 30, y + 25], [x + 370, y + 25])];
  const inst = item("dining table", [...edges(0, 0, 1700, 850), ...chair(120, -330), ...chair(650, -330),
    ...chair(120, 850), ...chair(650, 850)]);
  const table = classifyFurnitureBlock(inst, []);
  const chairs = recogniseCadLinework([], [table], []);
  assert.deepEqual(table.size, { width: 1700, depth: 850 });
  assert.deepEqual(chairs.map(chair => chair.angle).sort((a, b) => a - b), [0, 0, 180, 180]);
});

test("recognises small round side tables adjacent to seating", () => {
  const seat = item("sofa", edges(600, 0, 2100, 800));
  const [side] = recogniseCadLinework([circle(300, 400, 215, "round")], [seat], living);
  assert.equal(side.kind, "side table");
});

test("recovers U-shaped kitchen base cabinets from the inner edges and two returns", () => {
  const path = (start, end, index) => line(start, end, "F-Sanitary", String(index));
  const paths = [
    path([-600, 0], [0, 0], 0), path([0, 0], [0, 2600], 1), path([0, 2600], [1300, 2600], 2),
    path([1300, 2600], [1300, 0], 3), path([1300, 0], [1900, 0], 4)
  ];
  const cabinets = recogniseCadLinework(paths, [item("kitchen sink", edges(1400, 1100, 1800, 1650))],
    [{ text: "Kitchen", point: [650, 1400] }]);
  assert.equal(cabinets.filter(cabinet => cabinet.kind === "cabinet").length, 3);
  assert.ok(cabinets.every(cabinet => Math.abs(cabinet.size.depth - 600) < .01));
});

test("finds a closed study-desk footprint when a nearby chair faces its long edge", () => {
  const desk = {
    ...line([0, 0], [0, 0], "Furniture", "desk"), closed: true, shape: "LWPOLYLINE",
    points: [[0, 0], [900, 0], [900, 600], [0, 600]]
  };
  const chair = item("chair", edges(240, -580, 660, -150));
  const [found] = recogniseCadLinework([desk], [chair], [{ text: "Study room", point: [500, 800] }]);
  assert.equal(found?.kind, "desk");
  assert.equal(found.angle, 180);
  assert.ok(Math.abs(found.size.width - 900) < .01 && Math.abs(found.size.depth - 600) < .01);
});

test("recognises an exploded upholstered seat and its concentric-square end table on a neutral layer", () => {
  const arms = [[0, 115], [1280, 116]].map(([x, inside]) => ({
    ...line([x, 0], [x, 0]),
    points: Array.from({ length: 18 }, (_, n) => [
      x + (x === 0 ? inside : -inside) * (n / 17) ** 2, 660 * n / 17
    ])
  }));
  const seating = [line([0, 0], [1280, 0]), ...arms, ...edges(115, 95, 1164, 660),
    line([115, 143], [1164, 143]), line([650, 143], [650, 609])];
  const table = [0, 9, 30].flatMap(inset => edges(1350 + inset, 120 + inset, 1731 - inset, 501 - inset));
  const drawn = [...seating, ...table].map((path, n) => ({ ...path, layer: "HAT", id: String(n) }));
  const found = recogniseCadLinework(drawn, [], []);
  assert.deepEqual(found.map(item => item.kind), ["sofa", "side table"]);
  assert.equal(found[0].angle, 0);
});
