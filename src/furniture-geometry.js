const snap = 2;
const degree = Math.PI / 180;
const near = (a, b, tolerance = snap) => Math.abs(a - b) <= tolerance;
export const centre = box => [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2];
export const distance = ([ax, ay], [bx, by]) => Math.hypot(ax - bx, ay - by);
const vector = ([ax, ay], [bx, by]) => [bx - ax, by - ay];
const width = box => box.maxX - box.minX;
const depth = box => box.maxY - box.minY;
const angleOf = ([x, y]) => Math.atan2(y, x) / degree;
const backAngle = ([x, y]) => Math.atan2(x, -y) / degree;
const corners = b => [[b.minX, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [b.minX, b.maxY]];

export function boundsOf(paths) {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const { points } of paths) for (const [x, y] of points) {
    box.minX = Math.min(box.minX, x);
    box.minY = Math.min(box.minY, y);
    box.maxX = Math.max(box.maxX, x);
    box.maxY = Math.max(box.maxY, y);
  }
  return box;
}

function frame(angle, origin) {
  const c = Math.cos(angle * degree);
  const s = Math.sin(angle * degree);
  const [ox, oy] = origin;
  const local = ([x, y]) => [(x - ox) * c + (y - oy) * s, (y - oy) * c - (x - ox) * s];
  const world = ([x, y]) => [ox + x * c - y * s, oy + x * s + y * c];
  return { angle, local, world, paths: paths => paths.map(path => ({ ...path, points: path.points.map(local) })) };
}

function geometry(space, box) {
  return {
    angle: space.angle,
    size: { width: width(box), depth: depth(box) },
    modelCenter: space.world(centre(box)),
    bounds: boundsOf([{ points: corners(box).map(space.world) }])
  };
}

function part(parent, paths, kind, index, space, box = boundsOf(space.paths(paths)), fields = {}) {
  const placement = geometry(space, box);
  return {
    id: `${parent.id}:${kind.replaceAll(" ", "-")}:${index + 1}`, kind, name: kind,
    classification: "Geometry within CAD block", layer: parent.layer, paths,
    origin: placement.modelCenter, ...placement, ...fields
  };
}

function inside(inner, outer, tolerance = snap) {
  return inner.minX >= outer.minX - tolerance && inner.maxX <= outer.maxX + tolerance &&
    inner.minY >= outer.minY - tolerance && inner.maxY <= outer.maxY + tolerance;
}

function straightEdges(paths) {
  return paths.flatMap(({ points, closed }) => {
    // Long tessellated paths are curves. Short paths may be corner polylines.
    if (points.length > 5) return [];
    return points.slice(0, closed ? points.length : -1).map((p, i) => [p, points[(i + 1) % points.length]]);
  });
}

function axisEdges(paths, axis) {
  const across = 1 - axis;
  return straightEdges(paths).filter(([a, b]) => near(a[across], b[across])).map(([a, b]) => {
    const lo = Math.min(a[axis], b[axis]);
    const hi = Math.max(a[axis], b[axis]);
    return { lo, hi, length: hi - lo, at: (a[across] + b[across]) / 2 };
  });
}

// Find opposing edges first, then require the other two sides to bound the same rectangle.
function rectangles(paths, accepts, tolerance = snap) {
  const rows = axisEdges(paths, 0).filter(edge => edge.length >= 260);
  const sides = axisEdges(paths, 1).filter(edge => edge.length >= 225);
  const boxes = [];
  for (let i = 0; i < rows.length; i++) {
    const a = rows[i];
    for (const b of rows.slice(i + 1)) {
      if (!near(a.lo, b.lo, tolerance) || !near(a.hi, b.hi, tolerance)) continue;
      const minY = Math.min(a.at, b.at);
      const maxY = Math.max(a.at, b.at);
      const closes = x => sides.find(edge => near(edge.at, x, tolerance) &&
        near(edge.lo, minY, tolerance) && near(edge.hi, maxY, tolerance));
      const left = closes(Math.max(a.lo, b.lo));
      const right = closes(Math.min(a.hi, b.hi));
      if (!left || !right) continue;
      const box = { minX: left.at, maxX: right.at, minY, maxY };
      if (accepts(box)) boxes.push(box);
    }
  }
  return boxes.sort((a, b) => width(b) * depth(b) - width(a) * depth(a));
}

