const attributeSizes = new Map([[14, 12], [16, 12], [18, 12], [34, 16]]);
const degrees = radians => ((radians * 180 / Math.PI) % 360 + 360) % 360;
const closeToZero = value => Math.abs(value) < 1e-8;

function polyline(bytes, offset, size, closed) {
  if (size < 12) return null;
  const count = bytes.readUInt32LE(offset + 8);
  if (count < (closed ? 3 : 2) || size !== 12 + count * 24) return null;
  const points = [];
  for (let i = offset + 12; i < offset + size; i += 24) {
    const point = [bytes.readDoubleLE(i), bytes.readDoubleLE(i + 8), bytes.readDoubleLE(i + 16)];
    if (!point.every(Number.isFinite)) return null;
    points.push(point);
  }
  const elevation = points[0][2];
  if (points.some(point => !closeToZero(point[2] - elevation))) return null;
  return [100, "AcDbPolyline", 90, count, 70, Number(closed), 38, elevation,
    ...points.flatMap(([x, y]) => [10, x, 20, y])];
}

function arc(bytes, offset, size) {
  if (size !== 100) return null;
  const values = Array.from({ length: 11 }, (_, i) => bytes.readDoubleLE(offset + 8 + i * 8));
  if (!values.every(Number.isFinite)) return null;
  const [x, y, z, radius, nx, ny, nz, ux, uy, uz, sweep] = values;
  if (radius <= 0 || sweep <= 0 || sweep >= 2 * Math.PI ||
    !closeToZero(nx) || !closeToZero(ny) || !closeToZero(Math.abs(nz) - 1) ||
    !closeToZero(uz) || !closeToZero(Math.hypot(ux, uy) - 1)) return null;
  const start = Math.atan2(uy, ux);
  // DXF arcs run counterclockwise about +Z. Reverse the endpoints for a -Z preview.
  const angles = nz > 0 ? [start, start + sweep] : [start - sweep, start];
  return [100, "AcDbCircle", 10, x, 20, y, 30, z, 40, radius,
    100, "AcDbArc", 50, degrees(angles[0]), 51, degrees(angles[1])];
}

// Decode the planar vector commands used by saved AEC door graphics. Reject the
// whole preview when any other drawable, transform or clipping command is present.
// Command layout reference: https://github.com/mozman/ezdxf/blob/master/src/ezdxf/proxygraphic.py
export function doorPreviewEntities(entry) {
  const { preview, preview_size: size } = entry;
  if (!Number.isSafeInteger(size) || size <= 8 || size > 64 * 1024 ||
    typeof preview !== "string" || preview.length !== size * 2 || !/^[0-9a-f]+$/i.test(preview)) return [];
  const bytes = Buffer.from(preview, "hex");
  if (bytes.readUInt32LE(0) !== size) return [];
  const entities = [];
  for (let offset = 8; offset < size;) {
    if (offset + 8 > size) return [];
    const length = bytes.readUInt32LE(offset);
    const type = bytes.readUInt32LE(offset + 4);
    if (length < 8 || offset + length > size || length % 4) return [];
    if (attributeSizes.get(type) !== length) {
      const isArc = type === 4;
      const tags = isArc ? arc(bytes, offset, length)
        : type === 6 || type === 7 ? polyline(bytes, offset, length, type === 7) : null;
      if (!tags) return [];
      entities.push({ type: isArc ? "ARC" : "LWPOLYLINE", tags });
    }
    offset += length;
  }
  return entities;
}
