import test from "node:test";
import assert from "node:assert/strict";
import { Group, Mesh, BoxGeometry, MeshBasicMaterial } from "three";
import { scoreViewSuggestions } from "../src/view-suggestions.js";

function box(room, name, size, position) {
  const mesh = new Mesh(new BoxGeometry(...size), new MeshBasicMaterial());
  mesh.name = name;
  mesh.position.fromArray(position);
  room.add(mesh);
  return mesh;
}

test("returns distinct executable cameras for the furnished room and sink detail", async () => {
  const room = new Group();
  box(room, "Room floor", [4, .1, 5], [0, -.05, 0]);
  box(room, "Room walls", [.12, 2.7, 5], [-1.94, 1.35, 0]);
  box(room, "Room walls", [4, 2.7, .12], [0, 1.35, -2.44]);
  box(room, "Worktop", [1, .12, 3], [-1.46, .9, 0]);
  box(room, "Stainless sink lip and divider", [.55, .06, .8], [-1.48, 1, .4]).userData.id = "sink-source";
  box(room, "Sink mixer neck", [.08, .35, .18], [-1.66, 1.18, .4]);
  box(room, "Glass hob", [.68, .06, .74], [-1.48, 1.01, -1.1]);
  for (const z of [-1, 0, 1]) box(room, "Cabinet door", [.03, .8, .9], [-.96, .4, z]);

  const result = await scoreViewSuggestions(room, { ceiling: 2.7, selectedId: "sink-source" });
  assert.equal(result.length, 3);
  assert.ok(result.some(view => view.title === "Sink detail"));
  assert.ok(result.every(view => view.title !== "Selected object"));
  assert.equal(new Set(result.map(view => JSON.stringify(view.pose.position))).size, result.length);
  assert.ok(result.every(view => [...view.pose.position, ...view.pose.target, view.pose.fov, view.score].every(Number.isFinite)));
});

test("camera candidates for an empty schematic stay useful", async () => {
  const room = new Group();
  assert.deepEqual(await scoreViewSuggestions(room), []);
  box(room, "Room floor", [5, .05, 5], [0, -.02, 0]);
  const result = await scoreViewSuggestions(room, { ceiling: 2.7 });
  assert.equal(result.length, 3);
  assert.ok(result.every(view => view.pose.position[1] > 2.7));
});

test("an eye-level camera stays out of the footprint of a low counter", async () => {
  const room = new Group();
  box(room, "Room floor", [4, .1, 5], [0, -.05, 0]);
  box(room, "Worktop", [4, .1, 1], [0, .9, 1.9]);
  box(room, "Cabinet door", [4, 1, .25], [0, .5, -2]);
  const result = await scoreViewSuggestions(room, { ceiling: 2.7,
    interior: { position: [0, 1.4, 1.9], target: [0, 1, -2] } });
  assert.equal(result.length, 3);
  assert.ok(result.every(({ pose: { position: [x, y, z] } }) => y > 2.7 || Math.abs(x) > 2 || Math.abs(z - 1.9) > .5));
});
