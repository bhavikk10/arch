import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readDrawing } from "../src/drawing.js";
import { detectFigures, scopePlan } from "../src/drawing-figures.js";
import { detectOpenings } from "../src/openings.js";
import { designBathroom } from "../src/residential-bathroom.js";
import { roomDetailLinks } from "../src/room-detail-links.js";

const read = filename => readDrawing(readFileSync(new URL(
  "../references/planner-v2/independent/"+filename,import.meta.url),"utf8"));

test("a labelled floor inside a drawing block supplies room and wall geometry independently of the section",()=>{
  const full=read("innerscene-2bhk.dxf");
  const {figures}=detectFigures(full);
  const floor=figures.find(figure=>figure.role==="plan");
  assert.ok(floor?.planBlockId);
  const drawing=scopePlan(full,floor);
  assert.equal(drawing.bounds.maxX-drawing.bounds.minX,11000);
  const rooms=roomDetailLinks(full,floor,figures);
  assert.equal(rooms.filter(room=>room.kind==="bedroom"&&room.usable).length,2);
  assert.ok(rooms.some(room=>room.kind==="living"&&room.usable&&room.bounds.maxX-room.bounds.minX>4000));
});

test("a compact bathroom can place a shower and dry fixtures around a drawn inward door",()=>{
  const full=read("cadkit-apartment.dxf");
  const floor={id:"reviewed",role:"plan",bounds:full.bounds};
  const drawing=scopePlan(full,floor);
  const room=roomDetailLinks(full,floor,[floor]).find(room=>room.kind==="bathroom");
  assert.ok(room?.usable);
  const result=designBathroom({drawing,room,openings:detectOpenings(drawing),effort:"low"});
  const roles = new Set(result.parts.map(part=>part.role));
  for (const role of ["concept-shower","concept-wc","concept-vanity","rain-shower"]) assert.ok(roles.has(role),role);
  assert.match(result.notes.join(" "),/plumbing and waterproofing/i);
});
