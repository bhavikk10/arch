import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readDrawing } from "../src/drawing.js";
import { sheetPage, createSheet, sheetLayout, moveSheetElement, sheetIssue } from "../src/sheet-model.js";

const drawing = readDrawing(readFileSync(new URL("../public/sample-room.dxf", import.meta.url), "utf8"));
const samplePose = { position: [5, 8, 7], target: [0, 1, 0], units: 4 };

test("A3 template draws the sample span at 128 mm in paper coordinates", () => {
  const draft = createSheet("sample-room.dxf");
  const layout = sheetLayout(drawing, draft, "sample-room.dxf");
  assert.deepEqual([sheetPage.width, sheetPage.height, sheetPage.margin], [420, 297, 12]);
  const span = layout.commands.find(command => command.id === "width-span");
  assert.equal(span.points[1][0] - span.points[0][0], 128);
  assert.ok(layout.commands.some(command => command.text === "6,400 mm"));
  assert.ok(layout.commands.some(command => command.text === "Schematic 3D view"));
  assert.equal(layout.fits, true);
});

test("moving the plan carries dimension labels without changing measurements, and labels move independently", () => {
  const draft = createSheet("sample-room.dxf");
  const before = structuredClone(drawing);
  const layout = sheetLayout(drawing, draft, "sample-room.dxf");
  const moved = moveSheetElement(draft, layout, "plan", 10, 6);
  const updated = sheetLayout(drawing, moved, "sample-room.dxf");
  assert.deepEqual(updated.handles.widthLabel.x - layout.handles.widthLabel.x, 10);
  assert.deepEqual(updated.handles.widthLabel.y - layout.handles.widthLabel.y, 6);
  const next = moveSheetElement(moved, updated, "widthLabel", 4, 2);
  assert.deepEqual(next.plan, moved.plan);
  const clamped = moveSheetElement(next, sheetLayout(drawing, next, "sample-room.dxf"), "scene", 1000, 0);
  const final = sheetLayout(drawing, clamped, "sample-room.dxf");
  assert.equal(final.handles.scene.x + final.handles.scene.width, sheetPage.width - sheetPage.margin);
  assert.deepEqual(drawing, before);
});

test("PDF export needs a confirmed scale, a camera in those units, a revision and a layout that fits", () => {
  const draft = createSheet("sample-room.dxf");
  const layout = sheetLayout(drawing, draft, "sample-room.dxf");
  const context = { drawing, scaleConfirmed: true };
  assert.match(sheetIssue({ ...context, scaleConfirmed: false }, draft, layout), /confirm/i);
  assert.match(sheetIssue(context, draft, layout), /save.*angle/i);
  draft.views[0].camera = { ...samplePose, units: 6 };
  assert.match(sheetIssue(context, draft, layout), /save.*angle/i);
  draft.views[0].camera = samplePose;
  assert.equal(sheetIssue(context, draft, layout), "");
  assert.match(sheetIssue(context, { ...draft, revision: "" }, layout), /revision/i);
  const oversized = readDrawing(readFileSync(new URL("../public/sample-room.dxf", import.meta.url), "utf8"), 6);
  const oversizedLayout = sheetLayout(oversized, draft, "oversized.dxf");
  assert.equal(oversizedLayout.fits, false);
  draft.views[0].camera = { ...samplePose, units: 6 };
  assert.match(sheetIssue({ ...context, drawing: oversized }, draft, oversizedLayout), /1:50/);
});

test("movable labels paint above the 3D image and unencodable filenames are omitted from the print title block", () => {
  const filename = "\u4E3B\u5367.dxf";
  const draft = { ...createSheet(filename), room: "Bedroom" };
  const { commands } = sheetLayout(drawing, draft, filename);
  const render = commands.findIndex(command => command.type === "image");
  for (const label of ["Dimensioned floor plan", "6,400 mm", "4,700 mm", "Schematic 3D view"]) {
    assert.ok(commands.findIndex(command => command.text === label) > render);
  }
  assert.ok(!commands.some(command => command.text === filename));
});
