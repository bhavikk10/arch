import { layoutBudget, searchLayouts } from "./layout-search.js";
import { furnitureTargets, measureVisibility, sightlineVolumes } from './living-layout-evaluation.js';
import { coordinatedMode, resolveDesignBrief, rankDesignCases, designAssetChoices } from './coordinated-design.js';
import { amberLayoutMode, planAmberLayouts, reviewAmberLayout } from './amber-layouts.js';
import {applyAmber} from './amber-case.js';
import { getLibraryAsset } from "./asset-library.js";
import { furnitureFamily } from "./furniture-domains.js";
import { fitsFloor, openingGeometry, perimeter } from "./room-spatial.js";
import { centre, distance } from "./furniture-geometry.js";
import { findLivingTvCandidates } from "./living-design.js";
import { openingHeightIssue } from "./openings.js";
import { livingCatalogue } from "./studio-assets.js";

const radians = Math.PI / 180;
const walkWidth = 800;
const chairPullout = furnitureFamily({role:"dining-chair"}).operation.pullbackMm;
const sampleStep = 125;
const plus = (point, vector, amount = 1) => point.map((value, index) => value + vector[index] * amount);
const difference = (a, b) => a.map((value, index) => value - b[index]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const normalize = vector => vector.map(value => value / (Math.hypot(...vector) || 1));
const rightOf = ([x, y]) => [-y, x];
const angleOf = ([x, y]) => (Math.round(Math.atan2(x, -y) / radians * 1000) / 1000 + 360) % 360;
const frontOf = angle => [Math.sin(angle * radians), -Math.cos(angle * radians)];
const spanX = bounds => bounds.maxX - bounds.minX;
const spanY = bounds => bounds.maxY - bounds.minY;
const validPoint = point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
const livingUse = /\b(?:living|lounge|drawing room|sitting room)\b/i;
const diningUse = /\b(?:dining|dinette)\b/i;
const diningChair = item => item.seatStyle === "dining" || /\bdining\b/i.test(item.kind) || /:chair:/.test(item.id);
const armchair = item => /armchair|lounge chair/.test(item.kind) || item.kind === "chair" && !diningChair(item);
const floorObject = item => !/^(?:wall|door|window|rug|art|lighting|decoration|curtain|ceiling fan)$/.test(item.kind);

function rectangle(position, width, depth, front = [0, -1]) {
  return { position, width, depth, front, right: rightOf(front) };
}

function footprint(part) {
  return rectangle(part.position, part.size[0], part.size[2], frontOf(part.angle ?? 0));
}

function fromCad(item) {
  const accurate = item.size?.width > 0 && item.size?.depth > 0 && Number.isFinite(item.angle);
  const position = validPoint(item.modelCenter) ? item.modelCenter : centre(item.bounds);
  if (accurate) return rectangle(position, item.size.width, item.size.depth, frontOf(item.angle + 180));
  return rectangle(position, Math.max(1, spanX(item.bounds)), Math.max(1, spanY(item.bounds)));
}

function overlaps(a, b, clearance = 0) {
  const delta = difference(a.position, b.position);
  const extent = (shape, axis) => (Math.abs(dot(axis, shape.right)) * shape.width +
    Math.abs(dot(axis, shape.front)) * shape.depth) / 2;
  return [a.right, a.front, b.right, b.front].every(axis =>
    Math.abs(dot(axis, delta)) < extent(a, axis) + extent(b, axis) + clearance - .01);
}

function pointDistance(point, shape) {
  const delta = difference(point, shape.position);
  return Math.hypot(Math.max(0, Math.abs(dot(delta, shape.right)) - shape.width / 2),
    Math.max(0, Math.abs(dot(delta, shape.front)) - shape.depth / 2));
}

function corridorGrid(room, doors, existing, allowNarrowThreshold = false, walkWidth = 800, sampling = 1) {
  const radius = walkWidth / 2;
  const step = Math.max(sampleStep, Math.max(spanX(room.bounds), spanY(room.bounds)) / 110) / sampling;
  const offsets = Array.from({ length: 12 }, (_, i) => frontOf(i * 30).map(value => value * radius));
  const columns = Math.floor(spanX(room.bounds) / step) + 1;
  const rows = Math.floor(spanY(room.bounds) / step) + 1;
  const count = rows * columns;
  const points = Array.from({ length: count }, (_, index) => [room.bounds.minX + (index % columns) * step,
    room.bounds.minY + Math.floor(index / columns) * step]);
  const fitsWidth = point => room.contains(point) && offsets.every(offset => room.contains(plus(point, offset))) &&
    existing.every(shape => pointDistance(point, shape) >= radius);
  const floor = points.map(fitsWidth);
  const edges=points.map((point,index)=>{
    if (!floor[index]) return [];
    const x=index%columns;
    const neighbours=[x>0?index-1:-1,x<columns-1?index+1:-1,index-columns,index+columns];
    for (const dx of [-1,1]) if (x+dx>=0&&x+dx<columns) neighbours.push(index+dx-columns,index+dx+columns);
    return neighbours.flatMap(next=>{
      if (!floor[next]) return [];
      const midpoint=plus(point,difference(points[next],point),.5);
      return fitsWidth(midpoint) ? [{next,midpoint}] : [];
    });
  });
  const wallAnchors = doors.map(door => points.flatMap((point, index) => {
    const delta = difference(point, door.center);
    const depth = dot(delta, door.inward);
    const sideways = Math.abs(dot(delta, rightOf(door.inward)));
    return floor[index] && (allowNarrowThreshold || door.span >= walkWidth) && depth >= radius * .6 && depth <= radius + door.thickness / 2 + step * 1.5 &&
      sideways <= (allowNarrowThreshold ? Math.max(0,(door.span - walkWidth) / 2)+step*1.3 : (door.span - walkWidth) / 2 + step * .55) ? [{ index, depth }] : [];
  }).sort((a, b) => a.depth - b.depth));
  return (solids, access, requireDoors = true, issues) => {
    const anchors = requireDoors ? wallAnchors : [];
    const missing = (sets, targets, reason) => {
      if (!issues) return sets.some(set => !set.length);
      sets.forEach((set, index) => {
        if (!set.length) issues.push({ ...targets[index], reason });
      });
      return sets.some(set => !set.length);
    };
    const doorTargets = requireDoors && issues ? doors.map(door => ({
      label: door.portalRole ?? "Door approach", position: door.center
    })) : [];
    if (missing(anchors, doorTargets, "No approach samples in the room boundary")) return null;
    const free = index => floor[index] && solids.every(shape => pointDistance(points[index], shape) >= radius);
    const open = points.map((_, index) => free(index));
    const ends = anchors.map(anchor => {
      const clear = anchor.filter(({ index }) => open[index]);
      return clear.filter(({ depth }) => depth < clear[0].depth + step * .8).map(({ index }) => index);
    });
    if (missing(ends, doorTargets, "Furniture leaves no full-width approach sample")) return null;
    const stops = access.map(({ target, limit, minimum = 0 }) => points.flatMap((point, index) => {
      const gap = distance(point, target);
      return open[index] && gap <= limit && gap >= minimum ? [index] : [];
    }));
    const activityTargets = issues ? access.map(stop => ({
      label: stop.label ?? "Activity access", position: stop.target
    })) : [];
    if (missing(stops, activityTargets, "No full-width activity access sample")) return null;
    const seed = ends[0] ?? (stops.length ? [stops[0][0]] : [open.indexOf(true)]);
    if (seed[0] < 0) return null;
    const previous = new Int32Array(count).fill(-2);
    const queue = [...seed];
    seed.forEach(index => { previous[index] = -1; });
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const index = queue[cursor];
      for (const {next,midpoint} of edges[index]) {
        if (!open[next] || previous[next] !== -2) continue;
        if (solids.some(shape => pointDistance(midpoint, shape) < radius)) continue;
        previous[next] = index;
        queue.push(next);
      }
    }
    const targetSamples = [...ends.slice(1), ...stops];
    const destinations = targetSamples.map(anchor => anchor.find(index => previous[index] >= -1));
    if (issues) {
      const targets = [...doorTargets.slice(1), ...activityTargets];
      destinations.forEach((endpoint, index) => {
        if (endpoint !== undefined) return;
        let gap = Infinity;
        let reachablePoint, targetSample;
        for (const sample of targetSamples[index]) for (const reachable of queue) {
          const separation = distance(points[sample], points[reachable]);
          if (separation >= gap) continue;
          gap = separation;
          reachablePoint = points[reachable];
          targetSample = points[sample];
        }
        issues.push({ ...targets[index], reason: "Disconnected from entry", reachablePoint, targetSample });
      });
    }
    if (destinations.some(index => index === undefined)) return null;
    const finish = destinations[Math.max(0, ends.length - 2)] ?? seed[0];
    const trace = endpoint => {
      const path = [];
      for (let current = endpoint; current >= 0; current = previous[current]) path.push(points[current]);
      return path.reverse();
    };
    return { path:trace(finish), paths:destinations.map(trace), accessible: queue.map(index => points[index]) };
  };
}

