import { floorPortalApproaches } from "./floor-layout-options.js";
import { layoutBudget, searchLayouts } from "./layout-search.js";
import { containsPoint, pathBounds } from "./drawing-figures.js";
import { interiorSchemes } from "./interior-schemes.js";
import { premiumFinish, premiumSurfaces } from "./premium-materials.js";

const fabricColors = {
  oak: { textile: 0xb9a383, accent: 0x827155 },
  sage: { textile: 0xd6d2bd, accent: 0x859782 },
  graphite: { textile: 0x7b858a, accent: 0xb79a75 },
  ash: { textile: 0xc7c5b6, accent: 0x9b8a76 },
  cherry: { textile: 0xaf8071, accent: 0x7e655e },
  smoked: { textile: premiumSurfaces.brownLeather.swatch, accent: 0xafa79a },
  silver: { textile: premiumSurfaces.woolHerringbone.swatch, accent: 0xb4b5a9 },
  teak: { textile: premiumSurfaces.plaidBoucle.swatch, accent: 0x9a7964 },
  ivory: { textile: premiumSurfaces.chalkCotton.swatch, accent: 0xcdbeaa },
  pearl: { textile: premiumSurfaces.pearlJacquard.swatch, accent: 0xb1b9b8 }
};

export const floorConceptStyles = Object.fromEntries(interiorSchemes.map(scheme => {
  const { textile, accent } = fabricColors[scheme.id];
  const casework = scheme.finishes.front;
  const linen = { map: "linen", colorMap: false, normalStrength: .26 };
  const materials = {
    textile: scheme.upholstery ? premiumFinish(scheme.upholstery) : { ...linen, color: textile },
    casework: Object.hasOwn(premiumSurfaces, scheme.maps.front)
      ? { ...premiumFinish(scheme.maps.front), ...(scheme.id === "pearl" ? { color: 0xf5f1ed } : {}), colorMap: true }
      : { map: scheme.maps.front, colorMap: false, color: casework },
    accent: { ...linen, color: accent }
  };
  return [scheme.id, { ...scheme, label: scheme.name, textile, casework, accent, materials }];
}));

const legacyStyles = new Map([["warm", "oak"], ["soft", "sage"], ["contrast", "graphite"]]);

export function normalizeFloorConceptStyle(style) {
  if (typeof style !== "string") return undefined;
  return Object.hasOwn(floorConceptStyles, style) ? style : legacyStyles.get(style);
}

export function getFloorConceptStyle(style) {
  return floorConceptStyles[normalizeFloorConceptStyle(style)];
}

export const poojaConcepts = {
  oak: { variant: "open", label: "Open platform", finish: "Warm oak and ivory stone", height: 1270,
    timber: 0xaa774b, stone: 0xe8dcc5, metal: 0x997849, backing: 0xc2a780 },
  sage: { variant: "slatted", label: "Slatted screen", finish: "Pale oak and cream stone", height: 1340,
    timber: 0xb79771, stone: 0xece3ce, metal: 0xa98b61, backing: 0xd5c5a9 },
  graphite: { variant: "lattice", label: "Lattice screen", finish: "Dark walnut and warm limestone", height: 1340,
    timber: 0x644735, stone: 0xd3bf9b, metal: 0x886b40, backing: 0xa17d57 },
  ash: { variant: "slatted", label: "Slatted screen", finish: "Light ash and cream stone", height: 1340,
    timber: 0xcbbba3, stone: 0xf6eee0, metal: 0xa4a69f, backing: 0xab9b86 },
  cherry: { variant: "lattice", label: "Lattice screen", finish: "Cherry and rose-beige stone", height: 1340,
    timber: 0xbc7750, stone: 0xe5d3be, metal: 0x876e58, backing: 0xd3a083 },
  smoked: { variant: "lattice", label: "Lattice screen", finish: "Smoked walnut and veined stone", height: 1340,
    timber: 0x846452, stone: 0xb6ac98, metal: 0x68523a, backing: 0x9a8474 },
  silver: { variant: "slatted", label: "Slatted screen", finish: "Silver oak and ivory stone", height: 1340,
    timber: 0xc6aa87, stone: 0xe9dec9, metal: 0xa8aaa4, backing: 0xc5b5a2 },
  teak: { variant: "open", label: "Open platform", finish: "Teak and warm stone", height: 1270,
    timber: 0xa87647, stone: 0xd4c5ad, metal: 0x594938, backing: 0x997b57 },
  ivory: { variant: "slatted", label: "Slatted screen", finish: "Pale ash and cream marble", height: 1340,
    timber: 0xc7b393, stone: 0xede5d5, metal: 0xa29379, backing: 0xd3c2a7 },
  pearl: { variant: "open", label: "Open platform", finish: "Pale oak and pearl marble", height: 1270,
    timber: 0xd1bc9e, stone: 0xe7e4dc, metal: 0x999c94, backing: 0xd6d0c5 }
};

