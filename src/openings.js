const tolerance = 1;
const near = (a, b) => Math.abs(a - b) <= tolerance;

export const finishes = {
  wall: { sage: ["Soft sage", 0xafbfb1], linen: ["Warm white", 0xe3ded3], sandstone: ["Sandstone", 0xc4a287] },
  floor: { pale: ["Pale neutral", 0xcfd6c9], oak: ["Honey oak", 0xb68f62], slate: ["Slate", 0x75807a] }
};

function boundsFor(points) {
  const [x, y] = points[0];
  const bounds = { minX: x, minY: y, maxX: x, maxY: y };
  for (const [px, py] of points) {
    bounds.minX = Math.min(bounds.minX, px);
    bounds.minY = Math.min(bounds.minY, py);
    bounds.maxX = Math.max(bounds.maxX, px);
    bounds.maxY = Math.max(bounds.maxY, py);
  }
  return bounds;
}

function wallRectangle(path) {
  if (path.role !== "wall" || !path.closed) return null;
  const corners = new Set(path.points.map(point => point.join(",")));
  if (corners.size !== 4) return null;
  const bounds = boundsFor(path.points);
  const { minX, minY, maxX, maxY } = bounds;
  if (minX === maxX || minY === maxY) return null;
  if (![[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]].every(point => corners.has(point.join(",")))) return null;
  // A path can have all four corners and still be a self-crossing diagonal.
  if (path.points.some(([x, y], index) => {
    const [nextX, nextY] = path.points[(index + 1) % path.points.length];
    return x !== nextX && y !== nextY;
  })) return null;
  return bounds;
}

function ranges(bounds, axis) {
  return axis === "x" ? [bounds.minX, bounds.maxX, bounds.minY, bounds.maxY]
    : [bounds.minY, bounds.maxY, bounds.minX, bounds.maxX];
}

function fromRanges(axis, start, end, far, nearFace) {
  return axis === "x" ? { minX: start, maxX: end, minY: far, maxY: nearFace }
    : { minY: start, maxY: end, minX: far, maxX: nearFace };
}

function corroborate(bounds, axis, symbols) {
  const [start, end, faceA, faceB] = ranges(bounds, axis);
  const matches = { door: [], window: [] };
  for (const { path, kind, bounds: source } of symbols) {
    const [left, right, low, high] = ranges(source, axis);
    if (!near(left, start) || !near(right, end)) continue;
    if (kind === "window") {
      if (low >= faceA - tolerance && high <= faceB + tolerance) matches.window.push(path.id);
      continue;
    }
    // A door swing must intersect a measured jamb; an unrelated layer label is insufficient.
    if (path.points.some(point => {
      const [along, cross] = axis === "x" ? point : [point[1], point[0]];
      return (near(along, start) || near(along, end))
        && cross >= faceA - tolerance && cross <= faceB + tolerance;
    })) matches.door.push(path.id);
  }
  if (Boolean(matches.door.length) === Boolean(matches.window.length)) return null;
  return matches.door.length ? { kind: "door", sourceIds: matches.door } : { kind: "window", sourceIds: matches.window };
}

function pairedSills(drawing, existing) {
  const sills = drawing.paths.filter(path => /^win[-_ ]?cill$|^window[-_ ]?sill$/i.test(path.layer) && path.points.length === 2);
  if (sills.length < 2 || sills.length > 500) return [];
  const segments = drawing.paths.filter(path => path.role === "wall").flatMap(path => {
    const source = [];
    for (let index = 0; index < path.points.length - (path.closed ? 0 : 1); index++) {
      source.push({ id: path.id, bounds: boundsFor([path.points[index], path.points[(index + 1) % path.points.length]]) });
    }
    return source;
  });
  const found = [];
  for (const [index, sill] of sills.entries()) {
    const box = boundsFor(sill.points);
    const axis = near(box.minY, box.maxY) ? "x" : near(box.minX, box.maxX) ? "y" : null;
    if (!axis) continue;
    const [start, end, face] = ranges(box, axis);
    if (end - start < 150 || end - start > 4000) continue;
    for (const other of sills.slice(index + 1)) {
      const [left, right, low, high] = ranges(boundsFor(other.points), axis);
      const thickness = Math.abs(low - face);
      if (!near(left, start) || !near(right, end) || !near(low, high) || thickness < 55 || thickness > 500) continue;
      const [from, to] = [face, low].sort((a, b) => a - b);
      const jamb = x => segments.find(({ bounds }) => {
        const [a, b, c, d] = ranges(bounds, axis);
        return near(a, x) && near(b, x) && near(c, from) && near(d, to);
      });
      const first = jamb(start);
      const second = jamb(end);
      if (!first || !second) continue;
      const bounds = fromRanges(axis, start, end, from, to);
      if ([...existing, ...found].some(other => other.axis === axis &&
        ranges(other.bounds, axis).every((value, i) => near(value, [start, end, from, to][i])))) continue;
      if (segments.some(({ bounds: segment }) => {
        const [a, b, c, d] = ranges(segment, axis);
        return a < end - tolerance && b > start + tolerance && c < to - tolerance && d > from + tolerance;
      })) continue;
      found.push({ id: `sill:${axis}:${sill.id}:${other.id}`, kind: "window", axis, bounds,
        span: end - start, sourceIds: [sill.id, other.id], wallIds: [first.id, second.id] });
      break;
    }
  }
  return found;
}