function partFactory(room) {
  return (role, label, position, size, details = {}) => ({
    id: `residential:${room.id}:${details.key ?? role}`, role, label, position, size, material: "wood", shape: "box",
    ...Object.fromEntries(Object.entries(details).filter(([key]) => key !== "key")),
    quote: { name: label, kind: "furniture", quantity: 1, unit: "each", evidence: `Concept placement within ${room.label ?? room.kind} CAD floor boundary.`, ...details.quote }
  });
}

function assetSize(id) {
  const { width, height, depth } = getLibraryAsset(id).size;
  return [width * 1000, height * 1000, depth * 1000];
}

function chairSweep(part, outward) {
  const current = footprint(part);
  return rectangle(plus(current.position, outward, chairPullout / 2), current.width, current.depth + chairPullout, outward);
}

function arrangementSpace(room, doors, windows, existing, allowNarrowThreshold = false, clearance = {}) {
  const doorZones = doors.map(door => {
    const depth = Math.min(1160, Math.max(880, door.span));
    return rectangle(plus(door.center, door.inward, depth / 2), door.span + 120, depth, door.inward);
  });
  const glazed = windows.map(window => rectangle(plus(window.center, window.inward, 125), window.span + 100, 420, window.inward));
  const fits = (shape, solids = [], clearance = 35) => fitsFloor(room, shape) &&
    ![...existing, ...solids, ...doorZones].some(other => overlaps(shape, other, clearance));
  const minimum=Math.max(600,Number(clearance.minimumMm)||800);
  const preferred=Math.max(minimum,Number(clearance.preferredMm)||800);
  const widths=[...new Set([preferred,...(clearance.strict?[]:[700,minimum].filter(w=>w>=minimum&&w<preferred))])];
  const grids=new Map();
  const grid = widthMm => {
    if(!grids.has(widthMm))grids.set(widthMm,corridorGrid(room,doors,existing,allowNarrowThreshold,widthMm));
    return grids.get(widthMm);
  };
  function walk(...args){
    for(const widthMm of widths){
      const route=grid(widthMm)(...args);
      if(route)return {...route,widthMm,tight:widthMm<preferred};
    }
    return null;
  }
  function inspectRoute(solids, access, sampling = 1) {
    const widthMm = widths.at(-1);
    const issues = [];
    const probe = sampling === 1 ? grid(widthMm) :
      corridorGrid(room, doors, existing, allowNarrowThreshold, widthMm, sampling);
    const route = probe(solids, access, true, issues);
    return { widthMm, connected: Boolean(route), issues, paths: route?.paths ?? [] };
  }
  return {fits,doorZones,glazed,walk,inspectRoute,minimum:widths.at(-1),preferred};
}

function axisFrame(position, inward) {
  const right = rightOf(inward);
  return (across, forward) => plus(plus(position, right, across), inward, forward);
}

function diningLayouts({ room, part, space, preferred, drawnTable, walls, openPlan }) {
  const compact = Math.min(spanX(room.bounds), spanY(room.bounds)) < 4200;
  const tables = drawnTable ? [{ id: null, size: [drawnTable.width, 750, drawnTable.depth], position: drawnTable.position,
    axes: [drawnTable.front], round: drawnTable.round }] : [
    { id: "dining_table", size: compact ? [1420, 750, 790] : [1650, 760, 880], round: false },
    { id: "round_wooden_table_01", size: compact ? [1050, 750, 1050] : [1230, 760, 1230], round: true }
  ];
  const orientations = [[0, -1], [1, 0], ...walls.map(wall => wall.inward)].filter((axis, index, all) =>
    all.findIndex(other => Math.abs(dot(other, axis)) > .995) === index);
  const positions = [preferred];
  for (const shiftX of [-.28, -.16, -.08, 0, .08, .16, .28]) for (const shiftY of [-.28, -.16, -.08, 0, .08, .16, .28]) {
    if (shiftX || shiftY) positions.push([preferred[0] + shiftX * spanX(room.bounds), preferred[1] + shiftY * spanY(room.bounds)]);
  }
  const groups = [];
  for (const table of tables) for (const position of table.position ? [table.position] : positions) for (const axis of table.axes ?? (table.round ? orientations.slice(0, 1) : orientations)) {
    const tableShape = rectangle(position, table.size[0], table.size[2], axis);
    if (!drawnTable && !space.fits(tableShape)) continue;
    const at = axisFrame(position, axis);
    const key = table.round ? "round" : "long";
    const [chairWidth, chairHeight, chairDepth] = assetSize("dining_chair_02");
    const chairLocations = table.round
      ? [[-table.size[0] / 2, 0, -1, 0], [table.size[0] / 2, 0, 1, 0], [0, -table.size[2] / 2, 0, -1], [0, table.size[2] / 2, 0, 1]]
      : [[-table.size[0] * .23, -table.size[2] / 2, 0, -1], [table.size[0] * .23, -table.size[2] / 2, 0, -1],
        [-table.size[0] * .23, table.size[2] / 2, 0, 1], [table.size[0] * .23, table.size[2] / 2, 0, 1]];
    const chairs = chairLocations.map(([x, y, rx, fy], index) => {
      const outward = plus(rightOf(axis).map(value => value * rx), axis, fy);
      const point = plus(at(x, y), outward, chairDepth / 2 + 30);
      const chair = part("dining-chair", "Timber dining chair", point, [chairWidth, chairHeight, chairDepth], {
        key: `dining-chair-${index + 1}`, assetId: "dining_chair_02", angle: angleOf(outward.map(value => -value))
      });
      return { chair, sweep: chairSweep(chair, outward) };
    });
    const sweeps = chairs.map(({ sweep }) => sweep);
    if (sweeps.some((shape, index) => !space.fits(shape, sweeps.slice(0, index), 15))) continue;
    const tablePart = drawnTable ? [] : [part("dining-table", table.round ? "Round dining table" : "Four-seat dining table", position, table.size,
      { assetId: table.id, angle: angleOf(axis) })];
    groups.push({ kind: "dining", signature: key, reference: position, orientation: angleOf(axis),
      label: table.round ? "Round dining group" : "Rectangular dining group", target: { target: position, minimum: 1050, limit: 2110 },
      parts: [...tablePart, ...chairs.map(({ chair }) => chair)], solids: [...(drawnTable ? [] : [tableShape]), ...sweeps],
      score: 10 - distance(position, preferred) / (openPlan ? 660 : 1000) + Number(!table.round) * .2 });
  }
  return groups.sort((a, b) => b.score - a.score);
}

