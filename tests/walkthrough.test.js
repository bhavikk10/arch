import assert from "node:assert/strict";
import test from "node:test";
import * as walk from "../src/walk-space.js";

const bounds = [-3, -2, 3, 2];
const wall = [[0, -2], [0, -.5], [.12, -.5], [.12, -2]];
const cabinet = [[1, .5], [2, .5], [2, 1.5], [1, 1.5]];

test("walking can use a gap while staying clear of walls, cabinets, and floor edges", () => {
  const space = walk.createWalkSpace(bounds, [
    { points: wall, closed: true }, { points: cabinet, closed: true },
    { points: [[0, .5], [0, 2]], closed: false }
  ]);
  assert.equal(space.free([1.5, 1]), false);
  assert.equal(space.free([-2.95, 0]), false);
  assert.equal(space.free([.18, -1]), false);
  assert.equal(space.free([.1, .65]), false);
  assert.ok(space.move([-.6, -1], [1, 0])[0] < 0);
  assert.ok(space.move([-.6, 0], [1, 0])[0] > 0);
  const slid = space.move([-.3, -1.5], [.45, .4]);
  assert.ok(slid[0] < 0 && slid[1] > -1.3);
  assert.deepEqual(space.spawn([-.8, .1]), [-.8, .1]);
  assert.ok(space.free(space.spawn([1.5, 1])));
});
