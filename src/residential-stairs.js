import { containsPoint, pathBounds } from "./drawing-figures.js";
import { schematicHeight } from "./schematic-objects.js";

const edgeTolerance = 26;
const railProjection = 62;
const guardProjection = 22;
const mountingClearance = 720;
const guardLine = /(?:^|[^a-z])(?:guard(?:rail)?|railing|balustrade|open[-_ ]?edge)(?:$|[^a-z])/i;
const landingLayer = /(?:^|[^a-z])landing(?:s|\d+)?(?:$|[^a-z])/i;

const minus = (a, b) => [a[0] - b[0], a[1] - b[1]];
const plus = (a, b) => [a[0] + b[0], a[1] + b[1]];
const scale = ([x, y], factor) => [x * factor, y * factor];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const length = (a, b) => Math.hypot(...minus(a, b));
const mix = (a, b, fraction = .5) => plus(a, scale(minus(b, a), fraction));
const angle = ([x, y]) => Math.atan2(y, x) * 180 / Math.PI;
const round = value => Number(value.toFixed(3));
const intersects = (a, b, margin = 0) => a.minX <= b.maxX + margin && a.maxX + margin >= b.minX
  && a.minY <= b.maxY + margin && a.maxY + margin >= b.minY;

function polygonArea(points) {
  const origin = points[0];
  return points.reduce((sum, point, i) => sum + cross(minus(point, origin), minus(points[(i + 1) % points.length], origin)), 0) / 2;
}

function centre(points) {
  const sum = points.reduce(plus, [0, 0]);
  return scale(sum, 1 / points.length);
}

function line(a, b) {
  const span = length(a, b);
  return { a, b, span, axis: scale(minus(b, a), 1 / (span || 1)) };
}

function edges(points, closed) {
  return points.slice(0, closed ? undefined : -1).map((point, i) => line(point, points[(i + 1) % points.length]));
}

function overlapOn(edge, source) {
  const a = minus(source.a, edge.a), b = minus(source.b, edge.a);
  if (Math.max(Math.abs(cross(edge.axis, a)), Math.abs(cross(edge.axis, b))) > edgeTolerance) return 0;
  const [start, end] = [dot(a, edge.axis), dot(b, edge.axis)].sort((x, y) => x - y);
  return Math.max(0, Math.min(edge.span, end) - Math.max(0, start));
}

function covers(edge, source) {
  return overlapOn(edge, source) >= edge.span * .9;
}

function findStair(drawing, room) {
  const stairs = (drawing?.items ?? []).filter(item => item.kind === "stairs" && item.stairSteps?.length && item.treads?.length > 1);
  const exact = stairs.find(stair => room.id === stair.id || room.id === `room:${stair.id}`);
  if (exact || !room.bounds) return exact;
  const point = room.point ?? room.anchor;
  const candidates = stairs.filter(({ bounds, entryPoint, origin }) => intersects(bounds, room.bounds)
    && (containsPoint(room.bounds, origin) || entryPoint && containsPoint(room.bounds, entryPoint))
    && (!point || containsPoint(bounds, point, 250)));
  return candidates.length === 1 ? candidates[0] : undefined;
}

function elevations(stair, brief) {
  const fullRise = Math.max(...stair.stairSteps.map(step => Math.abs(step.rise ?? 0)));
  if (!fullRise || stair.stairDirection === "unknown" || stair.stairSteps.some(step => !Number.isFinite(step.rise))) return null;
  const editedHeight = brief.stairHeights?.[stair.id];
  const height = Number.isFinite(editedHeight) && editedHeight > 0 ? editedHeight : stair.height ?? schematicHeight("stairs", stair);
  return stair.stairSteps.map(step => step.rise * height / fullRise);
}

function surfacePart(role, label, polygon, top, material) {
  const { minX, maxX, minY, maxY } = pathBounds({ points: polygon });
  const thickness = 8;
  return { role, label, position: centre(polygon), size: [maxX - minX, thickness, maxY - minY], shape: "box",
    lift: top + .45 - thickness, thickness, material, polygon };
}