export const conceptRoomTypes = {
  living: "Living room", dining: "Dining room", bedroom: "Bedroom", kitchen: "Kitchen", bathroom: "Bathroom",
  study: "Study", balcony: "Balcony", utility: "Washing area", circulation: "Lobby", prayer: "Prayer area", store: "Store"
};

const brief = {
  living: [["sofa", 1700, 830, 800, true], ["coffee table", 660, 440, 430], ["chair", 590, 590, 800], ["side table", 390, 390, 520]],
  dining: [["dining table", 1360, 780, 740], ["cabinet", 850, 380, 900, true]],
  bedroom: [["bed", 1520, 2010, 630, true], ["side table", 430, 420, 550], ["cabinet", 880, 490, 1880, true]],
  kitchen: [["cabinet", 950, 530, 850, true], ["refrigerator", 610, 640, 1740, true], ["kitchen sink", 620, 505, 900, true]],
  bathroom: [["washbasin", 480, 405, 840, true], ["toilet", 385, 590, 760, true]],
  study: [["desk", 980, 520, 740, true], ["chair", 480, 500, 790], ["cabinet", 680, 350, 1050, true]],
  utility: [["washer", 600, 590, 850, true], ["cabinet", 510, 400, 890, true]],
  balcony: [["outdoor seat", 470, 490, 790, true], ["side table", 350, 350, 470]],
  circulation: [["bench", 860, 380, 485, true]],
  store: [["cabinet", 880, 430, 1720, true]]
};

const textileFurniture = /\b(?:chair|armchair|sofa|bed|seat|bench|stool)\b/;
const hardFurniture = /\b(?:table|cabinet|desk|wardrobe|sideboard|nightstand|shelf)\b/;
const furnitureLine = /(?:^|[-_\s])(?:furn?|furniture|hat)(?:$|[-_\s])/i;
const fixedLine = /door|swing|win[-_ ]?cill|window[-_ ]?sill|glazing|^(?:col|column)$/i;

export function floorConceptMaterial(kind, style) {
  const materials = getFloorConceptStyle(style)?.materials;
  if (!materials) return undefined;
  if (textileFurniture.test(kind)) return materials.textile;
  if (hardFurniture.test(kind)) return materials.casework;
  if (kind === "rug") return materials.accent;
  return undefined;
}

export function floorConceptColor(kind, style) {
  return floorConceptMaterial(kind, style)?.color;
}

function rectangle(x, y, width, depth) {
  return { minX: x - width / 2, maxX: x + width / 2, minY: y - depth / 2, maxY: y + depth / 2 };
}

function distanceToBox([x, y], bounds) {
  return Math.hypot(Math.max(bounds.minX - x, x - bounds.maxX, 0), Math.max(bounds.minY - y, y - bounds.maxY, 0));
}

function centre(bounds) {
  return [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2];
}

function overlap(a, b, clearance) {
  return a.minX - clearance < b.maxX && a.maxX + clearance > b.minX && a.minY - clearance < b.maxY && a.maxY + clearance > b.minY;
}

function assetFor(catalog, kind, size, roomKind) {
  const options = catalog.flatMap(asset => {
    const outdoor = asset.category === "Outdoor";
    const categoryMatch = asset.kinds.includes(kind) || kind === "outdoor seat" && outdoor && asset.kinds.includes("chair");
    if (!categoryMatch || (roomKind === "balcony" && kind !== "side table" && !outdoor)) return [];
    const width = asset.size.width * 1000, depth = asset.size.depth * 1000;
    if (width > size.width * 1.37 || depth > size.depth * 1.37 || width < size.width * .62 || depth < size.depth * .62) return [];
    const fit = Math.abs(Math.log(width / size.width)) + Math.abs(Math.log(depth / size.depth));
    return [[asset, fit]];
  });
  options.sort((a, b) => a[1] - b[1] || a[0].id.localeCompare(b[0].id));
  return options[0]?.[0].id;
}