function onWall(wall, projection, width) {
  return projection - width / 2 >= 0 && projection + width / 2 <= wall.length &&
    [-.5, -.25, 0, .25, .5].every(fraction => wall.supported(plus(wall.a, wall.tangent, projection + width * fraction)));
}

function sofaFocalWalls(walls, position, front, { width=1560, minimumDistance=2550, offsets=[0] } = {}) {
  return walls.flatMap(wall => {
    if (dot(front, wall.inward) > -.94) return [];
    const delta = difference(position, wall.a);
    const throwDistance = dot(delta, wall.inward);
    const projection = dot(delta, wall.tangent);
    return throwDistance >= minimumDistance && throwDistance <= 5100
      ? offsets.filter(offset=>onWall(wall,projection+offset,width)).map(offset=>({
        ...wall, point:plus(wall.a,wall.tangent,projection+offset),throwDistance
      })) : [];
  }).sort((a, b) => Math.abs(a.throwDistance - 3300) - Math.abs(b.throwDistance - 3300));
}

function mediaWall(parts, space, focal, add, { compact = false } = {}) {
  const scale = compact ? .73 : 1;
  const shapes = parts.map(footprint);
  for (const wall of focal) {
    const console = add("media-console", "Timber media console", plus(wall.point, wall.inward, 220*scale), [1540*scale, 455, 350*scale], {
      angle: angleOf(wall.inward), primitives: [
        { name: "Recessed base", material: "metal", offset: [0, 39, 0], size: [1390, 78, 290] },
        { name: "Console case", offset: [0, 260, 0], size: [1540, 363, 350] },
        { name: "Left door", offset: [-384, 260, 178], size: [753, 331, 12] },
        { name: "Right door", offset: [384, 260, 178], size: [753, 331, 12] },
        { name: "Stone top", material: "stone", offset: [0, 440, 0], size: [1550, 30, 354] }
      ].map(piece=>({...piece,size:[piece.size[0]*scale,piece.size[1],piece.size[2]*scale],offset:[piece.offset[0]*scale,piece.offset[1],piece.offset[2]*scale]})), quote: { evidence: `Supported focal wall ${wall.id ? `CAD ${wall.id}` : "at the measured room edge"}.` }
    });
    const shape = footprint(console);
    if (!space.fits(shape, shapes, 100) || space.glazed.some(opening => overlaps(shape, opening))) continue;
    const screen = add("television", "Wall-mounted screen", plus(wall.point, wall.inward, 55), [1270*scale, 730*scale, 56], {
      material: "metal", angle: angleOf(wall.inward), lift: 760,
      primitives: [
        { name: "Deep bezel", material: "dark", offset: [0, 365, 0], size: [1270, 730, 54] },
        { name: "Screen face", material: "dark", offset: [0, 365, 27], size: [1252, 708, 4] }
      ].map(piece=>({...piece,size:[piece.size[0]*scale,piece.size[1]*scale,piece.size[2]],offset:[piece.offset[0],piece.offset[1]*scale,piece.offset[2]]})), quote: { optional: true, evidence: "Screen sightline aligned with the proposed sofa." }
    });
    return [console, screen];
  }
  return [];
}

