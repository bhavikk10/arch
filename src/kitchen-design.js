import { interiorSchemes } from "./interior-schemes.js";
import { premiumFinish, premiumSurfaces } from "./premium-materials.js";
import { containsPoint, pathBounds } from "./drawing-figures.js";
import { connectsRouteStops } from "./room-spatial.js";
import { searchLayouts } from "./layout-search.js";

const minimumAisle = 1000;
const preferredDepth = 610;
export const sinkBlockPattern = /sink|basin/i;

function mergeRuns(spans) {
  const runs = [];
  for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
    const last = runs.at(-1);
    if (last && start <= last[1] + 3) last[1] = Math.max(last[1], end);
    else runs.push([start, end]);
  }
  return runs;
}

function wallFaces(paths, bounds, axis) {
  const groups = new Map();
  const cross = axis === 0 ? [bounds.minX, bounds.maxX] : [bounds.minY, bounds.maxY];
  const along = axis === 0 ? [bounds.minY, bounds.maxY] : [bounds.minX, bounds.maxX];
  for (const path of paths) {
    if (path.role !== "wall") continue;
    const count = path.points.length - (path.closed ? 0 : 1);
    for (let i = 0; i < count; i++) {
      const a = path.points[i];
      const b = path.points[(i + 1) % path.points.length];
      if (Math.abs(a[axis] - b[axis]) > 2 || Math.abs(a[1 - axis] - b[1 - axis]) < 90) continue;
      const key = Math.round(a[axis]);
      if (!groups.has(key)) groups.set(key, { value: a[axis], spans: [] });
      groups.get(key).spans.push([Math.min(a[1 - axis], b[1 - axis]), Math.max(a[1 - axis], b[1 - axis])]);
    }
  }
  const faces = [...groups.values()].map(face => ({ ...face, spans: mergeRuns(face.spans) }));
  return cross.map((outer, index) => faces.filter(face => {
    const offset = (face.value - outer) * (index ? -1 : 1);
    return offset >= 55 && offset <= 400 && face.spans.reduce((sum, [a, b]) => sum + b - a, 0) >= (along[1] - along[0]) * .22;
  }).sort((a, b) => Math.abs(outer - a.value) - Math.abs(outer - b.value))[0]);
}

export function kitchenEnvelope(drawing) {
  const box = drawing?.bounds;
  if (!box || box.maxX - box.minX > 8500 || box.maxY - box.minY > 8500) return null;
  const [left, right] = wallFaces(drawing.paths ?? [], box, 0);
  const [bottom, top] = wallFaces(drawing.paths ?? [], box, 1);
  if (!(left && right && bottom && top) || left.value >= right.value || bottom.value >= top.value) return null;
  return { minX: left.value, maxX: right.value, minY: bottom.value, maxY: top.value, faces: { left, right, bottom, top } };
}

export function roomWallShell(drawing, envelope) {
  if (!envelope) return null;
  const matches = (path, box) => {
    if (path.role !== "wall" || !path.closed || path.points.length !== 4) return false;
    return path.points.every(([x, y]) => [box.minX, box.maxX].some(edge => Math.abs(x - edge) < 2)
      && [box.minY, box.maxY].some(edge => Math.abs(y - edge) < 2));
  };
  const [outside, inside] = [drawing.bounds, envelope].map(box => drawing.paths.find(path => matches(path, box)));
  if (!outside || !inside || outside === inside) return null;
  const { minX, maxX, minY, maxY } = drawing.bounds;
  const boxes = [[minX, minY, envelope.minX, maxY], [envelope.maxX, minY, maxX, maxY],
    [envelope.minX, minY, envelope.maxX, envelope.minY], [envelope.minX, envelope.maxY, envelope.maxX, maxY]];
  return { skip: new Set([outside, inside]), paths: boxes.map(([x, y, right, top]) => [[x, y], [right, y], [right, top], [x, top]]) };
}

function segmentHits(a, b, box) {
  let low = 0;
  let high = 1;
  for (const [axis, min, max] of [[0, box.minX, box.maxX], [1, box.minY, box.maxY]]) {
    const delta = b[axis] - a[axis];
    if (Math.abs(delta) < 1e-6) {
      if (a[axis] < min || a[axis] > max) return false;
      continue;
    }
    const start = (min - a[axis]) / delta;
    const end = (max - a[axis]) / delta;
    low = Math.max(low, Math.min(start, end));
    high = Math.min(high, Math.max(start, end));
    if (low > high) return false;
  }
  return true;
}

function annotatedUnits(drawing, envelope, sourceRuns) {
  const types = [
    { kind: "fridge", label: /^space for refrigerator\b/i, height: 1810 },
    { kind: "crockery", label: /^crockery tall unit\b/i, height: 2130 },
    { kind: "pantry", label: /^tall unit\s*\/\s*pantry\b/i, height: 2130 }
  ];
  const rooms = drawing.notes ?? [];
  const units = [];
  const runs = sourceRuns.map(run => {
    const x = run.side === "left" ? envelope.minX : envelope.maxX;
    const matches = [];
    for (const type of types) {
      const note = rooms.find(({ text, point }) => type.label.test(text) && containsPoint(run, point, 30));
      if (!note) continue;
      const dimensions = (drawing.dimensions ?? []).flatMap(({ start, end }) => {
        if (Math.abs(start[0] - x) > 40 || Math.abs(end[0] - x) > 40) return [];
        const [minY, maxY] = [start[1], end[1]].sort((a, b) => a - b);
        const section = maxY - minY;
        return section >= 380 && section <= 1220 && note.point[1] >= minY - 20 && note.point[1] <= maxY + 20
          && minY >= run.minY - 5 && maxY <= run.maxY + 5 ? [{ minY, maxY }] : [];
      }).sort((a, b) => a.maxY - a.minY - (b.maxY - b.minY));
      if (dimensions.length) matches.push({ ...type, ...dimensions[0], sourceNoteId: note.id });
    }
    let start = run.minY;
    for (const item of matches.sort((a, b) => a.minY - b.minY)) {
      if (Math.abs(start - item.minY) > 35 || run.maxY - item.maxY < 900) continue;
      units.push({ kind: item.kind, height: item.height, side: run.side, sourceNoteId: item.sourceNoteId,
        bounds: { minX: run.minX, maxX: run.maxX, minY: item.minY, maxY: item.maxY } });
      start = item.maxY;
    }
    return { ...run, minY: start };
  });
  return { runs, units };
}

function documentedHob(drawing, topRun, override) {
  const note = (drawing.notes ?? []).find(({ text, point }) => /^(?:cooking )?hob\b/i.test(text) && containsPoint(topRun, point, 110));
  if (!note) return null;
  const leaders = (drawing.annotationPaths ?? []).filter(path => path.kind === "leader" && containsPoint(topRun, path.points[0], 10))
    .map(path => path.points[0]);
  const distance = point => Math.hypot(point[0] - note.point[0], point[1] - note.point[1]);
  const close = leaders.sort((a, b) => distance(a) - distance(b))[0];
  const x = override == null ? Math.max(topRun.minX + 310, Math.min(topRun.maxX - 310, close && distance(close) <= 620
    ? close[0] : note.point[0])) : topRun.minX + override;
  const y = (topRun.minY + topRun.maxY) / 2;
  return x >= topRun.minX + 310 && x <= topRun.maxX - 310 ? { side: "top", x, y } : null;
}

