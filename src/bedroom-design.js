import {sizes} from './furniture-domains.js';
import cases from "../references/bedroom-cases/cases.json" with { type: "json" };
import { studioAssets } from "./studio-assets.js";
import { layoutBudget, searchLayouts } from "./layout-search.js";
import { openingGeometry, roomRouteMap } from "./room-spatial.js";

export const softBedroomCase = cases.cases.find(record => record.id === "soft-upholstered");
const byId = new Map(studioAssets.map(asset => [asset.id, asset]));
const roleRules = Object.fromEntries(softBedroomCase.roles.placement.map(rule => [rule.role,rule]));
const shortlist = {
  bed: ["studio-bed-platform","studio-bed-upholstered","studio-bed-spindle"],
  bedding: ["studio-quilt-stack","studio-duvet-stack"],
  bedside: ["studio-open-nightstand","studio-drum-table"],
  reader: ["studio-angled-reader","studio-opal-reader"],
  rug: ["studio-bound-rug"], art: ["studio-abstract-print"]
};
const center = b => [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
const corners = b => [[b.minX,b.minY],[b.maxX,b.minY],[b.maxX,b.maxY],[b.minX,b.maxY]];
const dot = (a,b) => a[0]*b[0]+a[1]*b[1];
const overlaps = (a,b,pad=0) => a.minX < b.maxX+pad && a.maxX > b.minX-pad && a.minY < b.maxY+pad && a.maxY > b.minY-pad;
const bounds = points => ({
  minX: Math.min(...points.map(p=>p[0])), maxX: Math.max(...points.map(p=>p[0])),
  minY: Math.min(...points.map(p=>p[1])), maxY: Math.max(...points.map(p=>p[1]))
});
const box = (x,y,w,d) => ({minX:x-w/2,maxX:x+w/2,minY:y-d/2,maxY:y+d/2});

function viewFrame(bed) {
  const origin = bed.modelCenter ?? center(bed.bounds);
  const a=(bed.angle ?? 0)*Math.PI/180;
  const side=[Math.cos(a),Math.sin(a)], front=[-side[1],side[0]];
  const toLocal = p => {
    const offset=[p[0]-origin[0],p[1]-origin[1]];
    return [dot(offset,side),dot(offset,front)];
  };
  const toPlan = (x,y) => [origin[0]+side[0]*x+front[0]*y,origin[1]+side[1]*x+front[1]*y];
  return {origin,side,front,toLocal,toPlan,angle:(bed.angle ?? 0)+180};
}

function wallBehind(drawing, room, frame, bed) {
  const desired=-bed.size.depth/2;
  const candidates=[];
  for(const path of drawing.paths ?? []) {
    if(path.role!=="wall") continue;
    const p=path.points.map(frame.toLocal);
    for(let i=0;i<p.length-(path.closed?0:1);i++) {
      const [a,b]=[p[i],p[(i+1)%p.length]];
      if(Math.abs(a[1]-b[1])>25) continue;
      const [lo,hi]=[Math.min(a[0],b[0]),Math.max(a[0],b[0])];
      const distance=(a[1]+b[1])/2;
      if(lo>150 || hi< -150 || distance>desired+45 || distance<desired-480) continue;
      if(![75,140,220].some(inset=>room.contains(frame.toPlan(0,distance+inset)))) continue;
      candidates.push({id:path.id,lo,hi,distance});
    }
  }
  return candidates.sort((a,b)=>b.distance-a.distance || (b.hi-b.lo)-(a.hi-a.lo))[0];
}

function doorwayBounds(drawing, room, openings) {
  const arcs=(drawing.paths ?? []).filter(path => (room.openings ?? []).some(opening=>opening.pathId===path.id))
    .map(path=>bounds(path.points));
  return [...openings.filter(o=>o.kind==="door" && o.bounds).map(o=>o.bounds), ...arcs];
}

function curtainFor(room, window, allOpenings, obstacles, ceiling) {
  const axis=window.axis==="x"?0:1;
  const normal=1-axis;
  const point=center(window.bounds);
  const edge= corners(window.bounds);
  const [lo,hi]=[Math.min(...edge.map(p=>p[axis])),Math.max(...edge.map(p=>p[axis]))];
  const direction=[-1,1].find(sign=> {
    const inside=[...point]; inside[normal]+=sign*185;
    return room.contains(inside);
  });
  if (!direction) return null;
  const inside=[...point];
  inside[normal]=(axis===0 ? direction>0?window.bounds.maxY:window.bounds.minY :
    direction>0?window.bounds.maxX:window.bounds.minX) + direction*80;
  const spanBox=(start,end) => axis===0 ? box((start+end)/2,inside[1]+direction*40,end-start,225)
    : box(inside[0]+direction*40,(start+end)/2,225,end-start);
  const free = zone => {
    const at=center(zone);
    return room.contains(at) && !obstacles.some(b=>overlaps(zone,b,18)) &&
      !allOpenings.some(o=>o.id!==window.id && overlaps(zone,o.bounds,25));
  };
  const stacks=[[-1,lo-240,lo-10],[1,hi+10,hi+240]]
    .filter(([,start,end])=>free(spanBox(start,end))).map(([side])=>side);
  if(!stacks.length || !free(spanBox(lo+40,hi-40))) return null;
  const start=lo-(stacks.includes(-1)?260:30), end=hi+(stacks.includes(1)?260:30);
  inside[axis]=(start+end)/2;
  const front=normal===0 ? [direction,0] : [0,direction];
  const angle=Math.atan2(front[0],-front[1]);
  const tangent=axis===0?Math.cos(angle):Math.sin(angle);
  return {position:inside,angle:angle*180/Math.PI,
    width:end-start, height:ceiling-35,depth:172,stacks:stacks.map(side=>side*Math.sign(tangent)),windowId:window.id};
}

function proposedBeds(room, doors, residents) {
  const b = room.bounds;
  const middle = center(b);
  const blocked = [...doors, ...residents.map(item => item.bounds)];
  const candidates = [];
  const seen = new Set();
  const bedWidths=(b.maxX-b.minX)*(b.maxY-b.minY)<10e6 ? [1600,1500,1400,1200,1000,900] : [1600,1500,1400];
  for (const fraction of [0, -.15, .15, -.35, .35, -.7, .7, -1, 1]) {
    for (const width of bedWidths) {
      for (const angle of [0, 180, 90, -90]) {
        const radians = angle * Math.PI / 180;
        const front = [-Math.sin(radians), Math.cos(radians)];
        const across = Math.abs(front[0]) < .5;
        const extent = across ? (b.maxY-b.minY)/2 : (b.maxX-b.minX)/2;
        const lateral = [front[1], -front[0]];
        const span = across ? b.maxX-b.minX : b.maxY-b.minY;
        const travel = Math.max(0, (span-width-800)/2-35);
        const position = middle.map((n,i) => n+front[i]*(1130-extent)+lateral[i]*travel*fraction);
        const key = [angle, width, ...position.map(Math.round)].join(":");
        if (seen.has(key)) continue;
        seen.add(key);
        const clearance = across ? box(...position,width+800,2130) : box(...position,2130,width+800);
        const foot = box(...position.map((n,i) => n+front[i]*1230),400,400);
        if (![clearance,foot].every(area => [...corners(area),center(area)].every(room.contains)) ||
            blocked.some(other => overlaps(clearance,other,25) || overlaps(foot,other,25))) continue;
        candidates.push({id:`proposal:bedroom:${room.id}:bed`,kind:"bed",angle,modelCenter:position,size:{width,depth:2000},
          bounds:across ? box(...position,width,2000) : box(...position,2000,width)});
      }
    }
  }
  return candidates;
}

function headDoorPenalty(doors, frame, width, depth) {
  const flanks = doors.map(door => frame.toLocal(center(door)))
    .filter(([x,y]) => Math.abs(y + depth/2) <= 640 && Math.abs(x) <= width/2 + 1500);
  const betweenDoors = flanks.some(([x]) => x < -width/2) && flanks.some(([x]) => x > width/2);
  return (betweenDoors ? 35 : 0) + Math.min(flanks.length, 2) * 2;
}

function bedroomBase({drawing,room,ceiling,openings,reviews,choices,basis}, bed, drawnBed, existing, doors, widthLimit, routes) {
  const pieces=[],notes=[];
  const residents = drawnBed ? existing : [...existing,bed];
  if (!drawnBed) notes.push("Proposed bed position and size from the CAD room boundary.");
  const frame=viewFrame(bed);
  const wall=wallBehind(drawing,room,frame,bed);
  const width=bed.size.width, depth=bed.size.depth;
  const [half,head]=[width/2,-depth/2];
  function add(role,key,parameters,accept=()=>true) {
    const id=parameters.cadId ?? `proposal:bedroom:${room.id}:${key}`;
    const options=(shortlist[role] ?? []).filter(assetId=>accept(byId.get(assetId)));
    const assetId=options.includes(choices[id]) ? choices[id] : options[0];
    if (shortlist[role] && !assetId) return null;
    const asset=byId.get(assetId);
    const piece={id,role,key,assetId,options,roomId:room.id,
      width:asset?.sizeMm[0],height:asset?.sizeMm[1],depth:asset?.sizeMm[2],
      angle:frame.angle,...parameters};
    if (asset && (role==="bedside" || role==="reader")) {
      [piece.width,piece.height,piece.depth]=asset.sizeMm;
    }
    pieces.push(piece);
    return piece;
  }
  const excluded=new Set();
  if(basis[bed.id]?.customDisplay) {
    notes.push("Kept the existing bed display edit. Bedding needs its mattress anchor.");
  } else {
    const bedModel=add("bed","bed",{...(drawnBed&&{cadId:bed.id}),position:frame.origin,width,depth},
      asset=>asset.sizeMm[0]/width>.80 && asset.sizeMm[0]/width<1.19 && asset.sizeMm[2]/depth>.84 && asset.sizeMm[2]/depth<1.23);
    if(bedModel) {
      excluded.add(bed.id);
      const bedding=add("bedding","bedding",{position:frame.origin,width:width*.98,depth:depth*.96,bedId:bed.id});
      if(bedding) {
        const mattress=bedModel.assetId==="studio-bed-spindle"?505:bedModel.assetId==="studio-bed-upholstered"?534:521;
        // Normalized GLBs are grounded at their lowest visible point.
        bedding.lift=mattress + (bedding.assetId==="studio-quilt-stack"?36:25) - byId.get(bedding.assetId).rawOriginFromFloorMm -
          (bedding.assetId==="studio-quilt-stack"?558:576);
      }
    } else if (drawnBed) notes.push("Kept the drawing bed proxy. No approved bed fits this footprint.");
    else {
      pieces.push({id:bed.id,role:"bed",key:"bed",roomId:room.id,position:frame.origin,
        width,depth,height:920,angle:frame.angle});
      notes.push("The concept bed uses a dimensioned schematic model. Confirm a supplier model before issuing.");
    }
  }
  const cupboards=residents.filter(i=>i.kind==="cabinet" && Math.max(i.bounds.maxX-i.bounds.minX,i.bounds.maxY-i.bounds.minY)>580);
  const wardrobeSweeps=cupboards.map(({bounds:b})=>({
    minX:b.minX-540,maxX:b.maxX+540,minY:b.minY-540,maxY:b.maxY+540
  }));
  const clearanceObstacles=[...doors,...wardrobeSweeps];
  const headOpenings=wall ? openings.filter(o=>{
    const b=bounds(corners(o.bounds).map(frame.toLocal));
    return b.minY<wall.distance+180 && b.maxY>wall.distance-180 && b.minX<half+600 && b.maxX> -half-600;
  }) : [];
  const protectedHead = headOpenings.length>0;
  let wallWidth=0;
  if(!wall) notes.push("Omitted fitted headwall and reading lights. No supported head wall from CAD.");
  else if(protectedHead) notes.push(`Head-wall ${headOpenings[0].kind} kept clear. Omitted fitted headwall and reading lights.`);
  else {
    wallWidth=Math.min(half+610,wall.hi-55, -wall.lo-55)*2;
    if(wallWidth>=width+90) {
      const [low,high]=roleRules.upholstered_headwall.heightMm;
      const headwallHeight=Math.round((low+high)/2)+20;
      add("headwall","headwall",{position:frame.toPlan(0,wall.distance+48),width:wallWidth,depth:96,height:headwallHeight,wallId:wall.id});
      add("wash","wash",{position:frame.toPlan(0,wall.distance+100),width:wallWidth-130,depth:25,height:22,lift:headwallHeight+10,wallId:wall.id});
    } else notes.push("Omitted fitted headwall. The supporting span is too short.");
  }
  const sideClearance={};
  for(const side of [-1,1]) {
    const tag=side<0?"left":"right";
    let available=0;
    for(let step=40;step<=1000;step+=20) {
      if(![head+240,head+430].every(y=>room.contains(frame.toPlan(side*(half+step),y)))) break;
      available=step;
    }
    sideClearance[tag]=available;
    const candidates=residents.filter(item=>item.kind==="side table").map(item=>[item,frame.toLocal(item.modelCenter??center(item.bounds))])
      .filter(([,p])=>Math.sign(p[0])===side && Math.abs(p[0])>half-20 && Math.abs(p[0])<half+725 && Math.abs(p[1]-head)<600)
      .sort((a,b)=>Math.abs(a[1][1]-head)-Math.abs(b[1][1]-head));
    const [existing,local]=candidates[0] ?? [];
    const row=existing ? local[1] : head+320;
    const beside = (asset) => {
      const [w,,d]=asset.sizeMm;
      const x=existing?local[0]:side*(half+w/2+55);
      if(existing) {
        const footprint=bounds(corners(existing.bounds).map(frame.toLocal));
        if(w>footprint.maxX-footprint.minX+15 || d>footprint.maxY-footprint.minY+15) return false;
      }
      if(!existing && available<w+105) return false;
      const contact=corners(box(x,row,w,d)).map(([s,t])=>frame.toPlan(s,t));
      if(contact.some(point=>!room.contains(point))) return false;
      const volume=bounds(contact);
      return !clearanceObstacles.some(b=>overlaps(volume,b,25)) &&
        !residents.some(item=>item.id!==existing?.id && item.kind!=="unknown" && overlaps(volume,item.bounds,18));
    };
    const availableModels=shortlist.bedside.filter(assetId=>beside(byId.get(assetId)));
    const fitted = existing && basis[existing.id]?.customDisplay;
    let position = existing && (existing.modelCenter??center(existing.bounds));
    if(!fitted && availableModels.length) {
      const chosen=choices[existing?.id ?? `proposal:bedroom:${room.id}:bedside-${tag}`];
      const selected=byId.get(availableModels.includes(chosen)?chosen:availableModels[0]);
      position ??=frame.toPlan(side*(half+selected.sizeMm[0]/2+55),row);
      add("bedside",`bedside-${tag}`,{cadId:existing?.id,position,side},beside);
      if(existing) excluded.add(existing.id);
    }
    if(!position) {
      notes.push(`Omitted ${tag} bedside pair. ${available} mm verified side band or a blocked approach.`);
      continue;
    }
    if(wall && !protectedHead) {
      const x=frame.toLocal(position)[0];
      if(x>wall.lo+95 && x<wall.hi-95) {
        add("reader",`reader-${tag}`,{position:frame.toPlan(x,wall.distance+120),lift:1150,side,wallId:wall.id});
      } else notes.push(`Omitted ${tag} reading light. No mounting face behind the table.`);
    }
  }
  const localRoom=bounds(corners(room.bounds).map(frame.toLocal));
  const rugWidth=Math.min(width+760, 2*Math.min(-localRoom.minX,localRoom.maxX)-100);
  const rugDepth=Math.min(depth+410, Math.max(0,(localRoom.maxY-400)*2));
  if(rugWidth>=width+260 && rugDepth>=1500) {
    const position=frame.toPlan(0,330);
    const testBox=corners(box(0,330,rugWidth,rugDepth)).map(([x,y])=>frame.toPlan(x,y));
    if(testBox.every(p=>room.contains(p)) && !clearanceObstacles.some(b=>overlaps(bounds(testBox), b, 20))) {
      add("rug","rug",{position,width:rugWidth,depth:rugDepth});
    }
  }
  if(wallWidth>0 && ceiling>2420 && !protectedHead) add("art","art",{position:frame.toPlan(0,wall.distance+55),lift:1538});
  const windows=openings.filter(o=>o.kind==="window" && reviews[o.id]?.confirmed && !headOpenings.includes(o))
    .filter(o=>[...corners(o.bounds),center(o.bounds)].some(p=>corners(box(...p,440,440)).some(room.contains)));
  let curtainPlaced=false;
  const curtains=[];
  for(const window of windows) {
    const curtain=curtainFor(room,window,openings,clearanceObstacles,ceiling);
    if(curtain && curtain.height>=2000) {
      add("curtain",`curtain:${window.id}`,curtain);
      curtainPlaced=true;
      const acrossX=Math.abs(Math.cos(curtain.angle*Math.PI/180))>.5;
      const footprint=acrossX ? box(...curtain.position,curtain.width,curtain.depth) : box(...curtain.position,curtain.depth,curtain.width);
      curtains.push({windowId:curtain.windowId,footprint});
    } else notes.push("Omitted curtain. No clear stack return alongside the reviewed opening.");
  }
  if(!windows.length) notes.push("Curtains need a confirmed window on a usable side wall.");
  const localBox = (x,y,w,d) => bounds(corners(box(x,y,w,d)).map(point=>frame.toPlan(...point)));
  const bedApproach = localBox(0,depth/4+175,width+650,depth/2+550);
  const obstacles = [bedApproach,...clearanceObstacles,...residents.map(item=>item.bounds),
    ...pieces.filter(piece=>piece.role==="bedside").map(piece=>localBox(...frame.toLocal(piece.position),piece.width,piece.depth))];
  const fits = (x,y,w,d,blocked=obstacles) => {
    const area = box(x,y,w,d);
    const footprint = localBox(x,y,w,d);
    return [...corners(area),[x,y],[area.minX,y],[area.maxX,y],[x,area.minY],[x,area.maxY]]
      .every(point=>room.contains(frame.toPlan(...point))) &&
      blocked.every(obstacle=>!overlaps(footprint,obstacle,20));
  };
  // Two connected hatch edges plus a measured wall can mark a built-in footprint.
  const marks = (drawing.paths ?? []).filter(path=>/^hatch$/i.test(path.layer) && path.points.length===2)
    .map(path=>path.points.map(frame.toLocal))
    .filter(points=>points.every(([x,y])=>x>=localRoom.minX-115 && x<=localRoom.maxX+115 &&
      y>=localRoom.minY-115 && y<=localRoom.maxY+115));
  const markedStorage = marks.flatMap(edge=>marks.flatMap(returnEdge=>{
    for (const axis of [0,1]) {
      const across=1-axis, [a,b]=edge, [c,d]=returnEdge;
      const width=Math.abs(a[across]-b[across]), depth=Math.abs(c[axis]-d[axis]);
      if (Math.abs(a[axis]-b[axis])>15 || Math.abs(c[across]-d[across])>15 ||
          width<650 || width>3200 || depth<400 || depth>750) continue;
      const join=[c,d].find(p=>[a,b].some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<35));
      if (!join) continue;
      const back=join===c?d:c;
      const side=Math.sign(back[axis]-join[axis]);
      const edgeLimit=axis===0?(side<0?localRoom.minX:localRoom.maxX):(side<0?localRoom.minY:localRoom.maxY);
      if (Math.abs(back[axis]-edgeLimit)>115) continue;
      const position=[(a[0]+b[0])/2,(a[1]+b[1])/2];
      position[axis]=(join[axis]+back[axis])/2;
      if (!room.contains(frame.toPlan(...position))) continue;
      const footprint=localBox(...position,...(axis===0?[depth,width]:[width,depth]));
      if (obstacles.some(obstacle=>overlaps(footprint,obstacle,-25))) continue;
      const approach=[...position];
      approach[axis]-=side*(depth+750)/2;
      const access=localBox(...approach,...(axis===0?[750,width]:[width,750]));
      return [{position,footprint,access,width,depth,angle:frame.angle+(axis===0?-side*90:side>0?180:0)}];
    }
    return [];
  })).sort((a,b)=>b.width-a.width)[0];
  if (markedStorage && !cupboards.length) {
    const {position,footprint,access,width,depth,angle}=markedStorage;
    add('wardrobe','wardrobe',{position:frame.toPlan(...position),angle,width,depth,height:Math.min(2300,ceiling-150),front:'sliding'});
    obstacles.push(footprint,access);
    notes.push('Proposed a sliding cupboard to the full marked CAD footprint. Confirm the hatch denotes storage and review its access.');
  }
  const windowWorkspaces = windows.flatMap(window=>{
    const point = center(window.bounds);
    const horizontal = window.bounds.maxX-window.bounds.minX >= window.bounds.maxY-window.bounds.minY;
    const sill = reviews[window.id]?.sill;
    if (!Number.isFinite(sill) || sill < 770) return [];
    const inward = horizontal ? [[0,1],[0,-1]] : [[1,0],[-1,0]];
    return inward.flatMap(front=>{
      const at = distance => point.map((value,i)=>value+front[i]*distance);
      const access = horizontal ? box(...at(620),1050,1130) : box(...at(620),1130,1050);
      if (!corners(access).every(room.contains) || obstacles.some(other=>overlaps(access,other,25))) return [];
      return [{desk:at(310),chair:at(925),windowId:window.id,access,angle:Math.atan2(front[0],-front[1])*180/Math.PI}];
    });
  });
  const {minX,maxX,minY,maxY}=localRoom;
  const cornerWorkspaces = [
    [minX+650,maxY-650,1,1], [maxX-650,maxY-650,1,1],
    [minX+650,minY+650,1,-1], [maxX-650,minY+650,1,-1],
    ...[minY+700,maxY-700].flatMap(y=>[[minX+650,y,0,-1],[maxX-650,y,0,1]])
  ].flatMap(([x,y,axis,side])=>{
    const area = [x,y,axis===0?1160:1050,axis===0?1050:1160];
    if (!fits(...area)) return [];
    const at = offset => frame.toPlan(x+(axis===0?side*offset:0),y+(axis===1?side*offset:0));
    return [{desk:at(340),chair:at(-310),access:localBox(...area),angle:frame.angle+(axis===0?-side*90:side<0?180:0)}];
  });
  // Sweep usable wall spans, including short stretches between openings.
  const compactStudies=[];
  for(const [w,,d] of sizes('desk'))for(const axis of [0,1])for(const side of [-1,1]){
    const low=axis?minX:minY,high=axis?maxX:maxY;
    const edge=axis?(side<0?minY:maxY):(side<0?minX:maxX);
    const total=d+760;
    for(let along=low+w/2+40;along<=high-w/2-40;along+=225){
      const at=distance=>axis?[along,edge-side*distance]:[edge-side*distance,along];
      const area=[...at(30+total/2),axis?w+50:total,axis?total:w+50];
      if(!fits(...area))continue;
      const access=localBox(...area);
      if(overlaps(access,localBox(0,0,width+600,depth),0)||openings.some(o=>o.bounds&&overlaps(access,o.bounds,50)))continue;
      compactStudies.push({width:w,depth:d,desk:frame.toPlan(...at(30+d/2)),chair:frame.toPlan(...at(30+d+320)),
        access,angle:frame.angle+(axis===0?-side*90:side<0?180:0)});
    }
  }
  const workspaces = [...windowWorkspaces,...cornerWorkspaces,...compactStudies].filter(workspace=>
    !curtains.some(curtain=>curtain.windowId!==workspace.windowId && overlaps(workspace.access,curtain.footprint,20)));
  const screenObstacles = [...obstacles,...openings.filter(opening=>opening.bounds).map(opening=>opening.bounds)];
  const wardrobes = [];
  if (!cupboards.length && !markedStorage) for (const [axis, low, high, start, end] of [
    [0,localRoom.minX,localRoom.maxX,localRoom.minY,localRoom.maxY],
    [1,localRoom.minY,localRoom.maxY,localRoom.minX,localRoom.maxX]
  ]) for (const side of [-1,1]) {
    for (const [length, cabinetDepth, front, access, height] of [
      [1800,600,'hinged',1100], [1800,600,'sliding',750], [1400,600,'sliding',750],
      [1100,600,'sliding',750], [850,550,'sliding',750], [700,450,'sliding',750],
      ...sizes("dresser").map(([width,height,depth])=>[width,depth,"drawers",900,height])
    ]) {
      const edge = side<0 ? low : high;
      const near = edge-side*(cabinetDepth/2+65);
      for (let along=start+length/2+110; along<=end-length/2-110; along+=125) {
        const point = axis===0 ? [near,along] : [along,near];
        const use = axis===0 ? [near-side*access/2,along,cabinetDepth+access,length]
          : [along,near-side*access/2,length,cabinetDepth+access];
        if (!fits(...use,screenObstacles)) continue;
        const footprint = localBox(...point,...(axis===0?[cabinetDepth,length]:[length,cabinetDepth]));
        const angle = frame.angle + (axis===0 ? -side*90 : side>0 ? 180 : 0);
        wardrobes.push({point,use:localBox(...use),footprint,angle,length,cabinetDepth,front,access,axis,side,height,
          role:front==="drawers"?"dresser":"wardrobe"});
      }
    }
  }
  wardrobes.sort((a,b)=>b.length-a.length || Number(a.axis===1&&a.side>0)-Number(b.axis===1&&b.side>0) ||
    Number(a.front==="sliding")-Number(b.front==="sliding"));
  const wardrobeRegions = new Set();
  const storageOptions = wardrobes.filter(wardrobe => {
    const along = wardrobe.point[1-wardrobe.axis];
    const key = [wardrobe.axis,wardrobe.side,Math.round(along/450),wardrobe.length,wardrobe.front].join(":");
    if (wardrobeRegions.has(key)) return false;
    wardrobeRegions.add(key);
    return true;
  });
  const wardrobeOptions=storageOptions.filter(option=>option.role==="wardrobe").slice(0,widthLimit);
  const dresserOptions=storageOptions.filter(option=>option.role==="dresser").slice(0,Math.max(1,Math.floor(widthLimit/4)));
  storageOptions.splice(0,storageOptions.length,...wardrobeOptions);
  storageOptions.splice(1,0,...dresserOptions);
  const opposite = localRoom.maxY;
  const tvDistance = opposite-(-depth*.28);
  const oppositeSegments = (drawing.paths ?? []).filter(path=>path.role==="wall").flatMap(path=>{
    const points=path.points.map(frame.toLocal);
    return points.slice(0,points.length-(path.closed?0:1)).flatMap((a,index)=>{
      const b=points[(index+1)%points.length], y=(a[1]+b[1])/2;
      return Math.abs(a[1]-b[1])<=25 && Math.abs(y-opposite)<300
        ? [{min:Math.min(a[0],b[0]),max:Math.max(a[0],b[0]),y}] : [];
    });
  }).sort((a,b)=>a.y-b.y);
  const mounts = oppositeSegments.length ? oppositeSegments : [{min:localRoom.minX,max:localRoom.maxX,y:opposite}];
  const screenPositions = new Set();
  const screens = tvDistance>=2100 && tvDistance<=4800
    ? [1020, 900, 750].flatMap(width=>[0,-200,200,-400,400,-600,600].map(x=>({x,width})))
      .flatMap(({x,width})=>mounts.filter(mount=>x-width/2>=mount.min && x+width/2<=mount.max)
        .map(({y})=>({x,width,y})))
      .filter(({x,width,y})=>{
        const key=[x,width,Math.round(y)].join(":");
        if (screenPositions.has(key) || !fits(x,y-65,width+60,60,screenObstacles)) return false;
        screenPositions.add(key);
        return true;
      })
      .flatMap(({x,width,y})=>{
        const screen = {x,width,y,wall:localBox(x,y-65,width+60,60)};
        const cabinets=sizes("media console").slice().reverse().filter(([w,,d])=>w>=width*.8&&y-depth/2-d-45>=600&&fits(x,y-45-d/2,w,d,screenObstacles));
        return [...cabinets.map(([w,h,d])=>({...screen,unit:[w,h,d],cabinet:localBox(x,y-45-d/2,w,d)})),screen];
      })
      .sort((a,b)=>Number(Boolean(b.cabinet))-Number(Boolean(a.cabinet)) ||
        b.width-a.width || Math.abs(a.x)-Math.abs(b.x))
    : [];
  const lounges = [-1,1].flatMap(side=>{
    const x=side<0?minX+555:maxX-555;
    return [opposite-565,opposite-835,opposite-1105].flatMap(y=>{
      const table=[x-side*440,y+205];
      if (!fits(x,y,970,970) || !fits(...table,260,260)) return [];
      return [{x,y,side,table,use:[localBox(x,y,970,970),localBox(...table,260,260)]}];
    });
  });
  // A clear wall midpoint is a preference. Keep asymmetry available for
  // doors, built-ins and layouts that deliver materially better room use.
  const eccentricity=Math.abs((minX+maxX)/2);
  const balanceCost=drawnBed?0:Math.max(0,eccentricity-100)/42;
  // A reading chair can stand alone along either side of the bed.
  for(const side of [-1,1])for(const inset of [435,650]){
    const x=side<0?minX+inset:maxX-inset;
    for(let y=minY+450;y<=maxY-450;y+=230){
      const use=localBox(x,y,820,820);
      if(!fits(x,y,820,820)||overlaps(use,localBox(0,0,width+600,depth),0))continue;
      const approach=localBox(x-side*650,y,600,600);
      if(!fits(x-side*650,y,600,600)||overlaps(approach,localBox(0,0,width,depth),0))continue;
      lounges.push({x,y,side,compact:true,use:[use,approach]});
    }
  }
  const baseScore = -balanceCost + (drawnBed ? 0 : (width-1400)/100) + pieces.reduce((score,piece) => score + ({
    headwall: 7, bedside: 3, reader: 1, curtain: 2, rug: 2, wardrobe: 12
  }[piece.role] ?? 0), 0);
  const headDoors = openings.filter(opening=>opening.kind==="door" && opening.bounds).map(opening=>opening.bounds);
  const doorPenalty = drawnBed ? 0 : headDoorPenalty(headDoors.length ? headDoors : doors, frame, width, depth);
  function finish({workspace,wardrobe,tv,lounge}) {
    const basePieces=pieces.slice();
    const baseNotes=notes.length;
    const baseCurtainPlaced=curtainPlaced;
    try {
      if (wardrobe) {
        const {point,angle,length,cabinetDepth,front,access,height,role}=wardrobe;
        add(role,role,{position:frame.toPlan(...point),angle,width:length,height:height??Math.min(2300,ceiling-150),depth:cabinetDepth,front});
        notes.push(role==="dresser"?`Dresser has a checked ${access} mm zone for opening and using the drawers.`:
          `Wardrobe uses ${front} fronts with a checked ${access} mm use zone.`);
      } else if (!cupboards.length && !markedStorage) notes.push("This option has no additional bedroom storage.");
      if (tv) {
        add("tv","tv",{position:frame.toPlan(tv.x,tv.y-65),angle:frame.angle+180,width:tv.width,height:Math.round(tv.width*.578),depth:55,lift:1050});
        if(tv.cabinet){const [w,h,d]=tv.unit;add("media-console","media-console",{position:frame.toPlan(tv.x,tv.y-45-d/2),angle:frame.angle+180,width:w,height:h,depth:d,lift:360});}
      }
      if (lounge) {
        add("lounge-chair","lounge-chair",{position:frame.toPlan(lounge.x,lounge.y),angle:frame.angle+(lounge.compact?-lounge.side*90:180-lounge.side*22),width:650,height:800,depth:650});
        const tablePosition=lounge.table&&frame.toPlan(...lounge.table);
        if(lounge.table)add("lounge-table","lounge-table",{position:tablePosition,width:260,height:480,depth:260});
        if(lounge.table)add("lounge-lamp","lounge-lamp",{position:tablePosition,width:175,height:280,depth:175,lift:480});
      }
      if (workspace) {
        const drapery = pieces.findIndex(piece=>piece.role==="curtain"&&piece.windowId===workspace.windowId);
        if (drapery>=0) {
          pieces.splice(drapery,1);
          curtainPlaced=pieces.some(piece=>piece.role==="curtain");
          notes.push("Use window shading that clears the desk at this opening.");
        }
        add("desk","desk",{position:workspace.desk,angle:workspace.angle,width:workspace.width??1000,height:750,depth:workspace.depth??440});
        add("desk-chair","desk-chair",{position:workspace.chair,angle:workspace.angle,width:450,height:820,depth:460});
        notes.push(workspace.windowId?"Window workspace includes a checked chair approach. Verify desk power and window operation.":"Study area includes a checked chair approach. Verify desk power.");
      }
      const eyeHere = p => [[-150,0],[150,0],[0,150],[0,-150]].every(([x,y]) =>
        room.contains([p[0]+x,p[1]+y])) &&
        !residents.some(item=>item.kind!=="unknown" && overlaps(box(...p,300,300),item.bounds));
      let shot;
      for(const distance of [1600,1300,1000,800,560,320]) {
        const position=[width*.72,-width*.72,width*.44,-width*.44,width*.23,-width*.23,0]
          .map(side=>frame.toPlan(side,depth/2+distance)).find(eyeHere);
        if(position) {
          shot={position,target:frame.toPlan(0,-depth*.28),eye:1.55,targetHeight:1.08,fov:53};
          break;
        }
      }
      return {bed,wall,sideClearance,pieces:pieces.slice(),notes:notes.slice(),excluded:[...excluded],curtainPlaced,shot};
    } finally {
      pieces.splice(0,pieces.length,...basePieces);
      notes.length=baseNotes;
      curtainPlaced=baseCurtainPlaced;
    }
  }
  const fixed = [...residents.map(item=>item.bounds),
    ...pieces.filter(piece=>piece.role==="bedside").map(piece=>
      localBox(...frame.toLocal(piece.position),piece.width,piece.depth)),
    ...(markedStorage && !cupboards.length ? [markedStorage.footprint] : [])];
  const foot = routes.insideStops(localBox(0,depth/2+480,width,360));
  const sides = [-1,1].map(side=>routes.insideStops(localBox(side*(half+450),0,300,depth*0.75)));
  const bedStops = [...foot,...sides.flat()];
  const windowIndependentCurtains = workspace => curtains.filter(c=>c.windowId!==workspace?.windowId).map(c=>c.footprint);
  function access({workspace,wardrobe,tv,lounge}) {
    const desk = workspace && localBox(...frame.toLocal(workspace.desk),
      Math.abs((workspace.angle-frame.angle)%180)===90 ? (workspace.depth??440) : (workspace.width??1000),
      Math.abs((workspace.angle-frame.angle)%180)===90 ? (workspace.width??1000) : (workspace.depth??440));
    const chair = workspace && box(...workspace.chair,460,460);
    const blocked = [...fixed,...windowIndependentCurtains(workspace),wardrobe?.footprint,tv?.cabinet,desk,chair,
      lounge && localBox(lounge.x,lounge.y,650,650),lounge?.table && localBox(...lounge.table,260,260)].filter(Boolean);
    const activities = [
      [wardrobe?.role??"wardrobe",wardrobe?.use ?? (markedStorage && !cupboards.length ? markedStorage.access : null)],
      ["desk chair",workspace && box(...workspace.chair,1300,1300)],
      ["reading chair",lounge?.use[1] && lounge.compact ? lounge.use[1] : lounge && localBox(lounge.x-lounge.side*620,lounge.y,550,650)]
    ].filter(([,area])=>area);
    const stops = activities.map(([,area])=>routes.insideStops(area));
    const allConnected = routes.connects(blocked,[bedStops,...stops]);
    const reachableSides = allConnected ? sides.filter(side=>
      routes.connects(blocked,[bedStops,...stops,side])).length : 0;
    return {widthMm:600,portals:routes.portalCount,connected:allConnected,reachableSides,
      activities:activities.map(([name])=>name)};
  }
  return {finish,access,baseScore:baseScore-doorPenalty,workspaces,storageOptions,screens,lounges,curtains};
}


