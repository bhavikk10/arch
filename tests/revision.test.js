import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readDrawing } from "../src/drawing.js";
import { compareDrawings } from "../src/revision.js";

const read = name => readDrawing(readFileSync(new URL(`../public/${name}`, import.meta.url), "utf8"));

test("the revised DXF moves one chair, removes the other and resizes the dining table", () => {
  const original = read("sample-room.dxf");
  const revised = read("sample-room-revised.dxf");
  const result = compareDrawings(original, revised).changes;
  assert.deepEqual(result.map(row => [row.before?.id, row.after?.id, row.changes]), [
    ["A03", "A03", ["Resized"]],
    ["A04", "A04", ["Moved"]],
    ["A05", undefined, ["Removed"]]
  ]);
  assert.equal(compareDrawings(original, original).changes.length, 0);
});

test("matching avoids reusing changed handles or ambiguous identical footprints", () => {
  const first = read("sample-room.dxf");
  const withNewHandle = structuredClone(first);
  withNewHandle.items[0].id = "BBB";
  assert.deepEqual(compareDrawings(first, withNewHandle).changes, []);
  assert.equal(compareDrawings(first, withNewHandle).unchanged.get("BBB"), "A01");
  const reused = structuredClone(first);
  reused.items[0].name = "DESK";
  assert.deepEqual(compareDrawings(first, reused).changes.map(row => row.changes), [["Removed"], ["Added"]]);
});

test("handle case and a shifted block definition preserve the previous quote association", () => {
  const first = read("sample-room.dxf");
  const after = structuredClone(first);
  const chair = after.items.find(item => item.id === "A04");
  chair.id = "a04";
  chair.bounds.minX += 15;
  chair.bounds.maxX += 15;
  const row = compareDrawings(first, after).changes[0];
  assert.equal(row.before.id, "A04");
  assert.equal(row.after.id, "a04");
  assert.deepEqual(row.changes, ["Moved"]);
  assert.deepEqual(row.delta, [15, 0]);
});
