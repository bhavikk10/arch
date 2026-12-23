import test from "node:test";
import assert from "node:assert/strict";
import { decodeFloorSnapshot, encodeFloorSnapshot } from "../src/floor-snapshot.js";

test("a saved floor restores the selected option and exact model placement without route sample grids", () => {
  const part = { id:"chair", assetId:"visual-match", position:[1234,5678], angle:90, size:[500,850,500] };
  const plan = {
    rooms:[{id:"living",options:[{result:{parts:[]}},{result:{parts:[part],cameraAccess:{paths:[[[1,2],[3,4]]],accessible:[[5,6]]}}}]}],
    options:[{selection:{living:0},conflicts:[]},{selection:{living:1},conflicts:[]}],
    selection:{living:1},
    floorIndex:1
  };
  const encoded = encodeFloorSnapshot(plan,"drawing context","high");
  const saved = decodeFloorSnapshot(encoded,"drawing context");
  assert.equal(saved.effort,"high");
  assert.equal(saved.floorIndex,1);
  assert.equal(saved.selection.living,1);
  const chosen = saved.rooms[0].options[1].result;
  assert.deepEqual(chosen.parts,[part]);
  assert.deepEqual(chosen.cameraAccess,{paths:[[[1,2],[3,4]]]});
  assert.equal(decodeFloorSnapshot(encoded,"updated openings"),undefined);
});
