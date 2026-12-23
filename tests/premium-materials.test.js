import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { floorConceptMaterial } from "../src/floor-design.js";
import { interiorSchemes } from "../src/interior-schemes.js";
import { kitchenFinishOptions } from "../src/kitchen-design.js";
import { livingFinishOptions } from "../src/living-design.js";
import { surfaceTextures } from "../src/surface-options.js";

test("premium palettes use bundled finish maps in the kitchen, living room and floor editor", () => {
  for (const [id, wood, textile] of [
    ["smoked", "smokedWalnut", "brownLeather"],
    ["silver", "silverOak", "woolHerringbone"],
    ["teak", "teak", "plaidBoucle"]
  ]) {
    assert.equal(interiorSchemes.find(scheme => scheme.id === id)?.maps.front, wood);
    assert.equal(kitchenFinishOptions.upper[wood].map, wood);
    assert.equal(livingFinishOptions.cabinet[wood].map, wood);
    assert.equal(livingFinishOptions.upholstery[textile].map, textile);
    assert.equal(floorConceptMaterial("sofa", id).map, textile);
    assert.equal(floorConceptMaterial("cabinet", id).colorMap, true);
  }
  assert.ok(surfaceTextures.wall.clayPlaster);
  assert.ok(surfaceTextures.floor.terracotta);
  for (const asset of ["smoked_walnut_veneer", "silver_oak_veneer_01", "teak_veneer", "clay_plaster",
    "wool_boucle", "poly_wool_herringbone", "brown_leather", "patterned_terracotta_tiling", "travertine_001"]) {
    for (const map of ["diff", "nor_gl", "rough"]) {
      const jpg = readFileSync(new URL(`../public/materials/${asset}-${map}.jpg`, import.meta.url));
      assert.equal(jpg.readUInt16BE(0), 0xffd8, `${asset} ${map}`);
    }
  }
});