function containsBox(room, box, spacing) {
  const chunksX = Math.ceil((box.maxX - box.minX) / spacing);
  const chunksY = Math.ceil((box.maxY - box.minY) / spacing);
  for (let x = 0; x <= chunksX; x++) for (let y = 0; y <= chunksY; y++) {
    const point = [box.minX + (box.maxX - box.minX) * x / chunksX, box.minY + (box.maxY - box.minY) * y / chunksY];
    if (!room.contains(point)) return false;
  }
  return true;
}

function fits(room, box, obstacles, drawnLines) {
  if (obstacles.some(other => overlap(box, other.bounds, 160) || other.clearance && overlap(box, other.clearance, 160))) return false;
  if ((room.openings ?? []).some(({ center }) => distanceToBox(center, box) < 530)) return false;
  if (drawnLines.some(path => path.points.some(point => distanceToBox(point, box) < 100))) return false;
  return containsBox(room, box, 180);
}

function intersectsSegment(box, [a, b], space = 0) {
  let start = 0, end = 1;
  for (const [axis, min, max] of [[0, box.minX - space, box.maxX + space], [1, box.minY - space, box.maxY + space]]) {
    const delta = b[axis] - a[axis];
    if (!delta) {
      if (a[axis] < min || a[axis] > max) return false;
      continue;
    }
    const first = (min - a[axis]) / delta, last = (max - a[axis]) / delta;
    start = Math.max(start, Math.min(first, last));
    end = Math.min(end, Math.max(first, last));
    if (start > end) return false;
  }
  return true;
}

function poojaProposal(drawing, room, style, obstacles, effort) {
  const inset = 45, approachDepth = 650;
  const roomLimits = [[room.bounds.minX, room.bounds.maxX], [room.bounds.minY, room.bounds.maxY]];
  const near = room.anchor ?? room.point ?? centre(room.bounds);
  const pooja = poojaConcepts[style];
  const walls = [], fixed = [], furniture = [];
  for (const path of drawing.paths ?? []) {
    if (path.role !== "wall" && !fixedLine.test(path.layer) && !furnitureLine.test(path.layer)) continue;
    const limits = pathBounds(path);
    if (!limits || !overlap(room.bounds, limits, 220)) continue;
    for (let i = 0; i < path.points.length - (path.closed ? 0 : 1); i++) {
      const segment = [path.points[i], path.points[(i + 1) % path.points.length]];
      if (path.role === "wall") walls.push(segment);
      if (path.role === "wall" || fixedLine.test(path.layer)) fixed.push(segment);
      else furniture.push(segment);
    }
  }
  const options=[];
  for (const [width, depth] of [[820, 320], [720, 300], [620, 280]]) {
    let best, minimum = Infinity;
    for (const [angle, axis, direction] of [[0, 1, 1], [90, 0, -1], [180, 1, -1], [270, 0, 1]]) {
      const cross = 1 - axis;
      const [min, max] = roomLimits[axis];
      const [edgeA, edgeB] = roomLimits[cross];
      const low = edgeA + inset + width / 2, high = edgeB - inset - width / 2;
      if (low > high || max - min < depth + approachDepth + inset * 2) continue;
      const back = direction === 1 ? min + inset : max - inset;
      const centres = [(edgeA + edgeB) / 2, high];
      for (let c = low; c < high; c += 90) centres.push(c);
      for (const c of centres) {
        const origin = [], front = [];
        origin[axis] = back + direction * depth / 2;
        front[axis] = back + direction * (depth + approachDepth / 2);
        origin[cross] = front[cross] = c;
        const dimensions = axis === 1 ? [width, depth] : [depth, width];
        const accessDimensions = axis === 1 ? [width, approachDepth] : [approachDepth, width];
        const bounds = rectangle(...origin, ...dimensions);
        const clearance = rectangle(...front, ...accessDimensions);
        const backing = walls.some(([a, b]) => {
          const distances = [direction * (back - a[axis]), direction * (back - b[axis])];
          const span = Math.min(c + width / 2, Math.max(a[cross], b[cross])) -
            Math.max(c - width / 2, Math.min(a[cross], b[cross]));
          return Math.abs(a[axis] - b[axis]) < 25 && distances.every(value => value >= 0 && value <= 220) && span >= width * .8;
        });
        const score = Math.hypot(origin[0] - near[0], origin[1] - near[1]) + (backing ? 0 : 1200);
        if ((room.shared && !backing) || score >= minimum || !containsBox(room, bounds, 80) || !containsBox(room, clearance, 80)) continue;
        if (obstacles.some(other => [other.bounds, other.clearance].some(box => box &&
          (overlap(bounds, box, 35) || overlap(clearance, box, 35))))) continue;
        if ((room.openings ?? []).some(({ center }) => distanceToBox(center, bounds) < 530)) continue;
        if (fixed.some(segment => intersectsSegment(bounds, segment, 25) || intersectsSegment(clearance, segment, 25))) continue;
        if (furniture.some(segment => intersectsSegment(bounds, segment, 35))) continue;
        minimum = score;
        best = { bounds, origin, angle, clearance };
      }
    }
    if (best) return { ...best, id: `proposal:${room.id}:pooja`, roomId: room.id, proposed: true, kind: "pooja",
      size: { width, depth }, height: pooja.height, name: `Pooja · ${pooja.label}`, layer: "Concept", paths: [], style, pooja };
  }
  return null;
}