function curvedBack(paths) {
  const curves = paths.filter(path => !path.closed && path.points.length >= 15);
  if (curves.length !== 2) return null;
  const [outer, inner] = curves.map(path => {
    const ends = [path.points[0], path.points.at(-1)];
    return { ends, span: distance(...ends), bent: path.points[Math.floor(path.points.length / 2)] };
  }).sort((a, b) => b.span - a.span);
  if (outer.span < 300 || outer.span > 850 || inner.span < outer.span * .65 || inner.span > outer.span * .95) return null;
  const axis = vector(...outer.ends);
  const origin = outer.ends[0];
  const space = frame(angleOf(axis), origin);
  const [, outerBulge] = space.local(outer.bent);
  const [, innerBulge] = space.local(inner.bent);
  if (Math.sign(outerBulge) !== Math.sign(innerBulge) || Math.abs(outerBulge) < outer.span * .35) return null;
  const sign = Math.sign(outerBulge);
  const front = axisEdges(space.paths(paths), 0).find(edge => edge.length >= outer.span * .85 &&
    edge.at * sign < -outer.span * .2 && edge.at * sign > -outer.span);
  return front ? [-axis[1] * sign, axis[0] * sign] : null;
}

export function seatGeometry(item) {
  const curved = item.kind === "chair" && curvedBack(item.paths);
  if (curved) {
    const space = frame(backAngle(curved), item.paths[0].points[0]);
    const box = boundsOf(space.paths(item.paths));
    // Keep round corners in the reported plan extents.
    return { ...geometry(space, box), bounds: item.bounds, seatStyle: "curved" };
  }
  const edges = straightEdges(item.paths).filter(edge => distance(...edge) >= 420);
  for (const [a, b] of edges) {
    const probe = frame(angleOf(vector(a, b)), a);
    const paths = probe.paths(item.paths);
    const box = boundsOf(paths);
    if (depth(box) < 520 || depth(box) > 1150 || width(box) < depth(box) * (item.kind === "sofa" ? 1.25 : .85)
        || (item.kind === "chair" && width(box) > 1200)) continue;
    const strips = axisEdges(paths, 0).filter(edge => edge.length >= width(box) * .66);
    for (const seam of strips) {
      const twin = strips.find(edge => near(edge.lo, seam.lo, 18) && near(edge.hi, seam.hi, 18) &&
        Math.abs(edge.at - seam.at) >= 12 && Math.abs(edge.at - seam.at) <= 53);
      if (!twin) continue;
      const mid = (seam.at + twin.at) / 2;
      const top = box.maxY - mid;
      const bottom = mid - box.minY;
      const ratio = Math.min(top, bottom) / depth(box);
      if (ratio < .12 || ratio > .36) continue;
      const space = frame(probe.angle + (top < bottom ? 180 : 0), a);
      const localPaths = space.paths(item.paths);
      const seatBox = boundsOf(localPaths);
      const across = axisEdges(localPaths, 1).filter(edge => edge.length >= depth(seatBox) * .50 &&
        edge.at > seatBox.minX + 150 && edge.at < seatBox.maxX - 150 &&
        edge.lo > seatBox.minY + depth(seatBox) * .12 && edge.hi > seatBox.maxY - depth(seatBox) * .22);
      return { ...geometry(space, seatBox), angle: ((space.angle + 180) % 360 + 360) % 360 - 180,
        bounds: item.bounds, seatStyle: "armchair", seatCount: 1 + across.length };
    }
  }
  return null;
}