function livingLayouts({ room, part, space, preferred, walls, openPlan, brief, wallHeight, presentation, smaller = false }) {
  const compact = openPlan || Math.min(spanX(room.bounds), spanY(room.bounds)) < 3900;
  const styled = presentation && presentation !== "current";
  const sofaId = smaller ? livingCatalogue.sofa[0] :
    styled && !compact ? "interior_25866" : livingCatalogue.sofa[Number(!compact && ["detailed", "premium"].includes(brief.budget))];
  const sofaSize = room.suggestedLounge ? [1320, 780, 670] : assetSize(sofaId);
  const armchairId = livingCatalogue.armchair[0];
  const armchairSize = assetSize(armchairId);
  const sites = walls.flatMap(wall => {
    const reach = sofaSize[0] / 2 + 110;
    const towardLabel = Math.max(reach, Math.min(wall.length - reach, dot(difference(preferred, wall.a), wall.tangent)));
    const offsets = [towardLabel, wall.length * .26, wall.length / 2, wall.length * .74];
    return [...new Set(offsets.map(value => Math.round(value)))].flatMap(projection => {
      if (!onWall(wall, projection, sofaSize[0] + 140)) return [];
      const point = plus(wall.a, wall.tangent, projection);
      return [{ wall, position: plus(point, wall.inward, sofaSize[2] / 2 + 130), front: wall.inward }];
    });
  });
  const cardinal = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  if (openPlan || sites.length < 3) {
    for (const front of cardinal) for (const offset of [0, -650, 650]) {
      sites.push({ position: plus(plus(preferred, front, -950), rightOf(front), offset), front });
    }
  }

  const groups = [];
  for (const { wall, position, front } of sites) {
    const at = axisFrame(position, front);
    const compactUpholstery = room.suggestedLounge ? [
      { name: "Oak plinth", material: "wood", offset: [0,70,0], size: [1230,140,600] },
      { name: "Upholstered base", material: "textile", offset: [0,270,0], size: [1320,280,670] },
      { name: "Low back", material: "textile", offset: [0,548,-262], size: [1320,464,146] },
      ...[-1,1].flatMap(side=>[
        { name: "Seat cushion", material: "textile", offset: [side*272,424,55], size: [534,104,548] },
        { name: "Upholstered arm", material: "textile", offset: [side*603,540,0], size: [114,260,670] }
      ])
    ] : undefined;
    const sofa = part("sofa", sofaId === "sofa_02" ? "Compact upholstered sofa" : "Deep-seat sofa", position, sofaSize,
      { material: "textile", angle: angleOf(front), assetId: room.suggestedLounge ? undefined : sofaId, primitives: compactUpholstery });
    const coffeeDepth = smaller ? 460 : 520;
    const coffeeWidth = styled ? Math.min(smaller ? 750 : 1150,sofaSize[0] * .56) : 1080;
    const coffee = part("coffee-table", "Low coffee table", at(0, sofaSize[2] / 2 + 445 + coffeeDepth / 2), [coffeeWidth, 390, coffeeDepth],
      { angle: sofa.angle, assetId: livingCatalogue.table[smaller ? 1 : 0] });
    const baseShapes = [footprint(sofa), footprint(coffee)];
    if (!space.fits(baseShapes[0])) continue;
    if (!openPlan && compact) {
      const additions = [];
      if (room.suggestedLounge) {
        const chair = [-1, 1].flatMap(side => [330, 700, 1050].map(forward => {
          const point = at(side * (sofaSize[0] / 2 + 350), forward);
          return part("armchair", "Compact lounge chair", point, [600, 760, 610],
            { material: "textile", angle: angleOf(normalize(difference(at(0, 640), point))), assetId: armchairId });
        })).find(item=>space.fits(footprint(item), [baseShapes[0]], 70));
        if (chair) additions.push(chair);
      }
      const offsets = [-1, 1].flatMap(side=>[85, 320].map(forward=>[side*(sofaSize[0]/2+255),forward]));
      if (room.suggestedLounge) offsets.push(...[0,-240,240].map(offset=>[offset,sofaSize[2]/2+565]));
      const occupied = [baseShapes[0], ...additions.map(footprint)];
      const table = offsets.map(([across,forward])=>part("side-table", "Compact movable table",
        at(across,forward), [360, 490, 360], {angle:sofa.angle,assetId:"studio-drum-table"}))
        .find(item=>space.fits(footprint(item), occupied, 30));
      const target = at(0, sofaSize[2] / 2 + 480);
      for (const proposedTable of table ? [table, undefined] : [undefined]) {
        const extras = proposedTable ? [...additions, proposedTable] : additions;
        groups.push({ kind: "living", signature: proposedTable ? "compact-side-table" : "compact-seating",
          orientation: sofa.angle, reference: position, label: proposedTable ? "Compact seating and table" : "Compact seating",
          wall, target: { target, limit: 1400 }, parts: [sofa, ...extras], solids: [baseShapes[0], ...extras.map(footprint)],
          score: (room.suggestedLounge ? 13 : 7) + extras.length - distance(target, preferred) / 930 });
      }
    }
    if (!space.fits(baseShapes[1], baseShapes.slice(0, 1))) continue;
    const chairs = [-1, 1].flatMap(side => {
      const point = at(side * (sofaSize[0] / 2 + 270), sofaSize[2] / 2 + 1220);
      const direction = normalize(difference(at(0, 700), point));
      const chair = part("armchair", "Upholstered lounge chair", point, armchairSize, {
        key: `armchair-${side < 0 ? "left" : "right"}`, angle: angleOf(direction), assetId: armchairId, material: "textile"
      });
      return space.fits(footprint(chair), baseShapes, 105) ? [chair] : [];
    });
    const focal = wallHeight >= 1640 && brief.focus !== "conversation" ?
      mediaWall([sofa, coffee, ...chairs], space, sofaFocalWalls(walls, position, front), part) : [];
    const proposals = [
      ...(focal.length ? [{ signature: "media", label: "TV-facing seating", furniture: [...chairs.slice(0, 1), ...focal] }] : []),
      ...(chairs.length ? [{ signature: "conversation", label: chairs.length > 1 ? "Two-chair conversation group" : "Angled conversation group", furniture: chairs },
        ...(chairs.length > 1 ? [{ signature: "conversation", label: "Angled conversation group", furniture: chairs.slice(0, 1) }] : [])] : []),
      { signature: "compact", label: "Sofa and coffee table", furniture: [] }
    ];
    for (const { signature, label, furniture } of proposals) {
      const target = at(0, 1000);
      const solids = [...baseShapes, ...furniture.filter(item => item.role !== "television").map(footprint)];
      const preference = signature === "media" ? (brief.focus === "tv" || brief.focus === "media" ? 3.5 : 1.1) :
        signature === "conversation" ? (brief.focus === "conversation" ? 4 : 2.4) : 0;
      groups.push({ kind: "living", signature, orientation: sofa.angle, reference: position, label, wall,
        target: { target, limit: 1600 }, parts: [sofa, coffee, ...furniture], solids,
        score: 12 + preference + Number(Boolean(wall)) * .8 + furniture.filter(item => item.role === "armchair").length * .3 - (smaller ? 2 : 0) -
          distance(target, preferred) / (openPlan ? 530 : 930) });
    }
  }
  return groups.sort((a, b) => b.score - a.score);
}

function rankDiverse(groups, limit) {
  const selected = groups.slice(0, limit);
  const signatures = new Set(selected.map(group => `${group.signature}:${group.orientation}`));
  for (const group of groups.slice(limit)) {
    const key = `${group.signature}:${group.orientation}`;
    if (signatures.has(key)) continue;
    signatures.add(key);
    selected.push(group);
  }
  return selected;
}

function pairLayouts(living, dining, space, existingTargets, effort, trace) {
  const budget = layoutBudget(effort);
  const width = Math.max(34, budget.width * 4);
  const candidates = rankDiverse(living, width).flatMap(a => rankDiverse(dining, width).flatMap(b => {
    if (distance(a.target.target, b.reference) < 1700 || a.solids.some(shape => b.solids.some(other => overlaps(shape, other, 115)))) return [];
    return [{ groups: [a, b], score: a.score + b.score }];
  })).sort((a, b) => b.score-a.score);
  candidates.push(...[...living, ...dining].sort((a, b) => b.score-a.score).map(group => ({groups:[group],score:group.score})));
  const accepted = [];
  return searchLayouts({ candidates, effort, trace, stageName:"living group combinations", evaluate(candidate) {
    const {groups}=candidate;
    if (accepted.length && groups.length < accepted[0].groups.length) return { reason:"fewer room functions" };
    if (accepted.some(other=>groups.length===other.groups.length && groups.every((group,index)=>{
      const previous=other.groups[index];
      return group.kind===previous.kind && Math.abs(dot(frontOf(group.orientation),frontOf(previous.orientation)))>.97 &&
        distance(group.reference,previous.reference)<1400 && (group.signature===previous.signature || group.kind==="living");
    }))) return { reason:"near-duplicate of retained group" };
    const solids=groups.flatMap(group=>group.solids);
    const access=[...existingTargets,...groups.map(group=>group.target)];
    const route=space.walk(solids,access);
    if (!route) return { reason:"circulation" };
    const value={...candidate,solids,access,route};
    accepted.push(value);
    return {value,score:groups.length*100+candidate.score};
  }}).options;
}

