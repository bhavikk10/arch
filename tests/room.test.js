import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readDrawing } from "../src/drawing.js";
import { quoteFor, quoteCsv } from "../src/quote.js";

const room = readFileSync(new URL("../public/sample-room.dxf", import.meta.url), "utf8");
const parse = (text = room, units) => readDrawing(text.replaceAll("\r\n", "\n"), units);
const sample = room.replaceAll("\r\n", "\n");

test("the actual DXF yields its wall extents and five individual pieces", () => {
  const drawing = parse();
  assert.deepEqual(drawing.bounds, { minX: 0, minY: 0, maxX: 6400, maxY: 4700 });
  assert.equal(drawing.items.length, 5);
  assert.deepEqual(drawing.items.filter(x => x.kind === "chair").map(x => x.id), ["A04", "A05"]);
  assert.equal(drawing.paths.filter(p => p.role === "wall").length, 7);
  assert.equal(drawing.warnings.length, 0);
});

test("world geometry respects the insertion's rotation, block base and scale", () => {
  const rotated = parse().items.find(x => x.id === "A05");
  assert.ok(rotated, "rotated chair exists");
  assert.equal(rotated.angle, 180);
  assert.ok(Math.abs(rotated.bounds.minX - 4500) < 0.001);
  assert.ok(Math.abs(rotated.bounds.minY - 1695) < 0.001);
  const shifted = sample.replace(/(AcDbBlockBegin\n2\nSOFA_3_SEAT\n70\n0\n10\n)0\n20\n0/, "$1100\n20\n50");
  const scaled = shifted.replace(/(\n5\nA01\n[\s\S]*?\n41\n)1\n42\n1/, "$12\n42\n1");
  const sofa = parse(scaled).items.find(x => x.id === "A01");
  assert.equal(sofa.bounds.minX, 580);
  assert.equal(sofa.bounds.minY, 3340);
  assert.equal(sofa.bounds.maxX - sofa.bounds.minX, 4400);
});

test("unitless input needs a decision; inches and millimetres are converted consistently", () => {
  const unitless = sample.replace("$INSUNITS\n70\n4", "$INSUNITS\n70\n0");
  assert.throws(() => parse(unitless), { code: "UNITS" });
  assert.equal(parse(unitless, 4).bounds.maxX, 6400);
  assert.equal(parse(unitless, 1).bounds.maxX, 162560);
});

test("paper-space duplicates are ignored; array inserts become distinct units", () => {
  const extra = "\n0\nINSERT\n5\nA06\n67\n1\n8\nA-FURN\n2\nDINING_CHAIR\n10\n200\n20\n200\n";
  const layout = sample.replace(/\n0\nENDSEC\n0\nEOF\s*$/, extra + "0\nENDSEC\n0\nEOF\n");
  assert.equal(parse(layout).items.length, 5);
  const array = sample.replace(/(\n5\nA04\n[\s\S]*?\n50\n0)\n0/, "$1\n70\n2\n44\n650\n0");
  const chairs = parse(array).items.filter(x => x.kind === "chair");
  assert.equal(chairs.length, 3);
  assert.equal(new Set(chairs.map(x => x.id)).size, 3);
  assert.equal(chairs[1].origin[0] - chairs[0].origin[0], 650);
});

test("unknown named blocks are reviewable and unsupported data is disclosed", () => {
  const changed = sample.replaceAll("SOFA_3_SEAT", "B_174");
  assert.equal(parse(changed).items.find(x => x.id === "A01")?.kind, "unknown");
  const extra = changed.replace(/\n0\nENDSEC\n0\nEOF\s*$/, "\n0\nHATCH\n8\nA-HATCH\n0\nENDSEC\n0\nEOF\n");
  assert.match(parse(extra).warnings.join(" "), /HATCH/);
  assert.throws(() => parse("This is not a DXF"));
});