function wallEvidence(drawing, room, bounds, openings) {
  const walls = [], guards = [], openingBounds = [];
  for (const path of drawing.paths ?? []) {
    if (path.points.length < 2) continue;
    const box = pathBounds(path);
    if (!intersects(box, bounds, 280)) continue;
    if (path.role === "wall") walls.push(...edges(path.points, path.closed));
    else if (guardLine.test(path.layer)) guards.push(...edges(path.points, path.closed));
    else if (/door|swing|glaz|window|win[-_ ]?cill/i.test(path.layer)) openingBounds.push(box);
  }
  for (const opening of [...openings, ...(room.openings ?? [])]) {
    if (opening.bounds) openingBounds.push(opening.bounds);
    else if (opening.center) openingBounds.push(pathBounds({ points: [opening.center] }));
  }
  return edge => {
    if (openingBounds.some(box => intersects(box, pathBounds({ points: [edge.a, edge.b] }), 85))) return "opening";
    if (walls.some(wall => covers(edge, wall))) return "wall";
    if (guards.some(guard => covers(edge, guard))) return "guard";
    return "unknown";
  };
}

function sideEdges(polygon, connections, classify) {
  const winding = Math.sign(polygonArea(polygon));
  return edges(polygon, true).flatMap((edge, index) => {
    if (edge.span < 25 || connections.some(connection => covers(edge, connection))) return [];
    return [{ ...edge, index, inward: scale([-edge.axis[1], edge.axis[0]], winding), kind: classify(edge) }];
  });
}

function attachedLandings(drawing, stair, first, last, rise) {
  const otherEnds = (drawing.items ?? []).flatMap(item => item !== stair && item.kind === "stairs" && item.treads?.length > 1
    ? [line(...item.treads[0].points), line(...item.treads.at(-1).points)] : []);
  return (drawing.paths ?? []).flatMap(path => {
    if (!path.closed || path.points.length < 3 || !landingLayer.test(path.layer)) return [];
    const area = Math.abs(polygonArea(path.points));
    if (!area || !intersects(pathBounds(path), stair.bounds, edgeTolerance)) return [];
    const polygonEdges = edges(path.points, true);
    const atEntry = polygonEdges.some(edge => covers(first, edge));
    const atExit = polygonEdges.some(edge => covers(last, edge));
    if (atEntry === atExit) return [];
    const boundary = atEntry ? first : last;
    const landingCentre = centre(path.points);
    const stepCentre = centre(stair.stairSteps[atEntry ? 0 : stair.stairSteps.length - 1].outline);
    const side = point => Math.sign(cross(boundary.axis, minus(point, boundary.a)));
    if (side(landingCentre) === side(stepCentre)) return [];
    const connections = [boundary, ...polygonEdges.filter(edge => otherEnds.some(end => overlapOn(edge, end) >= end.span * .5))];
    return [{ path, area, connections, width: boundary.span, rise: atEntry ? 0 : rise.at(-1) }];
  });
}

function railPart(role, label, edge, aY, bY, baseY, offset, profile, material, infill = false) {
  const position = mix(edge.a, edge.b);
  const local = (point, rise, inset = offset) => {
    const [x, y] = minus(plus(point, scale(edge.inward, inset)), position);
    return [x, rise - baseY, -y];
  };
  const primitives = [{ name: label, beam: [local(edge.a, aY), local(edge.b, bY)], width: profile, material }];
  if (infill) {
    const bays = Math.max(1, Math.ceil(edge.span / 90));
    for (let i = 0; i <= bays; i++) {
      const t = i / bays;
      const height = aY + (bY - aY) * t - baseY;
      primitives.push({ name: "Guard baluster", offset: local(mix(edge.a, edge.b, t), baseY + height / 2),
        size: [14, height, 14], material });
    }
  }
  return { role, label, position, lift: baseY, size: [edge.span, Math.max(aY, bY) - baseY, profile], shape: "box", material, primitives };
}

function skirtingPart(edge, rise, material) {
  return { role: "stair-skirting", label: "Stair skirting", position: plus(mix(edge.a, edge.b), scale(edge.inward, 4)),
    lift: rise, size: [edge.span, 65, 8], shape: "box", angle: angle(edge.axis), material };
}

function lightPart(edge, rise, warm) {
  const normal = -Math.sign(cross(edge.axis, edge.inward));
  return { role: "stair-step-light", label: "Recessed stair light", position: plus(mix(edge.a, edge.b), scale(edge.inward, 3)),
    lift: rise + 95, size: [76, 26, 5], shape: "box", angle: angle(edge.axis), material: "warm", optional: true,
    light: { offset: [0, 13, normal * 10], size: .07, power: warm ? 2.4 : 1.8,
      direction: [0, -.42, normal], color: warm ? [1, .8, .61] : [1, .89, .73] } };
}

function stepFacing(edge, previous, rise, material) {
  return { role: "stair-riser-finish", label: "Stair riser lining", position: mix(edge.a, edge.b),
    lift: Math.min(previous, rise), size: [edge.span, Math.abs(previous - rise), 4],
    shape: "box", angle: angle(edge.axis), material };
}

