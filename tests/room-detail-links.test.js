import assert from "node:assert/strict";
import test from "node:test";
import { parseRoomLabel, roomDetailLinks } from "../src/room-detail-links.js";

const box = (minX, minY, maxX, maxY) => ({ minX, minY, maxX, maxY });
const wall = (b) => ({ role: "wall", closed: true, points: [[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]] });

test("room labels recognize dimensions without confusing feet with a room number", () => {
  assert.deepEqual(parseRoomLabel(`KITCHEN 8'-9"X12'-3"`), { label: "Kitchen", kind: "kitchen", number: null, dimensions: { width: 2667, depth: 3733.8 } });
  assert.deepEqual(parseRoomLabel("BEDROOM-3 3.1 × 4.25 m"), { label: "Bedroom 3", kind: "bedroom", number: 3, dimensions: { width: 3100, depth: 4250 } });
  assert.equal(parseRoomLabel("kitchen electrical notes"), null);
});

test("architectural labels recognise balcony widths, new stairs, lobbies and service areas", () => {
  assert.equal(parseRoomLabel(`Balcony 4'-10.5" Wide`)?.clearWidth, 1485.9);
  for (const [label, kind] of [["New Staircase", "stairs"], ["Lobby 3400 x 2400 mm", "circulation"],
    ["Drawing Room", "living"], ["Washing Area", "utility"], ["Puja Area", "prayer"]]) {
    assert.equal(parseRoomLabel(label)?.kind, kind);
  }
});

test("an enclosed unlabelled area gets a reviewable region and uses fixture evidence for its suggested use", () => {
  const floor = { id: "floor", bounds: box(0, 0, 6200, 3000) };
  const vanity = { id: "basin", kind: "washbasin", bounds: box(810, 1000, 1280, 1400), paths: [] };
  const drawing = { paths: [wall(box(0, 0, 2800, 3000)), wall(box(3100, 0, 6200, 3000))], items: [vanity], notes: [] };
  const rooms = roomDetailLinks(drawing, floor, []);
  assert.equal(rooms.length, 2);
  assert.equal(rooms[0].kind, "bathroom");
  assert.equal(rooms[1].kind, "unknown");
  assert.equal(rooms[0].inferred, true);
  assert.ok(rooms[0].bounds.maxX < rooms[1].bounds.minX);
});

test("separate matching room detail is proposed by evidence and duplicated matches stay ambiguous", () => {
  const floor = { id: "floor", label: "Existing floor plan", role: "plan", bounds: box(0, 0, 10000, 10000) };
  const detail = { id: "detail", label: "K-01 · Plan", role: "plan", topic: "kitchen", bounds: box(20000, 0, 23933.8, 2867) };
  const drawing = { items: [], notes: [{ id: "a", text: `KITCHEN 8'-9"X12'-3"`, point: [2000, 2000] }, { id: "b", text: "LIVING ROOM", point: [6000, 7000] }],
    paths: [wall(detail.bounds), wall(box(20100, 100, 23833.8, 2767))] };
  const [match, living] = roomDetailLinks(drawing, floor, [floor, detail]);
  assert.equal(match.status, "candidate");
  assert.equal(match.detailCandidates[0].id, "detail");
  assert.equal(match.detailCandidates[0].swapped, true);
  assert.equal(match.detailCandidates[0].maxDifference, 0);
  assert.equal(living.status, "no match");
  const duplicate = { ...detail, id: "detail2", label: "K-02 · Plan" };
  assert.equal(roomDetailLinks(drawing, floor, [floor, detail, duplicate])[0].status, "ambiguous");
  assert.equal(roomDetailLinks(drawing, floor, [floor, { ...detail, role: "unknown" }])[0].status, "no match");
});