test("local library blocks retain geometry with a historical group 1 path, while a true missing Xref is reported", () => {
  const withPath = flag => sample.replace(/(2\nCOFFEE_TABLE\n70\n)0([\s\S]*?\n3\nCOFFEE_TABLE\n1\n)\n/,
    (_, flags, path) => `${flags}${flag}${path}old-library.dwg\n`);
  const embedded = parse(withPath(2));
  assert.equal(embedded.items.find(item => item.id === "A02")?.kind, "coffee table");
  assert.equal(embedded.omissions.length, 0);
  assert.ok(parse(withPath(4)).omissions.some(item => /external reference/i.test(item.reason) && item.id === "A02"));
});

test("recognises standard fixture aliases and keeps drafting grid blocks out of the 3D object inventory", () => {
  const changed = sample.replaceAll("SOFA_3_SEAT", "RGOVN21T").replaceAll("COFFEE_TABLE", "closet3")
    .replaceAll("DINING_TABLE", "Basin2")
    .replace(/(\n5\nA02\n[\s\S]*?\n8\n)A-FURN/, "$1F-SANITARY")
    .replace(/(\n5\nA05\n[\s\S]*?\n8\n)A-FURN/, "$1A-GRID");
  const drawing = parse(changed);
  assert.equal(drawing.items.find(item => item.id === "A01")?.kind, "range");
  assert.equal(drawing.items.find(item => item.id === "A02")?.kind, "toilet");
  assert.equal(drawing.items.find(item => item.id === "A03")?.kind, "washbasin");
  assert.equal(drawing.items.some(item => item.id === "A05"), false);
  assert.ok(drawing.paths.some(path => path.id === "A05" && path.role === "reference"));
});

test("finds a round table and measured stair treads in exploded plan linework", () => {
  const circle = [0, "CIRCLE", 5, "FE31", 8, "A-FURN", 10, 3600, 20, 3100, 40, 310];
  const treads = Array.from({ length: 6 }, (_, i) => [0, "LINE", 5, `FE4${i}`, 8, "A-STAIR",
    10, 2800, 20, 900 + i * 240, 11, 3700, 21, 900 + i * 240]).flat();
  const changed = sample.replace("2\nENTITIES\n", `2\nENTITIES\n${[...circle, ...treads].join("\n")}\n`);
  const drawing = parse(changed);
  assert.equal(drawing.items.find(item => item.id === "symbol:FE31")?.kind, "round table");
  const flight = drawing.items.find(item => item.kind === "stairs");
  assert.equal(flight?.treads.length, 6);
  assert.equal(flight?.size.width, 900);
  assert.equal(flight?.sourceIds[0], "FE40");
});

test("visible block attributes are retained without reporting blank values as missing", () => {
  const attribute = (id, value, flags) => [0, "ATTRIB", 5, id, 8, "0", 10, 740, 20, 910, 40, 20,
    1, value, 2, "MARK", 70, flags].join("\n");
  const drawing = parse(sample.replace("2\nENTITIES\n", `2\nENTITIES\n${attribute("FE50", "Fixture tag", 0)}\n` +
    `${attribute("FE51", "Hidden tag", 1)}\n${attribute("FE52", "", 0)}\n`));
  assert.deepEqual(drawing.annotationNotes.filter(note => note.kind === "attribute").map(note => note.text), ["Fixture tag"]);
  assert.ok(!drawing.omissions.some(item => ["FE50", "FE51", "FE52"].includes(item.id)));
});

test("partial rates, separate chairs, client-supplied items and manual reviews are counted", () => {
  const edits = {
    A01: { rate: "32000.25", confirmed: true },
    A02: { rate: "", supply: "supplied" },
    A04: { rate: "4499.95" },
    A05: { rate: "4499.95" }
  };
  const quote = quoteFor(parse().items, edits);
  assert.equal(quote.pricedPaise, 4100015);
  assert.equal(quote.missing, 1);
  assert.equal(quote.unreviewed, 4);
  assert.equal(quote.rows.find(row => row.id === "A02").amountPaise, null);
  assert.equal(quote.rows.find(row => row.id === "A03").status, "Needs rate");
});

