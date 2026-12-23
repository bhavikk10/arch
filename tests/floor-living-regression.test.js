import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { readDrawing } from "../src/drawing.js";
import { detectFigures, scopePlan } from "../src/drawing-figures.js";
import { roomDetailLinks } from "../src/room-detail-links.js";
import { detectOpenings } from "../src/openings.js";
import { auditAmberEdits, designLiving } from "../src/residential-living.js";

const drawings = [
  ["Studio first floor", "../.browser-checks/second-studio-input.dxf", "First floor plan"],
  ["Independent open-plan fixture", "../references/amber-case/second-bare-room.dxf", "Ground floor plan"]
];

for (const [name, file, label] of drawings) {
  const path = new URL(file, import.meta.url);
  test(`${name} gets routed dining, conversation seating and a media wall through the floor default`, {
    skip: !existsSync(path) && "Local studio drawing unavailable"
  }, () => {
    const fullDrawing = readDrawing(readFileSync(path, "utf8"));
    const figures = detectFigures(fullDrawing).figures;
    const figure = figures.find(item => item.label === label);
    const drawing = scopePlan(fullDrawing, figure);
    const adjacentRooms = roomDetailLinks(fullDrawing, figure, figures);
    const living = adjacentRooms.find(item => item.kind === "living");
    const room = label === "Ground floor plan" ? { ...living, label: "Open-plan room" } : living;
    const layout = designLiving({ drawing, room, adjacentRooms, openings: detectOpenings(drawing), presentation: "floor-auto" });
    assert.ok(layout.parts.some(part => part.role === "dining-table"));
    assert.ok(layout.parts.filter(part => ["sofa", "armchair"].includes(part.role)).length >= 2);
    assert.ok(layout.parts.some(part => part.role === "television"));
    assert.equal(auditAmberEdits(layout, layout.parts, room)?.feasible, true);
  });
}
