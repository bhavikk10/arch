import { containsPoint, pathBounds } from "./drawing-figures.js";
import { detectOpenings } from "./openings.js";

const pointAt = (bounds, x, y) => [bounds.minX + x, bounds.minY + y];
const centerOf = bounds => [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2];
const extentX = bounds => bounds.maxX - bounds.minX;
const extentY = bounds => bounds.maxY - bounds.minY;
const radius = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const overlap = (a, b) => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;

export const isBalconyEdge = path => /(?:^|[-_\s])(?:bal|balcony|terrace|parapet|railing)(?:$|[-_\s])/i.test(path.layer);
const isGlazing = path => /(?:^|[-_\s])(?:windows?|glaz(?:e|ing)?)(?:$|[-_\s])|win[-_ ]?cill|window[-_ ]?sill/i.test(path.layer);

function swingCentre([a, b, c]) {
  const [bx, by] = [b[0] - a[0], b[1] - a[1]];
  const [cx, cy] = [c[0] - a[0], c[1] - a[1]];
  const determinant = 2 * (bx * cy - by * cx);
  if (Math.abs(determinant) < .001) return null;
  const l = bx * bx + by * by;
  const r = cx * cx + cy * cy;
  return [a[0] + (cy * l - by * r) / determinant, a[1] + (bx * r - cx * l) / determinant];
}

