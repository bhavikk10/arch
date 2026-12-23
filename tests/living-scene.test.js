import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { applyLivingObjectFinishes, buildLivingScene } from "../src/living-scene.js";

const project = (x, y) => [x / 1000, -y / 1000];
const finish = { id: "sample", label: "Sample", color: 0xb99d7b };
const screen = { id: "screen-part", kind: "screen", name: "TV", width: 1250, height: 705, depth: 70,
  offset: 240, projection: 60, bottom: 850, finish, pathId: "cad-line", conceptZone: "Media" };
const cabinet = { id: "cabinet-part", kind: "cabinet", name: "Base cabinet", width: 1980, height: 360, depth: 420,
  offset: 0, projection: 25, bottom: 0, finish, conceptZone: "Media" };

function layout(id, components) {
  return { id: `living:media-line:${id}`, conceptId: id, point: [1250, 1700], normal: [1, 0], tangent: [0, -1], components,
    candidate: { id: "media-line", mount: "divider" }, finishes: { accent: finish } };
}

test("media geometry follows a rotated CAD face with stable component IDs and exact screen bounds", () => {
  const { root, pickables } = buildLivingScene(layout("oak", [screen]), project);
  const [part] = root.children;
  const box = new THREE.Box3().setFromObject(part);
  assert.equal(part.userData.pathId, "cad-line");
  assert.equal(part.userData.objectLabel, "TV");
  assert.equal(part.userData.conceptZone, "Media");
  assert.deepEqual(part.userData.objectDimensions, [1250, 705, 70]);
  assert.deepEqual(box.min.toArray().map(value => Math.round(value * 1000)), [1310, 850, -2085]);
  assert.deepEqual(box.max.toArray().map(value => Math.round(value * 1000)), [1380, 1555, -835]);
  assert.ok(pickables.length >= 3);
  assert.ok(pickables.every(mesh => mesh.userData.id === "screen-part"));
});

test("cabinet styles keep the planned footprint and construct different fronts and supports", () => {
  const variants = ["oak", "linen", "walnut"].map(id => buildLivingScene(layout(id, [cabinet]), project).root.children[0]);
  const signatures = variants.map(part => part.children.map(mesh => mesh.name).join("/"));
  assert.equal(new Set(signatures).size, 3);
  for (const part of variants) {
    const bounds = new THREE.Box3().setFromObject(part);
    assert.deepEqual(bounds.getSize(new THREE.Vector3()).toArray().map(value => Math.round(value * 1000)), [420, 360, 1980]);
    assert.ok(part.children.some(mesh => /front/i.test(mesh.name)));
  }
});

test("upholstery and frame finishes follow separated material slots", () => {
  const root = new THREE.Group();
  root.userData.assetId = "interior_38780";
  const parts = ["sage", "walnut", "stitch accent"].map(name => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ name, color: 0xffffff })));
  root.add(...parts);
  applyLivingObjectFinishes(root, { textile: { color: 0xc5ad91 }, legs: { color: 0x363030, metalness: .5 } }, { kind: "chair" });
  assert.deepEqual(parts.map(part => part.material.color.getHex()), [0xc5ad91, 0x363030, 0xffffff]);
  assert.equal(parts[1].material.metalness, .5);
});
