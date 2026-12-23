import DxfParser from "dxf-parser";
import { basicDimension, noteFrom, rawGraphic } from "./cad-overlay.js";
import { classifyCadBlock, classifyFurnitureBlock, recogniseCadLinework } from "./cad-symbols.js";
import { recogniseCadStairs } from "./cad-stairs.js";

export const unitOptions = [
  { code: 4, label: "Millimetres", factor: 1 },
  { code: 5, label: "Centimetres", factor: 10 },
  { code: 6, label: "Metres", factor: 1000 },
  { code: 1, label: "Inches", factor: 25.4 },
  { code: 2, label: "Feet", factor: 304.8 }
];

export const maxDrawingBytes = 12 * 1024 * 1024;
const supported = new Set(["LINE", "LWPOLYLINE", "ARC", "CIRCLE", "ELLIPSE", "INSERT"]);
const overlayTypes = new Set(["TEXT", "MTEXT", "DIMENSION", "LEADER", "MLINE", "HATCH", "ATTRIB", "ATTDEF"]);
const rawOverlayTypes = new Set(["LEADER", "MLINE", "HATCH", "IMAGE"]);
const fullTurn = 2 * Math.PI;
const maxInstances = 5000;

// Keep source tags that dxf-parser does not expose, including skipped entity types.
function sourceRecords(text) {
  const lines = text.split(/\r\n|\r|\n/);
  const model = [];
  const blocks = new Map();
  const blockRecords = new Map();
  const hiddenLayers = new Set();
  const changes = new Map();
  let section = "";
  let records;
  let generatedHandle = 0;
  for (let index = 0; index + 1 < lines.length;) {
    const code = lines[index++].trim();
    const type = lines[index++].trim();
    if (code !== "0") continue;
    const afterType = index - 1;
    const tags = new Map();
    const groups = rawOverlayTypes.has(type) ? [] : undefined;
    let registration;
    const entity = (section === "ENTITIES" && type !== "ENDSEC")
      || (section === "BLOCKS" && records && !["BLOCK", "ENDBLK", "ENDSEC"].includes(type));
    while (index + 1 < lines.length && lines[index].trim() !== "0") {
      const tagIndex = index;
      const tag = Number(lines[index++].trim());
      const value = lines[index++].trim();
      if (!tags.has(tag)) tags.set(tag, value);
      if (type === "BLOCK_RECORD" && tag === 1001) registration = value;
      if (type === "BLOCK_RECORD" && registration === "AcDbBlockRepBTag" && tag === 1005) tags.set("original", value.toUpperCase());
      groups?.push([tag, value]);
      if (type === "LWPOLYLINE" && entity) {
        // Vertex identifiers do not affect geometry and interrupt the library's vertex reader.
        if (tag === 91) {
          changes.set(tagIndex, "");
          changes.set(tagIndex + 1, "");
        }
        if ([40, 41, 43].includes(tag) && Number(value) !== 0) tags.set("hasWidth", true);
      }
    }
    if (entity && (supported.has(type) || overlayTypes.has(type)) && !tags.has(5)) {
      // Use the same identity in the raw records and normalized parser output.
      const handle = `@unnamed-${++generatedHandle}`;
      changes.set(afterType, `${lines[afterType]}\n5\n${handle}`);
      tags.set(5, handle);
    }
    if (type === "SECTION") section = tags.get(2);
    else if (type === "ENDSEC") section = "";
    else if (section === "ENTITIES") model.push({ type, tags, groups });
    else if (section === "TABLES" && type === "BLOCK_RECORD" && tags.get(5) && tags.get(2)) {
      blockRecords.set(tags.get(5).toUpperCase(), { name: tags.get(2), original: tags.get("original") });
    } else if (section === "TABLES" && type === "LAYER") {
      if (Number(tags.get(62)) < 0 || (Number(tags.get(70)) & 1)) {
        hiddenLayers.add(tags.get(2)?.toUpperCase());
      }
    }
    else if (section === "BLOCKS") {
      if (type === "BLOCK") {
        records = [];
        blocks.set(tags.get(2)?.toUpperCase(), records);
      } else if (type === "ENDBLK") records = undefined;
      else records?.push({ type, tags, groups });
    }
  }
  const parserInput = changes.size ? lines.flatMap((line, index) => {
    const replacement = changes.get(index);
    return replacement === "" ? [] : [replacement ?? line];
  }).join("\n") : text;
  const originalNames = new Map([...blockRecords.values()].flatMap(record => {
    let original = record;
    const visited = new Set([record.name]);
    while (original.original && blockRecords.has(original.original)) {
      original = blockRecords.get(original.original);
      if (visited.has(original.name)) return [];
      visited.add(original.name);
    }
    return original !== record ? [[record.name.toUpperCase(), original.name]] : [];
  }));
  return { model, blocks, hiddenLayers, originalNames, parserInput };
}