export function splitBed(item) {
  const probe = frame(item.angle, item.paths[0].points[0]);
  const local = probe.paths(item.paths);
  const rings = local.filter(path => path.closed && path.points.length >= 24).map(path => boundsOf([path]))
    .filter(box => width(box) >= 235 && width(box) <= 590 && near(width(box), depth(box), 24))
    .sort((a, b) => width(b) - width(a));
  const tables = rectangles(local, b => width(b) >= 350 && width(b) <= 750 && depth(b) >= 350 && depth(b) <= 750);
  const paired = [];
  for (const ring of rings) {
    const position = centre(ring);
    if (paired.some(other => distance(other.position, position) < 35)) continue;
    const surround = tables.find(box => inside(ring, box) && distance(position, centre(box)) < 60);
    if (surround && rings.some(other => width(ring) - width(other) > 45 &&
        distance(position, centre(other)) < 20)) paired.push({ position, surround });
  }
  if (paired.length !== 2) return item;
  const [a, b] = paired.map(p => probe.world(p.position));
  const separation = distance(a, b);
  if (separation < 1300 || separation > 2750) return item;
  const [dx, dy] = vector(a, b);
  const normal = [-dy, dx];
  const [vx, vy] = vector([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], centre(item.bounds));
  const direction = vx * normal[0] + vy * normal[1] < 0 ? 1 : -1;
  const space = frame(backAngle(normal.map(value => value * direction)), a);
  const tabletopPaths = paired.map(({ surround }) =>
    item.paths.filter((_, i) => inside(boundsOf([local[i]]), surround)));
  const bedPaths = item.paths.filter(path => !tabletopPaths.some(paths => paths.includes(path)));
  const mattress = rectangles(space.paths(bedPaths), box => width(box) >= 1000 && width(box) <= 2250 &&
    depth(box) >= 1450 && depth(box) <= 2450, 45)[0];
  if (!mattress || tabletopPaths.some(paths => paths.length < 4)) return item;
  const bed = { ...mattress, minY: boundsOf(space.paths(bedPaths)).minY };
  const parts = tabletopPaths.map((paths, i) => part(item, paths, "side table", i, space));
  return { ...item, ...geometry(space, bed), paths: bedPaths, parts };
}

function clusters(entries, axis) {
  const [lo, hi] = axis === 0 ? ["minX", "maxX"] : ["minY", "maxY"];
  const groups = [];
  let end = -Infinity;
  for (const entry of entries.sort((a, b) => a.box[lo] - b.box[lo])) {
    if (entry.box[lo] > end + 12) {
      groups.push([]);
      end = -Infinity;
    }
    groups.at(-1).push(entry.path);
    end = Math.max(end, entry.box[hi]);
  }
  return groups;
}