function place(room, specs, obstacles, partner, drawnLines, candidateLimit = 1) {
  const [kind, width, depth, , againstWall] = specs;
  const { minX, minY, maxX, maxY } = room.bounds;
  const stride = Math.max(180, Math.max(maxX - minX, maxY - minY) / 48);
  const upper = Math.min(maxX - minX, maxY - minY);
  if (room.kind === "circulation" && upper < 1700) return [];
  if (room.kind === "balcony" && upper - Math.min(width, depth) < 720) return [];
  const near = partner ? centre(partner.bounds) : room.anchor ?? room.point ?? centre(room.bounds);
  const candidates = [];
  for (const angle of [0, 90, 180, 270]) {
    const turned = angle % 180 !== 0;
    const w = turned ? depth : width, d = turned ? width : depth;
    for (let x = minX + w / 2 + 105; x <= maxX - w / 2 - 105; x += stride) for (let y = minY + d / 2 + 105; y <= maxY - d / 2 - 105; y += stride) {
      const bounds = rectangle(x, y, w, d);
      const front = [x + (angle === 90 ? width * -.45 : angle === 270 ? width * .45 : 0),
        y + (angle === 0 ? depth * .45 : angle === 180 ? depth * -.45 : 0)];
      const rear = { 0: bounds.minY - minY, 90: maxX - bounds.maxX, 180: maxY - bounds.maxY, 270: bounds.minX - minX }[angle];
      const separation = Math.hypot(near[0] - x, near[1] - y);
      const score = againstWall ? rear + separation * .20
        : (partner ? Math.abs(separation - (kind === "chair" ? 540 : 800)) : separation) +
          Math.hypot(front[0] - near[0], front[1] - near[1]) * .08;
      if (score >= (candidates[candidateLimit - 1]?.score ?? Infinity) || !fits(room, bounds, obstacles, drawnLines)) continue;
      candidates.push({ bounds, origin: [x, y], angle, score });
      candidates.sort((a,b)=>a.score-b.score);
      if (candidates.length>candidateLimit) candidates.pop();
    }
  }
  return candidates;
}

const matches = (actual, requested) => actual === requested || requested === "coffee table" && actual === "round table" ||
  requested === "outdoor seat" && actual === "chair";

function selectedSurfaceRegions(rooms, floorStyle, roomChoices) {
  const regions = rooms.flatMap(room => {
    if (!room.usable || !room.bounds || !room.contains || !Object.hasOwn(conceptRoomTypes, room.kind)) return [];
    const override = normalizeFloorConceptStyle(roomChoices?.[room.id]);
    const style = override ?? floorStyle;
    if (!style) return [];
    const { id, kind, bounds, contains } = room;
    const area = (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY);
    return [{ region: { id, kind, bounds, contains, style }, explicit: Boolean(override), area }];
  });
  // In shared areas, prefer an individual room choice, then the smaller boundary.
  return regions.sort((a, b) => Number(b.explicit) - Number(a.explicit) || a.area - b.area)
    .map(({ region }) => region);
}