function floorGrid(drawing) {
  const source = drawing.bounds ?? drawing.viewBounds;
  if (!source || extentX(source) < 450 || extentY(source) < 450) return null;
  const step = Math.max(45, Math.sqrt(extentX(source) * extentY(source) / 180000), Math.max(extentX(source), extentY(source)) / 650);
  const bounds = { minX: source.minX - step * 4, minY: source.minY - step * 4,
    maxX: source.maxX + step * 4, maxY: source.maxY + step * 4 };
  const width = Math.ceil(extentX(bounds) / step);
  const height = Math.ceil(extentY(bounds) / step);
  const cells = new Int32Array(width * height);
  const at = ([x, y]) => [Math.floor((x - bounds.minX) / step), Math.floor((y - bounds.minY) / step)];
  const index = (x, y) => x >= 0 && y >= 0 && x < width && y < height ? y * width + x : -1;
  const value = (x, y) => cells[index(x, y)];
  const seal = (a, b, extend = 0) => {
    const length = radius(a, b);
    if (length < 1e-5) return;
    const count = Math.max(1, Math.ceil((length + extend * 2) / (step * .35)));
    for (let i = 0; i <= count; i++) {
      const t = ((length + extend * 2) * i / count - extend) / length;
      const [x, y] = at([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      const cell = index(x, y);
      if (cell >= 0) cells[cell] = -1;
    }
  };
  for (const path of drawing.paths) {
    if (path.role !== "wall" && !isBalconyEdge(path) && !isGlazing(path)) continue;
    for (let i = 0; i < path.points.length - (path.closed ? 0 : 1); i++) {
      seal(path.points[i], path.points[(i + 1) % path.points.length], step * .6);
    }
  }
  const wallDistance = point => {
    const [x, y] = at(point);
    let nearest = Infinity;
    for (let dx = -5; dx <= 5; dx++) for (let dy = -5; dy <= 5; dy++) {
      if (value(x + dx, y + dy) === -1) nearest = Math.min(nearest, Math.hypot(dx, dy) * step);
    }
    return nearest;
  };
  const openings = [];
  for (const opening of detectOpenings(drawing)) {
    const box=opening.bounds;
    const center=centerOf(box);
    const parallel=opening.axis==="x" ? [1,0] : [0,1];
    const end = sign=>center.map((value,i)=>value+parallel[i]*sign*opening.span/2);
    seal(end(-1),end(1),step*1.4);
  }
  for (const path of drawing.paths) {
    if (!/door|swing/i.test(path.layer) || path.closed || path.points.length < 7 ||
        (path.shape && path.shape !== "ARC")) continue;
    const a = path.points[0];
    const b = path.points[Math.floor(path.points.length / 2)];
    const c = path.points.at(-1);
    const hinge = swingCentre([a, b, c]);
    if (!hinge || radius(a, hinge) < 380 || radius(a, hinge) > 1700 || wallDistance(hinge) > 190) continue;
    const endpoints = [a, c].map(point => ({ point, wall: wallDistance(point) })).sort((a, b) => a.wall - b.wall);
    if (endpoints[0].wall <= 180) {
      const jamb = endpoints[0].point;
      seal(hinge, jamb, Math.min(200, 1.65 * step + endpoints[0].wall));
      const axis = Math.abs(jamb[0]-hinge[0]) >= Math.abs(jamb[1]-hinge[1]) ? "x" : "y";
      openings.push({ pathId: path.id, axis, span:radius(hinge,jamb),
        center: [(hinge[0] + jamb[0]) / 2, (hinge[1] + jamb[1]) / 2] });
    }
  }
  const regions = [];
  const queue = new Int32Array(cells.length);
  for (let start = 0; start < cells.length; start++) {
    if (cells[start]) continue;
    const id = regions.length + 1;
    let count = 1;
    let outside = false;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, sumX = 0, sumY = 0;
    queue[0] = start;
    cells[start] = id;
    function visit(item) {
      if (!cells[item]) {
        cells[item] = id;
        queue[count++] = item;
      }
    }
    for (let cursor = 0; cursor < count; cursor++) {
      const current = queue[cursor];
      const x = current % width;
      const y = Math.floor(current / width);
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) outside = true;
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      sumX += x; sumY += y;
      if (x > 0) visit(current - 1);
      if (x < width - 1) visit(current + 1);
      if (y > 0) visit(current - width);
      if (y < height - 1) visit(current + width);
    }
    const [left, bottom] = pointAt(bounds, minX * step, minY * step);
    const [right, top] = pointAt(bounds, (maxX + 1) * step, (maxY + 1) * step);
    const centre = pointAt(bounds, (sumX / count + .5) * step, (sumY / count + .5) * step);
    const representative = queue.subarray(0, count).reduce((best, candidate) => {
      const point = item => pointAt(bounds, (item % width + .5) * step, (Math.floor(item / width) + .5) * step);
      return radius(point(candidate), centre) < radius(point(best), centre) ? candidate : best;
    }, start);
    const anchor = pointAt(bounds, (representative % width + .5) * step, (Math.floor(representative / width) + .5) * step);
    const region = { id, anchor, count, outside, bounds: { minX: left, minY: bottom, maxX: right, maxY: top },
      contains: point => value(...at(point)) === id };
    regions.push(region);
  }
  const nearest = point => {
    const [x, y] = at(point);
    let best;
    let bestDistance = Infinity;
    const limit = Math.ceil(350 / step);
    for (let dy = -limit; dy <= limit; dy++) for (let dx = -limit; dx <= limit; dx++) {
      const room = regions[value(x + dx, y + dy) - 1];
      const offset = Math.hypot(dx, dy);
      if (room && !room.outside && room.count * step * step >= .6e6 && offset < bestDistance) {
        best = room; bestDistance = offset;
      }
    }
    return best;
  };
  const localSpan = (point, region) => {
    const [x, y] = at(point);
    let left = x, right = x, bottom = y, top = y;
    while (value(left - 1, y) === region.id) left--;
    while (value(right + 1, y) === region.id) right++;
    while (value(x, bottom - 1) === region.id) bottom--;
    while (value(x, top + 1) === region.id) top++;
    return { minX: bounds.minX + left * step, maxX: bounds.minX + (right + 1) * step,
      minY: bounds.minY + bottom * step, maxY: bounds.minY + (top + 1) * step };
  };
  return { regions, nearest, openings, step, localSpan };
}

function typeFromFixtures(items) {
  const kinds = new Set(items.map(item => item.kind));
  if (kinds.has("toilet") || kinds.has("washbasin") || kinds.has("bathtub")) return ["bathroom", "Bathroom"];
  if (kinds.has("range") || kinds.has("refrigerator") || kinds.has("kitchen sink")) return ["kitchen", "Kitchen"];
  if (kinds.has("bed")) return ["bedroom", "Bedroom"];
  if (kinds.has("sofa")) return ["living", "Living room"];
  if (kinds.has("dining table")) return ["dining", "Dining"];
  if (kinds.has("stairs")) return ["stairs", "Staircase"];
  return ["unknown", "Unlabelled space"];
}

function localBounds(room, box) {
  const [x, y] = room.point;
  if (!room.dimensions) {
    if (room.reportedArea>0 && extentX(box)>0 && extentY(box)>0) {
      const factor=Math.min(1,Math.sqrt(room.reportedArea/(extentX(box)*extentY(box))));
      const w=extentX(box)*factor,d=extentY(box)*factor;
      const minX=Math.min(box.maxX-w,Math.max(box.minX,x-w/2));
      const minY=Math.min(box.maxY-d,Math.max(box.minY,y-d/2));
      return {minX,maxX:minX+w,minY,maxY:minY+d};
    }
    const inset = room.clearWidth ? Math.max(room.clearWidth * .7, 650) : 1250;
    return { minX: Math.max(box.minX, x - inset), maxX: Math.min(box.maxX, x + inset),
      minY: Math.max(box.minY, y - inset), maxY: Math.min(box.maxY, y + inset) };
  }
  const { width: measuredWidth, depth: measuredDepth } = room.dimensions;
  const dimensionError = (w, h) => Math.abs(extentX(box) - w) + Math.abs(extentY(box) - h);
  const [w, h] = dimensionError(measuredWidth, measuredDepth) <= dimensionError(measuredDepth, measuredWidth)
    ? [measuredWidth, measuredDepth] : [measuredDepth, measuredWidth];
  const width = Math.min(w, extentX(box)), depth = Math.min(h, extentY(box));
  const minX = Math.min(box.maxX - width, Math.max(box.minX, x - width / 2));
  const minY = Math.min(box.maxY - depth, Math.max(box.minY, y - depth / 2));
  return { minX, maxX: minX + width, minY, maxY: minY + depth };
}

export function matchFloorRegions(drawing, labelled) {
  const bounds = drawing.bounds ?? drawing.viewBounds;
  const grid = floorGrid(drawing);
  if (!grid) return labelled;
  const anchors = labelled.map(room => ({ room, match: grid.nearest(room.point) }));
  const labelledIds = new Set(anchors.flatMap(({ match }) => match ? [match.id] : []));
  const rooms = anchors.map(({ room, match }) => {
    const shared = match && anchors.some(other => other.room.id !== room.id && other.match?.id === match.id);
    const usable = Boolean(match);
    const anchor = match?.contains(room.point) ? room.point : match?.anchor ?? room.point;
    const excess = match && room.dimensions &&
      extentX(match.bounds) * extentY(match.bounds) > room.dimensions.width * room.dimensions.depth * 1.7;
    const limited = shared || excess;
    const local = match ? grid.localSpan(anchor,match) : bounds;
    if (shared && room.reportedArea) for (const neighbour of anchors) {
      if (neighbour.room.id===room.id || neighbour.match?.id!==match.id) continue;
      const [dx,dy]=neighbour.room.point.map((value,i)=>value-anchor[i]);
      if (Math.max(Math.abs(dx),Math.abs(dy))<900) continue;
      const along=Math.abs(dx)>Math.abs(dy) ? 0 : 1;
      const delta=along===0?dx:dy;
      const key=along===0 ? delta>0?"maxX":"minX" : delta>0?"maxY":"minY";
      const edge=anchor[along]+delta/2;
      local[key]=delta>0?Math.min(local[key],edge):Math.max(local[key],edge);
    }
    const regionBounds = match && !limited ? match.bounds : localBounds({ ...room, point: anchor },local);
    const contains = point => containsPoint(regionBounds, point) && Boolean(match?.contains(point));
    return { ...room, bounds: regionBounds, anchor, contains, usable, shared, openings: grid.openings.filter(o => containsPoint(regionBounds, o.center, 180)),
      evidence: match ? (limited ? "Approximate boundary near room label" : "Label and CAD boundary") : "Label only · boundary needs review" };
  });
  let unnamed = 0;
  for (const region of grid.regions) {
    const area = region.count * grid.step ** 2;
    if (region.outside || labelledIds.has(region.id) || area < 1.5e6 || extentX(region.bounds) < 720 || extentY(region.bounds) < 720 ||
        area / (extentX(region.bounds) * extentY(region.bounds)) < .35) continue;
    const fixtures = drawing.items.filter(item => region.contains(centerOf(item.bounds)));
    const [kind, label] = typeFromFixtures(fixtures);
    unnamed++;
    const id = `space:${Math.round((region.anchor[0] - bounds.minX) / 50)}:${Math.round((region.anchor[1] - bounds.minY) / 50)}`;
    rooms.push({ id, label: kind === "unknown" ? `${label} ${unnamed}` : `${label} · suggested`, kind, point: region.anchor,
      anchor: region.anchor, bounds: region.bounds, contains: region.contains, inferred: true, usable: true,
      openings: grid.openings.filter(o => containsPoint(region.bounds, o.center, 180)),
      evidence: fixtures.length && kind !== "unknown" ? "CAD boundary and fixture evidence" : "Closed CAD boundary · use needs review" });
  }
  for (const item of drawing.items.filter(item => item.kind === "stairs")) {
    const expanded = { minX: item.bounds.minX - 420, maxX: item.bounds.maxX + 420, minY: item.bounds.minY - 420, maxY: item.bounds.maxY + 420 };
    if (rooms.some(room => room.kind === "stairs" && (containsPoint(expanded, room.point) || room.bounds && overlap(item.bounds, room.bounds)))) continue;
    const point = item.entryPoint ?? centerOf(item.bounds);
    rooms.push({ id: `room:${item.id}`, label: "Staircase", kind: "stairs", point, anchor: point, bounds: item.bounds,
      evidence: item.classification ?? "Stair treads in the plan", usable: false, inferred: true });
  }
  return rooms;
}

export function balconyRails(paths) {
  const segments = paths.filter(isBalconyEdge).flatMap(path => path.points.slice(1).map((point, index) =>
    ({ a: path.points[index], b: point, id: path.id }))).filter(({ a, b }) => radius(a, b) > 180);
  const result = [];
  for (const line of segments) {
    if (result.some(({ a, b }) => Math.min(Math.max(radius(a, line.a), radius(b, line.b)),
      Math.max(radius(a, line.b), radius(b, line.a))) < 190)) continue;
    result.push(line);
  }
  return result;
}