const wallSides = {
  left: { axis: 0, direction: 1, edge: "minX" },
  right: { axis: 0, direction: -1, edge: "maxX" },
  bottom: { axis: 1, direction: 1, edge: "minY" },
  top: { axis: 1, direction: -1, edge: "maxY" }
};

const limits = (box, axis) => axis === 0 ? [box.minX, box.maxX] : [box.minY, box.maxY];
const centre = box => [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2];
const inset = (box, n) => ({ minX: box.minX + n, maxX: box.maxX - n, minY: box.minY + n, maxY: box.maxY - n });
const overlaps = (a, b) => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
const containsBox = (outer, inner) => containsPoint(outer, [inner.minX, inner.minY], 1)
  && containsPoint(outer, [inner.maxX, inner.maxY], 1);
const spanOf = run => limits(run, 1 - wallSides[run.side].axis);
const lengthOf = run => spanOf(run)[1] - spanOf(run)[0];
const sameAxis = (a, b) => wallSides[a].axis === wallSides[b].axis;

function strip(side, wall, low, high, distance, depth) {
  const { axis, direction } = wallSides[side];
  const [near, far] = [wall + direction * distance, wall + direction * (distance + depth)].sort((a, b) => a - b);
  return axis === 0 ? { side, minX: near, maxX: far, minY: low, maxY: high }
    : { side, minX: low, maxX: high, minY: near, maxY: far };
}

function subtractSpan(spans, [cutLow, cutHigh]) {
  return spans.flatMap(([low, high]) => cutLow >= high || cutHigh <= low ? [[low, high]]
    : [[low, Math.min(cutLow, high)], [Math.max(cutHigh, low), high]].filter(([a, b]) => b > a));
}

function kitchenOpenings(drawing, room, openings, envelope, height, reviews) {
  const doorZones = [];
  const lowWindows = [];
  const windows = [];
  for (const opening of [...openings, ...(room?.openings ?? [])]) {
    const point = opening.center ?? (opening.bounds && centre(opening.bounds));
    if (!point || !containsPoint(envelope, point, 180)) continue;
    const [side, frame] = Object.entries(wallSides).sort(([, a], [, b]) =>
      Math.abs(point[a.axis] - envelope[a.edge]) - Math.abs(point[b.axis] - envelope[b.edge]))[0];
    const wall = envelope[frame.edge];
    if (Math.abs(point[frame.axis] - wall) > 220) continue;
    const along = point[1 - frame.axis];
    const [low, high] = opening.bounds ? limits(opening.bounds, 1 - frame.axis)
      : [along - (opening.span ?? 800) / 2, along + (opening.span ?? 800) / 2];
    if (opening.kind === "window" || opening.kind === "glazing") {
      const window = strip(side, wall, low - 30, high + 30, -10, 260);
      windows.push(window);
      if ((reviews[opening.id]?.sill ?? opening.sill ?? 915) < height + 40) {
        lowWindows.push(window);
      }
    } else {
      doorZones.push(strip(side, wall, low - 40, high + 40, -10, Math.min(960, Math.max(640, high - low) + 50)));
    }
  }
  for (const path of drawing.paths ?? []) {
    if (!/(?:door|swing)/i.test(path.layer ?? "") || path.points.length < 3) continue;
    const bounds = pathBounds(path);
    if (bounds && overlaps(bounds, envelope)) doorZones.push(bounds);
  }
  return { doorZones, lowWindows, windows };
}

function insideRoom(room, box) {
  if (box.maxX <= box.minX || box.maxY <= box.minY) return false;
  if (!room?.contains) return true;
  const xSteps = Math.ceil((box.maxX - box.minX) / 145);
  const ySteps = Math.ceil((box.maxY - box.minY) / 145);
  for (let i = 0; i <= xSteps; i++) for (let j = 0; j <= ySteps; j++) {
    if (!room.contains([box.minX + i * (box.maxX - box.minX) / xSteps, box.minY + j * (box.maxY - box.minY) / ySteps])) return false;
  }
  return true;
}

function roomSpans(room, side, edge, depth, [low, high], clear = () => true) {
  if (!room?.contains) return [[low, high]];
  const count = Math.ceil((high - low) / 135);
  const step = (high - low) / count;
  const spans = [];
  for (let i = 0; i < count; i++) {
    const start = low + i * step, end = i === count - 1 ? high : start + step;
    const sample = inset(strip(side, edge, start, end, 0, depth), Math.min(step / 4, 19));
    if (insideRoom(room, sample) && clear(start,end)) spans.push([start, end]);
  }
  return mergeRuns(spans);
}

function fixedFixture(drawing, envelope, match) {
  const item = (drawing.items ?? []).find(item => item.bounds && match(item)
    && containsPoint(envelope, centre(item.bounds)));
  return item && { id: item.id, bounds: item.bounds, point: centre(item.bounds) };
}

const isSink = item => item.kind === "kitchen sink" || sinkBlockPattern.test(item.name ?? "");

function station(run, position, length, depth, margin = 0) {
  const frame = wallSides[run.side];
  const cross = limits(run, frame.axis);
  const wall = frame.direction > 0 ? cross[0] : cross[1];
  return strip(run.side, wall, position - length / 2, position + length / 2, margin, depth);
}

function stationChoices(runs, length, depth, variant, margin, compact) {
  const nominal = [[.28,.73,.5],[.72,.27,.5],[.5,.22,.78]][variant];
  const proportions = compact ? [...nominal,.02,.12,.88,.98] : nominal;
  return runs.flatMap(run => {
    const [low, high] = spanOf(run);
    const free = high - low - length;
    return free < 0 ? [] : proportions.map(fraction => station(run, low + length / 2 + free * fraction, length, depth, margin));
  });
}

function accessFor(run, others, envelope, depth, full) {
  const frame = wallSides[run.side];
  let [low, high] = spanOf(run);
  for (const other of others) {
    if (other === run || sameAxis(run.side, other.side)) continue;
    const side = wallSides[other.side];
    if (!full) {
      const front = envelope[frame.edge] + frame.direction * depth;
      const [start,end] = spanOf(other);
      const reach = front + frame.direction * minimumAisle;
      if (start >= Math.max(front,reach) || end <= Math.min(front,reach)) continue;
    }
    if (side.direction > 0) low = Math.max(low, envelope[side.edge] + depth);
    else high = Math.min(high, envelope[side.edge] - depth);
  }
  const roomWidth = limits(envelope, frame.axis)[1] - limits(envelope, frame.axis)[0];
  const opposed = others.filter(other => other.side !== run.side && sameAxis(run.side, other.side)
    && spanOf(other)[0] < high && spanOf(other)[1] > low);
  if (full && opposed.length) {
    low = Math.max(low, ...opposed.map(other => spanOf(other)[0]));
    high = Math.min(high, ...opposed.map(other => spanOf(other)[1]));
  }
  const aisle = roomWidth - depth * (opposed.length ? 2 : 1);
  if (aisle < minimumAisle || high - low < 580) return null;
  return { aisle, bounds: inset(strip(run.side, envelope[frame.edge], low, high, depth, full ? aisle : minimumAisle), 12) };
}

