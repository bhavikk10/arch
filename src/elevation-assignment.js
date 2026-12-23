import { containsPoint, pathBounds, scopePlan } from "./drawing-figures.js";
import { kitchenEnvelope, sinkBlockPattern } from "./kitchen-design.js";

const wallLabels = { top: "Plan top wall", right: "Plan right wall", bottom: "Plan bottom wall", left: "Plan left wall" };
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const fixturePatterns = { sink: /\bsink\b/i, hob: /\bhob\b|\bcooktop\b/i, window: /\bwindow\b/i,
  refrigerator: /\bfridge\b|\brefrigerator\b/i, pantry: /\bpantry\b/i, crockery: /\bcrockery\b/i };

export function interiorWallFaces(drawing) {
  const box = kitchenEnvelope(drawing);
  if (!box) return [];
  const { minX, maxX, minY, maxY } = box;
  const corners = [[minX, maxY], [maxX, maxY], [maxX, minY], [minX, minY]];
  return Object.entries(wallLabels).map(([side, label], i) => {
    const start = corners[i];
    const end = corners[(i + 1) % corners.length];
    const axis = start[0] === end[0] ? 1 : 0;
    const min = Math.min(start[axis], end[axis]);
    const direction = Math.sign(end[axis] - start[axis]);
    const width = distance(start, end);
    const ranges = box.faces[side].spans.map(([a, b]) => {
      const from = Math.max(0, a - min);
      const to = Math.min(width, b - min);
      return direction > 0 ? [from, to] : [width - to, width - from];
    }).filter(([a, b]) => b > a).sort(([a], [b]) => a - b);
    return { id: `wall:${side}:${start.concat(end).map(value => Math.round(value * 10)).join(":")}`,
      side, label, start, end, width, ranges };
  });
}

export function pointOnWall(face, along) {
  const t = along / face.width;
  return face.start.map((value, i) => value + t * (face.end[i] - value));
}

function markerDirection(plan, code) {
  const point = (plan.notes ?? []).find(note => note.text.trim().toUpperCase() === code)?.point;
  if (!point) return null;
  for (const path of plan.paths) {
    if (!path.closed || path.points.length !== 3) continue;
    const bounds = pathBounds(path);
    if (Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) > 900 || !containsPoint(bounds, point, 20)) continue;
    for (const [tip, a, b] of [path.points, [path.points[1], path.points[2], path.points[0]], [path.points[2], path.points[0], path.points[1]]]) {
      if (Math.abs(a[0] - b[0]) < 3 && Math.abs(tip[0] - a[0]) > 20) return tip[0] > a[0] ? "right" : "left";
      if (Math.abs(a[1] - b[1]) < 3 && Math.abs(tip[1] - a[1]) > 20) return tip[1] > a[1] ? "top" : "bottom";
    }
  }
  return null;
}

export function elevationProfile(drawing, figure) {
  const { minX, maxX, minY, maxY } = figure.bounds;
  const width = maxX - minX;
  const height = maxY - minY;
  const scoped = scopePlan(drawing, figure);
  const rail = scoped.paths.filter(path => path.role === "wall" && path.points.length === 2)
    .map(({ points: [[x1, y1], [x2, y2]] }) => ({ min: Math.min(x1, x2), max: Math.max(x1, x2), y: y1, rise: Math.abs(y2 - y1) }))
    .filter(line => line.rise < 2 && line.y > minY + height * .6 && line.y < maxY - 5 && line.max - line.min > width * .45)
    .sort((a, b) => b.y - a.y)[0];
  const x = rail?.min ?? minX;
  const local = ([px, py]) => [px - x, py - minY];
  const sourcePaths = scoped.paths.concat(scoped.items.flatMap(item => item.paths)).map(({ points, closed, layer }) => ({
    layer, points: (closed ? points.concat([points[0]]) : points).map(local)
  }));
  const paths = sourcePaths.filter(path => !/^dim/i.test(path.layer ?? "")).map(path => path.points);
  const fixtures = Object.entries(fixturePatterns).filter(([, pattern]) => scoped.notes.some(note => pattern.test(note.text)))
    .map(([name]) => name);
  return { width: (rail?.max ?? maxX) - x, height, ceiling: (rail?.y ?? maxY) - minY, paths, fixtures, sourcePaths,
    notes: scoped.notes.map(note => ({ ...note, point: local(note.point) })) };
}

export function rankElevations(drawing, plan, figures, wall, linkedIds = [], openings = []) {
  const walls = interiorWallFaces(plan);
  const nearestWall = point => walls.map(face => {
    const axis = face.start[0] === face.end[0] ? 0 : 1;
    return [face.id, Math.abs(point[axis] - face.start[axis])];
  }).sort((a, b) => a[1] - b[1])[0]?.[0];
  const center = ({ minX, maxX, minY, maxY }) => [(minX + maxX) / 2, (minY + maxY) / 2];
  const notes = (plan.notes ?? []).filter(note => nearestWall(note.point) === wall.id);
  const sources = crossings => crossings.map(({ bounds }) => nearestWall(center(bounds)));
  const located = { sink: sources(plan.items.filter(item => sinkBlockPattern.test(item.name))),
    window: sources(openings.filter(opening => opening.kind === "window")) };
  return figures.filter(figure => figure.role === "elevation").map(figure => {
    const code = figure.label.match(/\belevation\s+([A-Z\d][A-Z\d.-]{0,11})$/i)?.[1]?.toUpperCase();
    const marker = code && markerDirection(plan, code);
    const profile = elevationProfile(drawing, figure);
    const delta = Math.abs(profile.width - wall.width);
    const compatible = delta <= Math.max(160, wall.width * .07);
    const fixtures = profile.fixtures.filter(name => located[name]?.length ? located[name].includes(wall.id)
      : notes.some(note => fixturePatterns[name].test(note.text)));
    const directionConflict = Boolean(marker && marker !== wall.side);
    const score = (marker ? marker === wall.side ? 90 : -45 : 0)
      + (linkedIds.includes(figure.id) ? 8 : 0) + fixtures.length * 11 + Math.max(-16, 18 - 75 * delta / wall.width);
    const evidence = [marker === wall.side && `${code} plan marker points to this wall`,
      marker && marker !== wall.side && `${code} plan marker points elsewhere`,
      compatible && "Wall span is close", fixtures.length > 0 && `Shared features include ${fixtures.join(", ")}`].filter(Boolean);
    return { figure, profile, score, evidence, suggested: !directionConflict && (Boolean(marker) || compatible || fixtures.length > 0) };
  }).sort((a, b) => b.score - a.score || a.figure.label.localeCompare(b.figure.label));
}

export function elevationPreview(profile, wall, flipped, wallHeight, offset = (wall.width - profile.width) / 2) {
  return { width: wall.width, height: wallHeight, paths: profile.paths.map(path => path.map(([x, y]) =>
    [flipped ? wall.width - x - offset : x + offset, y])) };
}

export function clipElevationSegment(a, b, width, height) {
  let start = 0;
  let end = 1;
  const delta = b.map((value, i) => value - a[i]);
  for (const [axis, limit] of [width, height].entries()) {
    if (delta[axis] === 0) {
      if (a[axis] < 0 || a[axis] > limit) return null;
      continue;
    }
    const lo = -a[axis] / delta[axis];
    const hi = (limit - a[axis]) / delta[axis];
    start = Math.max(start, Math.min(lo, hi));
    end = Math.min(end, Math.max(lo, hi));
    if (start > end) return null;
  }
  return [start, end].map(t => a.map((value, i) => value + t * delta[i]));
}