export function splitDiningGroup(item) {
  if (item.paths.length < 19) return item;
  const space = frame(item.angle, item.paths[0].points[0]);
  const local = space.paths(item.paths);
  const all = boundsOf(local);
  const top = rectangles(local, box => width(box) >= 1100 && depth(box) >= 650 &&
    Math.max(width(all) - width(box), depth(all) - depth(box)) >= 250)[0];
  if (!top) return item;
  const bands = [[], [], [], []];
  for (const [i, path] of item.paths.entries()) {
    const box = boundsOf([local[i]]);
    if (inside(box, top)) continue;
    if (box.maxX <= top.minX + snap) bands[0].push({ path, box });
    else if (box.minX >= top.maxX - snap) bands[1].push({ path, box });
    else if (box.maxY <= top.minY + snap) bands[2].push({ path, box });
    else if (box.minY >= top.maxY - snap) bands[3].push({ path, box });
  }
  const parts = bands.flatMap((band, side) => {
    const angle = space.angle + [-90, 90, 0, 180][side];
    return clusters(band, side < 2 ? 1 : 0).flatMap((paths, i) => {
      const chairFrame = frame(angle, paths[0].points[0]);
      const box = boundsOf(chairFrame.paths(paths));
      if (paths.length < 4 || width(box) < 330 || width(box) > 650 || depth(box) < 250 || depth(box) > 650) return [];
      return [part(item, paths, "chair", side * 10 + i, chairFrame, box, { seatStyle: "dining" })];
    });
  });
  if (parts.length < 2) return item;
  const extracted = new Set(parts.flatMap(chair => chair.paths));
  return { ...item, ...geometry(space, top), paths: item.paths.filter(path => !extracted.has(path)), parts };
}
export function connectedByEndpoints(paths) {
  const nodes = new Map();
  const parents = paths.map((_, i) => i);
  const root = index => {
    while (parents[index] !== index) {
      parents[index] = parents[parents[index]];
      index = parents[index];
    }
    return index;
  };
  paths.forEach(({ points }, index) => {
    for (const [x, y] of [points[0], points.at(-1)]) {
      const key = `${Math.round(x / snap)}:${Math.round(y / snap)}`;
      if (nodes.has(key)) parents[root(index)] = root(nodes.get(key));
      else nodes.set(key, index);
    }
  });
  return [...Map.groupBy(paths, (_, i) => root(i)).values()];
}

export function capsuleGeometry(paths) {
  const edge = paths.find(path => path.points.length === 2);
  if (!edge) return {};
  const space = frame(angleOf(vector(...edge.points)), edge.points[0]);
  const shape = boundsOf(space.paths(paths));
  return { ...geometry(space, shape), tabletop: "capsule" };
}

export function studyDeskGeometry(path, chairs) {
  const [edge] = straightEdges([path]).sort((a, b) => distance(...b) - distance(...a));
  const space = frame(angleOf(vector(...edge)), edge[0]);
  const local = space.paths([path]);
  const box = rectangles(local, b => width(b) >= 800 && width(b) <= 1700 && depth(b) >= 450 && depth(b) <= 850)[0];
  if (!box) return null;
  for (const chair of chairs) {
    const chairCentre = chair.modelCenter ?? centre(chair.bounds);
    const [x, y] = space.local(chairCentre);
    const offset = y < box.minY ? box.minY - y : y - box.maxY;
    if (x < box.minX - 60 || x > box.maxX + 60 || offset < 50 || offset > 650) continue;
    const aim = vector(chairCentre, space.world(centre(box)));
    const heading = chair.angle * degree;
    if ((-Math.sin(heading) * aim[0] + Math.cos(heading) * aim[1]) / Math.hypot(...aim) < .65) continue;
    if (y >= box.maxY) return geometry(space, box);
    const reverse = frame(space.angle + 180, edge[0]);
    return geometry(reverse, boundsOf(reverse.paths([path])));
  }
  return null;
}

function cabinetRun(space, box, front, drawn, fixtures) {
  const frontBack = front.map(space.world);
  const n = vector(...frontBack);
  const run = frame(backAngle(n), frontBack[0]);
  const footprint = boundsOf([{ points: corners(box).map(p => run.local(space.world(p))) }]);
  const model = geometry(run, footprint);
  const cuts = [];
  for (const fixture of fixtures) {
    const cut = boundsOf(run.paths(fixture.paths));
    const intersection = { minX: Math.max(cut.minX, footprint.minX), maxX: Math.min(cut.maxX, footprint.maxX),
      minY: Math.max(cut.minY, footprint.minY), maxY: Math.min(cut.maxY, footprint.maxY) };
    if (width(intersection) < width(cut) * .65 || depth(intersection) < depth(cut) * .65) continue;
    const [x, y] = centre(footprint);
    cuts.push({ ...Object.fromEntries(Object.entries(intersection).map(([key, v]) =>
      [key, v - (key.endsWith("X") ? x : y)])), kind: fixture.kind });
  }
  const sourceIds = drawn.map(path => path.id).sort();
  return {
    ...model, id: `symbol:${drawn[0].id}`, name: "Kitchen base cabinets", kind: "cabinet",
    classification: "Kitchen base cabinet outlines · verify", origin: model.modelCenter,
    sourceIds, layer: drawn[0].layer, paths: drawn, casework: { cuts }
  };
}

