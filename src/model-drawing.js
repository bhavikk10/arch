export const drawingViews = new Map([
  ["plan", "Floor plan cut"], ["top", "Top view"], ["front", "Front elevation"],
  ["back", "Back elevation"], ["left", "Left elevation"], ["right", "Right elevation"]
]);

const epsilon = .01;
const rotations = [[1, 0], [0, 1], [-1, 0], [0, -1]];

export function modelPoint(x, y, z, { up, quarterTurns, millimetres }) {
  const [cos, sin] = rotations[quarterTurns];
  const depth = up === "z" ? y : -z;
  const height = up === "z" ? z : y;
  return [(x * cos - depth * sin) * millimetres, (x * sin + depth * cos) * millimetres, height * millimetres];
}

export function modelBounds(triangles, settings) {
  const bounds = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity };
  for (let i = 0; i < triangles.length; i += 3) {
    const [x, y, z] = modelPoint(triangles[i], triangles[i + 1], triangles[i + 2], settings);
    bounds.minX = Math.min(bounds.minX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.minZ = Math.min(bounds.minZ, z);
    bounds.maxX = Math.max(bounds.maxX, x);
    bounds.maxY = Math.max(bounds.maxY, y);
    bounds.maxZ = Math.max(bounds.maxZ, z);
  }
  return bounds;
}

function cutTriangle(vertices, plane) {
  const distance = vertices.map(point => point[2] - plane);
  if (distance.every(value => Math.abs(value) <= epsilon)) return null;
  const points = [];
  for (let i = 0; i < vertices.length; i++) {
    const next = (i + 1) % vertices.length;
    const a = vertices[i];
    const b = vertices[next];
    const first = distance[i];
    const second = distance[next];
    if (Math.abs(first) <= epsilon) points.push([a[0], a[1]]);
    else if ((first > epsilon && second < -epsilon) || (first < -epsilon && second > epsilon)) {
      const t = first / (first - second);
      points.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return points.length === 2 ? points : null;
}

const axes = {
  top: ([x, y]) => [x, y],
  front: ([x, , z]) => [x, z],
  back: ([x, , z]) => [-x, z],
  left: ([, y, z]) => [-y, z],
  right: ([, y, z]) => [y, z]
};

export function generateModelDrawing(model, settings, view, cutHeight, bounds = modelBounds(model.triangles, settings)) {
  const vertices = view === "plan" ? model.triangles : model.edges;
  const stride = view === "plan" ? 9 : 6;
  const segments = [];
  const reading = i => modelPoint(vertices[i], vertices[i + 1], vertices[i + 2], settings);
  for (let i = 0; i < vertices.length; i += stride) {
    const a = reading(i);
    const b = reading(i + 3);
    const segment = view === "plan" ? cutTriangle([a, b, reading(i + 6)], bounds.minZ + cutHeight)
      : [axes[view](a), axes[view](b)];
    if (segment) segments.push(segment);
  }
  return mergeSegments(segments);
}

const clean = value => Number(value.toFixed(6)) || 0;

function mergeSegments(segments) {
  const groups = new Map();
  for (const [a, b] of segments) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (length <= epsilon) continue;
    const sign = dx < -1e-9 || (Math.abs(dx) < 1e-9 && dy < 0) ? -1 : 1;
    const x = sign * dx / length;
    const y = sign * dy / length;
    const offset = x * a[1] - y * a[0];
    const key = `${Math.round(x * 1e7)},${Math.round(y * 1e7)},${Math.round(offset / epsilon)}`;
    if (!groups.has(key)) groups.set(key, { x, y, offset, spans: [] });
    const group = groups.get(key);
    const start = group.x * a[0] + group.y * a[1];
    const end = group.x * b[0] + group.y * b[1];
    group.spans.push([Math.min(start, end), Math.max(start, end)]);
  }
  const merged = [];
  for (const { x, y, offset, spans } of groups.values()) {
    spans.sort((a, b) => a[0] - b[0]);
    let [start, end] = spans[0];
    const point = t => [clean(x * t - y * offset), clean(y * t + x * offset)];
    for (let i = 1; i < spans.length; i++) {
      const [left, right] = spans[i];
      if (left <= end + epsilon) end = Math.max(end, right);
      else {
        merged.push([point(start), point(end)]);
        start = left;
        end = right;
      }
    }
    merged.push([point(start), point(end)]);
  }
  return merged;
}

export function modelDrawingDxf(segments, view) {
  const layer = view === "plan" ? "MODEL-CUT" : view === "top" ? "MODEL-TOP" : "MODEL-ELEVATION";
  const handle = number => number.toString(16).toUpperCase();
  const spaces = [["*Model_Space", "17", "19", "1A"], ["*Paper_Space", "18", "1B", "1C"]];
  const table = (name, id, count) => [0, "TABLE", 2, name, 5, id, 330, 0, 100, "AcDbSymbolTable", 70, count];
  const layerRecord = (name, id) => [0, "LAYER", 5, id, 330, "12", 100, "AcDbSymbolTableRecord",
    100, "AcDbLayerTableRecord", 2, name, 70, 0, 62, 7, 6, "CONTINUOUS"];
  const records = [
    0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1015", 9, "$HANDSEED", 5, handle(segments.length + 256),
    9, "$INSUNITS", 70, 4, 9, "$MEASUREMENT", 70, 1, 0, "ENDSEC",
    0, "SECTION", 2, "TABLES", ...table("LTYPE", "10", 1),
    0, "LTYPE", 5, "11", 330, "10", 100, "AcDbSymbolTableRecord", 100, "AcDbLinetypeTableRecord",
    2, "CONTINUOUS", 70, 0, 3, "Solid line", 72, 65, 73, 0, 40, 0, 0, "ENDTAB",
    ...table("LAYER", "12", 2), ...layerRecord("0", "13"), ...layerRecord(layer, "14"), 0, "ENDTAB",
    ...table("BLOCK_RECORD", "16", spaces.length)
  ];
  for (const [name, id] of spaces) {
    records.push(0, "BLOCK_RECORD", 5, id, 330, "16", 100, "AcDbSymbolTableRecord", 100, "AcDbBlockTableRecord", 2, name);
  }
  records.push(0, "ENDTAB", 0, "ENDSEC", 0, "SECTION", 2, "BLOCKS");
  for (const [name, id, start, end] of spaces) {
    records.push(0, "BLOCK", 5, start, 330, id, 100, "AcDbEntity", 8, "0", 100, "AcDbBlockBegin",
      2, name, 70, 0, 10, 0, 20, 0, 30, 0, 3, name, 1, "", 0, "ENDBLK", 5, end,
      330, id, 100, "AcDbEntity", 8, "0", 100, "AcDbBlockEnd");
  }
  records.push(0, "ENDSEC", 0, "SECTION", 2, "ENTITIES");
  for (const [index, [[x1, y1], [x2, y2]]] of segments.entries()) {
    records.push(0, "LINE", 5, handle(index + 256), 330, "17", 100, "AcDbEntity", 8, layer, 100, "AcDbLine",
      10, clean(x1), 20, clean(y1), 30, 0, 11, clean(x2), 21, clean(y2), 31, 0);
  }
  records.push(0, "ENDSEC", 0, "EOF", "");
  return records.join("\r\n");
}