function chooseRail(wallEdges, widthForRail, minWidth) {
  if (widthForRail - railProjection < minWidth) return [];
  // Start with the greatest supported span and retain corner pieces on the same side.
  const [primary, ...other] = [...wallEdges].sort((a, b) => b.span - a.span);
  return primary ? [primary, ...other.filter(edge => dot(edge.inward, primary.inward) > -.25)] : [];
}

function decorateEdges({ edges, elevation, top, width, light, settings, add, key }) {
  const walls = edges.filter(edge => edge.kind === "wall");
  const guards = edges.filter(edge => edge.kind === "guard");
  const guardProjectionTotal = guards.some(edge => guards.some(other => dot(edge.inward, other.inward) < -.65))
    ? guardProjection * 2 : guardProjection;
  const supportedGuards = width - guardProjectionTotal >= settings.minWidth ? guards : [];
  const handrails = chooseRail(walls, width - (supportedGuards.length ? guardProjectionTotal : 0), settings.minWidth);
  for (const edge of walls) {
    add(skirtingPart(edge, top, settings.finish), edge.span / 1000, `${key}-${edge.index}`);
  }
  for (const edge of handrails) {
    const aY = elevation(edge.a) + 900, bY = elevation(edge.b) + 900;
    if (Math.max(aY, bY) <= settings.wallHeight) {
      add(railPart("stair-handrail", "Wall-mounted stair handrail", edge, aY, bY, top, 42, 40, "wood"), edge.span / 1000, `${key}-${edge.index}`);
    }
  }
  for (const edge of supportedGuards) {
    const aY = elevation(edge.a) + 1000, bY = elevation(edge.b) + 1000;
    add(railPart("stair-guard", "Stair guard and top rail", edge, aY, bY, top, 0, 44, settings.metal, true), edge.span / 1000, `${key}-${edge.index}`);
  }
  if (light) {
    const mount = walls.find(edge => edge.span >= 145);
    if (mount) add(lightPart(mount, top, settings.warm), 1, key);
  }
  return { unresolved: edges.filter(edge => edge.kind === "unknown").length,
    constrained: Boolean(walls.length && !handrails.length || guards.length && !supportedGuards.length) };
}

function makeQuoteGroups(room, stair, parts) {
  const groups = new Map();
  const labels = {
    "stair-tread-finish": ["Stair tread finish", "m²", "Measured CAD tread plan area. Allow for cuts and confirm the flush finish build-up on site."],
    "stair-landing-finish": ["Stair landing finish", "m²", "Measured plan area of a drawn landing connected to the flight. Check the transition level on site."],
    "stair-riser-finish": ["Stair riser lining", "m²", "Measured CAD riser widths multiplied by model rises. Confirm actual riser heights and build-up on site."],
    "stair-skirting": ["Stair and landing skirting", "m", "Measured plan length along wall-backed stair and landing edges."],
    "stair-handrail": ["Wall-mounted stair handrail", "m", "Measured plan length along supported edges. Rail slope, fixings and extensions need site review."],
    "stair-guard": ["Stair guard and top rail", "m", "Measured plan length along drawn guard edges. Infill, loading and fixings need site review."],
    "stair-step-light": ["Recessed stair lights", "each", "Proposed positions on drawn wall edges. Verify mounting depth, wall continuation and wiring."]
  };
  return {
    add(part, quantity, suffix) {
      const group = groups.get(part.role) ?? { count: 0, quantity: 0, anchor: null };
      const id = `residential:${room.id}:${part.role}:${suffix ?? group.count + 1}`;
      const item = { ...part, id, cadId: stair.id, quote: null };
      if (group.anchor) item.quoteGroupId = group.anchor.id;
      else group.anchor = item;
      group.count++;
      group.quantity += quantity;
      groups.set(part.role, group);
      parts.push(item);
    },
    finish() {
      for (const [kind, { quantity, anchor }] of groups) {
        const [name, unit, evidence] = labels[kind];
        anchor.quote = { name, kind, quantity: round(quantity), unit, evidence, optional: kind === "stair-step-light" };
      }
    }
  };
}

function stairCamera(stair, first, next, rise) {
  const entry = stair.entryPoint ?? mix(first.a, first.b);
  const forward = minus(mix(next.a, next.b), entry);
  const index = Math.min(3, Math.floor(stair.stairSteps.length / 2));
  return { position: minus(entry, scale(forward, 520 / (Math.hypot(...forward) || 1))),
    target: centre(stair.stairSteps[index].outline), eye: 1.48, targetHeight: (rise[index] + 125) / 1000, fov: 57 };
}