// Three interior faces and two exposed returns give a U-shaped base run its footprint.
export function kitchenCasework(paths, items, notes) {
  const labels = notes.filter(note => /^kitchen\b/i.test(note.text));
  if (!labels.length) return [];
  const edges = paths.filter(path => !path.closed && path.points.length === 2 &&
    /\b(?:sanitary|plumb(?:ing)?|casework|kitchen|cabinet(?:s|ry)?)\b/i.test(path.layer.replace(/[^a-z0-9]+/ig, " ")) &&
    distance(...path.points) >= 430 && distance(...path.points) <= 4700);
  if (edges.length > 2500) return [];
  const appliances = items.filter(item => ["kitchen sink", "range", "cooktop"].includes(item.kind));
  return connectedByEndpoints(edges).flatMap(group => {
    if (group.length < 5 || group.length > 16) return [];
    for (const bridge of group) {
      const span = distance(...bridge.points);
      if (span < 750 || span > 3500) continue;
      const [start, stop] = bridge.points;
      const axis = vector(start, stop);
      const space = frame(angleOf(axis), start);
      const endpoint = (point, except, accepts) => group.find(path => {
        if (path === except) return false;
        const [a, b] = path.points.map(space.local);
        return (distance(a, point) < 5 && accepts(b)) || (distance(b, point) < 5 && accepts(a));
      });
      const takeOther = (path, point) => path.points.map(space.local).find(p => distance(p, point) >= 5);
      const arms = [0, span].map(x => endpoint([x, 0], bridge,
        p => near(p[0], x, 6) && Math.abs(p[1]) >= 1200));
      if (arms.some(path => !path)) continue;
      const tips = arms.map((path, i) => takeOther(path, [i * span, 0]));
      const sign = Math.sign(tips[0][1]);
      if (Math.sign(tips[1][1]) !== sign || !near(tips[0][1], tips[1][1], 650)) continue;
      const returns = tips.map((tip, i) => endpoint(tip, arms[i], p =>
        near(p[1], tip[1], 6) && (p[0] - tip[0]) * (i ? 1 : -1) >= 430 &&
        Math.abs(p[0] - tip[0]) <= 800));
      if (returns.some(path => !path)) continue;
      const [left, right] = returns.map((path, i) => takeOther(path, tips[i])[0]);
      if (!near(-left, right - span, 80)) continue;
      const end = Math.max(Math.abs(tips[0][1]), Math.abs(tips[1][1]));
      const inKitchen = labels.some(({ point }) => {
        const [x, y] = space.local(point);
        return x >= -100 && x <= span + 100 && y * sign >= -130 && y * sign <= end + 650;
      });
      if (!inKitchen) continue;
      const backY = -sign * (-left + right - span) / 2;
      const relevant = appliances.filter(item => {
        const [x, y] = space.local(centre(item.bounds));
        return x >= left - 80 && x <= right + 80 && y * sign >= backY * sign - 80 && y * sign <= end + 80;
      });
      if (!relevant.length) continue;
      const between = (x0, x1, y0, y1) => ({
        minX: x0, maxX: x1, minY: Math.min(y0, y1), maxY: Math.max(y0, y1)
      });
      return [
        cabinetRun(space, between(left, right, backY, 0), [[0, 0], [0, backY]], [bridge], relevant),
        cabinetRun(space, between(left, 0, 0, tips[0][1]), [[0, 0], [left, 0]], [arms[0], returns[0]], relevant),
        cabinetRun(space, between(span, right, 0, tips[1][1]), [[span, 0], [right, 0]], [arms[1], returns[1]], relevant)
      ];
    }
    return [];
  });
}
