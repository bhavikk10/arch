import { interiorSchemes } from "./interior-schemes.js";
import { premiumFinish } from "./premium-materials.js";
import { containsPoint, defaultCeiling, pathBounds } from "./drawing-figures.js";
import { centre, distance } from "./furniture-geometry.js";

const material = (label, color, map, grain) => ({ label, color: grain ? 0xfff9f1 : color, swatch: color, map, grain });
const wood = {
  oak: material("Natural oak veneer", 0xaf8053, "oak", "vertical"),
  ash: material("Light ash veneer", 0xc7af8e, "ash", "horizontal"),
  walnut: material("European walnut veneer", 0x775039, "europeanWalnut", "vertical"),
  cherry: material("Cherry veneer", 0xbc7750, "cherry", "vertical"),
  smokedWalnut: { ...premiumFinish("smokedWalnut"), grain: "vertical" },
  silverOak: { ...premiumFinish("silverOak"), grain: "vertical" },
  teak: { ...premiumFinish("teak"), grain: "vertical" }
};
wood.bleachedAsh = material("Bleached ash veneer", 0xe1d1b8, "ash", "vertical");
wood.paleOak = { ...premiumFinish("silverOak"), label: "Pale oak veneer", color: 0xf5f1ed, grain: "vertical" };
const painted = {
  sage: material("Matte sage", 0x697b6d, "plaster"),
  terrazzo: material("Warm terrazzo", 0xc2b5a3, "terrazzo"),
  granite: material("Granite", 0xa7a39b, "granite"),
  marble: material("Pale marble", 0xe4d9c5, "stone"),
  limestone: material("Warm limestone-look panel", 0xc2ac8e, "beigePlaster"),
  linen: material("Linen-texture laminate", 0xd5c9b5, "plaster"),
  graphite: material("Matte graphite laminate", 0x464443, "greyPlaster"),
  greige: material("Matte greige laminate", 0xc2b5a3, "plaster"),
  travertine: premiumFinish("travertine"),
  clayPlaster: premiumFinish("clayPlaster"),
  creamMarble: premiumFinish("creamMarble"),
  pearlMarble: premiumFinish("pearlMarble")
};

export const livingFinishOptions = {
  panel: { ...painted, ...wood },
  cabinet: { ...wood, sage: painted.sage, greige: painted.greige, graphite: painted.graphite },
  accent: { ...wood, graphite: painted.graphite, brass: material("Brushed brass", 0x9f8056), bronze: material("Aged bronze", 0x68523a) },
  upholstery: {
    oatmeal: material("Oatmeal weave", 0xb7a48b), mist: material("Mist linen", 0xc4c5bc),
    olive: material("Olive weave", 0x879075), charcoal: material("Charcoal weave", 0x65615d),
    brownLeather: premiumFinish("brownLeather"), woolHerringbone: premiumFinish("woolHerringbone"),
    plaidBoucle: premiumFinish("plaidBoucle"), ivoryLeather: premiumFinish("ivoryLeather"),
    chalkCotton: premiumFinish("chalkCotton"), pearlJacquard: premiumFinish("pearlJacquard")
  },
  tables: { ...wood, limestone: painted.limestone, graphite: painted.graphite, travertine: painted.travertine,
    creamMarble: painted.creamMarble, pearlMarble: painted.pearlMarble }
};

export const livingBriefOptions = {
  direction: { "": "Any look", warm: "Warm and natural", soft: "Soft colour", light: "Light and understated", dramatic: "Dark and tailored" },
  budget: { "": "Any budget", economy: "Economy", mid: "Mid-range", premium: "Premium" },
  priority: { "": "Any priority", circulation: "Clearer circulation", storage: "Concealed storage", display: "Open display" }
};