function kitchenRoute(room, doorZones, obstacles, intersectsWall) {
  const width = 700;
  const { minX, minY, maxX, maxY } = room.bounds;
  const step = Math.max(145, Math.max(maxX - minX, maxY - minY) / 85);
  const columns = Math.floor((maxX - minX) / step) + 1;
  const count = columns * (Math.floor((maxY - minY) / step) + 1);
  const points = Array.from({ length: count }, (_, i) => [minX + i % columns * step, minY + Math.floor(i / columns) * step]);
  const clearance = ([x, y], d = width / 2) => ({ minX: x - d, maxX: x + d, minY: y - d, maxY: y + d });
  const clearFloor = box => containsBox(room.bounds, box) && insideRoom(room, box) && !intersectsWall(box)
    && !obstacles.some(item => overlaps(item.bounds, box));
  const boxes = points.map(point => clearance(point));
  const floor = boxes.map(clearFloor);
  const links = points.map((point, index) => {
    const result = new Map();
    if (!floor[index]) return result;
    const column = index % columns;
    for (const next of [column ? index-1 : -1, column+1 < columns ? index+1 : -1,
      index-columns, index+columns]) {
      if (!floor[next]) continue;
      const midpoint = point.map((value, axis) => (value+points[next][axis])/2);
      const box = clearance(midpoint);
      if (clearFloor(box)) result.set(next, box);
    }
    return result;
  });
  const neighbours = links.map(link=>[...link.keys()]);
  return (runs, access) => {
    const open = boxes.map((box, i) => floor[i] && !runs.some(run => overlaps(run, box)));
    const doorStops = doorZones.map(door => points.flatMap((point, i) => open[i] && containsPoint(door, point) ? [i] : []));
    const workStops = access.map(({ bounds }) => points.flatMap((point, i) => open[i] && containsPoint(bounds, point, -120) ? [i] : []));
    return connectsRouteStops(open, [...doorStops, ...workStops], index=>neighbours[index],
      (from,to)=>!runs.some(run=>overlaps(run,links[from].get(to))));
  };
}

function* runFamilies(bySide, depth, envelope, allowTop, wholeRoom, documentedTop) {
  const available = Object.keys(bySide).filter(side => bySide[side].length);
  for (const side of available) {
    for (const run of bySide[side]) yield { runs: [run], family: "Single wall" };
  }
  for (let i = 0; i < available.length; i++) for (let j = i + 1; j < available.length; j++) {
    const [a, b] = [available[i], available[j]];
    const parallel = sameAxis(a, b);
    if (!parallel && !allowTop && !wholeRoom) continue;
    for (const first of bySide[a]) for (const second of bySide[b]) {
      const runs = trimCorners([first, second], envelope, depth, documentedTop ? 320 : 65);
      if (runs) yield { runs, family: parallel ? "Parallel runs" : "L-shaped runs" };
    }
  }
  for (let i = 0; i < available.length; i++) for (let j = i + 1; j < available.length; j++) {
    for (let k = j + 1; k < available.length; k++) for (const a of bySide[available[i]]) {
      for (const b of bySide[available[j]]) for (const c of bySide[available[k]]) {
          const runs = trimCorners([a, b, c], envelope, depth, documentedTop ? 320 : 65, wholeRoom);
          if (runs) yield { runs, family: "U-shaped runs" };
      }
    }
  }
}

function trimCorners(runs, envelope, depth, cornerTolerance, allowInterrupted = false) {
  const candidates = runs.map(run => ({ ...run }));
  for (let i = 0; i < candidates.length; i++) for (let j = i + 1; j < candidates.length; j++) {
    let a = candidates[i], b = candidates[j];
    if (sameAxis(a.side, b.side)) continue;
    if (wallSides[a.side].axis === 1) [a, b] = [b, a];
    const x = envelope[wallSides[a.side].edge], y = envelope[wallSides[b.side].edge];
    const nearA = wallSides[a.side].direction > 0 ? b.minX <= x + depth + cornerTolerance : b.maxX >= x - depth - cornerTolerance;
    const nearB = wallSides[b.side].direction > 0 ? a.minY <= y + depth + cornerTolerance : a.maxY >= y - depth - cornerTolerance;
    if (!nearA || !nearB) {
      if (allowInterrupted && !overlaps(a,b)) continue;
      return null;
    }
    if (wallSides[a.side].direction > 0) b.minX = Math.max(b.minX, x + depth);
    else b.maxX = Math.min(b.maxX, x - depth);
  }
  return candidates.every(run => lengthOf(run) >= 900) ? candidates : null;
}

function applianceStations(runs, depth, sink, hobAnchor, fridgeAnchor, variant, windows, tall, move, canReach, compact = false) {
  const covered = fixture => runs.find(run => fixture && containsBox(run, fixture.bounds));
  const fixedFridge = covered(fridgeAnchor);
  if (sink && !covered(sink) || hobAnchor && !covered(hobAnchor) || fridgeAnchor && !fixedFridge || tall.some(unit => !covered(unit))) return null;
  const localDepth = Math.min(520, depth - 45);
  const workingWidth=compact?450:600;
  const fridgeWidth=compact?500:640;
  let sinkChoices = sink ? [{ ...sink.bounds, side: covered(sink).side }] : stationChoices(runs,workingWidth,localDepth,variant,32,compact);
  let hobChoices = hobAnchor ? [{ ...hobAnchor.bounds, side: covered(hobAnchor).side }] : stationChoices(runs,workingWidth,localDepth-30,variant,48,compact);
  let fridgeChoices = fridgeAnchor ? [{ ...fridgeAnchor.bounds, side: fixedFridge.side }] : runs.flatMap(run => {
    const [low, high] = spanOf(run);
    const positions = [low+fridgeWidth/2,high-fridgeWidth/2];
    if (variant === 1) positions.reverse();
    return positions.map(position=>station(run,position,fridgeWidth,depth));
  });
  if(move){
    const run=runs.find(r=>r.side===move.box.side&&containsBox(r,move.box));
    if(!run)return null;
    if(move.role==='water'&&!sink)sinkChoices=[move.box];
    else if(move.role==='hob'&&!hobAnchor)hobChoices=[move.box];
    else if(move.role==='fridge'&&!fridgeAnchor)fridgeChoices=[move.box];
    else return null;
  }
  const tallBays = tall.map(unit => ({ ...unit.bounds, side: covered(unit).side }));
  if (tallBays.some(bay => windows.some(window => overlaps(bay, window)))) return null;
  const separated = (a, b, gap) => !overlaps(inset(a, -gap), b);
  let best;
  for (const fridge of fridgeChoices) for (const water of sinkChoices) {
    if (!separated(fridge, water, 140) || !fridgeAnchor?.id && windows.some(window => overlaps(fridge, window)) ||
        tallBays.some(bay => !separated(bay, fridge, 0) || !separated(bay, water, 120))) continue;
    for (const hob of hobChoices) {
      if (!separated(fridge, hob, 250) || !separated(water, hob, hob.side === water.side ? 400 : 30) ||
          tallBays.some(bay => !separated(bay, hob, 220))) continue;
      const excluded = [fridge, water, hob, ...tallBays];
      const prep = Math.max(...runs.flatMap(run => {
        const freeSpans = excluded.filter(appliance => appliance.side === run.side)
          .reduce((spans, appliance) => subtractSpan(spans, spanOf(appliance)), [spanOf(run)]);
        return freeSpans.map(([low, high]) => high - low);
      }));
      if (prep < 450) continue;
      const travel = (a, b) => {
        const [x, y] = centre(a), [u, v] = centre(b);
        return Math.hypot(x - u, y - v);
      };
      const score = Math.min(1050, prep) / 25 - (travel(water, hob) + travel(fridge, water)) / 225 - Number(compact)*14
        + (water.side === hob.side ? 3 : 0);
      if ((!best || score > best.score) && canReach([fridge,water,hob])) best = { score, prep, fridge, water, hob, compact,
        tall: tallBays.map((bounds, i) => ({ ...tall[i], bounds })) };
    }
  }
  return best;
}

