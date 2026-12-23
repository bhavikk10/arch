import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { legacyAssetCatalog as assetCatalog, getLibraryAsset } from "../src/asset-library.js";

const models = new URL("../public/objects/", import.meta.url);

test("the bundled catalog covers the core furnishing roles with real choices", () => {
  assert.ok(assetCatalog.length >= 150);
  for (const kind of ["sofa", "bed", "dining chair", "dining table", "coffee table", "side table", "desk", "cabinet",
    "bench", "refrigerator", "range", "kitchen sink", "washbasin", "toilet", "bathtub", "shower", "washer", "lighting"]) {
    assert.ok(assetCatalog.filter(asset => asset.kinds.includes(kind)).length >= 2, `Missing alternatives for ${kind}`);
  }
  assert.equal(getLibraryAsset("GothicBed_01").source.license, "CC0-1.0");
});

test("every asset points to a self-contained local GLB with dimensions and provenance", async () => {
  const files = (await readdir(models)).filter(file => file.endsWith(".glb"));
  assert.deepEqual(files.sort(), assetCatalog.filter(asset=>!asset.sourcePack).map(asset => `${asset.id}.glb`).sort());
  await Promise.all(assetCatalog.map(async asset => {
    assert.equal(getLibraryAsset(asset.id).id, asset.id);
    if (asset.sourcePack) {
      assert.ok(asset.hash && asset.dimensionSource && asset.source.file);
      assert.match(asset.url,/^\/api\/curated-catalogue\/asset\//);
    } else if (asset.source.path) {
      assert.match(asset.source.license, /Project-authored geometry/);
      assert.equal(asset.thumbnails.length, 3);
      assert.ok(asset.materialSlots.length > 0 && asset.anchors && asset.front === "+Z", asset.id);
    } else {
      assert.equal(asset.source.license, "CC0-1.0", asset.id);
      assert.match(asset.source.url, /^https:\/\//);
      assert.ok(asset.source.authors.length > 0, asset.id);
    }
    assert.ok(Object.values(asset.size).every(size => Number.isFinite(size) && size > 0), asset.id);

    const bytes = await readFile(asset.sourcePack ? new URL("../assets/"+asset.file, import.meta.url) : new URL(`${asset.id}.glb`, models));
    assert.equal(bytes.subarray(0, 4).toString(), "glTF", asset.id);
    assert.equal(bytes.readUInt32LE(4), 2, asset.id);
    assert.equal(bytes.readUInt32LE(8), bytes.length, asset.id);
    const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
    assert.ok(gltf.meshes.length > 0, asset.id);
    assert.ok([...gltf.buffers, ...(gltf.images ?? [])].every(resource => !resource.uri || resource.uri.startsWith("data:")), asset.id);
    assert.ok(!(gltf.extensionsRequired ?? []).some(extension => ["KHR_draco_mesh_compression", "EXT_meshopt_compression", "KHR_texture_basisu"].includes(extension)), asset.id);
  }));
});