export function detectOpenings(drawing) {
  if (!drawing?.viewBounds) return [];
  const walls = [];
  const obstructions = [];
  const symbols = [];
  for (const path of drawing.paths) {
    const wall = wallRectangle(path);
    if (wall) walls.push({ id: path.id, bounds: wall });
    if (path.role === "wall") {
      obstructions.push(wall ?? boundsFor(path.points));
      continue;
    }
    const kind = /(?:door|swing)/i.test(path.layer) ? "door"
      : /(?:glaz|window)/i.test(path.layer) ? "window" : null;
    if (kind) symbols.push({ path, kind, bounds: boundsFor(path.points) });
  }
  const openings = [];
  for (const axis of ["x", "y"]) {
    const bands = new Map();
    for (const wall of walls) {
      const [start, end, faceA, faceB] = ranges(wall.bounds, axis);
      const key = JSON.stringify([faceA, faceB]);
      if (!bands.has(key)) bands.set(key, []);
      bands.get(key).push({ start, end, faceA, faceB, id: wall.id });
    }
    for (const band of bands.values()) {
      band.sort((a, b) => a.start - b.start || a.end - b.end);
      let left = band[0];
      for (const right of band.slice(1)) {
        if (right.start > left.end + tolerance) {
          const bounds = fromRanges(axis, left.end, right.start, left.faceA, left.faceB);
          const blocked = obstructions.some(wall =>
            wall.maxX > bounds.minX + tolerance && wall.minX < bounds.maxX - tolerance
            && wall.maxY > bounds.minY + tolerance && wall.minY < bounds.maxY - tolerance);
          const evidence = blocked ? null : corroborate(bounds, axis, symbols);
          if (evidence) {
            openings.push({ ...evidence, id: `opening:${axis}:${left.id}:${right.id}`, axis, bounds,
              span: right.start - left.end, wallIds: [left.id, right.id] });
          }
        }
        if (right.end > left.end) left = right;
      }
    }
  }
  return openings.concat(pairedSills(drawing, openings));
}

export function openingDefaults(kind) {
  return kind === "door" ? { sill: 0, height: 2100, confirmed: false }
    : { sill: 900, height: 1200, confirmed: false };
}

export function openingHeightIssue(opening, review, wallHeight) {
  const sill = opening.kind === "window" ? review.sill : 0;
  if (!Number.isFinite(sill) || sill < 0 || !Number.isFinite(review.height) || review.height <= 0) {
    return "Enter a positive opening height and a non-negative sill.";
  }
  if (sill + review.height > wallHeight) return "The top of the opening exceeds the wall height.";
  return "";
}

export function openingParts(opening, review, wallHeight) {
  if (!review?.confirmed || openingHeightIssue(opening, review, wallHeight)) return [];
  const sill = opening.kind === "window" ? review.sill : 0;
  const head = sill + review.height;
  const [start, end, faceA, faceB] = ranges(opening.bounds, opening.axis);
  const parts = [];
  const add = (bounds, bottom, top, style) => {
    if (top > bottom) parts.push({ bounds, bottom, top, style });
  };
  add(opening.bounds, 0, sill, "wall");
  add(opening.bounds, head, wallHeight, "wall");

  const mid = (faceA + faceB) / 2;
  const depth = Math.min(28, (faceB - faceA) / 2);
  const trim = Math.min(34, opening.span / 6, review.height / 5);
  const frame = (a, b) => fromRanges(opening.axis, a, b, mid - depth, mid + depth);
  add(frame(start, start + trim), sill, head, "frame");
  add(frame(end - trim, end), sill, head, "frame");
  add(frame(start + trim, end - trim), head - trim, head, "frame");
  if (opening.kind === "window") {
    add(frame(start + trim, end - trim), sill, sill + trim, "frame");
    const glaze = fromRanges(opening.axis, start + trim, end - trim, mid - 3, mid + 3);
    add(glaze, sill + trim, head - trim, "glass");
  }
  return parts;
}
