import test from "node:test";
import assert from "node:assert/strict";
import { combineFloorOptions, floorOptionItems, floorPortalApproaches } from "../src/floor-layout-options.js";

const item = (roomId, x, label = roomId) => ({ roomId, position: [x, 0], width: 400, depth: 400, label });
const option = (...items) => ({ items });

test("whole-floor selection protects a cabinet approach from furniture in an adjacent room", () => {
  const storage = floorOptionItems("living",{parts:[
    {role:"sideboard",position:[0,0],size:[1000,800,350],angle:90,useDepthMm:650}
  ]});
  const rooms = [
    {id:"living",options:[option(...storage)]},
    {id:"dining",options:[option(item("dining",550,"Chair")),option(item("dining",1350,"Chair"))]}
  ];
  const [result] = combineFloorOptions(rooms,"low");
  assert.equal(result.selection.dining,1);
  assert.deepEqual(result.conflicts,[]);
});

test("the floor swaps a conflicting top option for the highest-ranked passing combination", () => {
  const rooms = [
    { id: "living", options: [option(item("living", 0)), option(item("living", -1000))] },
    { id: "kitchen", options: [option(item("kitchen", 0)), option(item("kitchen", 1000))] }
  ];
  const combinations = combineFloorOptions(rooms, "high", [item("hall", 1000)]);
  assert.deepEqual(combinations, [{ selection: { living: 1, kitchen: 0 }, conflicts: [], score: -1 }]);
});

test("effort caps the number of passing floor options without changing their rank", () => {
  const rooms = [{ id: "living", options: [0, 500, 1000, 1500, 2000, 2500].map(x => option(item("living", x))) }];
  assert.deepEqual(combineFloorOptions(rooms, "low").map(row => row.selection.living), [0]);
  assert.deepEqual(combineFloorOptions(rooms, "medium").map(row => row.selection.living), [0, 1, 2]);
  assert.deepEqual(combineFloorOptions(rooms, "high").map(row => row.selection.living), [0, 1, 2, 3, 4]);
});

test("the fallback carries the remaining conflicts from the least-conflicted combination", () => {
  const rooms = [{ id: "living", options: [option(item("living", 0), item("living", 1000)), option(item("living", 1000))] }];
  const fixed = [item("hall", 0, "Hall bench"), item("kitchen", 1000, "Kitchen cabinet")];
  const combinations = combineFloorOptions(rooms, "high", fixed);
  assert.equal(combinations.length, 1);
  assert.deepEqual(combinations[0].selection, { living: 1 });
  assert.deepEqual(combinations[0].conflicts.map(conflict => [...conflict.items].sort()), [["Kitchen cabinet", "living"]]);
});

test("the footprint adapter uses full-size solids and removes accessories and duplicate overlays", () => {
  const part = (role, lift = 0, extra = {}) => ({ role, lift, label: role, size: [800, 500, 600], position: [150, 250], angle: 90, ...extra });
  const result = {
    parts: [part("sofa"), part("rug"), part("curtain"), part("cushion", 0, { supportId: "sofa" }),
      part("kitchen-base"), part("kitchen-worktop", 820), part("kitchen-upper", 1400),
      part("concept-wc"), part("vanity", 350), part("concept-shower"), part("rain-shower", 1080),
      part("glazing divider", 12)],
    pieces: [{ role: "bed", width: 1300, depth: 2100, position: [700, 800] },
      { role: "media-console", lift: 360, width: 1100, depth: 300, position: [400, 700] },
      { role: "reader", width: 100, depth: 100, position: [750, 850] }]
  };
  const items = floorOptionItems("room-1", result);
  assert.deepEqual(items.map(item => item.label), ["sofa", "kitchen-base", "concept-wc", "vanity", "glazing divider", "bed", "media-console"]);
  assert.deepEqual(items[0], { roomId: "room-1", position: [150, 250], width: 800, depth: 600, angle: 90, label: "sofa" });
});

test("floor selection protects the approach on both sides of a shared door", () => {
  function room(id,minX,maxX) {
    return {id,usable:true,bounds:{minX,maxX,minY:0,maxY:3400},
      contains:([x,y])=>x>=minX&&x<=maxX&&y>=0&&y<=3400};
  }
  const rooms=[room("bedroom",0,3600),room("lobby",3700,7000)];
  const door={id:"shared",kind:"door",axis:"y",bounds:{minX:3600,maxX:3700,minY:1000,maxY:1900}};
  const approaches=floorPortalApproaches(rooms,{paths:[]},[door]);
  assert.equal(approaches.length,1);
  const blocked={...item("lobby",3900),position:[3900,1450]};
  const clear={...blocked,position:[5000,1450]};
  const result=combineFloorOptions([{id:"lobby",options:[option(blocked),option(clear)]}],"medium",approaches);
  assert.deepEqual(result,[{selection:{lobby:1},conflicts:[],score:-1}]);
});
