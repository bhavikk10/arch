import { diningBenchCapacity } from "./dining-capacity.js";

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const delta = (a, b) => [a[0] - b[0], a[1] - b[1]];
const along = (point, direction, distance) => point.map((n, i) => n + direction[i] * distance);

// Intersect a finite sightline with a vertically extruded, oriented footprint.
function hitDistance(origin, target, volume) {
  const start = delta(origin.point, volume.shape.position);
  const step = delta(target.point, origin.point);
  let near = 0;
  let far = 1;
  for (const [offset, change, low, high] of [
    [dot(start, volume.shape.right), dot(step, volume.shape.right), -volume.shape.width / 2, volume.shape.width / 2],
    [dot(start, volume.shape.front), dot(step, volume.shape.front), -volume.shape.depth / 2, volume.shape.depth / 2],
    [origin.height, target.height - origin.height, volume.bottom, volume.top]
  ]) {
    if (Math.abs(change) < 1e-6) {
      if (offset < low || offset > high) return Infinity;
      continue;
    }
    const a = (low - offset) / change;
    const b = (high - offset) / change;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (far < near) return Infinity;
  }
  return near < .995 && far > .005 ? near : Infinity;
}

export function sightlineVolumes(parts, footprint, occupied = part => [footprint(part)]) {
  return parts.flatMap(part => {
    const bottom = part.lift ?? 0;
    const top = bottom + part.size[1];
    const volume = (shape, low = bottom, high = top) => ({ id: part.id, shape, bottom: low, top: high, role: part.role });
    if (part.role === 'dining-chair') {
      const shape = footprint(part);
      const seat = bottom + Math.min(460, part.size[1]);
      // Approximate a solid back until a catalogue mesh supplies finer data.
      return [volume(shape, bottom, seat), volume({
        ...shape, position: along(shape.position, shape.front, -shape.depth * .39), depth: shape.depth * .22
      }, seat)];
    }
    return occupied(part).map(shape => volume(shape));
  });
}

export function furnitureTargets(part, footprint) {
  const shape = footprint(part);
  return [-.32, 0, .32].map(fraction => ({
    id: part.id,
    point: along(along(part.position, shape.right, shape.width * fraction), shape.front, shape.depth * .15),
    height: (part.lift ?? 0) + part.size[1] * .68
  }));
}

export function measureVisibility(origin, targets, volumes, contains) {
  const blockers = new Map();
  let considered = 0;
  let visible = 0;
  for (const target of targets) {
    const step = delta(target.point, origin.point);
    if (contains && ![.12, .25, .5, .75, .9].every(t => contains(along(origin.point, step, t)))) continue;
    if (origin.forward && dot(origin.forward, step) < 0) continue;
    considered++;
    let closest = Infinity;
    let blocker;
    for (const volume of volumes) {
      if (volume.id === target.id || volume.id === origin.id) continue;
      const hit = hitDistance(origin, target, volume);
      if (hit < closest) {
        closest = hit;
        blocker = volume.id;
      }
    }
    if (blocker) blockers.set(blocker, (blockers.get(blocker) ?? 0) + 1);
    else visible++;
  }
  return { considered, visible, blockers: [...blockers].map(([id, rays]) => ({id, rays})) };
}

const bodyRadius=270;
const perimeterSamples=Array.from({length:12},(_,i)=>[Math.cos(i*Math.PI/6),Math.sin(i*Math.PI/6)]);

function bodyFits(room,solids,point){
  for(const solid of solids){
    const offset=delta(point,solid.position);
    const x=Math.max(0,Math.abs(dot(offset,solid.right))-solid.width/2);
    const y=Math.max(0,Math.abs(dot(offset,solid.front))-solid.depth/2);
    if(x*x+y*y<bodyRadius*bodyRadius)return false;
  }
  return room.contains(point)&&perimeterSamples.every(axis=>room.contains(along(point,axis,bodyRadius)));
}

// Connect a sampled route to a seat using a straight or bent final approach.
// The 1.1 m bound limits local manoeuvres to the area near the connected route.
function approachPath(room,route,solids,targets){
  if(!route?.accessible?.length)return null;
  function clear(a,b){
    const step=delta(b,a);
    const count=Math.max(1,Math.ceil(Math.hypot(...step)/80));
    for(let i=0;i<count;i++)if(!bodyFits(room,solids,along(a,step,i/count)))return false;
    return true;
  }
  for(const end of targets){
    if(!bodyFits(room,solids,end))continue;
    for(const start of route.accessible){
      if(Math.abs(start[0]-end[0])>1100||Math.abs(start[1]-end[1])>1100)continue;
      const step=delta(end,start),distance=Math.hypot(...step);
      if(distance>1100)continue;
      if(clear(start,end))return [start,end];
      const middle=along(start,step,.5);
      for(const turn of [-1,1]){
        const bend=along(middle,[-step[1],step[0]],turn*.35);
        if(clear(bend,end)&&clear(start,bend))return [start,bend,end];
      }
    }
  }
  return null;
}

