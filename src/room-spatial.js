import { containsPoint } from "./drawing-figures.js";
import { centre, distance } from "./furniture-geometry.js";

const plus = (point, vector, amount = 1) => point.map((value, index) => value + vector[index] * amount);
const difference = (a, b) => a.map((value, index) => value - b[index]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const normalize = vector => vector.map(value => value / (Math.hypot(...vector) || 1));
const rightOf = ([x, y]) => [-y, x];
const spanX = bounds => bounds.maxX - bounds.minX;
const spanY = bounds => bounds.maxY - bounds.minY;
const validPoint = point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
const openingLayer = /(?:door|swing|glaz|window|sill)/i;

export function fitsFloor(room, shape) {
  if (!room.contains(shape.position)) return false;
  const across = Math.max(1, Math.ceil(shape.width / 200));
  const forward = Math.max(1, Math.ceil(shape.depth / 200));
  for (let i = 0; i <= across; i++) {
    const row = plus(shape.position, shape.right, (i / across - .5) * shape.width);
    for (let j = 0; j <= forward; j++) {
      if (!room.contains(plus(row, shape.front, (j / forward - .5) * shape.depth))) return false;
    }
  }
  return true;
}

export function perimeter(room, drawing) {
  const { minX, minY, maxX, maxY } = room.bounds;
  const corners = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]];
  const traced = (drawing.paths ?? []).filter(path => path.role === "wall" && !openingLayer.test(path.layer))
    .flatMap(path => path.points.slice(0, path.closed ? undefined : -1).map((a, i) => [a, path.points[(i + 1) % path.points.length], path.id]));
  const implicit = room.shared ? [] : corners.map((a, i) => [a, corners[(i + 1) % corners.length]]);
  return [...traced, ...implicit].flatMap(([a, b, id]) => {
    const length = distance(a, b);
    if (length < 950) return [];
    const tangent = normalize(difference(b, a));
    const midpoint = plus(a, tangent, length / 2);
    const front = rightOf(tangent);
    return [front, front.map(value => -value)].flatMap(inward => {
      const supported = point => room.contains(plus(point, inward, 155)) && !room.contains(plus(point, inward, -135));
      if (![midpoint, plus(a, tangent, length * .2), plus(a, tangent, length * .8)].some(supported)) return [];
      return [{ a, b, tangent, inward, length, id, supported, source: id === undefined ? "room bounds" : "CAD wall" }];
    });
  });
}

function symbolPortals(drawing) {
  return (drawing.items ?? []).flatMap(item=>{
    const {origin,bounds,kind}=item;
    if (kind!=="door" || !validPoint(origin) || !bounds) return [];
    const sx=spanX(bounds),sy=spanY(bounds);
    if (Math.max(sx,sy)<500 || Math.max(sx,sy)>2400 || Math.max(sx,sy)<Math.min(sx,sy)*1.25) return [];
    const axis=sx>sy ? "x" : "y";
    const [x,y]=origin;
    const span=axis==="x"?sx:sy;
    const center=axis==="x"?[(bounds.minX+bounds.maxX)/2,y]:[x,(bounds.minY+bounds.maxY)/2];
    return [{id:"symbol:"+item.id,kind,axis,center,span,source:"CAD door symbol"}];
  });
}
export function openingGeometry(openings, room, drawing) {
  const all = [...openings, ...(room.openings ?? []),...symbolPortals(drawing)];
  const paths = new Map((drawing.paths ?? []).map(path => [path.id, path]));
  const result = [];
  for (const opening of all) {
    if (opening.source==="CAD door symbol" && result.some(portal=>portal.kind==="door" && portal.source!=="CAD door symbol")) continue;
    const bounds = opening.bounds;
    const center = opening.center ?? (bounds && centre(bounds));
    if (!validPoint(center) || !containsPoint(room.bounds, center, 520)) continue;
    const axis = opening.axis ?? (bounds && (spanX(bounds) > spanY(bounds) ? "x" : "y"));
    const normals = axis === "x" ? [[0, 1], [0, -1]] : axis === "y" ? [[1, 0], [-1, 0]] : [[0, 1], [-1, 0], [0, -1], [1, 0]];
    const directions = normals.map(inward => ({ inward, score: [175, 350, 520, 780].filter(offset => room.contains(plus(center, inward, offset))).length -
      [175, 350, 520].filter(offset => room.contains(plus(center, inward, -offset))).length }));
    const best = directions.sort((a, b) => b.score - a.score ||
      dot(difference(room.anchor ?? centre(room.bounds), center), b.inward) - dot(difference(room.anchor ?? centre(room.bounds), center), a.inward))[0];
    if (best.score <= 0) continue;
    const kind = opening.kind ?? "door";
    if (result.some(a => a.kind === kind && (opening.pathId && a.sourceIds?.includes(opening.pathId) || distance(a.center, center) < 275))) continue;
    const swing = paths.get(opening.pathId);
    const swingSpan = swing?.points?.length >= 7 ? distance(swing.points[0], swing.points.at(-1)) / Math.SQRT2 : 900;
    const span = opening.span ?? (bounds ? Math.max(spanX(bounds), spanY(bounds)) : swingSpan);
    result.push({ ...opening, center, kind, inward: best.inward, span, thickness: bounds ? Math.min(spanX(bounds), spanY(bounds)) : 0 });
  }
  return result;
}

