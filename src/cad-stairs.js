const riser = 170;
const stairLayer = /(?:^|[^a-z])stair(?:s|case|way)?\d*(?:$|[^a-z])/i;
const supportLayer = /(?:wall|window|win-cill|column|^col$)/i;
const arrowLayer = /(?:text|anno|stair)/i;
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const delta = (a, b) => [b[0] - a[0], b[1] - a[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const mix = (a, b, t = .5) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function projected(point, a, b) {
  const edge = delta(a, b);
  return dot(delta(a, point), edge) / (dot(edge, edge) || 1);
}

function segmentDistance(point, a, b) {
  return distance(point, mix(a, b, Math.max(0, Math.min(1, projected(point, a, b)))));
}

function boundsFor(points) {
  return points.reduce((box, [x, y]) => ({ minX: Math.min(box.minX, x), maxX: Math.max(box.maxX, x),
    minY: Math.min(box.minY, y), maxY: Math.max(box.maxY, y) }),
  { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
}

function boxDistance(point, box) {
  const [x, y] = point;
  return Math.hypot(Math.max(box.minX - x, 0, x - box.maxX), Math.max(box.minY - y, 0, y - box.maxY));
}

function linesFor(paths, predicate) {
  return paths.filter(path => predicate.test(path.layer)).flatMap(path => {
    const count = path.points.length;
    return Array.from({ length: path.closed ? count : count - 1 }, (_, i) => {
      const points = [path.points[i], path.points[(i + 1) % count]];
      return { path, points, length: distance(...points) };
    }).filter(line => line.length > 50);
  });
}

function treadCandidates(lines, supports) {
  const candidates = [];
  for (const line of lines) {
    const [a, b] = line.points;
    if (line.length <= 2100 && line.length >= 500) candidates.push(line);
    // One polyline can cross two flights or continue through a winder as a stairwell edge.
    const cuts = supports.flatMap(other => {
      if (other === line || Math.abs(cross(delta(a, b), delta(...other.points))) < line.length * other.length * .25) return [];
      const [c, d] = other.points;
      const u = delta(a, b);
      const v = delta(c, d);
      const offset = delta(a, c);
      const t = cross(offset, v) / cross(u, v);
      const s = cross(offset, u) / cross(u, v);
      if (t * line.length < 85 || (1 - t) * line.length < 85 || s * other.length < -14 || (s - 1) * other.length > 14) return [];
      return [t];
    }).sort((a, b) => a - b).filter((t, i, values) => i === 0 || (t - values[i - 1]) * line.length > 16);
    for (const [i, start] of [0, ...cuts].entries()) {
      const end = cuts[i] ?? 1;
      const length = (end - start) * line.length;
      if (cuts.length && length <= 1450 && length >= 500) {
        candidates.push({ path: line.path, points: [mix(a, b, start), mix(a, b, end)], length });
      }
    }
  }
  return candidates.map((line, key) => ({ ...line, key }));
}

function straightRuns(treads) {
  const runs = [];
  for (const seed of treads) {
    const [a, b] = seed.points;
    const u = delta(a, b).map(value => value / seed.length);
    const v = [-u[1], u[0]];
    const aligned = treads.flatMap(tread => {
      const [lo, hi] = tread.points.map(point => dot(delta(a, point), u)).sort((a, b) => a - b);
      const [first, last] = tread.points.map(point => dot(delta(a, point), v));
      const offset = (first + last) / 2;
      return Math.abs(first - last) <= 25 && Math.abs(lo) <= 100 && Math.abs(hi - seed.length) <= 100 && Math.abs(offset) < 6200
        ? [{ tread, offset }] : [];
    }).sort((a, b) => a.offset - b.offset);
    // Keep one section at each going where trim lines produce nearly coincident candidates.
    const distinct = aligned.filter(({ offset }, i) => i === 0 || offset - aligned[i - 1].offset > 35);
    let left = 0;
    for (let right = 1; right <= distinct.length; right++) {
      const gap = right < distinct.length ? distinct[right].offset - distinct[right - 1].offset : Infinity;
      if (gap >= 125 && gap <= 410) continue;
      const group = distinct.slice(left, right);
      left = right;
      if (group.length < 4) continue;
      const going = (group.at(-1).offset - group[0].offset) / (group.length - 1);
      if (group.some(({ offset }, i) => Math.abs(offset - group[0].offset - i * going) > 48)) continue;
      runs.push(group.map(({ tread }) => tread));
    }
  }
  return runs.sort((a, b) => b.length - a.length);
}

function orientTo(previous, next) {
  const [a, b] = previous.points;
  const [c, d] = next.points;
  return distance(a, c) + distance(b, d) <= distance(a, d) + distance(b, c) ? next : { ...next, points: [d, c] };
}

function supportedThrough(point, corner, support, supports) {
  if (segmentDistance(corner, ...support.points) <= 45) return true;
  const axis = delta(...support.points).map(value => value / support.length);
  return supports.some(other => {
    if (segmentDistance(corner, ...other.points) > 45 || other === support) return false;
    const [a, b] = other.points;
    if (Math.abs(cross(axis, delta(point, a))) > 22 || Math.abs(cross(axis, delta(point, b))) > 22) return false;
    return support.points.some(end => segmentDistance(end, a, b) <= 25);
  });
}

function columnNotch(a, b, corner, columns) {
  for (const box of columns) {
    if (boxDistance(corner, box) > 2 || boxDistance(a, box) < 40 || boxDistance(b, box) < 40) continue;
    const dx = Math.abs(corner[0] - a[0]);
    const dy = Math.abs(corner[1] - a[1]);
    if (Math.min(dx, dy) > 4) continue;
    const xSide = (dx > dy ? a : b)[0] < corner[0] ? box.minX : box.maxX;
    const ySide = (dx > dy ? b : a)[1] < corner[1] ? box.minY : box.maxY;
    const horizontally = [xSide, corner[1]];
    const vertically = [corner[0], ySide];
    const pivot = [xSide, ySide];
    return dx > dy ? [horizontally, pivot, vertically] : [vertically, pivot, horizontally];
  }
  return [];
}

// Where the outside edge turns between two drawn risers, retain the source corner.
function outsideCorner(a, b, anchor, { edges, columns }) {
  const close = edges.filter(edge => segmentDistance(a, ...edge.points) <= 26 || segmentDistance(b, ...edge.points) <= 26);
  const atA = close.filter(edge => segmentDistance(a, ...edge.points) <= 26);
  const atB = close.filter(edge => segmentDistance(b, ...edge.points) <= 26);
  if (atA.some(edge => atB.includes(edge))) return [];
  let corner = [];
  let best = Infinity;
  const direct = distance(a, b);
  for (const edgeA of atA) for (const edgeB of atB) {
    const [c, d] = edgeA.points;
    const [e, f] = edgeB.points;
    const axisA = delta(c, d);
    const axisB = delta(e, f);
    const denominator = cross(axisA, axisB);
    if (Math.abs(denominator) < edgeA.length * edgeB.length * .4) continue;
    const candidate = mix(c, d, cross(delta(c, e), axisB) / denominator);
    const length = distance(candidate, a) + distance(candidate, b);
    if (distance(candidate, a) < 75 || distance(candidate, b) < 75 || length > direct * 1.58 || length >= best ||
        distance(candidate, anchor) < Math.max(distance(a, anchor), distance(b, anchor)) - 30) continue;
    const notch = columnNotch(a, b, candidate, columns);
    if (!supportedThrough(a, notch[0] ?? candidate, edgeA, edges) ||
        !supportedThrough(b, notch.at(-1) ?? candidate, edgeB, edges)) continue;
    corner = notch.length ? notch : [candidate];
    best = length;
  }
  return corner;
}

function treadOutline(a, b, supports) {
  const [p, q] = a.points;
  const [r, s] = b.points;
  const pointA = distance(p, r);
  const pointB = distance(q, s);
  const cornerA = pointB <= 145 && pointA >= 380 ? outsideCorner(r, p, s, supports) : [];
  const cornerB = pointA <= 145 && pointB >= 380 ? outsideCorner(q, s, p, supports) : [];
  const all = [p, q, ...cornerB, s, r, ...cornerA];
  return all.filter((point, index) => distance(point, all[(index + all.length - 1) % all.length]) > 28);
}

function adjacentTread(chain, remaining, supports) {
  const current = chain.at(-1);
  const previous = chain.at(-2);
  const [a, b] = current.points;
  const axis = delta(a, b).map(value => value / current.length);
  const side = point => cross(axis, delta(a, point));
  const oldSide = side(mix(...previous.points));
  const outside = Math.sign(oldSide);
  const forward = point => -side(point) * outside;
  let best;
  let bestScore = Infinity;
  for (const line of remaining) {
    if (line.length < current.length * .66 || line.length > current.length * 1.49) continue;
    const next = orientTo(current, line);
    const [c, d] = next.points;
    const forwardA = forward(c);
    const forwardB = forward(d);
    if (Math.min(forwardA, forwardB) < -34 || (forwardA + forwardB) / 2 < 68) continue;
    const aShift = distance(a, c);
    const bShift = distance(b, d);
    const inner = Math.min(aShift, bShift);
    const outer = Math.max(aShift, bShift);
    const pitch = Math.abs(dot(axis, delta(c, d))) / line.length;
    const ordinary = pitch > .99 && inner >= 115 && outer <= 420 && Math.abs(dot(axis, delta(a, c))) < 90;
    const taper = inner <= 145 && outer <= Math.min(1250, current.length * 1.58) && pitch < .996;
    if (!ordinary && !taper) continue;
    const outline = treadOutline(current, next, supports);
    if (outline.length < 3 || (outer > 565 && outline.length < (inner > 28 ? 5 : 4))) continue;
    const score = (aShift + bShift) / 2 + Math.abs(line.length - current.length) * .10;
    if (score < bestScore) { best = { original: line, ordered: next }; bestScore = score; }
  }
  return best;
}

function arrowheads(paths) {
  const lines = linesFor(paths, arrowLayer);
  const wings = lines.filter(line => line.length >= 65 && line.length <= 310);
  return lines.filter(line => line.length >= 450 && line.length <= 3300).flatMap(line => {
    return line.points.flatMap((tip, index) => {
      const tail = line.points[1 - index];
      const back = delta(tip, tail).map(value => value / line.length);
      const arms = wings.flatMap(wing => {
        const end = wing.points.findIndex(point => distance(point, tip) <= 18);
        if (end < 0) return [];
        const leg = delta(tip, wing.points[1 - end]);
        return dot(leg, back) >= wing.length * .28 && Math.abs(cross(back, leg)) >= wing.length * .22
          ? [Math.sign(cross(back, leg))] : [];
      });
      return arms.includes(-1) && arms.includes(1) ? [{ tip, tail, line }] : [];
    });
  });
}

function numberedDirection(notes, treads, steps) {
  const labels = notes.flatMap(note => /^\d{1,2}$/.test(note.text) && Number(note.text) > 0
    ? [{ number: Number(note.text), point: note.anchor }] : []);
  const matches = steps.flatMap((outline, index) => {
    const centre = mix(mix(...treads[index].points), mix(...treads[index + 1].points));
    const nearby = labels.filter(label => boxDistance(label.point, boundsFor(outline)) < 45)
      .sort((a, b) => distance(a.point, centre) - distance(b.point, centre));
    return nearby.length ? [{ index, ...nearby[0] }] : [];
  });
  let increasing = 0;
  let decreasing = 0;
  for (let i = 1; i < matches.length; i++) {
    const gap = matches[i].number - matches[i - 1].number;
    if (Math.abs(gap) !== matches[i].index - matches[i - 1].index) continue;
    if (gap > 0) increasing++;
    if (gap < 0) decreasing++;
  }
  if (Math.max(increasing, decreasing) < 2 || Math.min(increasing, decreasing) > 0) return;
  return { reverse: decreasing > increasing };
}

function directionFor(treads, steps, bounds, notes, arrows) {
  const start = treads[0].points;
  const end = treads.at(-1).points;
  const localNotes = notes.filter(note => (!note.kind || note.kind === "text" || note.kind === "attribute") && boxDistance(note.point, bounds) < 750)
    .map(note => ({ ...note, text: note.text.trim(), anchor: [note.point[0] + (note.align === "left" ? (note.height || 0) * .28 : 0),
      note.point[1] + (note.baseline === "alphabetic" ? (note.height || 0) * .35 : 0)] }));
  const directions = localNotes.filter(note => /^(?:up|dn|down)(?:\s*[↑↓])?$/i.test(note.text));
  const ordered = numberedDirection(localNotes, treads, steps);
  const all = new Set(directions.map(note => /^up/i.test(note.text) ? "up" : "down"));
  if (all.size > 1) return { direction: "unknown", reverse: false };
  const direction = all.values().next().value ?? (ordered ? "up" : "unknown");
  if (ordered) return { direction, reverse: ordered.reverse !== (direction === "down") };
  if (direction === "unknown") return { direction, reverse: false };

  const localArrow = arrows.filter(arrow => boxDistance(arrow.tip, bounds) < 110 && boxDistance(arrow.tail, bounds) < 220)
    .sort((a, b) => b.line.length - a.line.length)[0];
  if (localArrow) {
    const vector = delta(localArrow.tail, localArrow.tip).map(value => value / localArrow.line.length);
    const evidence = treads.slice(1).map((tread, i) => {
      const a = mix(...treads[i].points);
      const b = mix(...tread.points);
      const length = distance(a, b);
      const offset = segmentDistance(mix(a, b), localArrow.tail, localArrow.tip);
      const alignment = dot(delta(a, b), vector) / length;
      return offset < 240 && Math.abs(alignment) > .85 ? alignment : 0;
    }).reduce((sum, score) => sum + score, 0);
    if (Math.abs(evidence) > .8) return { direction, reverse: evidence < 0 };
  }

  const atStart = Math.min(...directions.map(note => segmentDistance(note.anchor, ...start)));
  const atEnd = Math.min(...directions.map(note => segmentDistance(note.anchor, ...end)));
  return Math.abs(atStart - atEnd) > 125 ? { direction, reverse: atEnd < atStart } : { direction: "unknown", reverse: false };
}

export function recogniseCadStairs(paths, notes = []) {
  const lines = linesFor(paths, stairLayer);
  if (!lines.length) return [];
  const supports = { edges: [...lines, ...linesFor(paths, supportLayer)], columns: [] };
  for (const path of paths) {
    if (!/(?:column|^col$)/i.test(path.layer) || !path.closed || path.points.length !== 4) continue;
    const box = boundsFor(path.points);
    if (path.points.every(([x, y]) => (x === box.minX || x === box.maxX) && (y === box.minY || y === box.maxY))) {
      supports.columns.push(box);
    }
  }
  const treads = treadCandidates(lines, supports.edges);
  const arrows = arrowheads(paths);
  const used = new Set();
  const stairs = [];
  for (const run of straightRuns(treads)) {
    if (run.some(tread => used.has(tread.path))) continue;
    const chain = [run[0]];
    for (const tread of run.slice(1)) chain.push(orientTo(chain.at(-1), tread));
    const chosen = new Set(chain.map(tread => tread.key));
    const extend = () => {
      for (let length = 0; length < 24; length++) {
        const adjacent = adjacentTread(chain, treads.filter(tread => !used.has(tread.path) && !chosen.has(tread.key)), supports);
        if (!adjacent) return;
        chain.push(adjacent.ordered);
        chosen.add(adjacent.original.key);
      }
    };
    extend();
    chain.reverse();
    extend();
    chain.reverse();

    const outlines = chain.slice(1).map((tread, index) => treadOutline(chain[index], tread, supports));
    const bounds = boundsFor(outlines.flat());
    const origin = [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2];
    const { direction, reverse } = directionFor(chain, outlines, bounds, notes, arrows);
    if (reverse) { chain.reverse(); outlines.reverse(); }
    const stairPaths = [...new Set(chain.map(tread => tread.path))];
    const sourceIds = stairPaths.map(path => path.id).sort();
    const stairSteps = outlines.map((outline, index) => ({ outline,
      rise: direction === "unknown" ? null : riser * (index + 1) * (direction === "down" ? -1 : 1) }));
    const classification = direction === "unknown" ? "Measured CAD treads · direction unverified"
      : `Measured CAD treads · ${direction === "up" ? "ascends" : "descends"} · riser height based on an estimate`;
    const treadPaths = chain.map(tread => ({ ...tread.path, points: tread.points, closed: false }));
    stairs.push({ id: `symbol:${sourceIds[0]}`, name: "Stairs linework", kind: "stairs", classification, sourceIds,
      layer: run[0].path.layer, bounds, origin, angle: 0, paths: stairPaths, treads: treadPaths,
      size: { width: bounds.maxX - bounds.minX, depth: bounds.maxY - bounds.minY },
      entryPoint: direction === "unknown" ? null : mix(...chain[0].points), stairDirection: direction, stairSteps });
    for (const path of stairPaths) used.add(path);
  }
  return stairs;
}