export function designStairs({ drawing, room, openings = [], wallHeight = 3048, brief = {} }) {
  const stair = findStair(drawing, room);
  const parts = [];
  if (!stair) return { parts, condition: "Stair geometry needs review",
    notes: ["This stair label has no uniquely matching set of measurable CAD treads. Confirm the flight and landing geometry in the drawing."] };

  const rise = elevations(stair, brief);
  const notes = ["Verify floor-to-floor levels, individual risers and headroom on site. The plan provides horizontal geometry and the preview uses assumed elevations.",
    "Tread finish is shown flush with the existing schematic surface. Check material thickness, nosings, slip resistance and transitions on site."];
  const treads = stair.treads.map(({ points }) => line(...points));
  const landings = rise ? attachedLandings(drawing, stair, treads[0], treads.at(-1), rise) : [];
  let context = stair.bounds;
  if (landings.length) context = pathBounds({ points: [
    [context.minX, context.minY], [context.maxX, context.maxY], ...landings.flatMap(({ path }) => path.points)
  ] });
  const classify = wallEvidence(drawing, room, context, openings);
  const settings = { wallHeight, minWidth: brief.stairClearWidth ?? mountingClearance, warm: brief.lighting === "warm",
    finish: brief.flooring === "byRoom" ? "stone" : "wood", metal: brief.metal === "brass" ? "brass" : "metal" };
  const { add, finish } = makeQuoteGroups(room, stair, parts);
  let unresolved = false, constrained = false;
  for (const [i, { outline }] of stair.stairSteps.entries()) {
    const area = Math.abs(polygonArea(outline));
    const top = rise?.[i] ?? 18;
    add(surfacePart("stair-tread-finish", "Stair tread finish", outline, top, settings.finish), area / 1e6, i + 1);
    if (!rise) continue;

    const start = treads[i], end = treads[i + 1];
    const previous = rise[i - 1] ?? 0;
    const descending = stair.stairDirection === "down";
    add(stepFacing(start, previous, top, settings.finish), Math.abs(top - previous) * start.span / 1e6);
    const startHeight = descending ? previous : top;
    const endHeight = descending ? top : rise[i + 1] ?? top;
    const startPoint = mix(start.a, start.b), endPoint = mix(end.a, end.b);
    const advance = minus(endPoint, startPoint);
    const elevation = point => {
      const progress = dot(minus(point, startPoint), advance) / (dot(advance, advance) || 1);
      if (Math.abs(cross(start.axis, minus(point, start.a))) < 20) return startHeight;
      if (Math.abs(cross(end.axis, minus(point, end.a))) < 20) return endHeight;
      return startHeight + (endHeight - startHeight) * Math.max(0, Math.min(1, progress));
    };
    const status = decorateEdges({ edges: sideEdges(outline, [start, end], classify), elevation, top,
      width: Math.min(start.span, end.span), light: i % 3 === 1, settings, add, key: i + 1 });
    unresolved ||= Boolean(status.unresolved);
    constrained ||= status.constrained;
  }

  for (const { path, connections, width, area, rise: top } of landings) {
    add({ ...surfacePart("stair-landing-finish", "Stair landing finish", path.points, top, settings.finish), pathId: path.id }, area / 1e6, path.id);
    const status = decorateEdges({ edges: sideEdges(path.points, connections, classify), elevation: () => top, top,
      width, light: true, settings, add, key: `landing-${path.id}` });
    unresolved ||= Boolean(status.unresolved);
    constrained ||= status.constrained;
  }
  finish();

  if (!rise) notes.push("Travel direction needs confirmation. Review the measured tread finish in plan and verify levels before fitting risers, rails and lights.");
  if (!landings.length) notes.push("Landing extents, adjacent floor levels and connections need confirmation from a dimensioned plan or section.");
  if (unresolved || !rise) notes.push("Verify unclassified stair edges and drops before specifying guards. Fixings and wall continuation also need site review.");
  if (constrained) notes.push(`Some rail positions need a clearance review. The preview reserves ${settings.minWidth} mm of assumed clear stair width.`);
  return { parts, notes, condition: rise ? `${stair.stairDirection === "down" ? "Descending" : "Ascending"} · ${stair.stairSteps.length} measured treads` : "Measured treads · direction needs review",
    stairIds: [stair.id], ...(rise ? { camera: stairCamera(stair, treads[0], treads[1], rise) } : {}) };
}