function inPaperSpace(tags) {
  const layout = tags.get(410);
  return Number(tags.get(67) ?? 0) !== 0 || Boolean(layout && layout.toLowerCase() !== "model");
}

function unsupportedPlane(tags, type) {
  const z = Number(tags.get(230) ?? 1);
  return Math.abs(Number(tags.get(210) ?? 0)) > 1e-8 || Math.abs(Number(tags.get(220) ?? 0)) > 1e-8
    || (Math.abs(z - 1) > 1e-8 && (type !== "ELLIPSE" || Math.abs(z + 1) > 1e-8));
}

function xy(point) {
  return Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y));
}

function extent(paths, transform) {
  let bounds;
  for (const { points } of paths) {
    for (const point of points) {
      const [x, y] = transform ? transform(point) : point;
      if (!bounds) bounds = { minX: x, minY: y, maxX: x, maxY: y };
      else {
        bounds.minX = Math.min(bounds.minX, x);
        bounds.minY = Math.min(bounds.minY, y);
        bounds.maxX = Math.max(bounds.maxX, x);
        bounds.maxY = Math.max(bounds.maxY, y);
      }
    }
  }
  return bounds;
}

function footprintSize(paths, origin, angle) {
  const radians = angle * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const box = extent(paths, ([x, y]) => {
    const dx = x - origin[0];
    const dy = y - origin[1];
    return [dx * cos + dy * sin, -dx * sin + dy * cos];
  });
  return { width: box.maxX - box.minX, depth: box.maxY - box.minY };
}

function arcPoints(entity, project) {
  if (!xy(entity.center) || !Number.isFinite(entity.radius) || entity.radius <= 0) return [];
  const circle = entity.type === "CIRCLE";
  const start = circle ? 0 : entity.startAngle;
  const relative = angle => ((angle - start) % fullTurn + fullTurn) % fullTurn;
  const span = circle ? fullTurn : relative(entity.endAngle);
  if (!Number.isFinite(span) || span === 0) return [];

  const pointAt = angle => project(
    entity.center.x + entity.radius * Math.cos(angle),
    entity.center.y + entity.radius * Math.sin(angle)
  );
  const center = project(entity.center.x, entity.center.y);
  const right = pointAt(0);
  const top = pointAt(Math.PI / 2);
  const xPeak = Math.atan2(top[0] - center[0], right[0] - center[0]);
  const yPeak = Math.atan2(top[1] - center[1], right[1] - center[1]);

  // Include the transformed extrema so dimensions do not depend on tessellation.
  const count = Math.ceil(span / (Math.PI / 36));
  const offsets = Array.from({ length: count + (circle ? 0 : 1) }, (_, i) => span * i / count);
  for (const angle of [xPeak, xPeak + Math.PI, yPeak, yPeak + Math.PI]) {
    const offset = relative(angle);
    if (offset < span && !offsets.some(value => Math.abs(value - offset) < 1e-10)) offsets.push(offset);
  }
  return [{ closed: circle, points: offsets.sort((a, b) => a - b).map(offset => pointAt(start + offset)) }];
}