const livingProfiles = {
  oak: ["mid", "storage", "marble", "oak", "graphite", "oatmeal", "oak", "Oak fronts, a pale marble top and warm upholstery."],
  sage: ["mid", "storage", "terrazzo", "sage", "brass", "olive", "ash", "Sage fronts, terrazzo, brass and soft olive textiles."],
  graphite: ["premium", "display", "granite", "graphite", "brass", "charcoal", "walnut", "Graphite fronts, granite, walnut tables and dark upholstery."],
  ash: ["economy", "circulation", "limestone", "ash", "graphite", "mist", "ash", "Light ash, cream stone and pale upholstery."],
  cherry: ["premium", "storage", "terrazzo", "cherry", "graphite", "oatmeal", "cherry", "Cherry fronts with terrazzo and a warm neutral textile."],
  smoked: ["premium", "storage", "travertine", "smokedWalnut", "bronze", "brownLeather", "smokedWalnut", "Continuous stone, smoked walnut and chestnut leather."],
  silver: ["premium", "circulation", "travertine", "silverOak", "graphite", "woolHerringbone", "silverOak", "Silver oak and vein-cut stone with stone-grey herringbone wool."],
  teak: ["premium", "display", "clayPlaster", "teak", "bronze", "plaidBoucle", "teak", "Teak and clay with patterned terracotta and plaid wool."],
  ivory: ["premium", "circulation", "creamMarble", "bleachedAsh", "bronze", "chalkCotton", "creamMarble", "Pale ash, honed marble and textured chalk cotton."],
  pearl: ["premium", "storage", "pearlMarble", "paleOak", "graphite", "pearlJacquard", "pearlMarble", "Pale oak, pearl marble and a quiet woven jacquard."]
};

export function livingSchemeId(id) {
  return id === "linen" ? "ash" : id === "walnut" ? "graphite" : id;
}

const cabinetDimensions = { width: 1520, depth: 360, height: 430 };

export const livingConceptOptions = interiorSchemes.map(scheme => {
  const [budget, priority, panel, cabinet, accent, upholstery, tables, summary] = livingProfiles[scheme.id];
  return { ...scheme, finishes: { panel, cabinet, accent, upholstery, tables }, summary, budget, priority, dimensions: cabinetDimensions,
    palette: { floor: scheme.finishes.floor, wall: scheme.finishes.wall, floorMap: scheme.maps.floor, wallMap: scheme.maps.wall } };
});

