import { boundsOf, capsuleGeometry, centre, connectedByEndpoints, distance, kitchenCasework,
  seatGeometry, splitBed, splitDiningGroup, studyDeskGeometry } from "./furniture-geometry.js";

export const objectCategories = {
  unknown: "Unclassified", sofa: "Sofa", chair: "Chair", "coffee table": "Coffee table",
  "dining table": "Dining table", "round table": "Round table", "side table": "Side table", desk: "Desk", table: "Table", bed: "Bed",
  refrigerator: "Refrigerator", range: "Range / stove", cooktop: "Cooktop", "kitchen sink": "Kitchen sink",
  washbasin: "Washbasin", toilet: "Toilet", bathtub: "Bathtub", shower: "Shower", faucet: "Faucet", stairs: "Stairs",
  door: "Door", window: "Window", cabinet: "Cabinet", column: "Column", lighting: "Light fixture",
  other: "Other furniture"
};

const token = value => String(value ?? "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()
  .replace(/[^a-z0-9]+/g, " ").trim();
const numbered = /\d+[a-z0-9]*$/;
const rules = [
  ["washbasin", /^lavabo(?: |$)/],
  ["shower", /^(?:doccia|shower)(?: \d+)?$/],
  ["sofa", /^divano(?: |$)/],
  ["chair", /^(?:sedia|poltrona)(?: |$)/],
  ["coffee table", /^tavolino(?: |$)/],
  ["dining table", /^tavolo(?: \d+)?$/],
  ["side table", /^comodino(?: |$)/],
  ["cabinet", /^(?:armadio|mobile tv)(?: |$)/],
  ["bed", /^letto(?: |$)/],
  ["desk", /^scrivania(?: |$)/],
  ["faucet", /\b(?:faucet|tap|mixer)(?:\d+)?\b/],
  ["toilet", /\b(?:toilet|commode|water ?closet|wc|w c)(?:\d+)?\b/],
  ["washbasin", /\b(?:wash ?basin|wash ?bowl|lavatory|basin|(?:bath(?:room)?|wash ?room|vanity) sink)(?:\d+)?\b/],
  ["kitchen sink", /\bsink(?:\d+)?\b/],
  ["bathtub", /\b(?:bath ?tub|tub)(?:\d+)?\b/],
  ["refrigerator", /\b(?:refrigerator|refrig|fridge|freezer)(?:\d+)?\b|^ref\d+[a-z0-9]*$/],
  ["range", /\b(?:oven|stove|range)(?:\d+)?\b|^rgovn\d+[a-z0-9]*$/],
  ["cooktop", /\b(?:cook ?top|hob|burner)(?:\d+)?\b/],
  ["stairs", /\b(?:stair(?:s|case|way)?|stair case)(?:\d+)?\b/],
  ["door", /\bdoor(?:s|\d+)?\b/], ["window", /\bwindow(?:s|\d+)?\b/],
  ["column", /\bcolumn(?:s|\d+)?\b/], ["lighting", /\b(?:light(?:ing)? fixture|ceiling light|pendant light)\b/],
  ["sofa", /\b(?:sofa|couch|settee|loveseat)(?:\d+)?\b/],
  ["chair", /\b(?:chair|armchair|stool)(?:\d+)?\b/],
  ["coffee table", /\bcoffee ?table(?:\d+)?\b/],
  ["side table", /\b(?:(?:side|end|bedside) ?table|night ?stand)(?:\d+)?\b/],
  ["round table", /\b(?:round|circular|oval) ?(?:dining )?table(?:\d+)?\b/],
  ["dining table", /\bdining ?table(?:\d+)?\b|^din\d+x\d+$/],
  ["desk", /\bdesk(?:\d+)?\b(?! lamp\b)/],
  ["table", /\btable(?:\d+)?\b/],
  ["bed", /\b(?:bed|mattress)(?:\d+)?\b/],
  ["cabinet", /\b(?:cabinet|wardrobe|cupboard|closet)(?:\d+)?\b/]
];

export function classifyCadBlock(name, layer, originalName) {
  const layerName = token(layer);
  const symbol = token(originalName || name);
  if (/^(?:[a-z] )?(?:grid(?: markers?| bubbles?)?|axis|dimensions?|dims?|sheet|title block|annotation|text)$/.test(layerName)) {
    return { kind: "reference" };
  }
  const sanitary = /\b(?:sanitary|plumbing|plumb)\b/.test(layerName);
  if (sanitary && /^closet\d*$/.test(symbol)) return { kind: "toilet", classification: "Sanitary block name and layer" };
  const rule = rules.find(([, pattern]) => pattern.test(symbol));
  if (rule) return { kind: rule[0], classification: originalName ? `Dynamic block · ${originalName}` : "CAD block name" };
  const layerRule = /\b(window|windows|door|doors|column|columns)\b/.exec(layerName);
  if (layerRule) return { kind: layerRule[1].replace(/s$/, ""), classification: "CAD layer · verify symbol" };
  return { kind: "unknown" };
}

const furnitureLayer = layer => /\b(?:fur|furn|furnishings|furniture)\b/.test(token(layer));
const neutralLayer = layer => /^(?:hat|hatch|0)$/.test(token(layer));

function nearestLabel(notes, at, maximum) {
  let nearest;
  for (const note of notes) {
    if (!/^(?:bedroom|living(?: room| & dining)?|lounge|study(?: room)?|dining(?: room)?|kitchen|toilet|bathroom|powder)/i.test(note.text)) continue;
    const offset = distance(note.point, at);
    if (offset < maximum) { maximum = offset; nearest = note.text; }
  }
  return nearest;
}

export function classifyFurnitureBlock(item, notes) {
  if (item.kind === "bed") return splitBed(item);
  if (item.kind === "dining table") return splitDiningGroup(item);
  if (["chair", "sofa"].includes(item.kind)) return { ...item, ...seatGeometry(item) };
  if (item.kind !== "unknown" || !(furnitureLayer(item.layer) || item.paths.every(path => furnitureLayer(path.layer)))) return item;
  const { width, depth } = item.size;
  const length = Math.max(width, depth);
  const short = Math.min(width, depth);
  const label = nearestLabel(notes, centre(item.bounds), 4000);
  const lineCount = item.paths.filter(path => path.points.length === 2).length;
  if (numbered.test(item.name) && /^bedroom/i.test(label ?? "") && short >= 1000 && short <= 2450 &&
      length >= 1850 && length <= 3400 && lineCount >= 16 && item.paths.some(p => p.closed && p.points.length > 24)) {
    return splitBed({ ...item, kind: "bed", classification: "Bedroom label and furniture outline · verify" });
  }
  if (/^(?:living|lounge)/i.test(label ?? "") && short >= 620 && short <= 1100 && length >= 680 && length <= 3200 &&
      lineCount >= 9 && item.paths.length <= 20) {
    const seat = { ...item, kind: length >= 1150 ? "sofa" : "chair", classification: "Living area and seat-sized furniture linework · verify" };
    return { ...seat, ...seatGeometry(seat) };
  }
  return item;
}

function inferredItem(kind, paths, bounds, dimensions = {}) {
  const sourceIds = [...new Set(paths.map(path => path.id))].sort();
  const { minX, maxX, minY, maxY } = bounds;
  return { id: `symbol:${sourceIds[0]}`, name: `${objectCategories[kind]} linework`, kind,
    classification: "Drawing linework · verify", sourceIds,
    layer: paths[0].layer, bounds, origin: centre(bounds), angle: 0, paths,
    size: { width: maxX - minX, depth: maxY - minY }, ...dimensions };
}

function connectedFurniture(paths, items, notes) {
  const circles = [];
  const lines = [];
  const desks = [];
  for (const path of paths) {
    if (path.role !== "linework" || !(furnitureLayer(path.layer) || neutralLayer(path.layer))) continue;
    if (!path.closed) { lines.push(path); continue; }
    if (!furnitureLayer(path.layer)) continue;
    if (path.shape === "CIRCLE" || path.shape === "ELLIPSE") circles.push(path);
    else if (path.points.length === 4) desks.push(path);
  }
  if (lines.length > 2500) lines.length = 0;
  const groups = [];
  for (const group of connectedByEndpoints(lines)) {
    const curves = group.filter(path => path.points.length >= 15);
    if (group.length === 4 && curves.length === 2) circles.push(group);
    else if (group.length >= 4) groups.push(group);
  }
  const suggestions = [];
  const overlaps = (bounds, other) => {
    const overlapX = Math.min(bounds.maxX, other.maxX) - Math.max(bounds.minX, other.minX);
    const overlapY = Math.min(bounds.maxY, other.maxY) - Math.max(bounds.minY, other.minY);
    return overlapX > (bounds.maxX - bounds.minX) * .75 && overlapY > (bounds.maxY - bounds.minY) * .75;
  };
  const overlapsItem = bounds => [...items, ...suggestions].some(item => overlaps(bounds, item.bounds));
  const components = groups.map(group => ({ group, bounds: boundsOf(group) }));
  for (const component of components) {
    const layer = component.group[0].layer;
    const neutral = neutralLayer(layer);
    const longSide = Math.max(component.bounds.maxX - component.bounds.minX, component.bounds.maxY - component.bounds.minY);
    if (longSide < 620 || longSide > 3500) continue;
    if (!neutral && !/^(?:living|lounge)/i.test(nearestLabel(notes, centre(component.bounds), 3400) ?? "")) continue;
    const shell = components.filter(other => other.group[0].layer === layer &&
      (overlaps(component.bounds, other.bounds) || overlaps(other.bounds, component.bounds)))
      .flatMap(({ group }) => group);
    const bounds = boundsOf(shell);
    const long = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
    if (long < 620 || long > 3500 || overlapsItem(bounds)) continue;
    const interior = lines.filter(path => path.layer === layer && path.points.every(([x, y]) =>
      x >= bounds.minX - 2 && x <= bounds.maxX + 2 && y >= bounds.minY - 2 && y <= bounds.maxY + 2));
    if (neutral && interior.filter(path => path.points.length >= 15).length !== 2) continue;
    const kind = long >= 1150 ? "sofa" : "chair";
    const seat = inferredItem(kind, [...new Set([...shell, ...interior])], bounds);
    const placement = seatGeometry(seat);
    if (placement) suggestions.push({ ...seat, ...placement });
  }
  const chairs = [...items, ...suggestions].filter(item => item.kind === "chair");
  const seats = [...chairs, ...[...items, ...suggestions].filter(item => item.kind === "sofa")];
  const seatNearby = (at, within) => seats.some(({ bounds }) => distance(at, [
    Math.max(bounds.minX, Math.min(bounds.maxX, at[0])), Math.max(bounds.minY, Math.min(bounds.maxY, at[1]))
  ]) < within);
  for (const { group, bounds } of components) {
    const side = bounds.maxX - bounds.minX;
    const tall = bounds.maxY - bounds.minY;
    const at = centre(bounds);
    if (side < 350 || side > 520 || Math.abs(tall - side) > 35 || group.length !== 4 ||
        !seatNearby(at, 475) || overlapsItem(bounds)) continue;
    const inset = components.filter(other => other.group.length === 4 && other.group[0].layer === group[0].layer &&
      distance(centre(other.bounds), at) < 6 && other.bounds.minX >= bounds.minX + 5 &&
      other.bounds.maxX <= bounds.maxX - 5 && other.bounds.minY >= bounds.minY + 5 && other.bounds.maxY <= bounds.maxY - 5);
    if (inset.length >= 2) suggestions.push(inferredItem("side table", [...group, ...inset.flatMap(other => other.group)], bounds));
  }
  for (const path of desks) {
    const bounds = boundsOf([path]);
    if (!/^study/i.test(nearestLabel(notes, centre(bounds), 3000) ?? "") || overlapsItem(bounds)) continue;
    const placement = studyDeskGeometry(path, chairs);
    if (placement) suggestions.push(inferredItem("desk", [path], bounds, placement));
  }
  for (const circle of circles) {
    const paths = Array.isArray(circle) ? circle : [circle];
    const bounds = boundsOf(paths);
    const capsule = paths.length > 1 ? capsuleGeometry(paths) : {};
    const { width, depth } = capsule.size ?? { width: bounds.maxX - bounds.minX, depth: bounds.maxY - bounds.minY };
    const small = Math.min(width, depth);
    const large = Math.max(width, depth);
    const at = centre(bounds);
    if (small < 345 || large > 1850 || small / large < .48 || overlapsItem(bounds) ||
        suggestions.some(item => distance(item.origin, at) < 90)) continue;
    const nextToSeat = seatNearby(at, 750);
    const kind = capsule.tabletop && nextToSeat ? "coffee table" : large < 570 && nextToSeat ? "side table" : "round table";
    suggestions.push(inferredItem(kind, paths, bounds, { ...capsule, tabletop: capsule.tabletop ?? "round" }));
  }
  return suggestions;
}

export function recogniseCadLinework(paths, items, notes) {
  return [...items.flatMap(item => item.parts ?? []), ...connectedFurniture(paths, items, notes), ...kitchenCasework(paths, items, notes)];
}

