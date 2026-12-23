import { scopePlan } from "./drawing-figures.js";
import { kitchenEnvelope } from "./kitchen-design.js";
import { matchFloorRegions } from "./floor-regions.js";

const roomKinds = new Map(Object.entries({
  kitchen: "kitchen", bedroom: "bedroom", "bed room": "bedroom", "master bedroom": "bedroom",
  toilet: "bathroom", bathroom: "bathroom", bath: "bathroom", "bath room": "bathroom", washroom: "bathroom", "w.c.": "bathroom",
  "en-suite": "bathroom", ensuite: "bathroom", "half bath": "bathroom", cloakroom: "bathroom",
  "powder room": "bathroom", "powder rm.": "bathroom", "living room": "living", "living & dining": "living", "living and dining": "living",
  living: "living", lounge: "living", hall: "living", drawing: "living", "drawing room": "living",
  dining: "dining", "dining room": "dining", utility: "utility", "utility room": "utility", laundry: "utility",
  "washing area": "utility", "wash area": "utility", "laundry room": "utility",
  study: "study", "study room": "study", office: "study", balcony: "balcony", terrace: "balcony",
  staircase: "stairs", "existing staircase": "stairs", "new staircase": "stairs", "new stairs": "stairs", "proposed staircase": "stairs", stairs: "stairs",
  lift: "lift", shaft: "shaft", passage: "circulation", corridor: "circulation", foyer: "circulation", lobby: "circulation", entry: "circulation",
  "living / dining": "living", "soggiorno-pranzo": "living", soggiorno: "living", cucina: "kitchen", bagno: "bathroom",
  camera: "bedroom", "camera matrimoniale": "bedroom", disimpegno: "circulation", "rip.": "store",
  store: "store", "store room": "store", "puja room": "prayer", "pooja room": "prayer", "puja area": "prayer", "pooja area": "prayer"
}));
const length = String.raw`(?:\d+\s*'\s*(?:-\s*)?(?:\d+(?:\.\d+)?\s*")?|\d+(?:\.\d+)?\s*(?:mm|cm|m)?)`;
const dimensionsSuffix = new RegExp(`^(.*?)\\s+(${length})\\s*[x×]\\s*(${length})$`, "i");
const widthSuffix = new RegExp(`^(.*?)\\s+(${length})\\s+wide$`, "i");
const sizeUnit = { mm: 1, cm: 10, m: 1000 };
const mm = value => Math.round(value * 10) / 10;

function measure(text, sharedUnit) {
  const feetInches = /^(\d+)\s*'\s*(?:-\s*)?(?:(\d+(?:\.\d+)?)\s*")?$/.exec(text.trim());
  if (feetInches) {
    const inches = Number(feetInches[2] ?? 0);
    return inches < 12 ? mm((Number(feetInches[1]) * 12 + inches) * 25.4) : null;
  }
  const metric = /^(\d+(?:\.\d+)?)\s*(mm|cm|m)?$/i.exec(text.trim());
  return metric ? mm(Number(metric[1]) * sizeUnit[metric[2]?.toLowerCase() ?? sharedUnit]) : null;
}