function verifiedCurtains(windows, reviews, wallHeight, room, part, solids, space) {
  return windows.flatMap(window => {
    const review = reviews[window.id];
    if (!review?.confirmed || openingHeightIssue(window, review, wallHeight) || window.span < 550 || review.sill + review.height > wallHeight - 12) return [];
    const trackHeight = wallHeight - 24;
    const floor = 26;
    const height = trackHeight - floor;
    const position = plus(window.center, window.inward, window.thickness / 2 + 105);
    const right = rightOf(window.inward);
    const ends = [-1, 1].filter(side => {
      const point = plus(position, right, side * (window.span / 2 + 120));
      return space.fits(rectangle(point, 224, 110, window.inward), solids, 50);
    });
    if (!ends.length) return [];
    const fullWidth = window.span + ends.length * 230;
    const shift = ends.length === 1 ? ends[0] * 115 : 0;
    const overall = plus(position, right, shift);
    const footprint = rectangle(overall, fullWidth, 100, window.inward);
    if (!fitsFloor(room, footprint) || space.doorZones.some(door => overlaps(footprint, door, 100))) return [];
    const panel = (x, width, name, depth) => ({ name, offset: [x, height / 2, depth], size: [width, height - 22, 22], material: "textile" });
    const pleats = ends.flatMap(side => Array.from({ length: 7 }, (_, index) => panel(side * (window.span / 2 + 23 + index * 28) - shift,
      30, "Folded curtain", 25 + (index % 2) * 18)));
    const count = Math.ceil(window.span / 115);
    const voile = Array.from({ length: count }, (_, index) => panel((index + .5) * window.span / count - window.span / 2 - shift,
      window.span / count + 2, "Linen sheer", (index % 2) * 11 - 25));
    return [part("curtain", "Ceiling-track linen curtain", overall, [fullWidth, height + 10, 100], {
      key: `curtain-${window.id}`, material: "textile", lift: floor, angle: angleOf(window.inward),
      primitives: [{ name: "Ceiling track", material: "metal", offset: [0, height, 0], size: [fullWidth, 18, 70] }, ...voile, ...pleats],
      quote: { kind: "textile", quantity: Math.round(fullWidth / 10) / 100, unit: "m", evidence: `Confirmed CAD window ${window.id}, ${ends.length === 2 ? "two" : "one"} clear 230 mm wall returns and measured track height.` }
    })];
  });
}

function artFor({ part, walls, space, point, wallHeight, exclude, preferred, sofa }) {
  if (wallHeight < 2150) return null;
  const id = "studio-abstract-print";
  const size = assetSize(id);
  const candidates = walls.flatMap(wall => {
    const projected = dot(difference(point, wall.a), wall.tangent);
    return [projected, projected - 720, projected + 720, wall.length / 2].flatMap(projection => {
      if (!onWall(wall, projection, size[0] + 130)) return [];
      const position = plus(plus(wall.a, wall.tangent, projection), wall.inward, 55);
      const shape = rectangle(position, size[0], size[2], wall.inward);
      if ([...space.doorZones, ...space.glazed, ...exclude].some(other => overlaps(shape, other, 100))) return [];
      const behindSeating = sofa && dot(wall.inward,sofa.front) > .85 && dot(difference(position,sofa.position),sofa.front) < 0;
      return [{ wall, position, score: distance(position, point) - (preferred === wall ? 550 : 0) - (behindSeating ? 600 : 0) }];
    });
  }).sort((a, b) => a.score - b.score);
  const best = candidates[0];
  if (!best) return null;
  return part("art", "Framed earth and ink print", best.position, size, { assetId: id, angle: angleOf(best.wall.inward), lift: 1250,
    quote: { kind: "decor", optional: true, evidence: `Clear wall span${best.wall.id ? ` CAD ${best.wall.id}` : " at the measured room edge"}.` } });
}

function seatLighting(part, wallHeight, table) {
  if (!table || wallHeight < 2350) return null;
  const top = wallHeight - 8;
  const bottom = 1700;
  const height = top - bottom;
  return part("pendant", "Opal dining pendant", table, [460, height, 460], {
    lift: bottom, material: "brass", shape: "cylinder", light: { power: 20, size: .48, direction: "down", offset: [0, 12, 0] },
    primitives: [
      { name: "Ceiling canopy", offset: [0, height - 15, 0], size: [126, 30, 126], shape: "cylinder" },
      { name: "Suspension", material: "metal", offset: [0, (height + 210) / 2, 0], size: [13, height - 210, 13], shape: "cylinder" },
      { name: "Shade trim", offset: [0, 195, 0], size: [353, 38, 353], shape: "cylinder" },
      { name: "Opal glass", material: "ceramic", offset: [0, 100, 0], size: [460, 155, 460], shape: "cylinder" },
      { name: "Lower diffuser", material: "warm", offset: [0, 19, 0], size: [400, 24, 400], shape: "cylinder" }
    ], quote: { kind: "lighting", evidence: "Centered on the dining tabletop, with its underside 1700 mm above the floor." }
  });
}

function decorate({ room, space, part, walls, layout, sofa, coffee, table, existingFocal, existingAccessories,
  curtains, wallHeight, presentation }) {
  const proposed = [...curtains];
  let route = layout.route;
  const solids = [...layout.solids];
  const tryFloor = item => {
    if (!item) return false;
    const shape = footprint(item);
    if (!space.fits(shape, solids, 80) || !route) return false;
    const next = space.walk([...solids, shape], layout.access);
    if (!next) return false;
    route = next;
    solids.push(shape);
    proposed.push(item);
    return true;
  };
  if (sofa) {
    const at = axisFrame(sofa.position, sofa.front);
    if (!coffee && !existingAccessories.has("table")) {
      const choices = presentation && presentation !== "current"
        ? [[Math.min(1150,sofa.width * .55),400,520,livingCatalogue.table[0]],
          [Math.min(780,sofa.width * .45),370,550,livingCatalogue.table[1]]]
        : [[900,380,460,livingCatalogue.table[0]]];
      for (const [w,h,d,assetId] of choices) {
        const table = part("coffee-table", "Low coffee table", at(0, sofa.depth / 2 + 430 + d / 2), [w,h,d], {
          angle: angleOf(sofa.front), assetId
        });
        if (tryFloor(table)) { coffee = footprint(table); break; }
      }
    }
    const centered = coffee?.position && distance(sofa.position, coffee.position) < 2300 ?
      plus(sofa.position, difference(coffee.position, sofa.position), .68) : at(0, 740);
    if (!existingAccessories.has("rug")) {
      const rugSpecs = [[Math.min(2750, sofa.width + 550), 1740], [Math.min(2350, sofa.width + 230), 1330], [1500, 1080]];
      const fit = rugSpecs.find(([width, depth]) => {
        const shape = rectangle(centered, width, depth, sofa.front);
        return fitsFloor(room, shape) && !space.doorZones.some(door => overlaps(shape, door, 90)) &&
          (!table || pointDistance(table, shape) > 920);
      });
      if (fit) proposed.push(part("rug", "Bound wool living area rug", centered, [fit[0], 14, fit[1]], {
        assetId: livingCatalogue.rug[0], material: "textile", angle: angleOf(sofa.front), quote: { kind: "textile" }
      }));
    }
    for (const side of [1, -1]) {
      if (!existingAccessories.has("side table") && tryFloor(part("side-table", "Round pedestal side table", at(side * (sofa.width / 2 + 310), 80),
        assetSize(livingCatalogue.table[2]), { assetId: livingCatalogue.table[2], angle: angleOf(sofa.front), quote: { optional: true } }))) break;
    }
    for (const side of [-1, 1]) {
      const id = livingCatalogue.lighting[0];
      const position = at(side * (sofa.width / 2 + 270), -80);
      const aim = normalize(difference(sofa.position, position));
      const size = assetSize(id);
      const lamp = part("floor-lamp", "Cantilever reading lamp", position, size, {
        assetId: id, angle: angleOf(aim), material: "brass",
        light: { power: 9, size: .25, direction: "down", offset: [0, size[1] - 220, size[2] * .31] },
        quote: { kind: "lighting", optional: true }
      });
      if (!existingAccessories.has("floor lamp") && tryFloor(lamp)) break;
    }
  }
  const artPoint = sofa?.position ?? table;
  if (artPoint && !existingAccessories.has("art")) {
    const exclude = [...existingFocal, ...proposed.filter(item => item.role === "curtain").map(footprint)];
    const art = artFor({ part, walls, space, point: artPoint, wallHeight, exclude, preferred: layout.groups.find(group => group.kind === "living")?.wall,
      sofa:presentation && presentation !== "current" ? sofa : undefined });
    if (art) proposed.push(art);
  }
  const pendant = !existingAccessories.has("lighting") && seatLighting(part, wallHeight, table);
  if (pendant) proposed.push(pendant);
  return { parts: proposed, route };
}