function* bedroomCombinations(base, layout, widthLimit) {
  const workspaces = layout===1 ? [...base.workspaces,undefined] : [undefined,...(layout===0 ? [] : base.workspaces)];
  const wardrobes = [base.storageOptions[0],undefined,...base.storageOptions.slice(1)].filter((entry,index,all)=>all.indexOf(entry)===index);
  const preferredScreen = base.screens[0];
  const centeredScreen = base.screens.find(tv=>!tv.cabinet && tv.x===0);
  const screens = [preferredScreen,centeredScreen,undefined,base.screens.find(t=>t.unit?.[0]===780),...base.screens].filter((entry,index,all)=>all.indexOf(entry)===index)
    .slice(0,widthLimit+1);
  const lounges = [base.lounges[0],undefined,...base.lounges.slice(1)].filter((v,i,a)=>a.indexOf(v)===i);
  const maxRank = workspaces.length + wardrobes.length + screens.length + lounges.length - 4;
  for (let rank=0; rank<=maxRank; rank++) {
    for (let w=0; w<workspaces.length && w<=rank; w++) {
      const workspace = workspaces[w];
      const curtains=base.curtains.filter(curtain=>curtain.windowId!==workspace?.windowId).map(curtain=>curtain.footprint);
      for (let v=0; v<wardrobes.length && w+v<=rank; v++) {
        const wardrobe = wardrobes[v];
        const use = wardrobe?.use;
        if (use && [workspace?.access,...curtains].some(area=>area && overlaps(area,use,20))) continue;
        for (let t=0; t<screens.length && w+v+t<=rank; t++) {
          const tv = screens[t];
          if (tv && ((wardrobe && overlaps(tv.wall,wardrobe.footprint,20)) ||
              [workspace?.access,...curtains].some(area=>area && overlaps(tv.wall,area,20)) ||
              (tv.cabinet && [use,workspace?.access,...curtains].some(area=>area && overlaps(tv.cabinet,area,20))))) continue;
          const l = rank-w-v-t;
          if (l>=lounges.length) continue;
          const lounge = lounges[l];
          if (lounge?.use.some(area=>[use,tv?.cabinet,workspace?.access,...curtains].some(obstacle=>obstacle && overlaps(area,obstacle,20)))) continue;
          yield {base,workspace,wardrobe,tv,lounge};
        }
      }
    }
  }
}

