import test from "node:test";
import assert from "node:assert/strict";
import { applyLightingLook, duplicateLightingFixture, fixtureDefinitions, lightingLooks, normalizeLighting, resolveLighting,
  restoreLightingScene, saveLightingScene, saveLightingLook, setLightingGroup, siteSunPosition, upsertLightingFixture } from "../src/lighting-workspace.js";

test("six intents change both daylight and fixture distributions", () => {
  assert.equal(Object.keys(lightingLooks).length, 6);
  assert.ok(lightingLooks.hosting.groups.dining > lightingLooks.hosting.groups.seating);
  assert.ok(lightingLooks.quiet.groups.seating > lightingLooks.quiet.groups.dining);
  assert.ok(lightingLooks.daylight.environment.elevation > lightingLooks.afternoon.environment.elevation);
});

test("reusable looks leave physical fixtures and camera settings intact", () => {
  const model = upsertLightingFixture(normalizeLighting({ active: { camera: { exposure: -.3, whiteBalance: 7200 } } }),
    { id: "cad:pendant", definition: "pendant", position: [32, 51], group: "dining" });
  const reused = applyLightingLook(saveLightingLook(applyLightingLook(model, "hosting"), "Dinner"), "Dinner");
  assert.deepEqual(reused.active.fixtures, model.active.fixtures);
  assert.deepEqual(reused.active.camera, { exposure: -.3, whiteBalance: 7200 });
  assert.equal(reused.saved.Dinner.fixtures, undefined);
});

test("saved project scenes capture fixtures and restore exact edits by stable ID", () => {
  const start = upsertLightingFixture({}, { id: "light:1", definition: "pendant", position: [30, 40], dim: .4, group: "dining" });
  const saved = saveLightingScene(start, "Dinner");
  const edited = duplicateLightingFixture(upsertLightingFixture(saved, { id: "light:1", dim: .8 }), "light:1");
  assert.deepEqual(edited.active.fixtures.map(item => item.id), ["light:1", "light:2"]);
  assert.equal(edited.active.fixtures[1].linkedId, undefined);
  const loaded = restoreLightingScene(JSON.parse(JSON.stringify(edited)), "Dinner");
  assert.deepEqual(loaded.active.fixtures, start.active.fixtures);
});

test("group dimming and solo preserve values and preserve the off state", () => {
  const first = upsertLightingFixture({}, { id: "a", definition: "pendant", position: [0, 0], dim: .5, power: 20, group: "dining" });
  const second = upsertLightingFixture(first, { id: "b", definition: "dome", position: [900, 900], dim: 0, power: 12, group: "seating" });
  const scoped = setLightingGroup(second, "dining", .5);
  assert.deepEqual(resolveLighting(scoped, { solo: "dining" }).fixtures.map(x => x.power), [5, 0]);
  assert.deepEqual(scoped.active.fixtures.map(x => x.dim), [.5, 0]);
  assert.equal(fixtureDefinitions.pendant.mount, "suspended");
});

test("site sun derives from civil inputs and honours drawing north", () => {
  const defaults = { latitude: 28.6, longitude: 77.2, date: "2026-06-21", time: "12:20", utcOffset: 5.5, north: 0 };
  const sun = siteSunPosition(defaults);
  assert.ok(sun.elevation > 80 && sun.elevation < 90);
  assert.ok(sun.siteAzimuth > 150 && sun.siteAzimuth < 210);
  const rotated = siteSunPosition({ ...defaults, north: 90 });
  assert.ok(Math.abs((rotated.azimuth - sun.azimuth + 360) % 360 - 90) < .1);
  assert.equal(siteSunPosition({ ...defaults, date: "2026-02-31" }), null);
});