export function evaluateLivingUse({parts, route, doors, windows, wallHeight, room, footprint,
  occupied = part => [footprint(part)], structure = [], obstacles = [], chairUse}) {
  const sofa = parts.find(part => part.role === 'sofa');
  const table = parts.find(part => part.role === 'dining-table');
  const chairs = parts.filter(part => part.role === 'dining-chair');
  const resting = [...obstacles,...parts.flatMap(occupied)];
  const loungeAccess = route ? parts.filter(part=>part.role==='sofa'||part.role==='armchair').map(part=>{
    const seat=footprint(part);
    const front=along(seat.position,seat.front,seat.depth/2+bodyRadius+20);
    const targets=[front,...[-1,1].flatMap(side=>[
      along(front,seat.right,side*seat.width*.32),
      along(front,seat.right,side*(seat.width/2+bodyRadius+20))
    ])];
    const path=approachPath(room,route,resting,targets);
    return {id:part.id,reachable:Boolean(path),path};
  }) : [];
  const diningAccess = chairs.map(part => {
    const chair = footprint(part);
    const back = along(chair.position,chair.front,-chair.depth/2);
    const pulled = {...chair,position:along(chair.position,chair.front,-450)};
    const moving = [...obstacles,...parts.flatMap(other=>other===part?[pulled]:occupied(other))];
    const rear = along(back,chair.front,-750);
    const sides = [-1,1].flatMap(sign=>{
      const side = along(back,chair.right,sign*(chair.width/2+285));
      return [100,-120,-320].map(distance=>along(side,chair.front,distance));
    });
    const path = approachPath(room,route,moving,[rear,...sides]);
    if(path)return {id:part.id,reachable:true,method:'One chair pulled out',path};
    // Approach the side while the chair is tucked. The room audit checks
    // the furniture sweep. Keep the person clear of that sweep at the grip.
    const grip = sides.filter(point=>bodyFits(room,[pulled],point));
    const entry = approachPath(room,route,resting,grip);
    return {id:part.id,reachable:Boolean(entry),path:entry,
      method:entry?'Approach before pulling chair':'No clear approach found'};
  });
  for(const bench of parts.filter(part=>part.role==='dining-bench')){
    const shape=footprint(bench);
    const ends=[-1,1].map(sign=>{
      const end=along(shape.position,shape.right,sign*(shape.width/2+300));
      return approachPath(room,route,resting,[end,along(end,shape.front,150)]);
    });
    const count=diningBenchCapacity(shape.width);
    for(let seat=0;seat<count;seat++){
      const nearest=seat<count/2?0:1;
      const path=ends[nearest]??ends[1-nearest];
      diningAccess.push({id:bench.id+':seat-'+(seat+1),reachable:Boolean(path),path,
        method:!path?'No clear bench end':ends[nearest]?'Enter from nearby end':'Slide in first from opposite end'});
    }
  }
  const volumes = [...sightlineVolumes(parts, footprint, occupied), ...structure];
  const targets = [
    ...(sofa ? furnitureTargets(sofa, footprint) : []),
    ...windows.map(window => ({point:along(window.center, window.inward, 140), height:1150}))
  ];
  const confirmed = doors.filter(door => door.primaryEntry || door.portalRole === 'entry');
  const portals = confirmed.length ? confirmed : doors.filter(door => !door.portalRole);
  const views = portals.map(door => {
    const samples = [280, 650].map(offset => along(door.center, door.inward, offset))
      .filter(point => room.contains(point))
      .map(point => measureVisibility({point, forward:door.inward, height:1550}, targets, volumes, room.contains));
    return {portal:door.id ?? door.pathId ?? door.center, confirmed:confirmed.includes(door), samples};
  });
  const seatedViews = sofa && table ? [
    {id:sofa.id, toward:table.id, ...measureVisibility({id:sofa.id,point:sofa.position,height:1150},furnitureTargets(table,footprint),volumes,room.contains)},
    {id:chairs[0]?.id, toward:sofa.id, ...measureVisibility({id:chairs[0]?.id,point:chairs[0]?.position??table.position,height:1150},furnitureTargets(sofa,footprint),volumes,room.contains)}
  ] : [];
  const tallMass = parts.reduce((sum, part) => sum + Math.max(0, part.size[1] / wallHeight - .75) ** 2, 0);
  const viewPenalty = views.flatMap(view => view.confirmed ? view.samples : [])
    .reduce((sum, sample) => sum + (sample.considered ? 1 - sample.visible / sample.considered : 0), 0);
  const screen = parts.find(part=>part.role==='television');
  const screenViews = screen ? parts.filter(part=>part.role==='sofa'||part.role==='armchair').map(seat=>{
    const shape = footprint(seat);
    const direction = delta(screen.position,seat.position);
    const distance = Math.hypot(...direction);
    const offAxis = Math.acos(Math.max(-1,Math.min(1,dot(shape.front,direction)/Math.max(1,distance))))*180/Math.PI;
    const target = {id:screen.id,point:screen.position,height:(screen.lift??0)+screen.size[1]/2};
    const visibility = measureVisibility({id:seat.id,point:seat.position,height:1120},[target],volumes,room.contains);
    return {seat:seat.id,offAxis:Math.round(offAxis),visible:visibility.visible===1};
  }) : [];
  const screenPenalty = screenViews.reduce((total,view)=>total +
    Number(!view.visible)*.8 + Math.max(0,view.offAxis-35)/110,0);
  const unreachable = diningAccess.filter(seat => !seat.reachable).length;
  const unreachableLounge=loungeAccess.filter(seat=>!seat.reachable).length;
  return { diningAccess,loungeAccess,views,seatedViews,screenViews,tallMass,
    penalty:unreachable*5+unreachableLounge*3+viewPenalty*2+tallMass*8+screenPenalty };
}
