const clearance = .18;
const clearanceSquared = clearance ** 2;

function barrier({ points, closed }) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of points) {
    minX = Math.min(minX, x); minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x); maxZ = Math.max(maxZ, z);
  }
  const edges = points.slice(0, closed ? points.length : -1).map(([x, z], i) => {
    const [nextX, nextZ] = points[(i + 1) % points.length];
    const dx = nextX - x, dz = nextZ - z;
    return { x, z, dx, dz, length: dx * dx + dz * dz };
  }).filter(({ length }) => length > 1e-12);
  return { minX, minZ, maxX, maxZ, edges, closed };
}

function intersects({ minX, minZ, maxX, maxZ, edges, closed }, x, z) {
  if (x < minX - clearance || x > maxX + clearance || z < minZ - clearance || z > maxZ + clearance) return false;
  let inside = false;
  for (const edge of edges) {
    const px = x - edge.x, pz = z - edge.z;
    const t = Math.max(0, Math.min(1, (px * edge.dx + pz * edge.dz) / edge.length));
    if ((px - t * edge.dx) ** 2 + (pz - t * edge.dz) ** 2 < clearanceSquared) return true;
    if (closed && (edge.z > z) !== (edge.z + edge.dz > z) && px < pz * edge.dx / edge.dz) inside = !inside;
  }
  return inside;
}

export function createWalkSpace([left, back, right, front], obstacles) {
  const barriers = obstacles.map(barrier);
  const free = ([x, z]) => x >= left + clearance && x <= right - clearance &&
    z >= back + clearance && z <= front - clearance && !barriers.some(shape => intersects(shape, x, z));

  return {
    free,
    spawn(point, maxDistance = 2.4) {
      if (free(point)) return point;
      const [x, z] = point;
      for (let distance = .16; distance <= maxDistance + 1e-8; distance += .16) {
        const samples = Math.ceil(2 * Math.PI * distance / .16);
        for (let i = 0; i < samples; i++) {
          const angle = 2 * Math.PI * i / samples;
          const candidate = [x + Math.cos(angle) * distance, z + Math.sin(angle) * distance];
          if (free(candidate)) return candidate;
        }
      }
      return null;
    },
    move([x, z], [dx, dz]) {
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / .045));
      dx /= steps;
      dz /= steps;
      for (let i = 0; i < steps; i++) {
        if (free([x + dx, z])) x += dx;
        if (free([x, z + dz])) z += dz;
      }
      return [x, z];
    }
  };
}