test("bad prices and unknown items stay unresolved, including in the export", () => {
  const drawing = parse(sample.replaceAll("SOFA_3_SEAT", "B_174"));
  const edits = {
    A01: { rate: "200" }, A02: { rate: "-50" }, A03: { rate: "0" },
    A04: { rate: "0.123" }, A05: { supply: "excluded" }
  };
  const quote = quoteFor(drawing.items, edits);
  assert.equal(quote.missing, 3);
  assert.equal(quote.pricedPaise, 0);
  assert.equal(quote.rows.find(row => row.id === "A01").status, "Identify item");
  assert.match(quoteCsv(quote), /A01.*B_174.*Identify item/);
  assert.match(quoteCsv(quote), /Client|Excluded/);
  assert.match(quoteCsv(quote), /Priced subtotal/);
  assert.equal(quoteFor(drawing.items, { A01: { kind: "sofa", rate: "200" } }).pricedPaise, 20000);
});

test("mirrored instances keep measured footprints and wall layers can be changed", () => {
  const mirrored = sample.replace(/(\n5\nA01\n[\s\S]*?\n41\n)1\n42\n1/, "$1-1\n42\n1");
  const drawing = readDrawing(mirrored, 4, { wallLayers: ["A-JOIN"] });
  const sofa = drawing.items.find(item => item.id === "A01");
  assert.deepEqual([sofa.bounds.minX, sofa.bounds.maxX], [-1420, 780]);
  assert.ok(drawing.paths.some(path => path.layer === "A-WALL"));
  assert.deepEqual([...new Set(drawing.paths.filter(path => path.role === "wall")
    .map(path => path.layer))], ["A-JOIN"]);
});

test("import preserves a bulged edge and wrapped arc and locates a missing block", () => {
  const changed = sample
    .replace("20\n0\n10\n160\n20\n0", "20\n0\n42\n0.5\n10\n160\n20\n0")
    .replace("50\n0\n51\n90", "50\n350\n51\n10")
    .replace(/(\n5\nA02\n[\s\S]*?\n2\n)COFFEE_TABLE/, "$1NOT_ATTACHED");
  const drawing = parse(changed);
  assert.ok(!drawing.omissions.some(entry => /bulge/i.test(entry.reason) && entry.id === "113"));
  assert.ok(drawing.paths.some(path => path.id === "113" && path.points.length > 4));
  assert.ok(drawing.omissions.some(entry => /NOT_ATTACHED/.test(entry.reason) && entry.id === "A02"));
  assert.equal(drawing.items.some(item => item.id === "A02"), false);
  const arc = drawing.paths.find(path => path.id === "123");
  assert.ok(arc.points.every(([x]) => x > 1500));
  assert.equal(Math.max(...arc.points.map(point => point[0])), 1540);
});

test("source annotations render separately and planar line import tolerates numerical Z noise", () => {
  const dimensionBlock = [0, "BLOCK", 5, "FE20", 2, "*D909", 70, 1, 10, 0, 20, 0, 30, 0,
    0, "LINE", 5, "FE21", 10, 1000, 20, 1070, 30, 0, 11, 1100, 21, 1070, 31, 0,
    0, "MTEXT", 5, "FE22", 10, 1050, 20, 1070, 30, 0, 40, 15, 71, 5, 1, "100", 0, "ENDBLK"].join("\n");
  const records = [
    0, "LINE", 5, "FE10", 8, "WALL", 10, 10, 20, 10, 30, 0, 11, 100, 21, 25, 31, 0.000000000007,
    0, "MTEXT", 5, "FE11", 8, "DETAILS", 10, 150, 20, 150, 30, 0, 40, 35, 71, 1, 1, "{\\LPLAN}\\PKitchen",
    0, "DIMENSION", 5, "FE12", 8, "DIM", 2, "*D909", 10, 10, 20, 10, 30, 0, 11, 50, 21, 70, 31, 0,
    70, 0, 13, 0, 23, 50, 33, 0, 14, 100, 24, 50, 34, 0, 42, 100,
    0, "LEADER", 5, "FE13", 8, "DIM", 76, 2, 10, 0, 20, 0, 30, 0, 10, 40, 20, 70, 30, 0
  ].join("\n");
  const drawing = parse(sample.replace("2\nBLOCKS\n", `2\nBLOCKS\n${dimensionBlock}\n`)
    .replace("2\nENTITIES\n", `2\nENTITIES\n${records}\n`));
  assert.ok(drawing.paths.some(path => path.id === "FE10"));
  assert.ok(drawing.notes.some(note => note.id === "FE11" && note.lines.join("/") === "PLAN/Kitchen"));
  assert.deepEqual(drawing.annotationPaths.find(path => path.id === "FE12").points, [[0, 70], [100, 70]]);
  assert.deepEqual(drawing.annotationNotes.find(note => note.id === "FE12").point, [50, 70]);
  assert.ok(drawing.annotationPaths.some(path => path.id === "FE13"));
  assert.ok(!drawing.omissions.some(entry => ["FE10", "FE11", "FE12", "FE13"].includes(entry.id)));
});

