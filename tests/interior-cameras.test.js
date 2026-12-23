import assert from "node:assert/strict";
import test from "node:test";
import { livingCameraViews } from "../src/interior-cameras.js";

test("living detail and overview keep the camera inside the room and use different framing", () => {
  const region = { minX: 0, maxX: 4600, minY: 0, maxY: 5200 };
  const room = { bounds: region, contains: ([x, y]) => x >= 0 && x <= 4600 && y >= 0 && y <= 5200 };
  const layout = { point: [2350, 4850], normal: [0, -1], tangent: [1, 0], candidate: { seatPoint: [1000, 2300] } };
  const items = [{ bounds: { minX: 150, maxX: 1000, minY: 1150, maxY: 3400 } }];
  const views = livingCameraViews(room, layout, items);
  assert.deepEqual(views.map(view => view.id), ["overview", "media"]);
  assert.ok(views.every(view => room.contains(view.position)));
  assert.ok(views[1].fov < views[0].fov);
  assert.notDeepEqual(views[0].position, views[1].position);
});
