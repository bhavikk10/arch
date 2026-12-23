const millimetreTolerance = 1;
const physicalName = item => item.name.toUpperCase();
const reliableHandle = id => /^[0-9a-f]+(?::\d+:\d+)?$/i.test(id);
const footprintCenter = ({ bounds }) => [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2];
const locationKey = item => JSON.stringify([
  physicalName(item), footprintCenter(item), item.size.width, item.size.depth, ((item.angle % 360) + 360) % 360
]);

function uniqueHandles(items) {
  const byHandle = new Map();
  for (const item of items) {
    if (!reliableHandle(item.id)) continue;
    const key = item.id.toUpperCase();
    byHandle.set(key, byHandle.has(key) ? null : item);
  }
  return byHandle;
}

function grouped(items) {
  const groups = new Map();
  for (const item of items) {
    const key = locationKey(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

function difference(before, after) {
  const resized = Math.max(Math.abs(before.size.width - after.size.width), Math.abs(before.size.depth - after.size.depth))
    > millimetreTolerance;
  const rotation = Math.abs(after.angle - before.angle) % 360;
  const rotated = Math.min(rotation, 360 - rotation) > .1;
  // A resize or rotation can shift a footprint's centre around a fixed insertion.
  const previous = resized || rotated ? before.origin : footprintCenter(before);
  const current = resized || rotated ? after.origin : footprintCenter(after);
  const delta = current.map((value, index) => value - previous[index]);
  const changes = [];
  if (Math.hypot(...delta) > millimetreTolerance) changes.push("Moved");
  if (resized) changes.push("Resized");
  if (rotated) changes.push("Rotated");
  return { changes, delta };
}

export function compareDrawings(before, after) {
  const matched = new Map();
  const used = new Set();
  const beforeHandles = uniqueHandles(before.items);
  const afterHandles = uniqueHandles(after.items);
  for (const [key, old] of beforeHandles) {
    const current = afterHandles.get(key);
    if (old && current && physicalName(old) === physicalName(current)) {
      matched.set(old, current);
      used.add(current);
    }
  }

  // A recreated INSERT can receive a different handle. Match it only when its
  // name and measured placement identify a unique instance on both sides.
  const unmatchedBefore = grouped(before.items.filter(item => !matched.has(item)));
  const unmatchedAfter = grouped(after.items.filter(item => !used.has(item)));
  for (const [key, older] of unmatchedBefore) {
    const newer = unmatchedAfter.get(key);
    if (older.length !== 1 || newer?.length !== 1) continue;
    matched.set(older[0], newer[0]);
    used.add(newer[0]);
  }

  const changes = [];
  const unchanged = new Map();
  for (const old of before.items) {
    const current = matched.get(old);
    if (!current) {
      changes.push({ before: old, changes: ["Removed"] });
      continue;
    }
    const measured = difference(old, current);
    if (measured.changes.length) changes.push({ before: old, after: current, ...measured });
    else unchanged.set(current.id, old.id);
  }
  for (const current of after.items) {
    if (!used.has(current)) changes.push({ after: current, changes: ["Added"] });
  }
  return { changes, unchanged };
}