function stationAccess(runs, stations) {
  return stations.map(station=>{
    const run=runs.find(candidate=>candidate.side===station.side && containsBox(candidate,station));
    const { axis, direction } = wallSides[station.side];
    const along=centre(station)[1-axis];
    const front=limits(run??station,axis)[direction>0?1:0];
    return {bounds:strip(station.side,front,along-410,along+410,0,minimumAisle)};
  });
}
function reviewFittedKitchen(envelope, cabinets, fixtures, doorZones, route, additions = []) {
  if (!cabinets.length || fixtures.some(fixture => !fixture)) return null;
  const frame = (bounds, axis) => {
    const projection = ([, direction, edge]) => Math.abs(bounds[edge] - envelope[edge]) + (direction === 1 ? 0 : .001);
    return Object.entries(wallSides).filter(([, side]) => axis == null || side.axis === axis)
      .map(([side, { direction, edge }]) => [side, direction, edge]).sort((a, b) => projection(a) - projection(b))[0][0];
  };
  const solids = cabinets.map(item => ({ ...item.bounds,
    side: frame(item.bounds, item.bounds.maxX - item.bounds.minX > item.bounds.maxY - item.bounds.minY ? 1 : 0) }));
  const facingOptions=fixtures.map((item,index)=>{
    const side=frame(item.bounds);
    if(index!==0)return [side];
    // A freestanding fridge in a corner can back onto either adjacent wall.
    const gap=name=>Math.abs(item.bounds[wallSides[name].edge]-envelope[wallSides[name].edge]);
    return [side,...Object.keys(wallSides).filter(name=>!sameAxis(name,side)&&gap(name)<=gap(side)+150)];
  });
  let fallback;
  for (const fridgeSide of facingOptions[0]) {
    const appliances=fixtures.map((item,index)=>({...item.bounds,side:index===0?fridgeSide:facingOptions[index][0]}));
    const all=[...solids,...appliances,...additions];
    const work = appliances.map(appliance => {
      const { axis, direction } = wallSides[appliance.side];
      const along = centre(appliance)[1 - axis];
      const across = limits(appliance, axis);
      const front = direction > 0 ? across[1] : across[0];
      const aisle = all.filter(other => other.side !== appliance.side && sameAxis(other.side, appliance.side)
        && along >= spanOf(other)[0] && along <= spanOf(other)[1])
        .map(other => direction > 0 ? limits(other, axis)[0] - front : front - limits(other, axis)[1]);
      const oppositeWall = limits(envelope, axis)[direction > 0 ? 1 : 0];
      return { bounds: strip(appliance.side, front, along - 410, along + 410, 0, minimumAisle),
        aisle: Math.min(Math.abs(front - oppositeWall), ...aisle) };
    });
    const aisle = Math.min(...work.map(check => check.aisle));
    const verified=aisle>=minimumAisle && !doorZones.some(door=>all.some(item=>overlaps(door,item))) && route(all,work);
    const candidate={aisle,verified,inferredFridgeSide:fridgeSide!==facingOptions[0][0]};
    if(verified)return candidate;
    fallback ??= candidate;
  }
  return fallback;
}

