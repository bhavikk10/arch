import test from "node:test";
import * as model from "../src/model-scale.js";
import assert from "node:assert/strict";
import { dimensionsToScale, validModelScale } from "../src/model-scale.js";

test("absolute model dimensions resolve to local axis factors without touching the original dimensions", () => {
  const measured = [600, 850, 500];
  assert.deepEqual(dimensionsToScale([900, 850, 250], measured), [1.5, 1, .5]);
  assert.deepEqual(measured, [600, 850, 500]);
  assert.equal(dimensionsToScale([0, 850, 500], measured), null);
  assert.equal(validModelScale([1, -1, 2]), false);
  assert.equal(validModelScale([1, 1, Infinity]), false);
});
test("accepts bounded room offsets and a finite yaw", () => {
  assert.equal(model.validModelPlacement({ offset: [100, -30, 20], yaw: 15 }), true);
  assert.equal(model.validModelPlacement({ offset: [0, 0, 30000], yaw: 0 }), false);
  assert.equal(model.validModelPlacement({ offset: [0, NaN, 0], yaw: 0 }), false);
});