function geometry(entity, project, omit, normalZ = 1) {
  const vertices = entity.vertices;
  if (entity.type === "ARC" || entity.type === "CIRCLE") return arcPoints(entity, project);
  if (entity.type === "ELLIPSE") {
    const { center, majorAxisEndPoint: axis, axisRatio, startAngle, endAngle } = entity;
    if (!xy(center) || !xy(axis) || ![axisRatio, startAngle, endAngle].every(Number.isFinite) || axisRatio <= 0) return [];
    const sweep = endAngle - startAngle;
    const closed = Math.abs(sweep) >= fullTurn - 1e-8;
    const span = closed ? fullTurn : (sweep + fullTurn) % fullTurn;
    if (span < 1e-8) return [];
    const count = Math.ceil(span * 36 / Math.PI);
    const points = Array.from({ length: count + (closed ? 0 : 1) }, (_, index) => {
      const angle = startAngle + index * span / count;
      const minor = normalZ * axisRatio * Math.sin(angle);
      return project(center.x + axis.x * Math.cos(angle) - axis.y * minor,
        center.y + axis.y * Math.cos(angle) + axis.x * minor);
    });
    return [{ points, closed }];
  }
  if (!vertices || vertices.length < 2 || !vertices.every(xy)) return [];
  if (entity.type === "LINE") {
    const delta = Math.abs((vertices[0].z ?? 0) - (vertices[1].z ?? 0));
    if (delta > 0) {
      const [x, y] = project(vertices[0].x, vertices[0].y);
      const [x2, y2] = project(vertices[0].x + 1, vertices[0].y);
      if (delta * Math.hypot(x2 - x, y2 - y) > .01) return [];
    }
  }

  const points = vertices.map(point => project(point.x, point.y));
  const closed = Boolean(entity.shape);
  if (!vertices.some(vertex => vertex.bulge)) return [{ points, closed }];

  const curved = [];
  const count = closed ? points.length : points.length - 1;
  for (let index = 0; index < count; index++) {
    const a = vertices[index];
    const b = vertices[(index + 1) % points.length];
    curved.push(points[index]);
    const bulge = a.bulge ?? 0;
    if (Math.abs(bulge) < 1e-10 || (a.x === b.x && a.y === b.y)) continue;
    if (!Number.isFinite(bulge)) { omit("Invalid polyline curve; chord retained", points[index]); continue; }
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const offset = (1 - bulge * bulge) / (4 * bulge);
    const x = (a.x + b.x) / 2 - dy * offset;
    const y = (a.y + b.y) / 2 + dx * offset;
    const radius = Math.hypot(a.x - x, a.y - y);
    const start = Math.atan2(a.y - y, a.x - x);
    const span = 4 * Math.atan(bulge);
    const steps = Math.ceil(Math.abs(span) * 36 / Math.PI);
    for (let i = 1; i < steps; i++) {
      const angle = start + span * i / steps;
      curved.push(project(x + radius * Math.cos(angle), y + radius * Math.sin(angle)));
    }
  }
  if (!closed) curved.push(points.at(-1));
  return [{ points: curved, closed }];
}

function insertFrames(entity, base, project) {
  const columns = entity.columnCount ?? 1;
  const rows = entity.rowCount ?? 1;
  const xScale = entity.xScale ?? 1;
  const yScale = entity.yScale ?? 1;
  const angle = (entity.rotation ?? 0) * Math.PI / 180;
  const xSpacing = entity.columnSpacing ?? 0;
  const ySpacing = entity.rowSpacing ?? 0;
  if (![columns, rows].every(value => Number.isInteger(value) && value > 0)
      || columns * rows > maxInstances
      || ![xScale, yScale, angle, xSpacing, ySpacing].every(Number.isFinite)
      || xScale === 0 || yScale === 0 || !xy(entity.position)) return [];

  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const frames = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const xOffset = column * xSpacing;
      const yOffset = row * ySpacing;
      const transform = (x, y) => {
        const localX = (x - base.x) * xScale + xOffset;
        const localY = (y - base.y) * yScale + yOffset;
        return project(
          entity.position.x + localX * cos - localY * sin,
          entity.position.y + localX * sin + localY * cos
        );
      };
      frames.push({ transform, origin: transform(base.x, base.y), row, column });
    }
  }
  return frames;
}