export function searchKitchenLayouts(drawing, envelope, { depth: overrideDepth, counterHeight = 865, hobOffset = null,
  room, openings = [], reviews = {}, effort = "medium", preserveElevation = false, discreteSolve, trace, linked = {} } = {}) {
  if (!drawing || !envelope) return { options: [], checked: 0 };
  if (![envelope.minX, envelope.maxX, envelope.minY, envelope.maxY].every(Number.isFinite) ||
      envelope.minX >= envelope.maxX || envelope.minY >= envelope.maxY) return { options: [], checked: 0 };
  const measuredDepth = (drawing.dimensions ?? []).map(({ start, end }) => Math.abs(end[0] - start[0]))
    .find(span => Math.abs(span - 609.6) < .5);
  const depth = overrideDepth ?? (measuredDepth ? Math.round(measuredDepth * 10) / 10 : preferredDepth);
  if (!Number.isFinite(depth) || !Number.isFinite(counterHeight) || depth < 400 || depth > 800 ||
      counterHeight < 700 || counterHeight > 1100) return { options: [], checked: 0 };
  const sink = fixedFixture(drawing, envelope, isSink);
  const cadFridge = room && fixedFixture(drawing, envelope, item => /\b(?:fridge|refrigerator)\b/i.test(item.kind ?? "") ||
    /\b(?:fridge|refrigerator)\b/i.test(item.name ?? ""));
  const cadHob = room && fixedFixture(drawing, envelope, item => /\b(?:hob|cooktop|stove|range)\b/i.test(item.kind ?? "") ||
    /\b(?:hob|cooktop|stove|range)\b/i.test(item.name ?? ""));
  const anchored = [sink, cadFridge, cadHob].filter(Boolean);
  const obstacles = (drawing.items ?? []).filter(item => item.bounds && containsPoint(envelope, centre(item.bounds), 180)
    && !anchored.some(known => known.bounds === item.bounds || known.id != null && known.id === item.id));
  const fittedCabinets = room ? obstacles.filter(item => /kitchen.*(?:cabinet|counter)|(?:cabinet|counter).*kitchen/i.test(item.name ?? "")
    && containsPoint(envelope, centre(item.bounds))) : [];
  const walls = (drawing.paths ?? []).filter(path => path.role === "wall").flatMap(path =>
    path.points.slice(0, path.points.length - (path.closed ? 0 : 1)).map((point, i) => [point, path.points[(i + 1) % path.points.length]]));
  const { doorZones, lowWindows, windows } = kitchenOpenings(drawing, room, openings, envelope, counterHeight, reviews);
  const obstructions = [...doorZones, ...lowWindows, ...obstacles.map(item => item.bounds)];
  const intersectsWall = box => walls.some(([a, b]) => segmentHits(a, b, box));
  const route = room && kitchenRoute(room, doorZones.filter(zone => zone.side), obstacles, intersectsWall);
  const fittedRoute = fittedCabinets.length && kitchenRoute(room, doorZones.filter(zone => zone.side),
    obstacles.filter(item => !fittedCabinets.includes(item)), intersectsWall);
  let fittedNeedsReview = false;
  const routeResults = new Map();
  const hobNote = (drawing.notes ?? []).some(({ text, point }) => /^(?:cooking )?hob\b/i.test(text)
    && point[1] >= envelope.maxY - depth - 110 && containsPoint(envelope, point, 110));
  const sides = room ? Object.keys(wallSides) : ["left", "right", ...(hobNote || !preserveElevation && envelope.faces?.top ? ["top"] : [])];
  const bySide = Object.fromEntries(sides.map(side => {
    const frame = wallSides[side];
    const edge = envelope[frame.edge];
    const [min, max] = limits(envelope, 1 - frame.axis);
    const along = envelope.faces?.[side]?.spans ?? [[min, max]];
    const longStrip = inset(strip(side, edge, min, max, 0, depth), 12);
    let spans = along.map(([a, b]) => [Math.max(a, min), Math.min(b, max)]);
    for (const obstruction of obstructions) {
      if (overlaps(longStrip, obstruction)) spans = subtractSpan(spans, limits(obstruction, 1 - frame.axis));
    }
    for (const [a, b] of walls) {
      if (!segmentHits(a, b, longStrip)) continue;
      spans = subtractSpan(spans, [Math.min(a[1 - frame.axis], b[1 - frame.axis]) - 2, Math.max(a[1 - frame.axis], b[1 - frame.axis]) + 2]);
    }
    const candidateSpans = spans.filter(([a,b])=>b-a>=900)
      .flatMap(span=>roomSpans(room,side,edge,depth,span));
    if (room?.shared) for (const span of [...candidateSpans]) {
      const clearAisle = (low, high) => {
        const area = inset(strip(side,edge,low,high,depth,minimumAisle),12);
        return !intersectsWall(area) && !obstacles.some(item=>overlaps(item.bounds,area));
      };
      for (const short of roomSpans(room,side,edge,depth+minimumAisle,span,clearAisle)) {
        if (short[1]-short[0]>=900 && !candidateSpans.some(([a,b])=>Math.abs(a-short[0])+Math.abs(b-short[1])<30)) {
          candidateSpans.push(short);
        }
      }
      // An approximate room edge can clip a run at one end even when its
      // sampled sections fit. Recheck a short retreat from either end.
      const [low,high] = span;
      for (const [start,end] of [[low+135,high],[low,high-135],[low+135,high-135]]) {
        if (end-start<900 || !clearAisle(start,end)) continue;
        if (insideRoom(room,inset(strip(side,edge,start,end,0,depth+minimumAisle),12))) {
          candidateSpans.push([start,end]);
        }
      }
    }
    const runs = candidateSpans.filter(([a,b])=>b-a>=900)
      .map(([a, b]) => strip(side, edge, a, b, 0, depth))
      .sort((a, b) => lengthOf(b) - lengthOf(a));
    return [side, runs];
  }));
  function* candidates() {
    if (fittedCabinets.length && sink && cadFridge && cadHob) {
      yield { family: "Fitted CAD kitchen" };
      const shelfPositions = [];
      for (const cabinet of fittedCabinets) {
        const box=cabinet.bounds;
        const horizontal=box.maxX-box.minX>box.maxY-box.minY;
        const side=horizontal
          ? (Math.abs(box.minY-envelope.minY)<Math.abs(box.maxY-envelope.maxY)?"bottom":"top")
          : (Math.abs(box.minX-envelope.minX)<Math.abs(box.maxX-envelope.maxX)?"left":"right");
        const run={...box,side};
        const [low,high]=spanOf(run);
        for (const offset of [0,.5,1]) {
          if(high-low<700)continue;
          const middle=low+350+(high-low-700)*offset;
          const base=station(run,middle,700,305,0);
          if(!containsBox(run,base)||[...doorZones,...windows,...anchored.map(item=>inset(item.bounds,-120))]
            .some(obstruction=>overlaps(base,obstruction)))continue;
          shelfPositions.push(base);
          for (const storage of ["Open shelf","Wall cabinet"]) {
            yield {family:storage,storage,base};
          }
        }
      }
      // Short freestanding prep units can fit wall segments too short for a full run.
      for (const side of sides) {
        const frame = wallSides[side];
        const [low,high] = limits(envelope,1-frame.axis);
        const edge = envelope[frame.edge];
        for (const length of [1000,750]) {
          for (let start=low+55; start+length<=high-55; start+=150) {
            const base=strip(side,edge,start,start+length,55,450);
            const approach=strip(side,edge,start,start+length,505,750);
            const blocked=[...obstructions,...anchored.map(item=>item.bounds)];
            if ([base,approach].some(box=>!insideRoom(room,box)||intersectsWall(box)||
                blocked.some(other=>overlaps(box,other)))) continue;
            const routeIncludingPrep=(solids,stops)=>fittedRoute(solids,[...stops,{bounds:approach}]);
            const check=reviewFittedKitchen(envelope,fittedCabinets,[cadFridge,cadHob,sink],doorZones,routeIncludingPrep,[base]);
            if (check?.verified) yield {family:"Additional prep counter",extension:base,aisle:check.aisle};
          }
        }
      }
      for (const first of shelfPositions) {
        for (const second of shelfPositions) {
          if (first === second || overlaps(inset(first,-50),second)) continue;
          yield {family:"Closed storage and display shelf", storage:"Wall cabinet", base:first, shelf:second};
        }
      }
    }
    for (const proposal of runFamilies(bySide, depth, envelope, hobNote || Boolean(bySide.top), Boolean(room), hobNote && !room)) {
      for (const variant of room ? [0, 1, 2] : [0]) yield { ...proposal, variant };
      if (!room || proposal.runs.length < 2) continue;
      // Doorways and low windows can divide one wall into separate usable runs.
      // A second run must clear the same aisle and appliance checks as the first.
      for (const run of proposal.runs) {
        for (const extra of bySide[run.side]) {
          if (proposal.runs.some(other => other.side === extra.side && overlaps(other,extra))) continue;
          const runs = trimCorners([...proposal.runs,extra],envelope,depth,65,true);
          if (runs) yield { ...proposal, runs, variant:0 };
        }
      }
    }
  }
  let fitted;
  // Move a free station along its run and rebuild the other two placements.
  // The ordinary evaluator still checks prep space, services, windows and routes.
  function* rebuild(layout,step){
    if(layout.retained||!layout.stations)return;
    for(const role of ['water','hob','fridge']){
      if(role==='water'&&sink||role==='hob'&&(cadHob||linked.hob)||role==='fridge'&&(cadFridge||linked.fridge))continue;
      const original=layout.stations[role];
      const axis=1-wallSides[original.side].axis;
      for(const sign of [-1,1]){
        const box={...original};
        for(const key of axis?['minY','maxY']:['minX','maxX'])box[key]+=sign*step;
        for(const variant of [0,1,2])yield {runs:layout.runs,family:layout.caseName,variant,move:{role,box}};
      }
    }
  }
  const portfolio = { solve:discreteSolve, features:layout=>[layout.caseName,...(layout.runs??[]).map(run=>run.side)],
    family:room?layout=>layout.caseName:undefined };
  const result = searchLayouts({trace,stageName:"kitchen runs",rebuild:room?rebuild:undefined,portfolio, candidates: candidates(), effort, evaluate({ runs: sourceRuns, family, variant, storage, base, shelf, extension, aisle:extensionAisle, move }) {
    if (!sourceRuns) {
      fitted ??= reviewFittedKitchen(envelope,fittedCabinets,[cadFridge,cadHob,sink],doorZones,fittedRoute);
      fittedNeedsReview = !fitted?.verified;
      return fitted?.verified ? { key:family,score:extension?995+lengthOf(extension)/10000:shelf?985:storage?990:1000,
        value:{caseName:family,retained:true,extension,aisle:extensionAisle??fitted.aisle,inferredFridgeSide:fitted.inferredFridgeSide,storage,base,shelf} } : { reason: "fitted access review" };
    }
    if (hobNote && !room && !sourceRuns.some(run => run.side === "top")) return { reason: "documented hob wall" };
    if (sink && !sourceRuns.some(run => (room || run.side !== "top") && containsBox(run, sink.bounds))) return { reason: "fixed sink location" };
    const accesses = sourceRuns.map(run => accessFor(run, sourceRuns, envelope, depth, !room));
    if (accesses.some(access => !access || !insideRoom(room, access.bounds) ||
      intersectsWall(access.bounds) || obstacles.some(item => overlaps(item.bounds, access.bounds)))) return { reason: "work aisle" };
    if (sourceRuns.some(run => !insideRoom(room, inset(run, 19)))) return { reason: "cabinet outside room" };
    const aisle = Math.min(...accesses.map(access => access.aisle));
    const total = sourceRuns.reduce((sum, run) => sum + lengthOf(run), 0);
    const signature = sourceRuns.map(run => [run.side, ...spanOf(run)].join(":")).sort().join("|");
    if (room) {
      if (!routeResults.has(signature)) routeResults.set(signature, route(sourceRuns, accesses));
      if (!routeResults.get(signature)) return { reason: "connected work route" };
      let hasStations=false;
      const canReach=appliances=>{
        hasStations=true;
        return route(sourceRuns,stationAccess(sourceRuns,appliances));
      };
      const searchStations=compact=>applianceStations(sourceRuns,depth,sink,cadHob??linked.hob,cadFridge??linked.fridge,
        variant,windows,linked.tall??[],move,canReach,compact);
      const stations=searchStations(false) ?? searchStations(true);
      if (!stations) return { reason: hasStations ? "disconnected appliance access" : "appliance stations" };
      const score = Math.min(total, 6800) / 48 + Math.max(0,total-6800) / 120 + Math.min(aisle, 1750) / 30 + stations.score
        - (aisle > 2350 && family === "Parallel runs" ? 9 : 0);
      return { key: signature, score, value: { caseName: family, aisle, runs: sourceRuns, depth, counterHeight,
        stations, sink, cadHob, cadFridge } };
    }
    const sides = sourceRuns.filter(run => run.side !== "top");
    const topRun = sourceRuns.find(run => run.side === "top");
    const { runs, units: tallUnits } = annotatedUnits(drawing, envelope, sides);
    const sinkRun = sink && runs.find(run => containsBox(run, sink.bounds));
    if (sink && !sinkRun) return { reason: "sink outside remaining runs" };
    const hobRun = topRun ?? runs.find(run => run.side !== sinkRun?.side) ?? runs[0];
    let hob = null;
    if (topRun && hobNote) hob = documentedHob(drawing, topRun, hobOffset);
    else if (hobOffset != null) {
      const along = spanOf(hobRun)[0] + hobOffset;
      const area = station(hobRun, along, 650, depth);
      if (containsBox(hobRun, area) && (!sink || !overlaps(inset(area, -75), sink.bounds))) {
        const [x, y] = centre(area);
        hob = { x, y, side: hobRun.side };
      }
    }
    const score = total / 43 + Math.min(aisle, 1620) / 26 + tallUnits.length * 50 +
      (hob ? 120 : 0) - (topRun && !hobNote ? 35 : 0) + (runs[0]?.side === "right" ? .01 : 0);
    return { key: signature, score, value: { envelope, depth, counterHeight, runs, topRun, tallUnits, caseName: family, sink,
      sinkRun: sinkRun?.side, hob, hobRequested: hobOffset != null || hobNote, aisle } };
  } });
  return { ...result, fittedNeedsReview };
}