export function parseRoomLabel(text) {
  const clean = String(text ?? "").replace(/[′’]/g, "'").replace(/[″”]/g, '"').replace(/\s+/g, " ").trim();
  const match = dimensionsSuffix.exec(clean);
  const narrow = widthSuffix.exec(clean);
  const name = (match?.[1] ?? narrow?.[1] ?? clean).replace(/\s+/g, " ").toLowerCase();
  const suffix = /(?:\s+|\s*[-#]\s*)(\d{1,3})$/.exec(name);
  const roomName = suffix ? name.slice(0, suffix.index) : name;
  const kind = roomKinds.get(roomName);
  if (!kind) return null;
  let dimensions = null;
  if (match) {
    const sharedUnit = (/[a-z]+$/i.exec(match[3].trim()) ?? /[a-z]+$/i.exec(match[2].trim()))?.[0]?.toLowerCase();
    const width = measure(match[2], sharedUnit);
    const depth = measure(match[3], sharedUnit);
    if (width > 0 && depth > 0) dimensions = { width, depth };
  }
  const number = suffix ? Number(suffix[1]) : null;
  const title = roomName.replace(/\b[a-z]/g, letter => letter.toUpperCase());
  const clearWidth = narrow && measure(narrow[2]);
  return { label: number == null ? title : `${title} ${number}`, kind, number, dimensions, ...(clearWidth > 0 && { clearWidth }) };
}

function measuredDetail(drawing, figure) {
  const name = parseRoomLabel(figure.topic) ?? parseRoomLabel(String(figure.label ?? "").replace(/\b(?:detail|plan|layout)\b/gi, "").trim());
  if (!name) return null;
  // The same interior-face measurement used by the room modeller keeps wall thickness out of the comparison.
  const envelope = kitchenEnvelope(scopePlan(drawing, figure));
  if (!envelope) return null;
  const dimensions = { width: mm(envelope.maxX - envelope.minX), depth: mm(envelope.maxY - envelope.minY) };
  return { id: figure.id, label: figure.label, dimensions, kind: name.kind, number: name.number };
}

function compare(room, detail) {
  if (room.kind !== detail.kind || room.number != null && detail.number != null && room.number !== detail.number || !room.dimensions) return null;
  const { width, depth } = room.dimensions;
  const direct = Math.max(Math.abs(width - detail.dimensions.width), Math.abs(depth - detail.dimensions.depth));
  const rotated = Math.max(Math.abs(width - detail.dimensions.depth), Math.abs(depth - detail.dimensions.width));
  const maxDifference = mm(Math.min(direct, rotated));
  if (maxDifference > Math.max(30, Math.max(width, depth) * .015)) return null;
  return { id: detail.id, label: detail.label, dimensions: detail.dimensions, maxDifference, swapped: rotated < direct };
}

const floorCache = new WeakMap();

export function roomDetailLinks(drawing, floorFigure, figures) {
  if (!drawing || !floorFigure?.bounds) return [];
  if (!floorCache.has(drawing)) floorCache.set(drawing, new Map());
  const cached = floorCache.get(drawing);
  const floorKey = [floorFigure.id, ...Object.values(floorFigure.bounds)].join(":");
  if (!cached.has(floorKey)) {
    const scoped = scopePlan(drawing, floorFigure);
    const areaNotes=scoped.notes.flatMap(note=>{
      const match=/^(?:s\s*=\s*)?(\d+(?:[.,]\d+)?)\s*m[²2]$/i.exec(note.text.trim());
      return match ? [{point:note.point,area:Number(match[1].replace(",", "."))*1e6}] : [];
    });
    const roomNotes = scoped.notes.flatMap(note => {
      const name = parseRoomLabel(note.text);
      if (!name) return [];
      const area=areaNotes.filter(candidate=>Math.abs(candidate.point[0]-note.point[0])<200 && candidate.point[1]<note.point[1])
        .sort((a,b)=>b.point[1]-a.point[1])[0];
      const reportedArea=area && note.point[1]-area.point[1]<=600 ? area.area : undefined;
      return [{...name,id:note.id,point:[...note.point],reportedArea}];
    });
    cached.set(floorKey, matchFloorRegions(scoped, roomNotes));
  }
  const roomNotes = cached.get(floorKey);
  if (!roomNotes.length) return [];
  const details = figures.filter(figure => figure.role === "plan" && figure.id !== floorFigure.id && figure.bounds)
    .map(figure => measuredDetail(drawing, figure)).filter(Boolean);
  const matches = roomNotes.map(room => ({ ...room,
    detailCandidates: details.map(detail => compare(room, detail)).filter(Boolean)
      .sort((a, b) => a.maxDifference - b.maxDifference || a.label.localeCompare(b.label)) }));
  const useCount = new Map();
  for (const room of matches) for (const { id } of room.detailCandidates) useCount.set(id, (useCount.get(id) ?? 0) + 1);
  return matches.map(room => ({ ...room, status: !room.detailCandidates.length ? "no match"
    : room.detailCandidates.length > 1 || useCount.get(room.detailCandidates[0].id) > 1 ? "ambiguous" : "candidate" }));
}

export function roomReviewProgress(room, detail, elevationIds = [], assignments = {}, finalized) {
  if (!detail) return { status: room.detailCandidates.length ? "Detail available" : "Plan only", confirmed: 0, total: 0 };
  const required = new Set(elevationIds);
  const saved = Object.entries(assignments).filter(([, value]) => required.has(value?.viewId))
    .map(([wall, { viewId, flipped }]) => [wall, viewId, Boolean(flipped)]).sort(([a], [b]) => a.localeCompare(b));
  const confirmed = new Set(saved.map(([, view]) => view)).size;
  const total = required.size;
  const evidence = total && confirmed === total ? JSON.stringify([detail.id, saved]) : undefined;
  const status = evidence ? (evidence === finalized ? "Finalized" : "Elevations reviewed")
    : total ? "Review elevations" : "Detail linked";
  return { status, confirmed, total, evidence };
}