export function furnishPlan(drawing, rooms, selection = {}, catalog = [], specialisedRoomIds = new Set(), effort, trace, openings = []) {
  const proposals = [];
  const styles = Object.create(null);
  const drafted = drawing.items ?? [];
  const results = [];
  const protectedApproaches = floorPortalApproaches(rooms,drawing,openings).map(({position,width,depth,angle})=>{
    const dimensions = Math.abs(angle) % 180 > 45 && Math.abs(angle) % 180 < 135 ? [depth,width] : [width,depth];
    return {bounds:rectangle(...position,...dimensions)};
  });
  const floorStyle = normalizeFloorConceptStyle(selection.floor);
  const surfaceRegions = selectedSurfaceRegions(rooms, floorStyle, selection.byRoom);
  const roomStyles = new Map(surfaceRegions.map(({ id, style }) => [id, style]));
  const styledCounts = new Map();
  for (const item of drafted) {
    const center = centre(item.bounds);
    const region = surfaceRegions.find(({ contains }) => contains(center));
    const style = region?.style ?? floorStyle;
    if (!floorConceptMaterial(item.kind, style)) continue;
    styles[item.id] = style;
    if (region) styledCounts.set(region.id, (styledCounts.get(region.id) ?? 0) + 1);
  }
  // Resolve the prayer approach first so adjoining rooms cannot furnish across it.
  const ordered = [...rooms.filter(room => room.kind === "prayer"), ...rooms.filter(room => room.kind !== "prayer")];
  for (const room of ordered) {
    const style = roomStyles.get(room.id);
    if (!style || specialisedRoomIds.has(room.id)) continue;
    const original = drafted.filter(item => room.contains(centre(item.bounds)));
    const styled = styledCounts.get(room.id) ?? 0;
    if (room.kind === "prayer") {
      const proposal = poojaProposal(drawing, room, style, [...drafted, ...protectedApproaches, ...proposals], effort);
      if (proposal) proposals.push(proposal);
      results.push({ id: room.id, count: Number(Boolean(proposal)), styled });
      continue;
    }
    const deck = brief[room.kind];
    if (!deck) continue;
    const drawnLines = (drawing.paths ?? []).filter(path => furnitureLine.test(path.layer) &&
      path.role === "linework" && path.points.some(point => containsPoint(room.bounds, point, 100)));
    const budget=layoutBudget(effort);
    const width=effort ? budget.width : 1;
    let variants=[{items:[],score:0}];
    for (const spec of deck) {
      const [kind, widthMm, depth, height] = spec;
      if (original.some(item => matches(item.kind, kind))) continue;
      const nearType = { "side table": room.kind === "bedroom" ? "bed" : "chair", "coffee table": "sofa",
        chair: room.kind === "study" ? "desk" : "coffee table" }[kind];
      const size={width:widthMm,depth};
      const assetId=assetFor(catalog,kind,size,room.kind);
      variants=variants.flatMap(variant=>{
        const companion=[...original,...variant.items].find(item=>matches(item.kind,nearType));
        const positions=place(room,spec,[...drafted,...protectedApproaches,...proposals,...variant.items],companion,drawnLines,width);
        return [...positions.map(({score,...position})=>({items:[...variant.items,{...position,
          id:`proposal:${room.id}:${kind}`,roomId:room.id,proposed:true,kind,size,height,
          name:`Proposed ${kind}`,layer:"Concept",paths:[],style,assetId}],score:variant.score+1e5-score})),
          ...(effort || !positions.length ? [variant] : [])];
      }).sort((a,b)=>b.score-a.score).slice(0,width);
    }
    const added=searchLayouts({candidates:variants,effort,trace,stageName:"secondary room",evaluate:variant=>({value:variant.items,score:variant.score})}).options[0]??[];
    proposals.push(...added);
    results.push({ id: room.id, count: added.length, styled });
  }
  return { proposals, styles, results, surfaceRegions };
}
