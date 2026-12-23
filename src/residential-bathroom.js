import { pathBounds } from "./drawing-figures.js";
import { connectsRouteStops } from "./room-spatial.js";
import { searchLayouts } from "./layout-search.js";

const center = b => [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const box = (minX, minY, maxX, maxY) => ({ minX, minY, maxX, maxY });
const around = ([x, y], width, depth) => box(x - width / 2, y - depth / 2, x + width / 2, y + depth / 2);
const size = b => [b.maxX - b.minX, b.maxY - b.minY];
const inside = (b, [x, y], pad = 0) => x >= b.minX - pad && x <= b.maxX + pad && y >= b.minY - pad && y <= b.maxY + pad;
const overlap = (a, b, gap = 0) => a.minX - gap < b.maxX && a.maxX + gap > b.minX && a.minY - gap < b.maxY && a.maxY + gap > b.minY;
const offset = (point, vector, amount) => point.map((value, axis) => value + vector[axis] * amount);
const dot = (left, right) => left[0] * right[0] + left[1] * right[1];
const subtract = (a, b) => [a[0] - b[0], a[1] - b[1]];
const corners = b => [[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]];

function fitsRoom(room, bounds) {
  const [x, y] = center(bounds);
  const samples = [...corners(bounds), [x, y], [x, bounds.minY], [x, bounds.maxY], [bounds.minX, y], [bounds.maxX, y]];
  return samples.every(point => inside(room.bounds, point) && (room.contains?.(point) ?? true));
}

function wallFrames(bounds, point) {
  const [x, y] = point;
  return [
    { point: [bounds.minX, y], front: [1, 0], angle: 90, axis: 0 },
    { point: [bounds.maxX, y], front: [-1, 0], angle: 270, axis: 0 },
    { point: [x, bounds.minY], front: [0, 1], angle: 180, axis: 1 },
    { point: [x, bounds.maxY], front: [0, -1], angle: 0, axis: 1 }
  ].sort((a, b) => distance(a.point, point) - distance(b.point, point));
}

function footprint(point, width, depth, frame) {
  return frame.axis === 0 ? around(point, depth, width) : around(point, width, depth);
}

function sweepHinge(points) {
  const [a, b, c] = [points[0], points[Math.floor(points.length / 2)], points.at(-1)];
  const [bx, by] = subtract(b, a);
  const [cx, cy] = subtract(c, a);
  const divisor = 2 * (bx * cy - by * cx);
  if (Math.abs(divisor) < .001) return null;
  const left = bx * bx + by * by;
  const right = cx * cx + cy * cy;
  return [a[0] + (cy * left - by * right) / divisor, a[1] + (bx * right - cx * left) / divisor];
}

function insidePolygon([x, y], polygon) {
  return polygon.reduce((within, a, index) => {
    const b = polygon[(index + 1) % polygon.length];
    return (a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0] ? !within : within;
  }, false);
}

function intersects(a, b, c, d) {
  const cross = ([x, y], [u, v], [p, q]) => (u - x) * (q - y) - (v - y) * (p - x);
  return cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
}

function hitsSweep(bounds, sweep) {
  if (!sweep.polygon) return overlap(bounds, sweep.bounds, 15);
  if (!overlap(bounds, sweep.bounds, 15)) return false;
  const padded = box(bounds.minX - 15, bounds.minY - 15, bounds.maxX + 15, bounds.maxY + 15);
  const edges = corners(padded);
  return sweep.polygon.some(point => inside(padded, point)) || edges.some(point => insidePolygon(point, sweep.polygon)) ||
    sweep.polygon.some((a, index) => edges.some((c, edge) => intersects(a, sweep.polygon[(index + 1) % sweep.polygon.length], c, edges[(edge + 1) % edges.length])));
}

function roomOpenings(drawing, room, openings) {
  const doors = [];
  const windowKinds = new Set(["window", "glazing"]);
  const related = openings.filter(opening => opening.bounds && inside(room.bounds, center(opening.bounds), 170));
  const windows = related.filter(opening => windowKinds.has(opening.kind));
  const matched = new Set((room.openings ?? []).map(opening => opening.pathId));
  const nearArc = path => room.openings?.some(opening => opening.pathId === path.id) ||
    related.some(opening => opening.kind === "door" && opening.sourceIds?.includes(path.id));
  for (const path of drawing.paths ?? []) {
    if (path.closed || (path.shape && !["ARC","LWPOLYLINE","POLYLINE"].includes(path.shape)) ||
        path.points.length < 7 || !/door|swing/i.test(path.layer)) continue;
    const hinge = sweepHinge(path.points);
    if (!hinge) continue;
    const radius = distance(hinge, path.points[0]);
    if (radius < 380 || radius > 1700 || path.points.some(point=>Math.abs(distance(hinge,point)-radius)>6)) continue;
    const nearWall = wallFrames(room.bounds, hinge)[0];
    if (!nearArc(path) && (!inside(room.bounds, hinge, 90) || distance(hinge, nearWall.point) > 90 ||
        !path.points.some(point => room.contains?.(point) ?? inside(room.bounds, point)))) continue;
    matched.delete(path.id);
    const polygon = [hinge, ...path.points];
    const doorway = room.openings?.find(opening => opening.pathId === path.id);
    const jamb = [path.points[0], path.points.at(-1)].sort((a, b) => Math.abs(a[nearWall.axis] - hinge[nearWall.axis]) -
      Math.abs(b[nearWall.axis] - hinge[nearWall.axis]))[0];
    doors.push({ id: path.id, center: doorway?.center ?? [(hinge[0] + jamb[0]) / 2, (hinge[1] + jamb[1]) / 2],
      span: doorway?.span ?? distance(hinge, jamb), polygon,
      bounds: pathBounds({ points: polygon }) });
  }
  const assumedDoor = (id, point, span) => {
    if (doors.some(door => distance(door.center, point) < 225)) return;
    const wall = wallFrames(room.bounds, point)[0];
    const depth = clamp(span, 550, 900);
    const bounds = footprint(offset(wall.point, wall.front, depth / 2), span + 60, depth, wall);
    doors.push({ id, center: point, span, bounds });
  };
  for (const opening of room.openings ?? []) {
    if (opening.center && (!opening.pathId || matched.has(opening.pathId))) assumedDoor(opening.pathId, opening.center, opening.span ?? 720);
  }
  for (const opening of related.filter(opening => opening.kind === "door")) {
    if (!opening.sourceIds?.some(id => doors.some(door => door.id === id))) {
      assumedDoor(opening.id, center(opening.bounds), opening.span ?? Math.max(...size(opening.bounds)));
    }
  }
  return { doors, windows };
}

function windowClash(windows, reviews, bounds, lift, height) {
  return windows.some(opening => {
    const review = reviews[opening.id];
    const measured = review?.confirmed && Number.isFinite(review.sill) && Number.isFinite(review.height) && review.height > 0;
    const sill = measured ? review.sill : 0;
    const head = measured ? sill + review.height : Infinity;
    return lift < head && lift + height > sill && overlap(bounds, opening.bounds, 95);
  });
}

function cuboid(name, offset, size, material, shape = "box") {
  return { name, offset, size, material, shape };
}

function vanityPrimitives(width, depth, basinDepth, basinOffset, finish, top) {
  const front = depth / 2;
  const openingWidth = width - 110;
  const openingDepth = basinDepth - 112;
  const cutoutBack = basinOffset - openingDepth / 2;
  const cutoutFront = basinOffset + openingDepth / 2;
  const backEdge = (cutoutBack + front) / 2;
  const frontEdge = (front - cutoutFront) / 2;
  return [
    cuboid("Vanity carcass", [0, 223, -9], [width - 18, 446, depth - 22], finish),
    cuboid("Upper drawer front", [0, 328, front - 10], [width - 25, 211, 18], finish),
    cuboid("Lower drawer front", [0, 106, front - 10], [width - 25, 208, 18], finish),
    ...[394, 171].map((y, index) => cuboid(`Drawer ${index + 1} pull`, [0, y, front + 4], [Math.min(144, width / 3), 10, 14], "brass")),
    cuboid("Basin slab rear deck", [0, 484, cutoutBack - backEdge], [width, 52, backEdge * 2], top),
    cuboid("Basin slab front edge", [0, 484, cutoutFront + frontEdge], [width, 52, frontEdge * 2], top),
    ...[-1, 1].map(sign => cuboid("Basin slab side", [sign * (width + openingWidth) / 4, 484, basinOffset],
      [(width - openingWidth) / 2, 52, openingDepth], top)),
    cuboid("Recessed ceramic basin", [0, 454, basinOffset], [openingWidth, 10, openingDepth], "ceramic"),
    ...[-1, 1].map(sign => cuboid("Basin ceramic side", [sign * (openingWidth / 2 - 6), 479, basinOffset], [12, 44, openingDepth], "ceramic")),
    ...[-1, 1].map(sign => cuboid("Basin ceramic end", [0, 479, basinOffset + sign * (openingDepth / 2 - 6)],
      [openingWidth - 24, 44, 12], "ceramic")),
    cuboid("Basin waste", [0, 461, basinOffset], [40, 4, 40], "metal", "cylinder")
  ];
}

const quoteLine = (name, kind, evidence, extra = {}) => ({ name, kind, quantity: 1, unit: "each", evidence, ...extra });

function vanityLayout({ room, basin, fixtures, faucets, doors, windows, reviews, height, notes, brief, add }) {
  const basinPoint = center(basin.bounds);
  const frame = wallFrames(room.bounds, basinPoint)[0];
  const [basinDepth, width] = frame.axis === 0 ? size(basin.bounds) : size(basin.bounds).reverse();
  const setback = distance(basinPoint, frame.point) - basinDepth / 2;
  const depth = Math.max(basinDepth, distance(basinPoint, frame.point) + basinDepth / 2 - 12);
  const position = offset(basinPoint, frame.front, (basinDepth - depth) / 2);
  const body = footprint(position, width, depth, frame);
  const blocking = fixtures.filter(item => item.id !== basin.id && !/tap|faucet/.test(item.kind));
  const access = footprint(offset(basinPoint, frame.front, basinDepth / 2 + 250), Math.min(width, 540), 490, frame);
  const collides = doors.some(door => hitsSweep(body, door));
  if (collides || height < 940 || width < 350 || basinDepth < 290 || setback > 250 ||
      !fitsRoom(room, body) || !fitsRoom(room, access) || blocking.some(item => overlap(access, item.bounds, 20) || overlap(body, item.bounds, 20)) ||
      windowClash(windows, reviews, body, 350, 510)) {
    notes.push(collides ? `The door swing overlaps basin ${basin.id}. Keep the CAD fixture and review the door before adding vanity work.` :
      `Keep CAD basin ${basin.id}. Its support wall, cabinet or 490 mm approach could not be confirmed in the available geometry.`);
    return { bounds: basin.bounds, frame };
  }

  const angle = frame.angle;
  add("vanity", { label: "Floating vanity with inset basin", position, angle, lift: 350, size: [width, 510, depth], material: "wood",
    primitives: vanityPrimitives(width, depth, basinDepth, (depth - basinDepth) / 2, "wood", "stone"),
    quote: quoteLine("Floating vanity with inset basin", "vanity", `CAD basin ${basin.id} retained on its waste centreline. Cabinet and counter are proposed.`,
      { replacesCadIds: [basin.id] }) });
  const tap = faucets.find(item => distance(center(item.bounds), basinPoint) < Math.max(330, basinDepth / 2 + 120));
  if (tap) notes.push(`Retain basin fitting ${tap.id} at its drawn plumbing position.`);
  else {
    const mixerPoint = offset(basinPoint, frame.front, -basinDepth / 2 + 63);
    add("basin-mixer", { label: "Basin mixer", sourceId: basin.id, position: mixerPoint, angle, lift: 860, size: [50, 168, 150], material: "brass",
      primitives: [cuboid("Mixer fixing", [0, 5, -35], [46, 10, 46], "brass", "cylinder"),
        cuboid("Mixer body", [0, 73, -35], [34, 144, 34], "brass", "cylinder"),
        cuboid("Mixer spout", [0, 137, 21], [25, 13, 110], "brass"),
        cuboid("Mixer control", [0, 158, -31], [13, 9, 62], "brass")],
      quote: quoteLine("Basin mixer", "plumbing", `Proposed above CAD basin ${basin.id}. Confirm supply rough-in.`) });
  }

  const mirrorPoint = offset(frame.point, frame.front, 26);
  const mirrorWidth = width - 36;
  const mirrorHeight = Math.min(780, height - 1220);
  const mirrorBounds = footprint(mirrorPoint, mirrorWidth, 30, frame);
  if (mirrorHeight >= 520 && !windowClash(windows, reviews, mirrorBounds, 1110, mirrorHeight + 125) &&
      !doors.some(door => hitsSweep(mirrorBounds, door))) {
    add("mirror", { label: "Vanity mirror", sourceId: basin.id, position: mirrorPoint, angle, lift: 1110, size: [mirrorWidth, mirrorHeight, 26], material: "mirror",
      primitives: [cuboid("Slim brass mirror frame", [0, mirrorHeight / 2, 0], [mirrorWidth, mirrorHeight, 21], "brass"),
        cuboid("Mirror face", [0, mirrorHeight / 2, 12], [mirrorWidth - 14, mirrorHeight - 14, 7], "mirror")],
      quote: quoteLine("Vanity mirror", "mirror", `Centred over CAD basin ${basin.id}. Final height subject to site check.`) });
    add("mirror-light", { label: "Warm vanity task light", sourceId: basin.id, position: offset(frame.point, frame.front, 56), angle,
      lift: 1110 + mirrorHeight + 72, size: [mirrorWidth - 54, 29, 50], material: "warm",
      primitives: [cuboid("Task light housing", [0, 17, 0], [mirrorWidth - 54, 23, 50], "brass"),
        cuboid("Warm task light diffuser", [0, 4, 9], [mirrorWidth - 65, 8, 31], "warm")],
      light: { power: 3.1, size: .48, direction: [frame.front[0], -.55, -frame.front[1]],
        color: brief.lighting === "warm" ? [1, .77, .58] : [1, .86, .72] },
      quote: quoteLine("Warm vanity task light", "lighting", `Aligned to basin ${basin.id}. Verify power point and wet-area suitability.`) });
  } else notes.push(`Mirror and task light above ${basin.id} need a clear wall face and verified opening heights.`);
  return { bounds: body, frame };
}

function dividerFor(drawing, room, wet, doors) {
  const [width, depth] = size(room.bounds);
  return (drawing.paths ?? []).flatMap(path => {
    if (path.closed || path.points.length !== 2 || !/sanit|shower|wet|screen/.test(String(path.layer).toLowerCase())) return [];
    const [a, b] = path.points;
    const spanX = Math.abs(a[0] - b[0]);
    const spanY = Math.abs(a[1] - b[1]);
    const axis = spanX >= spanY ? 0 : 1;
    if ((axis === 0 ? spanX < width * .8 || spanY > 50 : spanY < depth * .8 || spanX > 50) ||
        !inside(room.bounds, a, 120) || !inside(room.bounds, b, 120)) return [];
    const location = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const side = 1 - axis;
    const wetDistance = wet[side] - location[side];
    if (Math.abs(wetDistance) < 170 || Math.abs(wetDistance) > 1550 ||
        doors.some(door => Math.sign(door.center[side] - location[side]) === Math.sign(wetDistance))) return [];
    return [{ axis, location, direction: Math.sign(wetDistance), id: path.id, distance: Math.abs(wetDistance) }];
  }).sort((a, b) => a.distance - b.distance)[0];
}

function showerCandidates(room, wet, divider, explicit) {
  const bounds = room.bounds;
  const inner = box(bounds.minX + 20, bounds.minY + 20, bounds.maxX - 20, bounds.maxY - 20);
  const [width, depth] = size(inner);
  const wetPoint = center(wet.bounds);
  if (divider) {
    const { axis, location, direction } = divider;
    const wetBounds = { ...inner };
    const edge = axis === 0 ? (direction > 0 ? "minY" : "maxY") : (direction > 0 ? "minX" : "maxX");
    wetBounds[edge] = location[1 - axis];
    return [{ bounds: wetBounds, axis, seam: location[1 - axis], source: divider.id }];
  }
  if (explicit && size(wet.bounds).every(value => value >= 600)) {
    return [0, 1].map(axis => {
      const side = 1 - axis;
      const roomPoint = center(room.bounds);
      const target = (side === 0 ? [wet.bounds.minX, wet.bounds.maxX] : [wet.bounds.minY, wet.bounds.maxY]);
      return { bounds: wet.bounds, axis, seam: target.sort((a, b) => Math.abs(a - roomPoint[side]) - Math.abs(b - roomPoint[side]))[0] };
    });
  }
  const frame = wallFrames(bounds, wetPoint)[0];
  const across = frame.axis === 0 ? width : depth;
  const maxDepth = Math.min(870, across - 630);
  if (maxDepth < 720) return [];
  const along = 1 - frame.axis;
  const min = along === 0 ? inner.minX : inner.minY;
  const max = along === 0 ? inner.maxX : inner.maxY;
  if (max - min < 840) return [];
  const roomPoint = center(bounds);
  const accessOptions = [];
  for (let acrossWet = maxDepth; acrossWet >= 720; acrossWet -= 40) {
    const point = offset(frame.point, frame.front, acrossWet / 2 + 20);
    point[along] = clamp(wetPoint[along], min + 420, max - 420);
    const wetBounds = footprint(point, 840, acrossWet, frame);
    const seam = point[along] + Math.sign(roomPoint[along] - point[along]) * 420;
    const approach = footprint(offset(point, frame.front, acrossWet / 2 + 270), 640, 510, frame);
    accessOptions.push({ bounds: wetBounds, axis: frame.axis, seam, sideAccess: true, approach });
  }
  return accessOptions;
}

function showerLayout({ drawing, room, wet, explicit, fixtures, doors, windows, reviews, height, notes, add, effort, trace }) {
  const wetPoint = center(wet.bounds);
  const divider = dividerFor(drawing, room, wetPoint, doors);
  const candidates = showerCandidates(room, wet, divider, explicit).flatMap((candidate, priority) => {
    const { bounds, axis, seam, sideAccess, approach } = candidate;
    const dimensions = size(bounds);
    if (dimensions.some(value => value < 620) || !fitsRoom(room, bounds) ||
        (approach && !fitsRoom(room, approach)) ||
        fixtures.some(item => item.id !== wet.id && !/tap|faucet|shower|drain/.test(item.kind) &&
          (overlap(bounds, item.bounds, 22) || approach && overlap(approach, item.bounds, 18)))) return [];
    const low = axis === 0 ? bounds.minX : bounds.minY;
    const high = axis === 0 ? bounds.maxX : bounds.maxY;
    const fullWidth = high - low;
    const screenWidth = Math.min(920, fullWidth - (sideAccess ? 32 : 650));
    const screenHeight = Math.min(2010, height - 120);
    if (screenWidth < 380 || screenHeight < 1740) return [];
    const screenPoints = [low + screenWidth / 2, high - screenWidth / 2].map(value => axis === 0 ? [value, seam] : [seam, value]);
    screenPoints.sort((a, b) => distance(a, wetPoint) - distance(b, wetPoint));
    return screenPoints.map((position, index) => ({ ...candidate, position, screenWidth, screenHeight, low, high,
      score: -(priority * 2 + index), family: axis }));
  });
  const { options, checked } = searchLayouts({ candidates, effort, trace, stageName:"fitted shower screens", evaluate: candidate => {
    const { bounds, axis, seam, sideAccess, position, screenWidth, screenHeight, low, high } = candidate;
    const panel = axis === 0 ? around(position, screenWidth, 29) : around(position, 29, screenWidth);
    if (!fitsRoom(room, panel) || doors.some(door => hitsSweep(panel, door) || hitsSweep(bounds, door)) ||
        windowClash(windows, reviews, panel, 12, screenHeight)) return { reason: "screen or door clearance" };
    const drySign = Math.sign(seam - center(bounds)[1 - axis]);
    const openingWidth = high - low - screenWidth;
    const pass = position[axis] < (low + high) / 2 ? high - openingWidth / 2 : low + openingWidth / 2;
    const route = axis === 0 ? around([pass, seam + drySign * 300], 560, 575) : around([seam + drySign * 300, pass], 575, 560);
    if (!sideAccess && (!fitsRoom(room, route) || doors.some(door => hitsSweep(route, door)) ||
        fixtures.some(item => item.id !== wet.id && !/tap|faucet|drain/.test(item.kind) && overlap(route, item.bounds, 18)))) return { reason: "shower approach" };
    return { value: candidate, score: candidate.score };
  } });
  const candidate = options[0];
  if (candidate) {
    const { bounds, axis, sideAccess, position, screenWidth, screenHeight, low, high } = candidate;
    const dimensions = size(bounds);
    const evidence = `CAD wet fitting ${wet.id}${candidate.source ? ` and divider ${candidate.source}` : ""}. Verify floor fall, drain and waterproofing.`;
    add("wet-floor", { label: "Shower wet-area floor", sourceId: wet.id, pathId: candidate.source, position: center(bounds), angle: 0,
      lift: 0, size: [dimensions[0], 9, dimensions[1]], material: "stone",
      quote: quoteLine("Shower wet-area finish and waterproofing", "wet-area", evidence,
        { quantity: Math.round(dimensions[0] * dimensions[1] / 10000) / 100, unit: "m²" }) });
    add("shower-screen", { label: "Fixed clear shower screen", role: "glazing divider", sourceId: wet.id, pathId: candidate.source,
      position, angle: axis === 0 ? 0 : 90, lift: 12,
      size: [screenWidth, screenHeight, 29], material: "glass",
      primitives: [cuboid("Clear tempered glass", [0, screenHeight / 2 + 4, 0], [screenWidth - 13, screenHeight - 14, 11], "glass"),
        cuboid("Slim bottom channel", [0, 7, 0], [screenWidth, 14, 24], "metal"),
        ...[-1, 1].map(sign => cuboid("Slim glass edge", [sign * (screenWidth / 2 - 5), screenHeight / 2, 0], [10, screenHeight, 20], "metal"))],
      quote: quoteLine("Fixed clear shower screen", "shower screen", evidence) });
    if (sideAccess) notes.push(`Side-entry wet area is an allowance around CAD plumbing ${wet.id}. Verify that the dry approach and wet access work on site.`);
    else notes.push(`The fixed shower screen leaves ${Math.round(high - low - screenWidth)} mm for the wet-area entry. Verify the clear dimension on site.`);
    return { bounds, checked };
  }
  notes.push(`Keep wet plumbing ${wet.id}. A screen and usable wet entry could not be confirmed with the current fixtures, openings and door swing.`);
  return { bounds: null, checked };
}

function bathroomCamera(room, fixtures, vanity, wet, doors, height) {
  if (height < 1600) return;
  const bounds = room.bounds;
  const [width, depth] = size(bounds);
  const target = vanity ? offset(center(vanity.bounds), vanity.frame.front, wet ? 140 : 25) : center(wet ?? bounds);
  const from = doors[0] ? offset(doors[0].center, wallFrames(bounds, doors[0].center)[0].front, 480) : center(bounds);
  const fractions = [.2, .35, .5, .65, .8];
  const positions = fractions.flatMap(x => fractions.map(y => [bounds.minX + width * x, bounds.minY + depth * y]));
  const rank = point => {
    const range = distance(point, target);
    return distance(point, from) * .42 + Math.max(0, 1450 - range) * 1.9 + Math.max(0, range - 2180) * .5;
  };
  const spot = positions.filter(point => fitsRoom(room, around(point, 300, 300)) && distance(point, target) >= 730 &&
    !fixtures.some(item => inside(item.bounds, point, 130)) && (!vanity || !inside(vanity.bounds, point, 140)) && (!wet || !inside(wet, point, 100)))
    .sort((a, b) => rank(a) - rank(b))[0];
  return spot && { position: spot, target, eye: Math.min(height / 1000 - .2, 1.52), targetHeight: vanity ? 1.29 : 1.15, fov: 68 };
}

const showerName = /\b(?:shower|floor[ _-]*(?:drain|waste)|wet[ _-]*(?:room|area)|drain|nahani|trap)\b/i;

const conceptFixtures = {
  "concept-vanity": { label: "Vanity", height: 850, material: "wood" },
  "concept-wc": { label: "WC", height: 460, material: "ceramic" },
  "concept-shower": { label: "Shower area", height: 12, material: "stone" }
};

function bathroomFixture(role, frame, along, width, depth, accessible) {
  const { label, height, material } = conceptFixtures[role];
  const wallPoint = [...frame.point];
  wallPoint[1 - frame.axis] = along;
  const wall = { ...frame, point: wallPoint };
  const position = offset(wallPoint, wall.front, 25 + depth / 2);
  const edge = offset(position, wall.front, depth / 2);
  const accessDepth = accessible ? 1000 : 570;
  const accessWidth = accessible ? 950 : role === "concept-wc" ? 760 : 520;
  const access = footprint(offset(edge, wall.front, accessDepth / 2), accessWidth, accessDepth, wall);
  const sideClearance = role === "concept-wc" ? footprint(position, 760, depth, wall) : null;
  return { role, label, material, position, size: [width, height, depth], angle: wall.angle, wall, access,
    bounds: footprint(position, width, depth, wall), sideClearance };
}

function bathroomRoutes(room, doors, existing, accessible) {
  const radius = accessible ? 450 : 230;
  const { minX, minY } = room.bounds;
  const [width, depth] = size(room.bounds);
  const step = Math.max(85, Math.max(width, depth) / 68);
  const columns = Math.floor((width - 2 * radius) / step) + 1;
  const rows = Math.floor((depth - 2 * radius) / step) + 1;
  const points = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) {
    points.push([minX + radius + x * step, minY + radius + y * step]);
  }
  const clear = (point, obstacles) => {
    const area = around(point, radius * 2, radius * 2);
    return fitsRoom(room, area) && !obstacles.some(bounds => overlap(area, bounds));
  };
  const floor = points.map(point => clear(point, existing));
  const edges = points.map((point, index) => {
    if (!floor[index]) return [];
    const x = index % columns;
    const nextIndices = [x > 0 ? index - 1 : -1, x < columns - 1 ? index + 1 : -1, index - columns, index + columns];
    return nextIndices.flatMap(next => {
      if (!floor[next]) return [];
      const midpoint = point.map((value, axis) => (value + points[next][axis]) / 2);
      return clear(midpoint, existing) ? [{ next, midpoint }] : [];
    });
  });
  const neighbours = edges.map(list=>list.map(edge=>edge.next));
  const turningAreas = accessible ? points.map((point, index) => {
    if (!floor[index]) return null;
    const area = around(point, 1500, 1500);
    return fitsRoom(room, area) && !existing.some(bounds => overlap(area, bounds)) ? area : null;
  }) : [];
  const entries = doors.map(door => {
    const frame = wallFrames(room.bounds, door.center)[0];
    return points.flatMap((point, index) => {
      const inward = dot(subtract(point, frame.point), frame.front);
      return floor[index] && door.span >= radius * 2 && inward >= radius - 1 && inward <= radius + step * 1.4 &&
        Math.abs(point[1 - frame.axis] - door.center[1 - frame.axis]) <= door.span / 2 - radius + step / 2 ? [index] : [];
    });
  });
  const usePoints = new WeakMap();
  return fixtures => {
    const obstructions = fixtures.filter(fixture=>!fixture.openWet).map(fixture=>fixture.bounds);
    const obstructed = point => obstructions.some(bounds => inside(bounds, point, radius - .01));
    const free = points.map((point, index) => floor[index] && !obstructed(point));
    const goals = [...entries, ...fixtures.map(fixture => {
      if (!usePoints.has(fixture)) usePoints.set(fixture, points.flatMap((point, index) => floor[index] && inside(fixture.access, point) ? [index] : []));
      return usePoints.get(fixture);
    })]
      .map(indices => indices.filter(index => free[index]));
    if (goals.some(indices => !indices.length)) return false;
    if (accessible) {
      const turn = turningAreas.flatMap((area, index) => area && free[index] && !obstructions.some(bounds => overlap(area, bounds)) ? [index] : []);
      if (!turn.length) return false;
      goals.push(turn);
    }
    return connectsRouteStops(free, goals, index=>neighbours[index], (from,to) =>
      !obstructed(edges[from].find(edge=>edge.next===to).midpoint));
  };
}

