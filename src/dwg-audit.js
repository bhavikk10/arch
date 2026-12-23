import { doorPreviewEntities } from "./dwg-door-preview.js";

const undecodedEntityTypes = new Set(["UNKNOWN_ENT", "PROXY_ENTITY", "ACAD_PROXY_ENTITY"]);

function hexHandle(value) {
  if (Array.isArray(value)) value = value.at(-1);
  if (typeof value === "number") return Number.isSafeInteger(value) && value > 0 ? value.toString(16).toUpperCase() : null;
  if (typeof value !== "string" || !/^[\da-f]+$/i.test(value)) return null;
  return value.replace(/^0+/, "").toUpperCase() || null;
}

function scanConvertedDxf(dxf) {
  const handles = new Set();
  const allHandles = new Set();
  const lines = dxf.split(/\r+\n|\r|\n/);
  let section = "";
  let entityEnd = -1;
  let seedLine = -1;
  let handle = null;
  let recordHasHandle = false;
  let paper = false;
  for (let index = 0; index + 1 < lines.length; index += 2) {
    const code = lines[index].trim();
    const value = lines[index + 1].trim();
    if (code === "0") {
      if (section === "ENTITIES" && handle && !paper) handles.add(handle);
      handle = null;
      recordHasHandle = false;
      paper = false;
      if (value === "SECTION") section = lines[index + 2]?.trim() === "2" ? lines[index + 3]?.trim() : "";
      if (value === "ENDSEC") {
        if (section === "ENTITIES") entityEnd = index;
        section = "";
      }
    } else if (section === "ENTITIES") {
      if (code === "5" && !recordHasHandle) handle = hexHandle(value);
      if ((code === "67" && value === "1") || (code === "410" && value.toUpperCase() !== "MODEL")) paper = true;
    }
    if (section === "HEADER" && code === "9" && value === "$HANDSEED" && lines[index + 2]?.trim() === "5") {
      seedLine = index + 3;
    }
    // A SORTENTSTABLE can repeat group 5 for draw-order keys. Only its first
    // handle identifies the object itself.
    if (index + 1 === seedLine || (!recordHasHandle && section !== "HEADER" && (code === "5" || code === "105"))) {
      const valueHandle = hexHandle(value);
      if (valueHandle) allHandles.add(valueHandle);
      recordHasHandle = true;
    }
  }
  if (entityEnd < 0) throw new Error("DXF entity section unavailable");
  return { handles, allHandles, lines, entityEnd, seedLine };
}

function unresolvedEntities(native) {
  if (!Array.isArray(native?.OBJECTS)) throw new Error("Native entity inventory unavailable");
  const classes = new Map((native.CLASSES ?? []).map(entry => [entry.number, entry.dxfname]));
  const blockOwners = new Map(native.OBJECTS.filter(entry => entry.object === "BLOCK_HEADER" && hexHandle(entry.handle))
    .map(entry => [hexHandle(entry.handle), entry.name?.toUpperCase()]));
  const entities = [];
  let unknownOwnership = 0;
  let unknownHandle = 0;
  for (const entry of native.OBJECTS) {
    if (!undecodedEntityTypes.has(entry.entity)) continue;
    const owner = blockOwners.get(hexHandle(entry.ownerhandle));
    if (entry.entmode === 1) continue;
    if (entry.entmode !== 2 && owner !== "*MODEL_SPACE") {
      if (!owner) unknownOwnership++;
      continue;
    }
    const handle = hexHandle(entry.handle);
    if (!handle) {
      unknownHandle++;
      continue;
    }
    const className = classes.get(entry.type) || entry.dxfname || (Number.isInteger(entry.type) ? `Class ${entry.type}` : entry.entity);
    entities.push({ entry, handle, className });
  }
  return { entities, unknownOwnership, unknownHandle };
}

export function recoverDwgDoors(native, dxf) {
  const { entities } = unresolvedEntities(native);
  const recovered = new Set();
  const doors = entities.filter(({ className, entry }) => className === "AEC_DOOR" && !entry.invisible);
  if (!doors.length) return { dxf, recovered };
  const { allHandles, lines, entityEnd, seedLine } = scanConvertedDxf(dxf);
  const layers = new Map(native.OBJECTS.filter(entry => entry.object === "LAYER")
    .map(entry => [hexHandle(entry.handle), entry.name]));
  const candidates = [];
  for (const { entry, handle } of doors) {
    if (allHandles.has(handle)) continue;
    const layer = layers.get(hexHandle(entry.layer));
    if (!layer || typeof layer !== "string" || /[\r\n]/.test(layer)) continue;
    const shapes = doorPreviewEntities(entry);
    if (!shapes.length) continue;
    allHandles.add(handle);
    candidates.push({ layer, handle, shapes });
  }
  if (!candidates.length) return { dxf, recovered };
  let next = 1n;
  for (const handle of allHandles) {
    const value = BigInt(`0x${handle}`);
    if (value >= next) next = value + 1n;
  }
  const hex = value => value.toString(16).toUpperCase();
  const vectors = [];
  for (const { layer, handle, shapes } of candidates) {
    const anchor = Math.max(0, shapes.findIndex(shape => shape.type === "ARC"));
    shapes.forEach(({ type, tags }, index) => {
      vectors.push([0, type, 5, index === anchor ? handle : hex(next++),
        100, "AcDbEntity", 8, layer, ...tags].join("\n"));
    });
    recovered.add(handle);
  }
  if (seedLine >= 0) lines[seedLine] = hex(next);
  lines.splice(entityEnd, 0, vectors.join("\n"));
  return { dxf: lines.join("\n"), recovered };
}

export function auditDwgConversion(native, dxf, recovered = new Set()) {
  const { entities, unknownOwnership, unknownHandle } = unresolvedEntities(native);
  const { handles } = scanConvertedDxf(dxf);
  const groups = new Map();
  let missingModelSpace = 0;
  let retainedModelSpace = 0;
  let recoveredModelSpace = 0;
  for (const { handle, className } of entities) {
    const name = String(className).replace(/[^a-z0-9_ $*.-]/gi, "_").slice(0, 56);
    if (!groups.has(name)) groups.set(name, { name, missing: 0, retained: 0 });
    const summary = groups.get(name);
    if (recovered.has(handle)) { recoveredModelSpace++; summary.recovered = (summary.recovered ?? 0) + 1; }
    else if (handles.has(handle)) { retainedModelSpace++; summary.retained++; }
    else { missingModelSpace++; summary.missing++; }
  }
  const sorted = [...groups.values()].sort((a, b) => b.missing - a.missing || b.retained - a.retained || a.name.localeCompare(b.name));
  const result = sorted.slice(0, 12);
  if (sorted.length > 12) result.push(sorted.slice(12).reduce((other, entry) => {
    other.missing += entry.missing;
    other.retained += entry.retained;
    if (entry.recovered) other.recovered = (other.recovered ?? 0) + entry.recovered;
    return other;
  }, { name: "Other native classes", missing: 0, retained: 0 }));
  return { status: "complete", missingModelSpace, retainedModelSpace, unknownOwnership, classes: result,
    ...(recoveredModelSpace && { recoveredModelSpace }),
    ...(unknownHandle && { unknownHandle }) };
}