export function readDrawing(text, unitsOverride, options = {}) {
  if (typeof text !== "string" || text.length > maxDrawingBytes || text.includes("\0")) {
    throw new Error("Choose a text DXF up to 12 MB.");
  }
  const source = text.replace(/^\uFEFF/, "").replace(/\r{2,}\n/g, "\r\n");
  const raw = sourceRecords(source);
  let parsed;
  try {
    parsed = new DxfParser().parseSync(raw.parserInput);
  } catch {
    throw new Error("Could not read this file as a text DXF. Check the export and try again.");
  }
  if (!parsed || !Array.isArray(parsed.entities)) throw new Error("The DXF has no readable entity section.");

  const sourceUnits = parsed.header?.$INSUNITS ?? 0;
  const units = unitOptions.find(option => option.code === (unitsOverride ?? sourceUnits));
  if (!units) {
    throw Object.assign(new Error("Choose the drawing units to establish its scale."), { code: "UNITS", sourceUnits });
  }
  const project = (x, y) => [x * units.factor, y * units.factor];
  const paths = [];
  const items = [];
  const referenceBlocks = [];
  const omissions = [];
  const notes = [];
  const annotationNotes = [];
  const annotationPaths = [];
  const approximations = [];
  const modelTags = new Map(raw.model.map(record => [record.tags.get(5), record.tags]));
  const blockTags = new Map();
  const blockDefinitions = new Map(Object.entries(parsed.blocks ?? {}).map(([name, block]) => [name.toUpperCase(), block]));
  let totalFrames = 0;

  const omit = (reason, entity, location) => {
    omissions.push({ reason, id: entity.handle, layer: entity.layer, location });
  };
  const layerFor = (tags, inheritedLayer) => {
    const layer = tags.get(8) ?? "0";
    return layer === "0" && inheritedLayer ? inheritedLayer : layer;
  };
  const hidden = (tags, inheritedLayer) =>
    Number(tags.get(60) ?? 0) !== 0 || raw.hiddenLayers.has(layerFor(tags, inheritedLayer).toUpperCase());

  const rawOmissions = (records, transform, visible = () => true, inheritedLayer, shown = new Set()) => {
    for (const { type, tags } of records) {
      if (!visible(tags)) continue;
      if (type === "SEQEND" || ((type === "ATTRIB" || type === "ATTDEF") &&
          (!tags.get(1) || (Number(tags.get(70)) & 1) || (type === "ATTDEF" && !(Number(tags.get(70)) & 2))))) continue;
      const isHidden = hidden(tags, inheritedLayer);
      if (!isHidden && (supported.has(type) || shown.has(tags.get(5)))) continue;
      const x = Number(tags.get(10));
      const y = Number(tags.get(20));
      const location = Number.isFinite(x) && Number.isFinite(y) ? transform(x, y) : undefined;
      const disposition = type === "IMAGE" ? "External image reference" : `Unsupported ${type}`;
      omit(isHidden ? `Hidden ${type} excluded` : disposition,
        { handle: tags.get(5), layer: layerFor(tags, inheritedLayer) }, location);
    }
  };

  function collectOverlay(entities, records, transform, inheritedLayer, visible = () => true) {
    const shown = new Set();
    const tagsById = new Map(records.map(record => [record.tags.get(5), record.tags]));
    for (const record of records) {
      const { type, tags } = record;
      if (type === "ATTRIB" || type === "ATTDEF") {
        const flags = Number(tags.get(70));
        if (!visible(tags) || hidden(tags, inheritedLayer) || unsupportedPlane(tags) || flags & 1 ||
            (type === "ATTDEF" && !(flags & 2))) continue;
        const point = (x, y) => tags.has(x) && tags.has(y) ? { x: Number(tags.get(x)), y: Number(tags.get(y)) } : undefined;
        const note = noteFrom({ type: "TEXT", handle: tags.get(5), layer: layerFor(tags, inheritedLayer),
          text: tags.get(1), startPoint: point(10, 20), endPoint: point(11, 21), height: Number(tags.get(40)),
          rotation: Number(tags.get(50)), halign: Number(tags.get(72)), valign: Number(tags.get(74))
        }, transform, "attribute");
        if (note) { annotationNotes.push(note); shown.add(note.id); }
        continue;
      }
      if (!rawOverlayTypes.has(record.type) || !visible(record.tags) || hidden(record.tags, inheritedLayer) || unsupportedPlane(record.tags)) continue;
      const graphic = rawGraphic(record, transform, layerFor(record.tags, inheritedLayer));
      if (!graphic) continue;
      annotationPaths.push(graphic);
      if (graphic.kind === "image-frame") continue;
      shown.add(graphic.id);
      if ((graphic.kind === "multiline" && !graphic.lines) || (graphic.kind === "hatch" && !graphic.solid)) {
        approximations.push({ id: graphic.id, layer: graphic.layer,
          location: graphic.points?.[0] ?? graphic.loops?.[0]?.[0],
          reason: graphic.kind === "multiline" ? "Multiline shown as centreline" : "Hatch outline shown without pattern" });
      }
    }
    for (const entity of entities) {
      if (entity.type !== "TEXT" && entity.type !== "MTEXT" && entity.type !== "DIMENSION") continue;
      const tags = tagsById.get(entity.handle) ?? new Map();
      if (!visible(tags) || hidden(tags, inheritedLayer) || unsupportedPlane(tags)) continue;
      if (entity.type !== "DIMENSION") {
        const note = noteFrom(entity, transform);
        if (!note) continue;
        if (!inheritedLayer) notes.push(note);
        annotationNotes.push(note);
        shown.add(entity.handle);
        continue;
      }
      const virtual = blockDefinitions.get(entity.block?.toUpperCase())?.entities ?? [];
      const originalText = virtual.find(piece => piece.type === "MTEXT" && xy(piece.position))?.position;
      const label = entity.middleOfText;
      // Copied dimension blocks can retain the old drawing origin even when the dimension moved.
      const dimensionProject = originalText && xy(label)
        ? (x, y) => transform(x + label.x - originalText.x, y + label.y - originalText.y)
        : transform;
      const texts = [];
      const edges = [];
      for (const piece of virtual) {
        if (piece.type === "TEXT" || piece.type === "MTEXT") {
          const note = noteFrom(piece, dimensionProject, "dimension");
          if (note) texts.push({ ...note, id: entity.handle, layer: entity.layer });
        } else if (supported.has(piece.type) && piece.type !== "INSERT") edges.push(...geometry(piece, dimensionProject, () => {}));
        else if (piece.type === "INSERT") {
          const arrow = blockDefinitions.get(piece.name?.toUpperCase());
          if (!arrow || arrow.entities?.length > 20) continue;
          for (const { transform: arrowTransform } of insertFrames(piece, arrow.position ?? { x: 0, y: 0 }, dimensionProject).slice(0, 2)) {
            for (const member of arrow.entities ?? []) edges.push(...geometry(member, arrowTransform, () => {}));
          }
        }
      }
      if (!edges.length || !texts.length) {
        const fallback = basicDimension(entity, transform);
        if (!fallback) continue;
        if (!edges.length) edges.push(...fallback.edges.map(points => ({ points })));
        if (!texts.length && fallback.note) texts.push(fallback.note);
      }
      for (const edge of edges) annotationPaths.push({ ...edge, id: entity.handle, layer: entity.layer, kind: "dimension" });
      annotationNotes.push(...texts);
      shown.add(entity.handle);
    }
    return shown;
  }

  const shapesFor = (entity, transform, tags) => {
    const before = omissions.length;
    if (tags.has("hasWidth")) {
      const point = entity.vertices?.[0];
      omit("Unsupported polyline width; centreline retained", entity, xy(point) ? transform(point.x, point.y) : undefined);
    }
    const shapes = geometry(entity, transform, (reason, point) => omit(reason, entity, point), Number(tags.get(230) ?? 1))
      .filter(shape => shape.points.every(point => point.every(Number.isFinite)));
    if (!shapes.length && (before === omissions.length || tags.has("hasWidth"))) {
      omit(`No supported geometry for ${entity.type}`, entity);
    }
    return shapes;
  };

  function expand(entity, parent, ancestry, tags, inheritedLayer) {
    const blockKey = entity.name?.toUpperCase();
    const block = blockDefinitions.get(blockKey);
    const layer = layerFor(tags, inheritedLayer);
    const location = xy(entity.position) ? parent(entity.position.x, entity.position.y) : undefined;
    if (!block || (block.type & 12)) {
      omit(`Missing block or external reference ${entity.name}`, entity, location);
      return [];
    }
    if (unsupportedPlane(tags) || ancestry.includes(blockKey) || ancestry.length >= 24) {
      omit(`Unsupported insert plane or block nesting for ${entity.name}`, entity, location);
      return [];
    }
    const frames = insertFrames(entity, block.position ?? { x: 0, y: 0 }, parent);
    if (!frames.length || totalFrames + frames.length > maxInstances) {
      omit(`Invalid insert transform or instance limit for ${entity.name}`, entity, location);
      return [];
    }
    totalFrames += frames.length;
    const records = raw.blocks.get(blockKey) ?? [];
    if (!blockTags.has(blockKey)) blockTags.set(blockKey, new Map(records.map(record => [record.tags.get(5), record.tags])));
    const tagsByHandle = blockTags.get(blockKey);
    const chain = [...ancestry, blockKey];

    return frames.map(frame => {
      const before = omissions.length;
      const geometry = [];
      const shown = collectOverlay(block.entities ?? [], records, frame.transform, layer);
      rawOmissions(records, frame.transform, undefined, layer, shown);
      for (const member of block.entities ?? []) {
        const memberTags = tagsByHandle.get(member.handle) ?? new Map();
        if (hidden(memberTags, layer)) continue;
        if (member.type === "INSERT") {
          for (const child of expand(member, frame.transform, chain, memberTags, layer)) {
            for (const shape of child.geometry) geometry.push(shape);
          }
        } else if (supported.has(member.type)) {
          if (unsupportedPlane(memberTags, member.type)) omit(`Unsupported entity plane for ${member.type}`, member, frame.origin);
          else for (const shape of shapesFor(member, frame.transform, memberTags)) {
            geometry.push({ ...shape, shape:member.type, layer:layerFor(memberTags,layer) });
          }
        }
      }
      const bounds = extent(geometry);
      if (!bounds) omit(`No measurable geometry in block ${entity.name}`, entity, frame.origin);
      return { ...frame, bounds, geometry, partial: omissions.length > before };
    });
  }

  const active = parsed.entities.filter(entity => {
    const tags = modelTags.get(entity.handle) ?? new Map();
    return !entity.inPaperSpace && !inPaperSpace(tags) && !hidden(tags);
  });
  const shown = collectOverlay(active, raw.model, project, undefined, tags => !inPaperSpace(tags));
  rawOmissions(raw.model, project, tags => !inPaperSpace(tags), undefined, shown);
  const dimensions = active.flatMap(entity => {
    const [start, end] = [entity.linearOrAngularPoint1, entity.linearOrAngularPoint2];
    if (entity.type !== "DIMENSION" || ![0, 1].includes(entity.dimensionType & 7) || !xy(start) || !xy(end)) return [];
    const textPoint = entity.middleOfText;
    return [{ id: entity.handle, start: project(start.x, start.y), end: project(end.x, end.y),
      label: xy(textPoint) ? project(textPoint.x, textPoint.y) : null, text: entity.text ?? "" }];
  });
  const layers = [...new Set(active.map(entity => entity.layer ?? "0"))].sort();
  const wallLayers = options.wallLayers ?? layers.filter(layer => /wall/i.test(layer));
  const wallSet = new Set(wallLayers);
  const allocatedIds = new Set();

  for (const [index, entity] of active.entries()) {
    const tags = modelTags.get(entity.handle) ?? new Map();
    const layer = entity.layer ?? "0";
    const id = typeof entity.handle === "string" ? entity.handle : `entity-${index + 1}`;
    if (!supported.has(entity.type)) continue;
    if (entity.type === "INSERT") {
      const frames = expand(entity, project, [], tags);
      const category = classifyCadBlock(entity.name, layer, raw.originalNames.get(entity.name?.toUpperCase()));
      for (const frame of frames) {
        if (!frame.bounds) continue;
        const sourceId = frames.length > 1 ? `${id}:${frame.row + 1}:${frame.column + 1}` : id;
        let itemId = sourceId;
        while (allocatedIds.has(itemId)) itemId += "~";
        allocatedIds.add(itemId);
        if (category.kind === "reference") {
          referenceBlocks.push({ id: itemId, layer, paths: frame.geometry, bounds: frame.bounds });
          for (const shape of frame.geometry) paths.push({ ...shape, id: itemId, layer, role: "reference" });
          continue;
        }
        const angle = entity.rotation ?? 0;
        items.push(classifyFurnitureBlock({
          id: itemId, name: entity.name, ...category, layer,
          origin: frame.origin, angle, bounds: frame.bounds,
          size: footprintSize(frame.geometry, frame.origin, angle),
          paths: frame.geometry, partial: frame.partial
        }, notes));
      }
    } else if (unsupportedPlane(tags, entity.type)) {
      omit(`Unsupported entity plane for ${entity.type}`, entity);
    } else {
      for (const shape of shapesFor(entity, project, tags)) {
        paths.push({ ...shape, id, layer, shape: entity.type, role: wallSet.has(layer) ? "wall" : "linework" });
      }
    }
  }

  items.push(...recogniseCadLinework(paths, items, notes));
  items.push(...recogniseCadStairs(paths, annotationNotes));
  const wallBounds = extent(paths.filter(path => path.role === "wall"));
  const viewBounds = extent(paths) ?? extent(items.flatMap(item => item.paths));
  let combined = viewBounds;
  for (const { bounds } of items) {
    combined = combined ? {
      minX: Math.min(combined.minX, bounds.minX), minY: Math.min(combined.minY, bounds.minY),
      maxX: Math.max(combined.maxX, bounds.maxX), maxY: Math.max(combined.maxY, bounds.maxY)
    } : bounds;
  }
  return {
    items, paths, referenceBlocks, bounds: wallBounds ?? combined ?? null, viewBounds: combined ?? null,
    sourceUnits, sourceUnitFactor: unitOptions.find(option => option.code === sourceUnits)?.factor,
    units, layers, wallLayers, omissions, notes, dimensions, annotationNotes, annotationPaths, approximations,
    paperSpaceCount: raw.model.filter(record => inPaperSpace(record.tags)).length,
    warnings: omissions.map(({ reason, id, layer }) => [reason, id, layer].filter(Boolean).join(" · "))
  };
}