const furnitureLayer = /(?:^|[-_\s])(?:fur|furn|furniture)(?:$|[-_\s])/i;
const seating = /^(?:sofa|chair|armchair|bench|seat)$/;
const supportedRooms = new Set(["living", "dining", "unknown"]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const delta = (a, b) => [a[0] - b[0], a[1] - b[1]];
const step = (p, axis, by) => [p[0] + axis[0] * by, p[1] + axis[1] * by];
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const rounded = (n, precision = 10) => Math.round(n * precision) / precision;
const corners = ({ minX, minY, maxX, maxY }) => [[minX, minY], [minX, maxY], [maxX, minY], [maxX, maxY]];
const spread = (points, origin, axis) => {
  const values = points.map(point => dot(delta(point, origin), axis));
  return [Math.min(...values), Math.max(...values)];
};

function rectangleTrace(path) {
  if (!path.id || path.role !== "linework" || !path.closed || !furnitureLayer.test(path.layer)) return null;
  const last = path.points.at(-1);
  const points = last && distance(path.points[0], last) <= 2 ? path.points.slice(0, -1) : path.points;
  if (points.length !== 4) return null;
  const vectors = points.map((point, index) => delta(points[(index + 1) % 4], point));
  const lengths = vectors.map(vector => Math.hypot(...vector));
  const width = Math.max(...lengths), depth = Math.min(...lengths);
  if (width < 350 || width > 2600 || depth < 12 || depth > 130 || width / depth < 7 ||
      Math.abs(lengths[0] - lengths[2]) > 3 || Math.abs(lengths[1] - lengths[3]) > 3) return null;
  const axes = vectors.map((vector, index) => vector.map(value => value / lengths[index]));
  if (axes.some((axis, index) => Math.abs(dot(axis, axes[(index + 1) % 4])) > .04)) return null;
  let tangent = axes[lengths.indexOf(width)];
  if (tangent[0] < -.001 || Math.abs(tangent[0]) <= .001 && tangent[1] < 0) tangent = tangent.map(value => -value);
  const bounds = pathBounds(path);
  return { pathId: path.id, layer: path.layer, bounds, point: centre(bounds), width, depth, tangent };
}

function seatsAcross(drawing, room, trace) {
  const cross = [-trace.tangent[1], trace.tangent[0]];
  const seats = (drawing.items ?? []).filter(item => seating.test(item.kind) && item.bounds &&
    !/\:chair\:/i.test(item.id) && room.contains(centre(item.bounds)));
  const sides = [1, -1].map(side => {
    const normal = cross.map(value => value * side);
    let weight = 0;
    const seatPoint = [0, 0];
    for (const seat of seats) {
      const point = centre(seat.bounds), offset = delta(point, trace.point);
      const forward = dot(offset, normal), lateral = Math.abs(dot(offset, trace.tangent));
      if (forward < 550 || forward > 6000 || lateral > Math.min(2800, forward * 1.25)) continue;
      const value = (seat.kind === "sofa" ? 2 : 1) / Math.max(1, Math.hypot(forward, lateral) / 2100);
      weight += value;
      seatPoint[0] += offset[0] * value;
      seatPoint[1] += offset[1] * value;
    }
    return { normal, weight, seatPoint: weight ? step(trace.point, seatPoint, 1 / weight) : null };
  }).sort((a, b) => b.weight - a.weight);
  return sides[0].weight > 0 ? sides[0] : null;
}

function companionTrace(trace, other) {
  if (trace === other || other.layer.toLowerCase() !== trace.layer.toLowerCase() || other.width > trace.width * .78 ||
      other.width < trace.width * .28 || Math.abs(dot(trace.tangent, other.tangent)) < .997) return false;
  const offset = delta(other.point, trace.point);
  const perpendicular = Math.abs(dot(offset, [-trace.tangent[1], trace.tangent[0]]));
  return Math.abs(dot(offset, trace.tangent)) < trace.width * .14 &&
    Math.abs(perpendicular - (trace.depth + other.depth) / 2) < 36;
}

function wallSupport(paths, trace, normal) {
  let match = null;
  for (const path of paths) {
    if (path.role !== "wall") continue;
    const points = path.closed ? [...path.points, path.points[0]] : path.points;
    for (const [i, a] of points.slice(0, -1).entries()) {
      const b = points[i + 1];
      const [from, to] = spread([a, b], trace.point, trace.tangent);
      if (from > -trace.width / 2 + 12 || to < trace.width / 2 - 12) continue;
      const offset = dot(delta(a, trace.point), normal);
      if (Math.abs(dot(delta(b, a), normal)) > 12 || offset >= 0 || offset < -190 || match?.offset >= offset) continue;
      match = { wallId: path.id, wallPoint: step(trace.point, normal, offset), offset, from, to };
    }
  }
  return match;
}

function footprintLimits(drawing, room, openings, trace, point, normal, wall, sourceItemIds) {
  const tangent = trace.tangent;
  const roomOpenings = (room.openings ?? []).filter(opening => opening.center).map(({ center: [x, y] }) =>
    ({ minX: x - 300, maxX: x + 300, minY: y - 300, maxY: y + 300 }));
  const drawnOpenings = (drawing.paths ?? []).filter(path => /door|swing|glaz|window/i.test(path.layer)).map(pathBounds);
  const furniture = (drawing.items ?? []).filter(item => item.bounds && !sourceItemIds.includes(item.id));
  const obstructions = [...furniture.map(item => [item.bounds, 75]), ...roomOpenings.map(bounds => [bounds, 80]),
    ...openings.filter(opening => opening.bounds).map(opening => [opening.bounds, 100]),
    ...drawnOpenings.map(bounds => [bounds, 50])].map(([bounds, allowance]) => ({
    sideways: spread(corners(bounds), point, tangent).map((value, i) => value + (i ? allowance : -allowance)),
    forward: spread(corners(bounds), point, normal).map((value, i) => value + (i ? allowance : -allowance))
  }));
  const limits = Math.floor(Math.min(2400, wall ? 2 * Math.min(-wall.from, wall.to) : 2400) / 10) * 10;
  function fits(width, depth) {
    const start = wall ? 10 : 0;
    if (obstructions.some(({ sideways, forward }) =>
      sideways[0] < width / 2 && sideways[1] > -width / 2 && forward[0] < depth && forward[1] > start)) return false;
    const divisions = Math.ceil(width / 90);
    for (let i = 0; i <= divisions; i++) {
      const line = step(point, tangent, width * (i / divisions - .5));
      if ([start, depth * .5, depth].some(offset => !room.contains(step(line, normal, offset)))) return false;
    }
    return true;
  }
  // First establish a modest cabinet depth, then derive both limits against that same footprint.
  let maxWidth = limits;
  while (maxWidth >= 1000 && !fits(maxWidth, 260)) maxWidth -= 20;
  if (maxWidth < 1000) return null;
  let maxDepth = 520;
  while (maxDepth > 260 && !fits(maxWidth, maxDepth)) maxDepth -= 10;
  return { maxWidth, maxDepth };
}

export function findLivingTvCandidates(drawing, room, openings = []) {
  if (!drawing || !room?.contains || room.usable === false || !supportedRooms.has(room.kind)) return [];
  const traces = (drawing.paths ?? []).flatMap(path => {
    const trace = rectangleTrace(path);
    return trace && room.contains(trace.point) ? [trace] : [];
  }).sort((a, b) => b.width - a.width || a.pathId.localeCompare(b.pathId));
  const used = new Set();
  const candidates = [];
  for (const trace of traces) {
    if (trace.width < 850 || used.has(trace.pathId)) continue;
    const secondary = traces.find(other => !used.has(other.pathId) && companionTrace(trace, other));
    const seats = seatsAcross(drawing, room, trace);
    if (!seats) continue;
    const wall = wallSupport(drawing.paths ?? [], trace, seats.normal);
    if (!wall && !secondary && room.kind === "unknown") continue;
    const mount = wall ? "wall" : "cabinet";
    const point = wall?.wallPoint ?? trace.point;
    const sourceItemIds = (drawing.items ?? []).filter(item => /^(?:tv|television|media console)$/i.test(item.kind) &&
      item.bounds && containsPoint(trace.bounds, centre(item.bounds), 110)).map(item => item.id);
    const fit = footprintLimits(drawing, room, openings, trace, point, seats.normal, wall, sourceItemIds);
    if (!fit) continue;
    const sourceIds = secondary ? [trace.pathId, secondary.pathId] : [trace.pathId];
    sourceIds.forEach(id => used.add(id));
    const source = secondary ? "Paired thin furniture outlines" : "Thin furniture outline";
    const evidence = `${source} on ${trace.layer}, CAD ${sourceIds.join(" / ")}. ${wall ? `Wall face CAD ${wall.wallId}.` : "TV and low cabinet at the drawn location."} Screen faces the drawn seating.`;
    candidates.push({ ...trace, ...fit, id: `living:tv:${trace.pathId}`, roomId: room.id, mount, point, sourcePoint: trace.point,
      sourceIds, sourceItemIds, normal: seats.normal, seatPoint: seats.seatPoint, ...(wall && { wallId: wall.wallId, wallPoint: wall.wallPoint }),
      width: rounded(trace.width), depth: rounded(trace.depth), label: `${wall ? "Wall-backed TV" : "Living–dining TV divider"} · CAD ${trace.pathId}`,
      evidence, score: seats.weight + Number(Boolean(secondary)) + Number(Boolean(wall)) });
  }
  return candidates.sort((a, b) => b.score - a.score || a.pathId.localeCompare(b.pathId));
}

export function rankLivingConcepts(candidate, brief = {}) {
  if (!candidate) return [];
  return livingConceptOptions.map(concept => {
    const reasons = [];
    let score = 0;
    for (const [key, weight] of [["direction", 4], ["budget", 3], ["priority", 2]]) {
      if (brief[key] === concept[key]) {
        score += weight;
        reasons.push(livingBriefOptions[key][concept[key]]);
      }
    }
    if (concept.dimensions.width > candidate.maxWidth || concept.dimensions.depth > candidate.maxDepth ||
        Number.isFinite(brief.wallHeight) && concept.dimensions.height > brief.wallHeight - 100) {
      score -= 3;
      reasons.push("Resize to fit the available site envelope");
    } else {
      score += 2;
      reasons.push("Fits the measured plan footprint");
    }
    return { ...concept, score, reasons };
  }).sort((a, b) => b.score - a.score);
}

const displayFinish = { id: "screen", ...material("Black screen", 0x171c20) };

function quantityRows(components, candidate, topFinish) {
  return components.flatMap(component => {
    const { id, kind, name, width, depth, height, finish } = component;
    const evidence = `Concept dimensions at CAD ${candidate.sourceIds.join(" / ")}`;
    const base = { componentId: id, finishId: finish.id, evidence };
    const area = kind === "cabinet" ? width * height + 2 * depth * height
      : kind === "shelf" ? width * depth : width * height;
    const finishRow = { ...base, id: `${id}:area`, name: `${name} · ${finish.label}`, kind: "living-finish",
      quantity: rounded(area / 1e6, 10000), unit: "m²" };
    const itemRow = { ...base, id: `${id}:each`, name, kind: "living-item", quantity: 1, unit: "each" };
    if (kind === "screen") return [itemRow];
    return kind === "cabinet" || kind === "shelf"
      ? [finishRow, { ...finishRow, id: `${id}:top`, name: `TV cabinet top · ${topFinish.label}`, finishId: topFinish.id,
        quantity: rounded(width * depth / 1e6, 10000) }, { ...itemRow, name: `${name} · fabrication allowance` }] : [finishRow];
  });
}

export function buildLivingConcept(candidate, selection = {}) {
  if (!candidate?.id || selection.confirmedCandidateId !== candidate.id) return null;
  const concept = livingConceptOptions.find(option => option.id === livingSchemeId(selection.conceptId)) ?? livingConceptOptions[0];
  const wallHeight = Number.isFinite(selection.wallHeight) && selection.wallHeight > 0 ? selection.wallHeight : defaultCeiling;
  if (wallHeight < 1400 || candidate.maxWidth < 1000 || candidate.maxDepth < 200) return null;
  const finishes = Object.fromEntries(Object.entries(concept.finishes).map(([zone, preset]) => {
    const catalog = livingFinishOptions[zone];
    const chosen = selection.finishes?.[zone];
    const id = Object.hasOwn(catalog, chosen) ? chosen : preset;
    return [zone, { ...catalog[id], id }];
  }));
  if (candidate.maxWidth < candidate.width) return null;
  const warnings = [];
  const sizes = { width: [Math.max(1000, candidate.width), candidate.maxWidth], depth: [200, candidate.maxDepth],
    height: [270, Math.min(650, wallHeight - 100 - candidate.width * 9 / 16)] };
  if (sizes.height[1] < sizes.height[0]) return null;
  const dimensions = Object.fromEntries(Object.entries(sizes).map(([key, [min, max]]) => {
    const edit = selection.dimensions?.[key];
    const requested = Number.isFinite(edit) ? edit : concept.dimensions[key];
    const value = clamp(requested, min, max);
    if (value !== requested) warnings.push(`${key[0].toUpperCase()}${key.slice(1)} adjusted to ${value} mm to fit the site limits.`);
    return [key, value];
  }));
  const { width, depth, height } = dimensions;
  const { pathId, point, normal, tangent } = candidate;
  const id = `living:${pathId}:${concept.id}`;
  const components = [];
  const part = (key, kind, name, slot, width, depth, height, offset, projection, bottom) => {
    components.push({ id: `${id}:${key}`, kind, name, pathId, conceptZone: slot, width, depth, height, offset, projection,
      bottom, finish: slot === "screen" ? displayFinish : finishes[slot] });
  };
  const displayHeight = candidate.width * 9 / 16;
  part("base", "cabinet", "Low TV cabinet", "cabinet", width, depth, height, 0, 0, 0);
  part("screen", "screen", "TV screen allowance", "screen", candidate.width, 42, displayHeight, 0, 0, height);
  return { ...concept, id, conceptId: concept.id, candidate, point, normal, tangent, finishes, dimensions, limits: sizes, wallHeight, components,
    quantities: quantityRows(components, candidate, finishes.panel), warnings };
}