function* bathroomCandidates({ repair, room, doors, windows, reviews, existing, accessible, powder }) {
  const dimensions = size(room.bounds);
  const area = dimensions[0] * dimensions[1];
  const entry = doors[0]?.center;
  const frames = wallFrames(room.bounds, center(room.bounds));
  const valid=part =>
      fitsRoom(room, part.bounds) && fitsRoom(room, part.access) && !doors.some(door => hitsSweep(part.bounds, door)) &&
      (!part.sideClearance || fitsRoom(room, part.sideClearance)) &&
      !existing.some(bounds => overlap(bounds, part.bounds, 20) || overlap(bounds, part.access, 15) ||
        part.sideClearance && overlap(bounds, part.sideClearance)) &&
      (part.role === "concept-shower"
        ? !windowClash(windows, reviews, footprint(offset(part.wall.point, part.wall.front, 190), 320, 330, part.wall), 1050, 1150)
        : !windowClash(windows, reviews, part.bounds, 0, part.size[1]));
  const asOpenWet = part => ({ ...part, openWet: true, access: part.bounds });
  const prepare = (role, frame, width, depth) => {
    const cross = 1 - frame.axis;
    const span = dimensions[cross];
    if (width + 50 > span || depth + 50 > dimensions[frame.axis]) return [];
    const available = span - width - 50;
    const fractions = role === "concept-shower" ? [0, 1, .5] : [.5, 0, 1, .25, .75, .125, .875];
    const start = frame.point[cross] - span / 2;
    const positions = fractions.map(fraction => start + 25 + width / 2 + available * fraction);
    if (role === "concept-wc") positions.push(start + 380, start + span - 380);
    const candidates = [...new Set(positions)].map(position => bathroomFixture(role, frame, position, width, depth, accessible));
    return (role === "concept-shower" && !accessible && area < 5.5e6
      ? [...candidates, ...candidates.map(asOpenWet)] : candidates).filter(valid);
  };
  const compact = !accessible && Math.min(...dimensions) < 1750;
  const vanitySizes = [[1050, 490], [800, 475], [600, 475], [480, 405], ...(compact ? [[420, 330]] : [])];
  const vanities = frames.flatMap(frame => vanitySizes.flatMap(([width, depth]) => prepare("concept-vanity", frame, width, depth)));
  const toilets = frames.flatMap(frame => [
    ...prepare("concept-wc", frame, 420, 610),
    ...(compact ? prepare("concept-wc", frame, 365, 510) : [])
  ]);
  const showers = powder ? [null] : frames.flatMap(frame => {
    const span = dimensions[1 - frame.axis];
    const endWidth = Math.min(2250, span - 50);
    const minWidth = accessible ? 1000 : 760;
    if (endWidth < minWidth) return [];
    const widths = [...new Set([endWidth, Math.min(endWidth, 1450), Math.min(endWidth, 1100), minWidth])];
    return widths.flatMap(width => {
      const minDepth = accessible ? 1000 : 760;
      const ideal = clamp(Math.round(area * .25 / width / 50) * 50, minDepth, 1500);
      const depths = [...new Set([ideal, minDepth, Math.max(minDepth, 900), Math.max(minDepth, 1100), 1300])];
      return depths.flatMap(depth=>prepare("concept-shower",frame,width,depth));
    });
  });
  repair.fixtureSites = { vanity: vanities.length, wc: toilets.length, shower: powder ? null : showers.length };
  const compatible = (a, b) => !overlap(a.bounds,b.bounds,25) &&
    (a.openWet || !overlap(a.bounds,b.access,15)) && (b.openWet || !overlap(b.bounds,a.access,15)) &&
    (!a.sideClearance || b.openWet || !overlap(b.bounds,a.sideClearance)) &&
    (!b.sideClearance || a.openWet || !overlap(a.bounds,b.sideClearance));
  function scoreGroup(value){
    const [vanity,wc,shower]=value;
    const ratio=shower ? shower.size[0]*shower.size[2]/area : null;
    const wetScore=shower ? -Math.abs(ratio-.25)*90-Math.max(0,.2-ratio,ratio-.3)*140-Number(Boolean(shower.openWet))*8 : 0;
    const score=wetScore+vanity.size[0]/180-
      (entry?distance(entry,vanity.position)/1400:0)+(entry&&shower?distance(entry,shower.position)/1900:0)
      -(vanity.angle===wc.angle?0:.6)-Number(wc.size[2]<600);
    const order=Math.sign(vanity.position[1-vanity.wall.axis]-wc.position[1-vanity.wall.axis]);
    const axis=shower && 1-shower.wall.axis;
    const family=[shower?.angle,vanity.angle,wc.angle,shower?.openWet?"open wet area":"separate access"].join(':');
    return {value,score,family,layoutKey:[family,order,shower && Math.sign(shower.position[axis]-center(room.bounds)[axis])].join(':')};
  }
  repair.moves=function*(parts,step,beam){
    const shower=parts[2];
    function candidate(value){
      const [v,w,s]=value;
      return value.every(valid)&&compatible(v,w)&&(!s||compatible(v,s)&&compatible(w,s))?scoreGroup(value):null;
    }
    for(const [i,p] of parts.entries())for(const sign of [-1,1]){
      const moved=parts.slice();
      moved[i]=bathroomFixture(p.role,p.wall,p.position[1-p.wall.axis]+sign*step,p.size[0],p.size[2],accessible);
      if (p.openWet) moved[i]=asOpenWet(moved[i]);
      const trial=candidate(moved);if(trial)yield trial;
    }
    for(const [otherV,otherW] of beam){
      const trial=candidate(shower?[otherV,otherW,shower]:[otherV,otherW]);if(trial)yield trial;
    }
  };
  const groups = showers.flatMap(shower => {
    const dryVanities = vanities.filter(vanity => !shower || compatible(vanity, shower));
    const dryToilets = toilets.filter(wc => !shower || compatible(wc, shower));
    const pairs = dryVanities.flatMap(vanity => dryToilets.flatMap(wc => {
      return compatible(vanity,wc)?[scoreGroup(shower?[vanity,wc,shower]:[vanity,wc])]:[];
    })).sort((a, b) => b.score - a.score);
    return pairs.length ? [pairs] : [];
  }).sort((a, b) => b[0].score - a[0].score);
  for (let index = 0, any = true; any; index++) {
    any = false;
    for (const group of groups) {
      if (!group[index]) continue;
      any = true;
      yield group[index];
    }
  }
}