function scopedFurniture(drawing, room) {
  return (drawing.items ?? []).filter(item => item.bounds && room.contains(item.modelCenter ?? centre(item.bounds)));
}

function pulloutForExisting(chair, allTables) {
  const shape = fromCad(chair);
  const nearest = allTables.map(item => ({ item, footprint: fromCad(item) }))
    .sort((a, b) => pointDistance(shape.position, a.footprint) - pointDistance(shape.position, b.footprint))[0];
  if (!nearest || pointDistance(shape.position, nearest.footprint) > 950) return shape;
  const { front, right, width, depth, position } = nearest.footprint;
  const offset = difference(shape.position, position);
  const x = dot(offset, right), y = dot(offset, front);
  const radial = nearest.item.kind === "round table" || nearest.item.tabletop === "round";
  const outward = radial ? normalize(offset) : Math.abs(x) - width / 2 > Math.abs(y) - depth / 2 ?
    right.map(value => value * Math.sign(x)) : front.map(value => value * Math.sign(y));
  const alignment = Math.abs(dot(outward, shape.front));
  const across = shape.width * alignment + shape.depth * Math.abs(dot(outward, shape.right));
  const forward = shape.depth * alignment + shape.width * Math.abs(dot(outward, shape.right));
  return rectangle(plus(shape.position, outward, chairPullout / 2), across || shape.width, (forward || shape.depth) + chairPullout, outward);
}

function preferredCentres(drawing, room, openPlan, sofa, table) {
  const notes = (drawing.annotationNotes ?? drawing.notes ?? []).filter(note => typeof note.text === "string" &&
    validPoint(note.point) && room.contains(note.point));
  const living = notes.find(note => livingUse.test(note.text) && !diningUse.test(note.text));
  const dining = notes.find(note => diningUse.test(note.text) && !livingUse.test(note.text));
  const midpoint = room.anchor ?? room.point ?? centre(room.bounds);
  if (!openPlan) return { living: living?.point ?? midpoint, dining: dining?.point ?? midpoint };
  const axis = spanX(room.bounds) >= spanY(room.bounds) ? [1, 0] : [0, 1];
  const split = Math.max(spanX(room.bounds), spanY(room.bounds)) * .25;
  const drawnLiving = sofa?.position ?? living?.point;
  const drawnDining = table?.position ?? dining?.point;
  const centreOfRoom = centre(room.bounds);
  const side = drawnLiving ? Math.sign(dot(difference(drawnLiving, centreOfRoom), axis)) || -1 :
    drawnDining ? -Math.sign(dot(difference(drawnDining, centreOfRoom), axis)) || -1 : -1;
  return { living: drawnLiving ?? plus(centreOfRoom, axis, side * split), dining: drawnDining ?? plus(centreOfRoom, axis, -side * split) };
}

function cameraFor(layout, room, target, sofa, first, composition) {
  if (!target || !room.contains(target) || !layout?.accessible.length) return undefined;
  const shots = layout.accessible.flatMap(position => {
    const length = distance(position, target);
    if (length < 1280 || length > 5900) return [];
    const direction = normalize(difference(position, target));
    const angle = sofa ? dot(direction, sofa.front) : 0;
    const separation = first ? dot(direction, normalize(difference(first.position, target))) : 0;
    const foreground=composition?.obstacles.some(shape=>[.16,.26,.36].some(value=>
      pointDistance(plus(position,difference(target,position),value),shape)<100));
    const eye = {point:position,height:(composition?.eye??1.52)*1000,forward:normalize(difference(target,position))};
    const coverage = composition?.subjects?.map(subject => {
      const samples = furnitureTargets(subject,footprint);
      const visibility = measureVisibility(eye,samples,composition.volumes,room.contains);
      const halfWidth = Math.tan((composition.fov??52)*radians/2)*1.5;
      const included = samples.filter(sample => {
        const ray = difference(sample.point,position);
        return dot(ray,eye.forward)>0 && Math.abs(dot(ray,rightOf(eye.forward))) <= dot(ray,eye.forward)*halfWidth;
      }).length;
      return (samples.length-Math.min(included,visibility.visible))/samples.length;
    }) ?? [];
    const secondary = composition?.subjects?.[1];
    const tableInFront = secondary && dot(difference(secondary.position,position),eye.forward) > 0;
    const foregroundTable = tableInFront
      ? Math.max(0,1200-pointDistance(position,footprint(secondary)))/220 : 0;
    const viewCost = (coverage[0]??0)*10 + (coverage[1]??0)*2 + foregroundTable;
    const score = viewCost + Math.abs(length - (composition?.distance ?? 3200)) / 1600 + Math.abs(angle - (composition?.front ?? .65)) +
      (first ? separation * 4 : 0) + (foreground ? 3 : 0) +
      Number(![.25, .5, .75].every(value => room.contains(plus(position, difference(target, position), value)))) * 4;
    return [{ position, score }];
  }).sort((a, b) => a.score - b.score);
  const position = shots[0]?.position;
  return position ? { position, target, eye: composition?.eye ?? 1.52,
    targetHeight: composition?.targetHeight ?? .98, fov: composition?.fov ?? 52 } : undefined;
}