test("vertex IDs preserve the polyline and omitted width is disclosed", () => {
  const annotated = sample.replace("90\n4\n70\n1\n10\n0\n20\n0\n10\n160\n20\n0",
    "90\n4\n70\n1\n43\n200\n10\n0\n20\n0\n91\n1\n10\n160\n20\n0\n91\n2");
  const drawing = parse(annotated);
  assert.equal(drawing.paths.filter(path => path.role === "wall").length, 7);
  assert.ok(drawing.omissions.some(entry => /polyline width/i.test(entry.reason)));
});

test("handle-less paper space and hidden entities are excluded and block name matching ignores case", () => {
  const changed = sample.replace(/(\n5\nA01\n[\s\S]*?\n2\n)SOFA_3_SEAT/, "$1sofa_3_seat")
    .replace("\n5\nA05\n", "\n5\nA05\n60\n1\n")
    .replace(/\n0\nENDSEC\n0\nEOF\s*$/, "\n0\nLINE\n410\nLayout1\n8\nA-WALL\n10\n8000\n20\n8000\n11\n9000\n21\n9000\n0\nENDSEC\n0\nEOF\n");
  const drawing = parse(changed);
  assert.equal(drawing.bounds.maxX, 6400);
  assert.equal(drawing.paperSpaceCount, 1);
  assert.ok(drawing.items.some(item => item.id === "A01"));
  assert.ok(!drawing.items.some(item => item.id === "A05"));
  assert.ok(drawing.omissions.some(entry => /hidden/i.test(entry.reason) && entry.id === "A05"));
  const off = sample.replace(/(\nA-FURN\n70\n\d+\n62\n)(\d+)/, "$1-$2");
  assert.equal(parse(off).items.length, 0);
});

test("a closed outline drawn with individual lines keeps its rotated footprint in 3D", async () => {
  const { objectFootprint } = await import("../src/scene-view.js");
  const vertices = [[0, 0], [2, 2], [1, 3], [-1, 1]];
  const paths = vertices.map((point, i) => ({ points: [point, vertices[(i + 1) % vertices.length]], closed: false }));
  const footprint = objectFootprint(paths);
  assert.deepEqual(new Set(footprint.points), new Set(vertices));
  assert.equal(objectFootprint([{ points: [[0, 0], [1, 0]], closed: false }]), null);
});

test("angled objects report footprint dimensions along their insertion axes", () => {
  const angled = sample.replace(/(\n5\nA05\n[\s\S]*?\n50\n)180/, "$145");
  const chair = parse(angled).items.find(item => item.id === "A05");
  assert.equal(chair.angle, 45);
  assert.ok(Math.abs(chair.size.width - 500) < .001);
  assert.ok(Math.abs(chair.size.depth - 485) < .001);
});

test("a Windows-translated LibreDWG export preserves group-code pairs", () => {
  const translated=sample.replaceAll("\n","\r\r\n");
  const drawing=readDrawing(translated);
  assert.deepEqual(drawing.bounds,parse().bounds);
  assert.deepEqual(drawing.items.map(item=>item.id),parse().items.map(item=>item.id));
});