export function kitchenLayout(drawing, envelope, options = {}) {
  const { options: layouts } = searchKitchenLayouts(drawing, envelope, options);
  return layouts[options.alternative] ?? layouts[0] ?? null;
}

function linkedPlanEvidence(drawing, detailDrawing, room, effort) {
  if (!detailDrawing || !drawing || !room?.bounds) return {};
  const envelope = kitchenEnvelope(detailDrawing);
  const layout = kitchenLayout(detailDrawing, envelope, { effort, preserveElevation: true });
  const floorSink = fixedFixture(drawing, room.bounds, isSink);
  if (!layout?.sink || !floorSink) return {};
  const [ox, oy] = centre(envelope);
  const [fx, fy] = centre(room.bounds);
  const width = envelope.maxX - envelope.minX, depth = envelope.maxY - envelope.minY;
  const floorWidth = room.bounds.maxX - room.bounds.minX, floorDepth = room.bounds.maxY - room.bounds.minY;
  const discrepancy = (w, d) => Math.max(Math.abs(w - floorWidth), Math.abs(d - floorDepth));
  const rotations = [([x, y]) => [x, y], ([x, y]) => [-y, x], ([x, y]) => [-x, -y], ([x, y]) => [y, -x]];
  const alignments = rotations.flatMap((rotate, i) => {
    const error = i % 2 ? discrepancy(depth, width) : discrepancy(width, depth);
    if (error > 120) return [];
    const world = ([x, y]) => {
      const [u, v] = rotate([x - ox, y - oy]);
      return [u + fx, v + fy];
    };
    const [x, y] = world(layout.sink.point);
    return [{ world, error: Math.hypot(x - floorSink.point[0], y - floorSink.point[1]) }];
  }).sort((a, b) => a.error - b.error);
  const [best, next] = alignments;
  if (!best || best.error > 135 || next && next.error - best.error < 110) return {};
  const projectBounds = bounds => pathBounds({ points: [best.world([bounds.minX, bounds.minY]), best.world([bounds.maxX, bounds.maxY])] });
  const tall = layout.tallUnits.map(unit => ({ ...unit, bounds: projectBounds(unit.bounds) }));
  if (layout.hob && layout.topRun) {
    const area = station(layout.topRun, layout.hob.x, 600, Math.min(500, layout.depth - 70), 50);
    if (containsBox(layout.topRun, area)) {
      return { fridge: tall.find(unit => unit.kind === "fridge"), tall: tall.filter(unit => unit.kind !== "fridge"),
        hob: { bounds: projectBounds(area) } };
    }
  }
  return { fridge: tall.find(unit => unit.kind === "fridge"), tall: tall.filter(unit => unit.kind !== "fridge") };
}