export function designLiving({ drawing, room, adjacentRooms = [], openings = [], reviews = {}, wallHeight = 3048, brief = {}, alternative = 0, presentation, effort, alternativeCache, discreteSolve, trace } = {}) {
  if (!drawing || !room?.bounds || !room.contains || room.usable === false) {
    return { parts: [], notes: ["A room boundary is required to check furniture and circulation."], condition: "unverified" };
  }
  if (presentation === "floor-auto") {
    const result = designLiving({drawing,room,adjacentRooms,openings,reviews,wallHeight,brief,alternative,
      effort,alternativeCache,discreteSolve,trace,presentation:coordinatedMode});
    return {...result,resolvedPresentation:coordinatedMode};
  }
  if (presentation===coordinatedMode) {
    const label = room.label ?? "";
    const combined = !room.suggestedLounge && (livingUse.test(label) && diningUse.test(label) ||
      /\b(?:open[- ]plan|soggiorno[- /]+pranzo)\b/i.test(label));
    const roomUse = combined ? "combined" : room.kind==="dining" ? "dining" : "lounge";
    const structured=resolveDesignBrief(brief.coordinated,room,brief.caseLocks);
    const cases=rankDesignCases(structured);
    let profile=cases.find(c=>c.id===brief.coordinatedProfile)??cases[0];
    const solve=direction=>{
      const choices=designAssetChoices(direction,structured);
      const sofa=brief.caseLocks?.[`residential:${room.id}:sofa`];
      if(sofa&&!choices.sofa.includes(sofa.assetId))choices.sofa.push(sofa.assetId);
      return planAmberLayouts({drawing,room,roomUse,adjacentRooms,openings,reviews,wallHeight,alternative,profile:direction,choices,discreteSolve,clearance:brief.clearance,effort,alternativeCache,trace,
        preferSix:/\b(six|6)[ -]?(seats?|people|chairs)\b/i.test(structured.text),
        locks:brief.caseLocks,edits:brief.caseEdits,scales:brief.caseScales},amberGeometry);
    };
    let result=solve(profile);
    const hasBoth=design=>['sofa','dining-table'].every(role=>design.parts.some(p=>p.role===role));
    const fallback=[];
    if(combined&&!brief.coordinatedProfile&&!structured.chosen&&!hasBoth(result)&&result.condition!=="Existing furniture retained"){
      for(const candidate of cases.filter(c=>c.id!==profile.id)){
        const option=solve(candidate);
        if(!hasBoth(option))continue;
        fallback.push(`${profile.label} could not fit both room functions. ${candidate.label} retained seating and dining.`);
        profile=candidate;
        result=option;
        break;
      }
    }
    const seated=result.parts.find(p=>p.role==='sofa');
    const table=result.parts.find(p=>p.role==='dining-table');
    const sofaFootprint=seated&&footprint(seated);
    const loungeTarget = seated && plus(seated.position,sofaFootprint.front,Math.min(700,seated.size[2]*.75));
    const target = loungeTarget && table ? plus(loungeTarget,difference(table.position,loungeTarget),.22) : loungeTarget ?? table?.position;
    const camera=cameraFor(result.cameraAccess,room,target,sofaFootprint,null,{
      distance:3850,front:.8,eye:1.55,targetHeight:.86,fov:51,
      subjects:[seated,table].filter(Boolean),
      volumes:sightlineVolumes(result.parts.filter(p=>!p.supportId&&!['rug','art','reading-sconce'].includes(p.role)),footprint),
      obstacles:result.parts.filter(p=>p.role==='armchair'||p.role==='dining-chair').map(footprint)
    });
    return {...result,camera,structured,cases,profile,notes:[
      `${profile.label} · curated group with geometry-checked substitutions. ${structured.semantic.available?'SigLIP evidence contributed to ranking.':'Curated and keyword ranking.'}`,
      ...fallback,
      'Budget is a preference. Catalogue prices are unverified where absent.',
      ...(result.notes??[])
    ]};
  }
  if (presentation===amberLayoutMode) return planAmberLayouts({drawing,room,adjacentRooms,openings,reviews,wallHeight,alternative,effort,alternativeCache,trace,locks:brief.caseLocks,edits:brief.caseEdits,scales:brief.caseScales},amberGeometry);
  if(presentation==='case:amber')return applyAmber({drawing,room,openings,lookup:getLibraryAsset,wallHeight,locks:brief.caseLocks??{}});
  const part = partFactory(room);
  const inRoom = scopedFurniture(drawing, room);
  const drawnSofa = inRoom.filter(item => item.kind === "sofa").sort((a, b) => fromCad(b).width - fromCad(a).width)[0];
  const tables = inRoom.filter(item => item.kind === "dining table" || item.kind === "round table" &&
    (room.kind === "dining" || diningUse.test(room.label ?? "")) && Math.max(spanX(item.bounds), spanY(item.bounds)) >= 850);
  const drawnTable = tables[0];
  const openPlan = livingUse.test(room.label ?? "") && diningUse.test(room.label ?? "") || Boolean(drawnSofa && drawnTable) ||
    /\bopen[- ]plan\b/i.test(room.label ?? "") && (room.kind === "living" || room.kind === "dining");
  const wantsLiving = openPlan || room.kind !== "dining";
  const wantsDining = openPlan || room.kind === "dining";
  const furniture = inRoom.filter(floorObject);
  const claimedDiningChairs = inRoom.filter(item => item.kind === "dining chair" || item.kind === "chair" &&
    (diningChair(item) || drawnTable && pointDistance(fromCad(item).position, fromCad(drawnTable)) < 420 && item.seatStyle !== "armchair"));
  const drawnSeats = inRoom.filter(item => armchair(item) && !claimedDiningChairs.includes(item));
  const existingSofa = drawnSofa ? fromCad(drawnSofa) : drawnSeats.length ? fromCad(drawnSeats[0]) : null;
  const drawnCoffee = inRoom.filter(item => item.kind === "coffee table").sort((a, b) => existingSofa ?
    distance(fromCad(a).position, existingSofa.position) - distance(fromCad(b).position, existingSofa.position) : 0)[0];
  const hasLiving = Boolean(drawnSofa || drawnSeats.length >= 2);
  const hasDining = Boolean(drawnTable && claimedDiningChairs.length);
  const movableExisting = furniture.filter(item => !/^(?:column|stairs|structural)$/.test(item.kind));
  const condition = !movableExisting.length && !hasLiving && !hasDining ? "bare" :
    (!wantsLiving || hasLiving) && (!wantsDining || hasDining) ? "furnished" : "partly furnished";
  const existing = furniture.map(item => claimedDiningChairs.includes(item) ? pulloutForExisting(item, tables) : fromCad(item));
  const measuredOpenings = openingGeometry(openings, room, drawing);
  const doors = measuredOpenings.filter(opening => opening.kind === "door");
  const windows = measuredOpenings.filter(opening => opening.kind === "window");
  const walls = perimeter(room, drawing);
  const existingAccessories = new Set(inRoom.map(item => item.kind));
  const clearRoom = arrangementSpace(room, doors, windows, existing, true);
  const curtains = existingAccessories.has("curtain") ? [] : verifiedCurtains(windows, reviews, wallHeight, room, part, [], clearRoom);
  const space = curtains.length ? arrangementSpace(room, doors, windows, [...existing, ...curtains.map(footprint)], true) : clearRoom;
  const existingTable = drawnTable ? { ...fromCad(drawnTable), round: drawnTable.kind === "round table" || drawnTable.tabletop === "round" } : null;
  const preferred = preferredCentres(drawing, room, openPlan, existingSofa, existingTable);
  const common = { room, part, space, walls, openPlan };
  const seating = { ...common, preferred:preferred.living, brief, wallHeight, presentation };
  const living = wantsLiving && !hasLiving ? [...livingLayouts(seating),
    ...(presentation && presentation !== "current" ? livingLayouts({...seating,smaller:true}) : [])].sort((a,b)=>b.score-a.score) : [];
  const dining = wantsDining && !hasDining ? diningLayouts({ ...common, preferred: preferred.dining, drawnTable: existingTable }) : [];
  const access = [existingSofa && { target: existingSofa.position, minimum: 500, limit: 1850 },
    existingTable && { target: existingTable.position, minimum: 850, limit: 2230 }].filter(Boolean);
  const throughLayouts = pairLayouts(living, dining, space, access, effort, trace);
  const lobbyNeedsRouteReview = room.suggestedLounge && !throughLayouts.length && !space.walk([], []);
  const layouts = lobbyNeedsRouteReview
    ? pairLayouts(living, [], { ...space, walk: (solids, targets) => space.walk(solids, targets, false) }, access, effort, trace)
    : throughLayouts;
  const selected = layouts[Math.max(0, Math.min(layouts.length - 1, Math.trunc(Number(alternative)) || 0))] ??
    { groups: [], access, solids: [], route: space.walk([], access) };
  const planned = selected.groups.flatMap(group => group.parts);
  const proposedSofa = planned.find(item => item.role === "sofa");
  const proposedCoffee = planned.find(item => item.role === "coffee-table");
  const proposedTable = planned.find(item => item.role === "dining-table");
  const focal = drawnSofa && !inRoom.some(item => /television|media console|^tv$/.test(item.kind)) ?
    findLivingTvCandidates(drawing, room, openings).slice(0, 1) : [];
  const focalShapes = [...inRoom.filter(item => /television|media console|^tv$/.test(item.kind)).map(fromCad),
    ...focal.map(item => rectangle(item.point, item.width, 220, item.normal)),
    ...inRoom.filter(item => /wardrobe|cabinet|shelf|bookcase/.test(item.kind) && (item.height ?? 1480) > 1250).map(fromCad),
    ...planned.filter(item => item.role === "television").map(footprint)];
  const sofa = proposedSofa ? footprint(proposedSofa) : existingSofa;
  const coffee = drawnCoffee ? fromCad(drawnCoffee) : proposedCoffee && footprint(proposedCoffee);
  const table = existingTable?.position ?? proposedTable?.position;
  const decorated = decorate({ ...common, layout: selected, sofa, coffee, table, existingFocal: focalShapes,
    existingAccessories, curtains, wallHeight, presentation });
  const notes = [];
  if (movableExisting.length) notes.push("Furniture placement follows the existing CAD positions and angles.");
  if (openPlan && sofa && table) notes.push("The sofa and dining table anchor distinct living and dining zones within the shared room.");
  if (wantsDining && !hasDining && !selected.groups.some(group => group.kind === "dining")) {
    notes.push("A dining group could not fit with chair pullout and the available circulation clearance.");
  }
  if (wantsLiving && !hasLiving && !selected.groups.some(group => group.kind === "living")) {
    notes.push("The measured floor area and openings leave insufficient space for the proposed seating group and circulation.");
  }
  if (lobbyNeedsRouteReview && planned.length) notes.push("Provisional lounge: furniture clears the recorded door zones, but the through route needs architect review.");
  if (doors.length && !decorated.route) notes.push("The available drawing geometry does not verify an 800 mm route between the recorded openings and furniture.");
  if (decorated.route && doors.length > 1) notes.push(`A concept route connects the recorded door approaches with ${walkWidth} mm interior clear width${table ? ` and ${chairPullout} mm chair pullout` : ""}.`);
  if (doors.some(door => door.span < walkWidth)) notes.push(`At least one existing opening is narrower than ${walkWidth} mm. Verify the threshold on site.`);
  if (focal.length) notes.push(focal[0].evidence);
  const route = decorated.route;
  const target = [sofa && table && plus(sofa.position, difference(table, sofa.position), .42),
    coffee?.position, sofa && plus(sofa.position, sofa.front, 560), table, sofa?.position].find(point => point && room.contains(point));
  const accessible = route ?? space.walk(selected.solids, [], false);
  const curated=presentation?.startsWith("curated:");
  const obstacles=drawnSeats.map(fromCad);
  const preview = target && cameraFor(accessible,room,target,sofa,null,curated?
    {distance:4700,front:.45,eye:1.63,fov:48,obstacles}:null);
  const detailTarget=curated && coffee?.position ? coffee.position : sofa?.position ?? target;
  const second = preview && cameraFor(accessible,room,detailTarget,sofa,curated?null:preview,curated?
    {distance:2350,front:.72,eye:1.43,fov:39,targetHeight:.53,obstacles}:null);
  const upgrade = presentation === "upgraded" || presentation === "automatic";
  return {
    parts: [...planned.map(item => {
      if (lobbyNeedsRouteReview) return { ...item, quote: { ...item.quote, optional: true, evidence: "Provisional lounge placement. Review the lobby through route before approval." } };
      if (!upgrade || item.role !== "dining-table" || item.assetId !== "dining_table") return item;
      const model = getLibraryAsset("studio-dining-oak-table");
      return model ? { ...item, assetId:model.id } : item;
    }), ...decorated.parts], notes, condition,
    displayItems: presentation && presentation !== "current" ? inRoom.map(item => claimedDiningChairs.includes(item)
      ? { ...item, seatStyle:"dining" } : item) : [],
    ...(second && (curated || distance(second.position,preview.position) > 550) && { secondaryCamera: second }),
    alternatives: layouts.map(layout => layout.groups.map(group => group.label + (group.kind === "living" ?
      ` · sofa faces plan ${["bottom", "right", "top", "left"][Math.round(group.orientation / 90) % 4]}` : "")).join(" with ")),
    ...(route && { circulation: { widthMm: walkWidth, path: route.path, ...(table && { chairPulloutMm: chairPullout }) } }),
    ...(preview && { camera: preview })
  };
}

const amberGeometry = {mediaWall,sofaFocalWalls,footprint,rectangle,overlaps,fitsFloor,fromCad,perimeter,openingGeometry,arrangementSpace,chairSweep,partFactory,pointDistance};
export function auditAmberEdits(design,parts,room) {
  return reviewAmberLayout(design,parts,room,amberGeometry);
}