export function designBathroom({ drawing, room, openings = [], reviews = {}, wallHeight = 3048, brief = {}, elevations = [], alternative = 0, alternativeCache, discreteSolve, effort = "medium", trace }) {
  const parts = [];
  const notes = [];
  if (!room?.bounds || room.usable === false) return { parts, notes: ["Confirm the bathroom boundary before assigning new work."], condition: "Bathroom boundary needs review" };
  const add = (role, part) => parts.push({ id: `residential:${room.id}:${role}`, role, ...part });
  const fixtures = (drawing.items ?? []).filter(item => item.bounds &&
    ((room.contains?.(center(item.bounds)) ?? inside(room.bounds, center(item.bounds))) ||
      (/faucet|tap|shower|drain/.test(item.kind) && inside(room.bounds, center(item.bounds), 55))));
  const basin = fixtures.find(item => item.kind === "washbasin");
  const wc = fixtures.filter(item => item.kind === "toilet");
  const faucets = fixtures.filter(item => /faucet|tap/.test(item.kind));
  const tub = fixtures.find(item => item.kind === "bathtub");
  const { doors, windows } = roomOpenings(drawing, room, openings);
  if (!basin && !wc.length && !tub && !fixtures.some(item=>/tap|faucet|shower|drain/.test(item.kind))) {
    const accessible = room.accessible === true || brief.accessible === true;
    const existing = fixtures.map(item => item.bounds);
    const powder = /powder|cloakroom|half[ -]?bath/i.test(room.label??"");
    const connects = bathroomRoutes(room, doors, existing, accessible);
    const repair={};
    const cacheKey=JSON.stringify(["bath",room.id,effort,wallHeight,accessible,windows.map(window=>reviews[window.id]??null)]);
    const search = alternativeCache?.get(cacheKey) ?? searchLayouts({ effort,trace,stageName:"bathroom fixtures",rebuild:(...args)=>repair.moves(...args),portfolio:{solve:discreteSolve,features:parts=>parts.map(p=>p.role+p.angle)},
      candidates: wallHeight >= 2200 ? bathroomCandidates({ repair, room, doors, windows, reviews, existing, accessible, powder }) : [],
      evaluate: ({ value, score, layoutKey }) => connects(value) ? { value, score, key: layoutKey } : { reason: "fixture route" } });
    if (repair.fixtureSites) search.fixtureSites = repair.fixtureSites;
    alternativeCache?.set(cacheKey,search);
    const {options,checked,selection,refined}=search;
    const selected = options[alternative] ?? options[0];
    if (!selected) {
      const missing = Object.entries(search.fixtureSites ?? {}).filter(([, count]) => count === 0)
        .map(([role]) => role === "wc" ? "WC" : role);
      const note = wallHeight < 2200 ? "Confirm the ceiling height before generating this bathroom concept." :
        missing.length ? `No viable placement was found for ${missing.join(", ")}. Review available wall lengths, door swing and fixture access.` :
        checked === 0 ? "Individual fixtures fit, but none of their combinations clears the other fixtures and their use spaces." :
        "Fixture groups fit, but none passed the route check from the recorded entrance to the fixtures.";
      const unknownWindowHeight = windows.some(window => {
        const review = reviews[window.id];
        return !review?.confirmed || !Number.isFinite(review.sill) || !(review.height > 0);
      });
      return { parts, checked, fixtureSites: search.fixtureSites, alternatives: [],
        condition: "Bare bathroom needs review", notes: [note,
          ...(unknownWindowHeight ? ["Confirm window sill and opening height to evaluate low fixtures below the glazing."] : [])] };
    }
    for (const fixture of selected) {
      const { role, label, material, position, angle } = fixture;
      const part = { label, material, position, angle, size: fixture.size };
      const [w,h,d]=part.size;
      const primitives = role==='concept-wc' ? [
        cuboid('Porcelain base',[0,160,0],[w*.72,320,d*.72],'ceramic','cylinder'),
        cuboid('WC seat',[0,345,0],[w*.92,58,d*.88],'ceramic','cylinder'),
        cuboid('Bowl opening',[0,376,0],[w*.64,5,d*.55],'dark','cylinder')
      ] : role==='concept-vanity' ? [
        cuboid('Vanity cabinet',[0,(h-90)/2,0],[w,h-90,d],'wood'),
        cuboid('Vanity top',[0,h-72,0],[w,34,d],'stone'),
        cuboid('Ceramic basin',[0,h-32,0],[w*.68,46,d*.65],'ceramic','cylinder'),
        cuboid('Basin recess',[0,h-8,0],[w*.48,5,d*.46],'dark','cylinder')
      ] : [
        cuboid('Shower floor',[0,8,0],[w,16,d],'stone'),
        cuboid('Proposed drain',[0,18,0],[85,5,85],'metal','cylinder')
      ];
      add(role,{...part,primitives,quote:{kind:'concept fixture',optional:true,
        evidence:'Proposed location only. Verify drainage, services and waterproofing.'}});
    }
    const [vanity,wc,shower] = selected;
    function wallItem(role,label,fixture,projection,lift,size,material,primitives,shift = 0) {
      if (!fixture) return;
      const position = offset(fixture.wall.point, fixture.wall.front, projection);
      position[1 - fixture.wall.axis] += shift;
      const bounds = footprint(position, size[0], size[2], fixture.wall);
      if (lift + size[1] > wallHeight || !fitsRoom(room,bounds) || doors.some(door => hitsSweep(bounds,door)) ||
          windowClash(windows, reviews, bounds, lift, size[1])) return;
      add(role,{label,position,lift,size,material,angle:fixture.angle,primitives,
        quote:quoteLine(label,'concept fixture','Wall-mounted proposal. Confirm fixing and services.',{optional:true})});
    }
    wallItem('rain-shower','Rain shower and mixer',shower,190,1050,[320,1150,330],'metal',[
      cuboid('Mixer',[0,80,-145],[175,95,55],'metal'),
      cuboid('Shower riser',[0,584,-145],[24,960,25],'metal'),
      cuboid('Rain arm',[0,1080,-45],[30,25,225],'metal'),
      cuboid('Rain head',[0,1040,65],[235,26,235],'metal','cylinder')
    ]);
    wallItem('shower-shelf','Surface-mounted shower shelf',shower,105,1120,[240,34,120],'stone',230);
    wallItem('vanity-mirror','Vanity mirror',vanity,55,1080,[450,640,40],'mirror');
    wallItem('vanity-task-light','Vanity task light',vanity,75,1780,[410,28,55],'warm');
    wallItem('paper-holder','Paper holder',wc,85,670,[145,60,65],'metal');
    if (vanity.angle === wc.angle) {
      const along = 1 - vanity.wall.axis;
      wallItem('towel-rail','Towel rail',vanity,85,1020,[340,30,65],'metal', (wc.position[along] - vanity.position[along]) / 2);
    }
    const camera = bathroomCamera(room, [...fixtures, ...selected], null, shower?.bounds, doors, wallHeight);
    notes.push("Proposed fixture positions. Plumbing and waterproofing require review.");
    if (shower?.openWet) notes.push("The curbless shower floor shares standing space with the dry fixtures. Review floor falls, drainage and splash control.");
    return { parts, notes, condition: powder ? "Bare powder room concept" : "Bare bathroom concept",
      ...(shower?.openWet && {planningStatus:"review"}),selection, refined,
      alternatives:options.map((option,index)=>option[2]?.openWet?`Open wet area ${index+1}`:`Fixture arrangement ${index+1}`),checked, ...(camera && { camera }) };
  }
  if (wc.length) notes.push(`WC retained at the CAD position (${wc.map(item => item.id).join(", ")}).`);
  if (tub) notes.push(`Bathtub and its service access remain at CAD fixture ${tub.id}.`);
  if (!basin) notes.push("The basin and its waste centreline need CAD evidence before a vanity can be allowed.");
  if (doors.some(door => !door.polygon)) notes.push("Opening width is shown. Confirm the door handing and swing on site.");
  if (!doors.length) notes.push("Confirm bathroom entry and door swing. No door arc or measured opening was linked.");
  if (windows.some(window => !reviews[window.id]?.confirmed)) notes.push("Verify window sill and head heights before work near glazing.");
  if (!elevations.length) notes.push("Vanity, mirror and screen heights are design allowances pending elevations and service checks.");

  const vanity = basin && vanityLayout({ room, basin, fixtures, faucets, doors, windows, reviews, height: wallHeight, notes, brief, add });
  const explicit = fixtures.find(item => {
    const name = `${item.kind} ${item.name ?? ""}`;
    return showerName.test(name) && !/\b(?:screen|glass|panel|door)\b/i.test(name);
  });
  const distantFaucet = faucets.find(item => {
    const point = center(item.bounds);
    return basin && distance(point, center(basin.bounds)) > 690 && wc.every(fixture => distance(point, center(fixture.bounds)) > 440);
  });
  const wet = explicit ?? (!/powder|cloakroom/i.test(room.label) && !tub ? distantFaucet : null);
  if (wet) notes.push(`Keep wet plumbing ${wet.id} at its CAD position.`);
  const wetLayout = wet && showerLayout({ drawing, room, wet, explicit: Boolean(explicit), fixtures, doors, windows, reviews, height: wallHeight, notes, add, effort, trace });
  const wetBounds = wetLayout?.bounds;
  if (!wet && !tub && !/powder|cloakroom/i.test(room.label)) notes.push("Confirm a shower outlet, drain or wet-area boundary before adding an enclosure allowance.");

  const screen = parts.find(part=>part.role==='shower-screen');
  const canOpenShower = Boolean(screen && !screen.pathId);
  const keepBasinOption = parts.some(part=>part.role==='vanity');
  const alternatives = [];
  if (canOpenShower || keepBasinOption) {
    alternatives.push('Fitted bathroom');
    if (keepBasinOption) alternatives.push('Retain CAD basin');
    if (canOpenShower) alternatives.push('Open wet area · verify splash control');
  }
  if (alternatives[alternative]==='Retain CAD basin') {
    const index = parts.findIndex(part=>part.role==='vanity');
    parts.splice(index,1);
    notes.push('Keep the drawn basin and waste line visible. Mirror and task light remain where their wall checks pass.');
  }
  if (alternatives[alternative]?.startsWith('Open wet area')) {
    parts.splice(parts.indexOf(screen),1);
    notes.push('Open wet-area proposal. Confirm spray containment, floor falls and waterproofing before approving this option.');
  }
  const hasVanity = parts.some(part => part.quote?.kind === "vanity");
  const condition = wetBounds ? (hasVanity ? "Vanity and wet-area layout" : "Wet-area layout") : hasVanity ? "Dry vanity layout" : "CAD fixtures retained";
  const camera = bathroomCamera(room, fixtures, vanity, wetBounds, doors, wallHeight);
  return { parts, notes, condition, alternatives, ...(wetLayout && { checked: wetLayout.checked }), ...(camera && { camera }) };
}
