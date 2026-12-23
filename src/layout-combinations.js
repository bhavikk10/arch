const dot = (a, b) => a[0]*b[0] + a[1]*b[1];
const difference = (a, b) => [a[0]-b[0], a[1]-b[1]];
const add = (a, b) => [a[0]+b[0], a[1]+b[1]];

export function translateGroup(group, offset) {
  if (!offset.some(Boolean)) return group;
  const move = part => ({ ...part, position: add(part.position, offset) });
  return { ...group, parts: group.parts.map(move), shapes: group.shapes.map(move) };
}

// Interval of translations that collide along this direction, using the same
// four separating axes as the oriented footprint collision check.
function blockedInterval(a, b, direction, clearance) {
  let low = -Infinity;
  let high = Infinity;
  const delta = difference(b.position, a.position);
  const radius = (shape, axis) => (
    Math.abs(dot(axis, shape.right))*shape.width + Math.abs(dot(axis, shape.front))*shape.depth
  ) / 2;
  for (const axis of [a.right, a.front, b.right, b.front]) {
    const envelope = radius(a, axis) + radius(b, axis) + clearance;
    const start = dot(delta, axis);
    const speed = dot(direction, axis);
    if (Math.abs(speed) < 1e-8) {
      if (Math.abs(start) >= envelope) return null;
      continue;
    }
    const near = (-envelope-start)/speed;
    const far = (envelope-start)/speed;
    low = Math.max(low, Math.min(near, far));
    high = Math.min(high, Math.max(near, far));
    if (low >= high) return null;
  }
  return high > 0 ? [low, high] : null;
}

export function relativeSeparations(stationary, moving, axes, { clearance = 15, maxMove = 700 } = {}) {
  const results = [];
  const directions = [];
  for (const axis of axes) {
    const length = Math.hypot(...axis);
    if (!length) continue;
    const direction = axis.map(value=>value/length);
    if (directions.some(other => dot(other, direction) > .9999)) continue;
    directions.push(direction);
    const intervals = [];
    for (const a of stationary) for (const b of moving) {
      const interval = blockedInterval(a, b, direction, clearance);
      if (interval) intervals.push(interval);
    }
    intervals.sort((a, b) => a[0]-b[0]);
    let distance = 0;
    for (const [from, to] of intervals) {
      if (from > distance) break;
      if (to > distance) distance = to + 1;
    }
    if (distance > 0 && distance <= maxMove) {
      results.push({ offset: direction.map(value=>value*distance), distance });
    }
  }
  return results.sort((a,b)=>a.distance-b.distance).map(result=>result.offset);
}

export function capacityFrontier(options, metrics) {
  const eligible = options.map(option => ({option, ...metrics(option)}))
    .filter(({lounge,dining,missing})=>lounge>0 && dining>0 && missing===0);
  const maxDiningByLounge = new Map();
  for (const {lounge,dining} of eligible) {
    maxDiningByLounge.set(lounge,Math.max(dining,maxDiningByLounge.get(lounge)??0));
  }
  const frontier = new Map();
  let bestDining = 0;
  for (const [lounge,dining] of [...maxDiningByLounge].sort((a,b)=>b[0]-a[0])) {
    if (dining<=bestDining) continue;
    frontier.set(lounge,dining);
    bestDining = dining;
  }
  return eligible.filter(({lounge,dining})=>frontier.get(lounge)===dining).map(({option})=>option);
}
