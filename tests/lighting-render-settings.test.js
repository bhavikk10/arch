import assert from "node:assert/strict";
import test from "node:test";
import { parseLightingWorkspace } from "../src/render-server.js";

test("lighting render settings preserve zero dimmers and fixed photography", () => {
  const settings = parseLightingWorkspace(JSON.stringify({
    daylight: 0, artificial: 0, exposure: -1.25, whiteBalance: 4500, azimuth: 360, elevation: -18, backdrop: "sky"
  }));
  assert.equal(settings.daylight, 0);
  assert.equal(settings.artificial, 0);
  assert.equal(settings.exposure, -1.25);
  assert.equal(settings.whiteBalance, 4500);
  assert.equal(settings.elevation, -18);
  assert.equal(settings.fill, 1);
  assert.equal(parseLightingWorkspace(null), undefined);
});

test("renderer rejects malformed, non-finite and out-of-range workspace settings", () => {
  for (const invalid of ["[]", "null", "{", '{"daylight":"1"}', '{"exposure":5}', '{"artificial":-1}',
    '{"elevation":91}', '{"whiteBalance":2000}', '{"sky":"unknown"}', '{"backdrop":"../image"}']) {
    assert.equal(parseLightingWorkspace(invalid), null, invalid);
  }
});