export function kitchenForRoom({ drawing, detailDrawing, room, openings = [], reviews = {}, wallHeight = 3048, brief = {}, alternative = 0, alternativeCache, discreteSolve, effort, trace } = {}) {
  const linked = linkedPlanEvidence(drawing, detailDrawing, room, effort);
  const cacheKey="kitchen:"+room?.id+":"+effort;
  const search=alternativeCache?.get(cacheKey) ?? searchKitchenLayouts(drawing, room?.usable === false ? null : room?.bounds,
    { room, openings, reviews, effort, discreteSolve, trace, depth: brief.cabinetDepth, counterHeight: brief.counterHeight ?? 865, linked });
  alternativeCache?.set(cacheKey,search);
  const {options,checked,fittedNeedsReview,selection,refined}=search;
  const alternatives = options.map(layout => {
    if (layout.retained) return layout.caseName;
    const sides = [...new Set(layout.runs.map(run => run.side))];
    const split = layout.runs.length > sides.length ? " · split wall run" : "";
    return `${layout.caseName} · ${sides.join(" + ")}${split}`;
  });
  const selected = options[alternative] ?? options[0];
  if (!selected) return { parts: [], alternatives, checked,
    condition: fittedNeedsReview ? "Fitted CAD kitchen needs clearance review" : "Kitchen layout needs review",
    notes: fittedNeedsReview ? ["CAD sink, cooktop, refrigerator and base cabinets stay in their measured positions.",
      "Review circulation and appliance access before specifying any cabinetry changes."]
      : ["No complete kitchen arrangement passed the room and clearance checks."] };
  if (selected.retained) {
    const {storage,base}=selected;
    const lift=1470, height=storage==="Open shelf"?42:480;
    const parts=storage && wallHeight>=lift+height ? [{
      id:`residential:${room.id}:kitchen-upper:${storage==="Open shelf"?"open":"closed"}`,
      role:"kitchen-upper",label:storage,position:centre(base),lift,
      size:[base.maxX-base.minX,height,base.maxY-base.minY],material:"wood",
      quote:{name:storage,kind:"cabinetry",quantity:1,unit:"each",evidence:"Check mounting and existing upper cabinetry on site."}
    }] : [];
    if (selected.extension) {
      const box=selected.extension;
      parts.push({id:`residential:${room.id}:prep-extension`,role:"kitchen-counter",label:selected.caseName,
        position:centre(box),bounds:box,size:[box.maxX-box.minX,brief.counterHeight??865,box.maxY-box.minY],
        lift:0,material:"wood",quote:{name:selected.caseName,kind:"cabinetry",quantity:1,unit:"each",
          evidence:"Freestanding prep unit with a checked standing area."}});
    }
    if (selected.shelf && parts.length) {
      const shelf = selected.shelf;
      parts.push({...parts[0], id:parts[0].id+"-shelf", label:"Open shelf", position:centre(shelf),
        size:[shelf.maxX-shelf.minX,42,shelf.maxY-shelf.minY],
        quote:{...parts[0].quote,name:"Open shelf"}});
    }
    return {parts,alternatives,checked,selection,refined,condition:"Fitted CAD kitchen",
      notes:["CAD sink, cooktop, refrigerator and base cabinets stay in their measured positions.",
        `${Math.round(selected.aisle)} mm minimum aisle measured at the retained appliances.`,
        ...(selected.inferredFridgeSide?["The refrigerator approach uses the side with a verified route. Confirm door orientation on site."]:[]),
        ...(storage?["Confirm wall mounting and existing upper cabinetry before installing the proposed storage."]:[])]};
  }
  const { stations, sink, cadHob, cadFridge, aisle, counterHeight } = selected;
  const parts = [];
  function add(role, label, bounds, material, height, details = {}) {
    const [x, y] = centre(bounds);
    const size = [bounds.maxX - bounds.minX, height, bounds.maxY - bounds.minY];
    parts.push({ id: `residential:${room.id}:${role}:${details.key ?? bounds.side}`, role, label, bounds, material,
      position: [x, y], size, lift: details.lift ?? 0, primitives: details.primitives,
      quote: { name: label, kind: details.kind ?? "cabinetry", quantity: details.quantity ?? 1,
        unit: details.unit ?? "each", evidence: "Concept allowance from a checked kitchen layout." } });
  }
  for (const run of selected.runs) {
    const spans = [stations.fridge, ...stations.tall.map(unit => unit.bounds)].filter(bounds => bounds.side === run.side)
      .reduce((spans, bounds) => subtractSpan(spans, spanOf(bounds)), [spanOf(run)]);
    const frame = wallSides[run.side];
    for (const [low, high] of spans.filter(([a, b]) => b - a > 45)) {
      const bounds = strip(run.side, room.bounds[frame.edge], low, high, 0, selected.depth);
      const width = bounds.maxX - bounds.minX, depth = bounds.maxY - bounds.minY;
      const runLength = (high - low) / 1000;
      const cutout = stations.water.side === run.side && containsBox(bounds, stations.water) ? stations.water : null;
      const surfaces = cutout ? [
        { ...bounds, maxX: cutout.minX }, { ...bounds, minX: cutout.maxX },
        { ...bounds, minX: cutout.minX, maxX: cutout.maxX, maxY: cutout.minY },
        { ...bounds, minX: cutout.minX, maxX: cutout.maxX, minY: cutout.maxY }
      ] : [bounds];
      const solidSurfaces = surfaces.filter(box => box.maxX > box.minX && box.maxY > box.minY);
      const [x, y] = centre(bounds);
      const surfaceBoxes = (height, bottom) => solidSurfaces.map(box => {
        const [cx, cy] = centre(box);
        return { size: [box.maxX - box.minX, height, box.maxY - box.minY], offset: [cx - x, bottom + height / 2, y - cy] };
      });
      const cabinetTop = counterHeight - 29, cabinetBodyTop = cutout ? counterHeight - 141 : cabinetTop;
      const bodyHeight = cabinetBodyTop - 90;
      add("kitchen-base", "Base cabinets", bounds, "wood", cabinetTop,
        { key: run.side + "-" + Math.round(low), quantity: runLength, unit: "m",
          primitives: [{ size: [width - 8, 90, depth - 12], material: "dark" },
            { size: [width, bodyHeight, depth], offset: [0, 90 + bodyHeight / 2, 0] },
            ...(cutout ? surfaceBoxes(cabinetTop - cabinetBodyTop, cabinetBodyTop) : [])] });
      add("kitchen-worktop", "Worktop", bounds, "stone", 29, { key: run.side + "-" + Math.round(low),
        lift: cabinetTop, quantity: runLength, unit: "m", primitives: surfaceBoxes(29, 0) });
    }
  }
  if (!cadFridge) add("kitchen-fridge", "Refrigerator", stations.fridge, "metal", Math.min(1810, wallHeight - 100), { kind: "appliance" });
  if (!cadHob) add("kitchen-hob", "Cooktop", stations.hob, "dark", 12, { lift: counterHeight, kind: "appliance" });
  if (!sink) add("kitchen-sink", "Kitchen sink", stations.water, "metal", 145, { lift: counterHeight - 141, kind: "fixture",
    primitives: conceptSink(stations.water) });
  for (const unit of stations.tall) add("kitchen-tall", unit.kind === "pantry" ? "Pantry unit" : "Crockery unit", unit.bounds,
    "wood", Math.min(unit.height, wallHeight - 40), { key: unit.kind });
  const notes = [`${Math.round(aisle)} mm cabinet aisle, with a clear prep surface of ${Math.round(stations.prep)} mm.`,
    sink ? "CAD sink retained on its measured footprint." : "Confirm water and waste connections at the proposed sink."];
  if (stations.compact) notes.push("Compact appliance sizes are assumed. Confirm models, installation and service clearances.");
  if (linked.hob || linked.fridge || linked.tall?.length) notes.push("Appliance and tall cabinet positions follow the aligned kitchen detail.");
  else if (detailDrawing) notes.push("Confirm detail alignment on the floor plan before transferring its cabinet positions.");
  return { parts, notes, condition: selected.caseName, alternatives, selection, refined, checked };
}

