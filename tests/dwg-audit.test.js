import assert from "node:assert/strict";
import test from "node:test";
import * as dwg from "../src/dwg-audit.js";
import { readDrawing } from "../src/drawing.js";

const { auditDwgConversion } = dwg;

test("DWG preflight distinguishes missing native entities from retained proxies, other scopes and viewer limitations", () => {
  const native = {
    CLASSES: [{ number: 807, dxfname: "AEC_DOOR" }],
    OBJECTS: [
      { object: "BLOCK_HEADER", name: "*Model_Space", handle: [0, 1, 32] },
      { object: "BLOCK_HEADER", name: "Furniture", handle: [0, 1, 33] },
      { entity: "UNKNOWN_ENT", type: 807, entmode: 2, handle: [0, 1, 21] },
      { entity: "UNKNOWN_ENT", type: 807, entmode: 2, handle: [0, 1, 22] },
      { entity: "UNKNOWN_ENT", type: 807, entmode: 1, handle: [0, 1, 23] },
      { entity: "UNKNOWN_ENT", type: 807, entmode: 3, ownerhandle: [4, 1, 32], handle: [0, 1, 24] },
      { entity: "UNKNOWN_ENT", type: 807, entmode: 3, ownerhandle: [4, 1, 33], handle: [0, 1, 25] },
      { entity: "UNKNOWN_ENT", type: 807, entmode: 0, handle: [0, 1, 26] },
      { entity: "LINE", entmode: 2, handle: [0, 1, 27] }
    ]
  };
  const dxf = [0, "SECTION", 2, "ENTITIES", 0, "ACAD_PROXY_ENTITY", 5, "0015", 410, "Model",
    0, "ACAD_PROXY_ENTITY", 5, "18", 67, 1, 0, "ENDSEC", 0, "EOF"].join("\r\n");
  assert.deepEqual(auditDwgConversion(native, dxf), {
    status: "complete", missingModelSpace: 2, retainedModelSpace: 1, unknownOwnership: 1,
    classes: [{ name: "AEC_DOOR", missing: 2, retained: 1 }]
  });
});

test("preflight errors are available to the caller and cannot read as zero losses", () => {
  assert.throws(() => auditDwgConversion({}, ""), /Native entity inventory/);
  assert.throws(() => auditDwgConversion({ OBJECTS: [] }, "0\nEOF\n"), /DXF entity section/);
});

function previewCommand(type, doubles, count) {
  const prefix = count === undefined ? 8 : 12;
  const command = Buffer.alloc(prefix + doubles.length * 8 + (type === 4 ? 4 : 0));
  command.writeUInt32LE(command.length);
  command.writeUInt32LE(type, 4);
  if (count !== undefined) command.writeUInt32LE(count, 8);
  doubles.forEach((value, index) => command.writeDoubleLE(value, prefix + index * 8));
  return command;
}

function proxyPreview(...commands) {
  const bytes = Buffer.concat([Buffer.alloc(8), ...commands]);
  bytes.writeUInt32LE(bytes.length);
  bytes.writeUInt32LE(commands.length, 4);
  return { preview_size: bytes.length, preview: bytes.toString("hex") };
}

test("recovers only missing model-space AEC doors with usable cached geometry", () => {
  const clockwise = previewCommand(4, [100, 200, 0, 30, 0, 0, -1, 1, 0, 0, Math.PI / 2]);
  const jamb = previewCommand(7, [100, 200, 0, 104, 200, 0, 104, 204, 0], 3);
  const door = (handle, preview, entmode = 2) => ({
    entity: "UNKNOWN_ENT", type: 807, entmode, handle, layer: 16, ...preview
  });
  const native = {
    CLASSES: [{ number: 807, dxfname: "AEC_DOOR" }],
    OBJECTS: [{ object: "LAYER", name: "A-Door", handle: 16 },
      door(21, proxyPreview(jamb, clockwise)),
      door(22, proxyPreview(previewCommand(16, [], 8))),
      door(23, proxyPreview(clockwise, previewCommand(29, []))),
      door(24, proxyPreview(clockwise), 1),
      door(25, proxyPreview(clockwise))]
  };
  const source = [0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1015", 9, "$HANDSEED", 5, "100", 0, "ENDSEC",
    0, "SECTION", 2, "ENTITIES", 0, "LINE", 5, "19", 8, "0", 10, 1, 20, 1, 11, 2, 21, 2, 0, "ENDSEC",
    0, "SECTION", 2, "OBJECTS", 0, "SORTENTSTABLE", 5, "40", 100, "AcDbSortentsTable", 331, "50", 5, "15",
    0, "ENDSEC", 0, "EOF"].join("\n");
  const { dxf, recovered } = dwg.recoverDwgDoors(native, source);
  const drawing = readDrawing(dxf, 4);
  assert.deepEqual([...recovered], ["15"]);
  assert.deepEqual(auditDwgConversion(native, source, recovered), {
    status: "complete", missingModelSpace: 2, retainedModelSpace: 1, recoveredModelSpace: 1, unknownOwnership: 0,
    classes: [{ name: "AEC_DOOR", missing: 2, retained: 1, recovered: 1 }]
  });
  const paths = drawing.paths.filter(path => path.layer === "A-Door");
  assert.equal(paths.length, 2);
  assert.equal(paths[0].closed, true);
  assert.deepEqual(paths[1].points[0].map(Math.round), [100, 170]);
  assert.deepEqual(paths[1].points.at(-1).map(Math.round), [130, 200]);
});