export function designBedroom({drawing,room,ceiling,openings=[],reviews={},choices={},basis={},layout,effort="medium",includeOptions=false,discreteSolve,trace}) {
  const residents=(drawing?.items ?? []).filter(item=>room.contains(center(item.bounds)));
  const drawnBed=residents.filter(item=>item.kind==="bed").sort((a,b)=>b.size.width*b.size.depth-a.size.width*a.size.depth ||
    a.id.localeCompare(b.id))[0];
  const doors=doorwayBounds(drawing,room,openings);
  const routes=roomRouteMap(room,openingGeometry(openings,room,drawing));
  const beds=drawnBed ? [drawnBed] : proposedBeds(room,doors,residents);
  const nearbyDrawing={paths:(drawing.paths ?? []).filter(path=>
    (path.role==="wall" || /^hatch$/i.test(path.layer)) && overlaps(room.bounds,bounds(path.points),550))};
  const budget=layoutBudget(effort);
  let windowWorkspace=false, availableWorkspace=false;
  function* candidates() {
    const groups=[];
    for (const bed of beds) {
      const base=bedroomBase({drawing:nearbyDrawing,room,ceiling,openings,reviews,choices,basis},bed,Boolean(drawnBed),residents,doors,budget.width,routes);
      availableWorkspace ||= base.workspaces.length>0;
      windowWorkspace ||= base.workspaces.some(workspace=>workspace.windowId);
      const combinations=bedroomCombinations(base,layout,budget.width);
      const family=[bed.angle,...(bed.modelCenter ?? center(bed.bounds)).map(Math.round)].join(":");
      groups.push({combinations,family,bed});
      const first=combinations.next();
      if (!first.done) yield {...first.value,family,bed};
    }
    while (groups.length) {
      for (let index=0; index<groups.length;) {
        const {combinations,family,bed}=groups[index];
        const next=combinations.next();
        if (next.done) groups.splice(index,1);
        else {
          yield {...next.value,family,bed};
          index++;
        }
      }
    }
  }
  function* rebuild(parent,step){
    const bed=parent.bed;
    const across=Math.abs(bed.angle%180)<1;
    for(const sign of [-1,1]){
      const [x,y]=bed.modelCenter.map((v,i)=>v+(i===(across?0:1)?sign*step:0));
      const w=bed.size.width;
      const clear=across?box(x,y,w+800,2130):box(x,y,2130,w+800);
      const rad=bed.angle*Math.PI/180;
      const foot=box(x-Math.sin(rad)*1230,y+Math.cos(rad)*1230,400,400);
      if([clear,foot].some(area=>![...corners(area),center(area)].every(room.contains)||
        [...doors,...residents.map(item=>item.bounds)].some(other=>overlaps(area,other,25))))continue;
      const moved={...bed,modelCenter:[x,y],bounds:across?box(x,y,w,2000):box(x,y,2000,w)};
      const base=bedroomBase({drawing:nearbyDrawing,room,ceiling,openings,reviews,choices,basis},moved,false,residents,doors,budget.width,routes);
      let count=0;
      for(const combo of bedroomCombinations(base,layout,budget.width)){
        yield {...combo,bed:moved};
        if(++count>=4)break;
      }
    }
  }
  let bestDresser;
  const dresserTrials={checked:0,passed:0};
  const {options,checked,selection,refined}=searchLayouts({trace,stageName:"bedroom combinations",rebuild:!drawnBed&&includeOptions?rebuild:undefined,portfolio:{solve:discreteSolve,features:x=>["orientation:"+x.bed.angle,...["workspace","wardrobe","tv","lounge"].filter(k=>x[k]).map(k=>"function:"+k),x.tv?.cabinet?"console":"screen or open",x.wardrobe?"storage-"+x.wardrobe.role+"-"+x.wardrobe.side:"no added storage"]},candidates:candidates(),effort,evaluate(candidate) {
    const {base,workspace,wardrobe,tv,lounge}=candidate;
    if (wardrobe?.role==="dresser") dresserTrials.checked++;
    const access=base.access(candidate);
    if (!access.connected && (!drawnBed || workspace || wardrobe || tv?.cabinet || lounge)) {
      return {reason:"disconnected bedroom access"};
    }
    const score=base.baseScore + (access.connected ? access.reachableSides*3 : -100) + (workspace ? (workspace.windowId ? 21 : 9) : 0) +
      (wardrobe ? wardrobe.length/150 : 0) + (tv ? 5+tv.width/1000-Math.abs(tv.x)/1000 : 0) +
      (tv?.cabinet ? 12 : 0) + (lounge ? 7 : 0);
    const orientation=((candidate.bed.angle??0)+360)%360;
    const use=workspace ? (workspace.windowId?"window-study":"study") : lounge?"reading":"rest";
    const media=tv?.cabinet?"console":tv?"screen":"open";
    const storage=wardrobe?[wardrobe.role,wardrobe.axis,wardrobe.side].join("/"):"none";
    const key=includeOptions ? [orientation,use,media,storage,Boolean(lounge)].join(":") : undefined;
    const label=[Math.round(candidate.bed.size.width)+" mm bed",wardrobe?Math.round(wardrobe.length)+" mm "+wardrobe.role:null,workspace&&lounge?"reading chair":null,workspace?(workspace.windowId?"Window study":"Study"):lounge?"Reading corner":"Open foot of bed",
      tv?.cabinet?"media cabinet":tv?"wall-mounted TV":null,({0:"headboard down-plan",90:"headboard right",180:"headboard up-plan",270:"headboard left"})[orientation]??"angled bed"].filter(Boolean).join(" · ");
    const value={...candidate,score,label,access};
    if (wardrobe?.role==="dresser" && access.connected) {
      dresserTrials.passed++;
      if (!bestDresser || score>bestDresser.score) bestDresser=value;
    }
    return {value,key,score:score+(layout===1 && workspace ? 100 : 0)};
  }});
  const winner=options[0];
  if (!winner) return {pieces:[],planningStatus:"unresolved",
    notes:["A bed and its side and foot approaches did not fit the checked room geometry."],checked};
  const isWindowWorkspace=winner.workspace ? Boolean(winner.workspace.windowId) : windowWorkspace;
  const layouts=["Storage and relaxation",...(availableWorkspace ? [isWindowWorkspace?"Window workspace":"Study and sleep"] : [])];
  const lastOption=options.at(-1);
  if (includeOptions && budget.results>1 && bestDresser &&
      !options.some(option=>option.wardrobe?.role==="dresser") &&
      bestDresser.score>=lastOption.score-6 &&
      bestDresser.access.reachableSides>=lastOption.access.reachableSides &&
      (!lastOption.workspace || bestDresser.workspace || options.slice(0,-1).some(option=>option.workspace))) {
    options.splice(budget.results-1,1,bestDresser);
  }
  const materialize=option=>{
    const result=option.base.finish(option);
    if(!option.access.connected) result.notes.push("Existing bedroom access needs review. The 600 mm route check could not connect the bed and all proposed activities.");
    return {...result,layouts,selectedLayout:Number(Boolean(option.workspace)),
      checked,selection,refined,dresserTrials,score:option.score,optionLabel:option.label,access:option.access};
  };
  return {...materialize(winner),...(includeOptions&&{options:options.map(materialize)})};
}