function conceptSink(bounds) {
  const width = bounds.maxX - bounds.minX, depth = bounds.maxY - bounds.minY;
  return [
    {size: [width - 20, 12, depth - 20]},
    ...[-1, 1].flatMap(side => [
      { size: [23, 145, depth], offset: [side * (width - 23) / 2, 72.5, 0] },
      { size: [width - 46, 145, 23], offset: [0, 72.5, side * (depth - 23) / 2] }
    ])
  ];
}

export const kitchenLights = {
  daylight: { label: "Natural daylight", sun: 3.1, ambient: 1.55, tint: 0xfff0d4, interior: 0 },
  overcast: { label: "Overcast", sun: .9, ambient: 2.2, tint: 0xdceaff, interior: 0 },
  warm: { label: "Warm evening", sun: .65, ambient: .95, tint: 0xffce9e, interior: 33 },
  night: { label: "Night · warm fixtures", sun: .15, ambient: .55, tint: 0xabc7ff, interior: 57 }
};

export function kitchenSchemes(layout) {
  return layout ? interiorSchemes.map(style => ({ ...style, layout })) : [];
}

export const kitchenBriefOptions = {
  direction: { "": "Any direction", warm: "Warm and natural", soft: "Soft colour", light: "Light and understated", dramatic: "Dark and dramatic" },
  cabinetry: { "": "Any finish", timber: "Timber veneer", painted: "Painted fronts" }
};

export function rankKitchenSchemes(layout, brief = {}) {
  if (!Number.isFinite(layout?.aisle) || layout.aisle < minimumAisle) return [];
  return kitchenSchemes(layout).map(scheme => {
    const fields = ["direction", "cabinetry"].filter(field => brief[field] && brief[field] === scheme[field]);
    return { ...scheme, score: fields.includes("direction") * 2 + fields.includes("cabinetry"),
      matched: fields.map(field => kitchenBriefOptions[field][brief[field]]) };
  }).sort((a, b) => b.score - a.score);
}

const timber = (label, map, swatch) => ({ label, map, swatch, color: 0xfffaf3, grain: true });
const cabinetry = {
  oak: timber("Natural oak", "oak", 0xa67349),
  europeanWalnut: timber("European walnut", "europeanWalnut", 0x79513a),
  ash: timber("Light ash", "ash", 0xcbbba3),
  cherry: timber("Warm cherry", "cherry", 0xbc7750),
  blackOak: timber("Black oak", "blackOak", 0x3a3530),
  bamboo: timber("Bamboo", "bamboo", 0xd6b679),
  smokedWalnut: { ...premiumFinish("smokedWalnut"), grain: true },
  silverOak: { ...premiumFinish("silverOak"), grain: true },
  teak: { ...premiumFinish("teak"), grain: true },
  cream: { label: "Painted warm white", map: "plaster", color: 0xe7dbc6 },
  sage: { label: "Painted sage", map: "plaster", color: 0x697b6d },
  graphite: { label: "Painted graphite", map: "plaster", color: 0x34383a }
};

export const kitchenFinishOptions = {
  upper: cabinetry,
  base: cabinetry,
  worktop: {
    stone: { label: "Honed pale marble", map: "stone", color: 0xe4d9c5 },
    terrazzo: { label: "Warm terrazzo", map: "terrazzo", color: 0xefebe3 },
    granite: { label: "Speckled granite", map: "granite", color: 0xb8b4ad },
    travertine: premiumFinish("travertine"),
    creamMarble: premiumFinish("creamMarble")
  },
  backsplash: {
    vertical: { label: "Vertical white tile", map: "backsplash" },
    square: { label: "Rounded square ceramic", map: "squareCeramic" },
    mosaic: { label: "Marble mosaic", map: "mosaic" },
    travertine: premiumFinish("travertine"),
    terracotta: premiumFinish("terracotta")
  },
  hardware: {
    black: { label: "Satin black", color: 0x302c29 },
    brass: { label: "Aged brass", color: 0xb09261 },
    nickel: { label: "Brushed nickel", color: 0xa4a69f },
    bronze: { label: "Aged bronze", color: 0x68523a }
  }
};

export function kitchenFinishes(scheme, edits = {}) {
  const material = zone => {
    const id = edits?.[zone];
    return Object.hasOwn(kitchenFinishOptions[zone], id) ? { ...kitchenFinishOptions[zone][id], id } : null;
  };
  const defaultFront = { map: scheme.maps.front, grain: scheme.grain,
    color: scheme.grain ? premiumSurfaces[scheme.maps.front]?.color ?? 0xfffaf3 : scheme.finishes.front };
  const worktop = material("worktop");
  return {
    ...scheme, upperFinish: material("upper") ?? defaultFront, baseFinish: material("base") ?? defaultFront,
    maps: { ...scheme.maps, worktop: worktop?.map ?? scheme.maps.worktop,
      backsplash: material("backsplash")?.map ?? scheme.maps.backsplash },
    finishes: { ...scheme.finishes, counter: worktop?.color ?? scheme.finishes.counter,
      handle: material("hardware")?.color ?? scheme.finishes.handle }
  };
}
