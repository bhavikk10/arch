import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Box3, Group, Vector3 } from "three";
import { getFloorConceptStyle } from "../src/floor-design.js";
import { livingFinishOptions } from "../src/living-design.js";
import { premiumSurfaces } from "../src/premium-materials.js";
import { schematicMeshes } from "../src/schematic-objects.js";
import { surfaceTextures } from "../src/surface-options.js";

test("light schemes offer independent surfaces and complete maps", () => {
  for (const id of ["ivory", "pearl"]) {
    const scheme = getFloorConceptStyle(id);
    assert.ok(scheme);
    assert.ok(surfaceTextures.floor[scheme.maps.floor]);
    assert.ok(surfaceTextures.wall[scheme.maps.wall]);
    assert.ok(livingFinishOptions.upholstery[scheme.upholstery]);
    for (const key of [scheme.maps.floor, scheme.maps.wall, scheme.upholstery]) {
      for (const suffix of ["diff", "nor_gl", "rough"]) {
        const path = `../public/materials/${premiumSurfaces[key].asset}-${suffix}.jpg`;
        assert.equal(readFileSync(new URL(path, import.meta.url)).readUInt16BE(), 0xffd8);
      }
    }
  }
});

test("bathroom detail preserves the selected CAD footprint and height", () => {
  for (const [kind, width, depth, height] of [
    ["washbasin", 480, 405, 840], ["toilet", 385, 590, 760],
    ["toilet", 590, 385, 760], ["bathtub", 1600, 740, 555]
  ]) {
    const item = { id: kind, size: { width, depth } };
    const parts = schematicMeshes(kind, item, height / 1000, { detailedFurniture: true });
    assert.ok(parts.some(part => part.name.includes("bowl")));
    const dimensions = new Box3().setFromObject(new Group().add(...parts), true).getSize(new Vector3());
    assert.ok(dimensions.x <= width / 1000 + .001);
    assert.ok(dimensions.z <= depth / 1000 + .001);
    assert.ok(dimensions.y <= height / 1000 + .001);
    assert.ok(parts.every(part => part.userData.id === item.id));
  }
});
