import test from "node:test";
import assert from "node:assert/strict";

test("spatial evidence links a portal to its neighbouring room and ignores a distant opening", async () => {
  const { describeRoomSpace } = await import("../src/room-spatial.js");
  function room(id, minX, maxX) {
    return { id, bounds: { minX, minY: 0, maxX, maxY: 3600 }, usable:true,
      contains: ([x,y]) => x>minX && x<maxX && y>0 && y<3600 };
  }
  const bedroom = room("bedroom", 0, 3600);
  const balcony = { ...room("balcony", 3700, 5400), kind:"balcony" };
  const drawing = { paths:[{id:"west",role:"wall",points:[[0,0],[0,3600]]}] };
  const openings = [
    { id:"to-balcony", kind:"door", axis:"y", bounds:{minX:3600,maxX:3700,minY:900,maxY:1750} },
    { id:"unrelated", kind:"door", axis:"y", bounds:{minX:5600,maxX:5700,minY:900,maxY:1750} }
  ];
  const geometry = describeRoomSpace(bedroom, drawing, openings, [balcony]);
  assert.equal(geometry.walls.find(wall=>wall.id==="west").source,"CAD wall");
  assert.deepEqual(geometry.portals.map(portal=>[portal.id,portal.adjacentRooms]), [
    ["to-balcony",[{id:"balcony",kind:"balcony"}]]
  ]);
});

test("all necessary activities must connect through one component, using any valid entry sample", async () => {
  const { connectsRouteStops } = await import("../src/room-spatial.js");
  const grid = [[1], [0], [3], [2, 4], [3]];
  const edges = index => grid[index];
  const free = [true,true,true,true,true];
  assert.equal(connectsRouteStops(free, [[0,2],[3],[4]], edges), true);
  assert.equal(connectsRouteStops(free, [[0,2],[1],[4]], edges), false);
  assert.equal(connectsRouteStops(free, [[2],[4]], index=>index===3 ? [2] : edges(index)), false);
  assert.equal(connectsRouteStops(free, [[]], edges), false);
});

test("a bedroom walking route rejects furniture that closes the available passage", async () => {
  const { roomRouteMap } = await import("../src/room-spatial.js");
  const bounds={minX:0,minY:0,maxX:3000,maxY:3500};
  const room={bounds,contains:([x,y])=>x>=0&&x<=3000&&y>=0&&y<=3500};
  const routes=roomRouteMap(room,[{kind:"door",center:[0,1750],inward:[1,0],span:900}]);
  const bedAccess=routes.insideStops({minX:2100,maxX:2500,minY:1500,maxY:2000});
  assert.equal(routes.connects([],[bedAccess]),true);
  assert.equal(routes.connects([{minX:1200,maxX:1700,minY:0,maxY:3000}],[bedAccess]),false);
});

test("an elongated door block provides an inferred opening when the CAD wall lines run through it", async () => {
  const { openingGeometry } = await import("../src/room-spatial.js");
  const room={bounds:{minX:0,minY:0,maxX:3500,maxY:4200},
    contains:([x,y])=>x>=0&&x<=3500&&y>=0&&y<=4200};
  const drawing={items:[{id:"door",kind:"door",origin:[-130,1150],
    bounds:{minX:-520,maxX:20,minY:1150,maxY:1930}}]};
  const [door]=openingGeometry([],room,drawing);
  assert.deepEqual(door.center,[-130,1540]);
  assert.deepEqual(door.inward,[1,0]);
  assert.equal(door.source,"CAD door symbol");
});