export function roomsAcrossPortal(portal, rooms, sourceId) {
  return rooms.filter(room => room.id !== sourceId && room.usable && room.contains &&
    [180, 320, 480, 640].some(offset => room.contains(plus(portal.center, portal.inward, -offset))));
}

export function describeRoomSpace(room, drawing, openings = [], adjacentRooms = []) {
  const { bounds, evidence } = room;
  if (!bounds || !room.contains || room.usable === false) {
    return { status: "needs review", bounds, evidence, walls: [], portals: [] };
  }
  const walls = perimeter(room, drawing).map(({ supported, ...wall }) => wall);
  const portals = openingGeometry(openings, room, drawing).map(portal => ({
    id: portal.id ?? portal.pathId, kind: portal.kind, center: portal.center,
    inward: portal.inward, span: portal.span, source: portal.source ?? (portal.bounds ? "opening bounds" : "swing mark"),
    adjacentRooms: portal.kind === "door"
      ? roomsAcrossPortal(portal, adjacentRooms, room.id).map(({id,kind}) => ({id,kind}))
      : []
  }));
  return { status: room.shared || /approximate/i.test(evidence ?? "") ? "approximate" : "detected",
    bounds, evidence, walls, portals };
}

/** Test whether one connected walkable component reaches every required stop. */
export function connectsRouteStops(free, stops, neighbours, passesEdge = () => true) {
  if (!stops.length) return false;
  const goalsAt = Array(free.length);
  for (const [goal, candidates] of stops.entries()) {
    let available = false;
    for (const index of candidates) {
      if (!free[index]) continue;
      available = true;
      (goalsAt[index] ??= []).push(goal);
    }
    if (!available) return false;
  }

  const visited = new Uint8Array(free.length);
  const reached = new Uint32Array(stops.length);
  let component = 0;
  for (const seed of stops[0]) {
    if (!free[seed] || visited[seed]) continue;
    component++;
    let remaining = stops.length;
    const queue = [seed];
    visited[seed] = 1;
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const current = queue[cursor];
      for (const goal of goalsAt[current] ?? []) {
        if (reached[goal] === component) continue;
        reached[goal] = component;
        if (--remaining === 0) return true;
      }
      for (const next of neighbours(current)) {
        if (!free[next] || visited[next] || !passesEdge(current, next)) continue;
        visited[next] = 1;
        queue.push(next);
      }
    }
  }
  return false;
}
 
/** A sampled route map for comparing furniture alternatives in the same room. */
export function roomRouteMap(room, openings, { width = 600, step = 125 } = {}) {
  const {minX,minY,maxX,maxY} = room.bounds;
  const cols = Math.floor((maxX-minX)/step)+1;
  const rows = Math.floor((maxY-minY)/step)+1;
  const radius = width/2;
  const offsets = [[0,0], ...Array.from({length:8}, (_,i) => [
    radius*Math.cos(i*Math.PI/4), radius*Math.sin(i*Math.PI/4)
  ])];
  const tile = (x,y) => [minX+x*step,minY+y*step];
  const floorFits = (x,y) => offsets.every(([dx,dy])=>room.contains([x+dx,y+dy]));
  const points = Array.from({length:cols*rows}, (_,i)=>tile(i%cols,Math.floor(i/cols)));
  const inside = points.map(p=>floorFits(...p));
  const neighbours = points.map(([x,y],i)=>[
    i%cols < cols-1 ? [i+1,x+step/2,y] : null,
    i>=cols ? [i-cols,x,y-step/2] : null,
    i%cols ? [i-1,x-step/2,y] : null,
    i<points.length-cols ? [i+cols,x,y+step/2] : null
  ].filter(edge=>edge && inside[edge[0]] && floorFits(edge[1],edge[2])));
  const near = predicate => points.flatMap(([x,y],i)=>inside[i] && predicate(x,y) ? [i] : []);
  const portals = openings.filter(o=>o.kind==="door").map(({center,inward,span,thickness,source})=>{
    const reach=radius+step*(source==="CAD door symbol"?3:2)+(thickness??0)/2;
    return near((x,y)=>{
      const dx=x-center[0],dy=y-center[1];
      const forward=dx*inward[0]+dy*inward[1];
      const lateral=Math.abs(dx*inward[1]-dy*inward[0]);
      return forward>=radius && forward<=reach &&
        lateral<=Math.max(step/2,(span-width)/2);
    });
  });
  return {
    portalCount:portals.length,
    insideStops:bounds=>near((x,y)=>x>=bounds.minX && x<=bounds.maxX && y>=bounds.minY && y<=bounds.maxY),
    connects(blocks, stops) {
      const clear = (x,y)=>blocks.every(b=>{
        const dx=Math.max(b.minX-x,x-b.maxX,0),dy=Math.max(b.minY-y,y-b.maxY,0);
        return dx*dx+dy*dy>=radius*radius;
      });
      const free = inside.map((usable,i)=>usable && clear(...points[i]));
      return connectsRouteStops(free,[...portals,...stops],i=>neighbours[i].map(edge=>edge[0]),
        (from,to)=>clear(...neighbours[from].find(edge=>edge[0]===to).slice(1)));
    }
  };
}
