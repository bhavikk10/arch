import {livingCapacity as livingPlaces,localFootprintBoxes,sizes,furnitureFamily} from './furniture-domains.js';
import {refine,compatibilityProblem} from './optimise.js';
import {explore,diverse} from './spatial-search.js';
import {diningSeatArrangements,diningBenchCapacity,diningCapacities} from './dining-capacity.js';
import {capacityFrontier,relativeSeparations,translateGroup} from "./layout-combinations.js";
import { layoutBudget, searchLayouts } from "./layout-search.js";
import { evaluateLivingUse } from './living-layout-evaluation.js';
import { amber } from './amber-case.js';
import { getLibraryAsset } from './asset-library.js';

export const amberLayoutMode = 'case:amber-layouts';
const seatedGap = 400;
const add = (p,v,n=1) => [p[0]+v[0]*n,p[1]+v[1]*n];
const sub = (p,q) => [p[0]-q[0],p[1]-q[1]];
const length = p => Math.hypot(...p);
const unit = p => p.map(n=>n/(length(p)||1));
const right = ([x,y]) => [-y,x];
const angle = ([x,y]) => (Math.atan2(x,-y)*180/Math.PI+360)%360;
const native = id => {const s=getLibraryAsset(id)?.size;return s&&[s.width,s.height,s.depth].map(n=>n*1000);};
const sectionals = new Set(['curated-scheme-005-01', 'curated-scheme-006-01']);
const surfaceRoles = new Set(['rug','art','wall-panelling','reading-sconce','television']);
const isSolid = p => !p.supportId && !surfaceRoles.has(p.role);

function seatingQuality(parts, footprint, walls) {
  const tables = parts.filter(p => ['coffee-table','side-table'].includes(p.role)).map(footprint);
  const seats = parts.filter(p => livingPlaces(p));
  let estimated = 0, served = 0, facing = 0, wallPenalty = 0;
  for (const seat of seats) {
    const shape = footprint(seat), count = livingPlaces(seat);
    estimated += count;
    for (let i = 0; i < count; i++) {
      const across = ((i + .5) / count - .5) * (shape.width - 180);
      const edge = add(add(shape.position,shape.right,across),shape.front,shape.depth/2);
      if (tables.some(t => {
        const delta = sub(edge,t.position);
        const excess = (axis,span) => Math.max(0,Math.abs(delta[0]*axis[0]+delta[1]*axis[1])-span/2);
        return Math.hypot(excess(t.front,t.depth),excess(t.right,t.width)) <= 600;
      })) served++;
    }
    if (seats.some(other => {
      if (seat === other) return false;
      const delta = sub(other.position,seat.position), direction = unit(delta);
      return length(delta) < 3200 && direction[0]*shape.front[0]+direction[1]*shape.front[1] > .4;
    })) facing++;
    if (seat.role !== 'sofa') continue;
    const back = add(shape.position,shape.front,-shape.depth/2);
    for (const wall of walls) {
      const delta = sub(back,wall.a);
      const along = delta[0]*wall.tangent[0]+delta[1]*wall.tangent[1];
      const gap = delta[0]*wall.inward[0]+delta[1]*wall.inward[1];
      if (shape.front[0]*wall.inward[0]+shape.front[1]*wall.inward[1]>.97 &&
          along>=0 && along<=wall.length && gap>90 && gap<600) {
        wallPenalty += (gap-90)/90;
        break;
      }
    }
  }
  return {estimated,served,facing,wallPenalty};
}

export function planAmberLayouts(context, geometry) {
  const {drawing,room,roomUse="combined",adjacentRooms=[],reviews={},wallHeight,alternative=0,locks={},edits={},scales={}}=context;
  const combined=roomUse==="combined";
  const wantsSeating=roomUse!=="dining";
  const wantsDining=roomUse!=="lounge";
  const { alternativeCache } = context;
  const cacheKey = JSON.stringify([room.id,roomUse,context.profile?.id,context.effort,context.clearance,locks,edits,scales,reviews]);
  const cached = alternativeCache?.get(cacheKey);
  if (cached) return cached(alternative);
  const phaseMs = {};
  let phaseStarted = performance.now();
  function finishPhase(name) {
    const now = performance.now();
    phaseMs[name] = Math.round(now-phaseStarted);
    phaseStarted = now;
  }
  const {mediaWall,sofaFocalWalls,footprint,rectangle,overlaps,fitsFloor,fromCad,perimeter,openingGeometry,arrangementSpace,chairSweep,partFactory,pointDistance}=geometry;
  const b=room.bounds;
  const width=b.maxX-b.minX, depth=b.maxY-b.minY;
  const at=(x,y)=>[b.minX+x*width,b.minY+y*depth];
  const relevant=drawing.items.filter(i=>i.bounds&&room.contains([(i.bounds.minX+i.bounds.maxX)/2,(i.bounds.minY+i.bounds.maxY)/2]));
  const structure=relevant.filter(i=>/stairs|column|structural/.test(i.kind));
  const fans = relevant.filter(item => item.kind === 'ceiling fan');
  const cadFurniture=relevant.filter(i=>!structure.includes(i)&&!fans.includes(i)&&!/door|window|wall|art|rug|light|curtain/.test(i.kind));
  if(!context.profile&&cadFurniture.length)return {parts:[],notes:['This layout study requires a bare room. Existing CAD furniture is retained.'],condition:'Needs review'};
  const openings=openingGeometry(context.openings,room,drawing);
  const nearbyRoom = (opening, kind) => adjacentRooms.some(other =>
    other.kind===kind && other.usable && [180,320,480,640].some(offset=>other.contains(add(opening.center,opening.inward,-offset))));
  const doors = openings.filter(opening=>opening.kind==='door').map(opening=>({
    ...opening, portalRole:reviews[opening.id]?.portalRole || opening.portalRole ||
      (nearbyRoom(opening,'kitchen') ? 'kitchen' : nearbyRoom(opening,'balcony') ? 'balcony' : undefined),
    inferredRole:!reviews[opening.id]?.portalRole && !opening.portalRole
  })).sort((a,b)=>Number(b.portalRole==='entry'||b.primaryEntry)-Number(a.portalRole==='entry'||a.primaryEntry));
  const windows=openings.filter(o=>o.kind==='window');
  const walls=perimeter(room,drawing);
  const onClearWall=(p,front)=>walls.some(w=>{const v=sub(p.position,w.a),along=v[0]*w.tangent[0]+v[1]*w.tangent[1],offset=v[0]*w.inward[0]+v[1]*w.inward[1];return length(sub(w.inward,front))<.1&&Math.abs(offset)<180&&along>p.size[0]/2+50&&along<w.length-p.size[0]/2-50;});
  const existingSofa=cadFurniture.find(i=>i.kind==='sofa');
  const existingDining=cadFurniture.find(i=>i.kind==='dining table'||i.kind==='round table'&&roomUse==='dining');
  const preserveFurnished = Boolean(context.profile && (!wantsSeating||existingSofa) && (!wantsDining||existingDining));
  const existing=[...structure,...(preserveFurnished?[]:cadFurniture)].map(fromCad);
  const space=arrangementSpace(room,doors,windows,existing,true,{minimumMm:context.choices?600:800,...context.clearance});
  const stairs=structure.filter(i=>i.kind==='stairs').map(i=>{
    const edge=i.entryPoint; const box=i.bounds;
    if(!edge)return null;
    const axes=[[[ -1,0],Math.abs(edge[0]-box.minX)],[[1,0],Math.abs(edge[0]-box.maxX)],[[0,-1],Math.abs(edge[1]-box.minY)],[[0,1],Math.abs(edge[1]-box.maxY)]];
    const outward=axes.sort((a,b)=>a[1]-b[1])[0][0];
    return {edge,target:add(edge,outward,520),limit:265,zone:rectangle(add(edge,outward,410),800,800,outward)};
  }).filter(Boolean);
  const initialNotes = [];
  // CAD door geometry alone does not identify the main entry.
  const entry = doors.find(door => door.primaryEntry || door.portalRole === 'entry');
  const arrivalZones = (entry ? [entry] : doors.filter(door => !door.portalRole)).map(door =>
    rectangle(add(door.center, door.inward, 650), Math.max(1100, door.span), 1300, door.inward));
  const kitchenPortal = doors.find(door => door.portalRole === 'kitchen');
  if (wantsDining && kitchenPortal?.inferredRole) initialNotes.push('Dining prioritizes a probable kitchen connection from adjacent CAD room geometry. Confirm the door purpose in Opening review.');
  const arrivalCost = shapes => arrivalZones.reduce((cost, zone) =>
    cost + shapes.filter(shape => overlaps(zone, shape)).length * 6, 0);
  if (arrivalZones.length && !entry) initialNotes.push('Entry role is unconfirmed. Door approaches retain arrival space. Sightlines are reported for review.');
  const structuralVolumes = structure.filter(item => /column|structural/.test(item.kind)).map(item => ({
    id:item.id, shape:fromCad(item), bottom:0, top:wallHeight
  }));
  const evaluateUse = (parts, route, chairUse) => evaluateLivingUse({
    parts:parts.filter(part=>isSolid(part)||part.role==='television'), route, doors, windows, wallHeight, room, footprint, occupied, structure:structuralVolumes, obstacles:existing, chairUse
  });

  const palette=context.profile?.assets??amber.assets;
  const choices=context.choices;
  const caseId=context.profile?.id??"amber";
  const basePart=partFactory(room);
  const make=(role,id,position,front,extra={})=>basePart(role,getLibraryAsset(id)?.label??role,position,native(id),{
    assetId:id,angle:angle(front),designCase:caseId,relationship:{caseId,role,parent:extra.supportId??extra.parent??null},...extra
  });
  function conceptDimensions(id, width, depth) {
    const original = native(id);
    return [Math.max(original[0]*.76, Math.min(original[0],width)),
      original[1], Math.max(original[2]*.82, Math.min(original[2],depth))];
  }
  const concept = (role,id,position,front,size,extra={}) => make(role,id,position,front,{
    ...extra,size,conceptSized:true,quote:{evidence:'Proposed dimensions for concept fit. Verify the final product or custom dimensions.'}
  });
  const actual=p=>{const edit=edits[p.id];const offset=edit?.offset??[0,0,0];return {...p,position:[p.position[0]+offset[0],p.position[1]+offset[1]],angle:p.angle+(edit?.yaw??0),lift:(p.lift??0)+offset[2],size:p.size.map((n,i)=>n*(scales[p.id]?.[i]??1))};};
  const effective=p=>locks[p.id]?actual(locks[p.id]):p;
  const fits=(shape,others=[],gap=35)=>space.fits(shape,others,gap)&&!stairs.some(s=>overlaps(shape,s.zone,gap));
  // Bounds taken from the upholstered deck and chaise in these two variants.
  // GLB +X matches the footprint's right axis and GLB +Z faces forward.
  const occupied = part => {
    const shape = footprint(part);
    const {position,width,depth,front,right:side} = shape;
    const box = (x,y,w,d) => rectangle(add(add(position,side,x*width),front,y*depth),w*width,d*depth,front);
    return localFootprintBoxes(part).map(([x,y,w,d]) =>
      x===0 && y===0 && w===1 && d===1 ? shape : box(x,y,w,d));
  };
  const windowConflict = (part, shape) => windows.some((window,index) => {
    const review = reviews[window.id];
    return overlaps(shape,space.glazed[index],40) &&
      (review?.confirmed && Number.isFinite(review.sill)
        ? (part.lift??0)+part.size[1]>review.sill
        : part.role==='sofa');
  });
  const retainedAccess=preserveFurnished?[]:[existingSofa&&{target:fromCad(existingSofa).position,minimum:550,limit:1750},
    existingDining&&{target:fromCad(existingDining).position,minimum:850,limit:2200}].filter(Boolean);
  const cabinetUse = part => {
    const shape=footprint(part);
    return rectangle(add(shape.position,shape.front,(shape.depth+part.useDepthMm)/2),shape.width,part.useDepthMm,shape.front);
  };
  const accessFor=parts=>[...stairs,...retainedAccess,...parts.filter(p=>p.role==='sofa'||p.role==='dining-table').map(p=>({target:p.position,label:p.label,minimum:p.role==='sofa'?550:850,limit:p.role==='sofa'?1750:2200})),
    ...parts.filter(p=>p.useDepthMm).map(p=>({target:cabinetUse(p).position,label:p.label,limit:p.useDepthMm/2}))];
  const circulationConflict = (route, parts) => {
    const sofa = parts.find(part => part.role === 'sofa');
    const table = parts.find(part => part.role === 'coffee-table');
    if (!route || !sofa || !table) return 0;
    const front = footprint(sofa).front;
    const gap = footprint(sofa).depth * (sectionals.has(sofa.assetId) ? .12 : .5);
    const conversation = rectangle(add(sofa.position, front, gap + seatedGap/2),
      sofa.size[0] * .65, seatedGap, front);
    // Portal and stair routes come before the optional furniture destinations.
    return route.paths.slice(0, Math.max(0, doors.length-1) + stairs.length)
      .filter(path => path.some(point => pointDistance(point, conversation) < 175)).length;
  };
  const check=(parts,includeEdits=false)=>{
    const solids=parts.filter(isSolid).map(p=>includeEdits?actual(p):p);
    const footprints = solids.flatMap((part,index) =>
      (part.role === 'dining-chair' ? [chairSweep(part,footprint(part).front.map(n=>-n))] : occupied(part))
        .map(shape => ({shape,index})));
    const shapes = footprints.map(item => item.shape);
    const resting = solids.flatMap((part,index)=>occupied(part).map(shape=>({shape,index})));
    const reasons=[];
    const review=[];
    const reviewedReference=preserveFurnished;
    const fitsReference=(shape)=>fitsFloor(room,shape) || reviewedReference && fitsFloor(room,{
      ...shape,width:Math.max(1,shape.width-70),depth:Math.max(1,shape.depth-70)
    });
    const tuckedAtTable=(a,b)=>{
      const chair=a.part.role==='dining-chair'?a:b;
      const table=a.part.role==='dining-table'?a:b;
      if(chair.part.role!=='dining-chair'||table.part.role!=='dining-table')return false;
      const back=add(chair.shape.position,chair.shape.front,-chair.shape.depth/2);
      return pointDistance(back,table.shape)>25&&length(sub(table.shape.position,add(chair.shape.position,chair.shape.front,100)))<
        length(sub(table.shape.position,chair.shape.position));
    };
    footprints.forEach(({shape,index})=>{
      const p=solids[index];
      if(!fitsReference(shape))(reviewedReference && p.role==='dining-chair' && fitsReference(footprint(p))?review:reasons).push(`${p.label} ${p.role==='dining-chair'?'pullback':'footprint'} crosses the room boundary`);
      if(windowConflict(p,shape))reasons.push(`${p.label} conflicts with a glazed opening or pending sill review`);
      if(space.doorZones.some(z=>overlaps(z,shape,15)))(reviewedReference?review:reasons).push(`${p.label} conflicts with a door approach / swing allowance`);
      if(stairs.some(s=>overlaps(s.zone,shape,15)))reasons.push(`${p.label} conflicts with the stair landing allowance`);
      if(existing.some(s=>overlaps(s,shape,15)))reasons.push(`${p.label} conflicts with CAD structure`);
      if(resting.some(other=>other.index!==index&&overlaps(other.shape,shape,reviewedReference?-20:15)&&
        !(reviewedReference&&tuckedAtTable({part:p,shape:footprint(p)},{part:solids[other.index],shape:other.shape})))) {
        const bodyClash=resting.some(other=>other.index!==index&&overlaps(other.shape,footprint(p),-20)&&
          !tuckedAtTable({part:p,shape:footprint(p)},{part:solids[other.index],shape:other.shape}));
        (reviewedReference&&!bodyClash?review:reasons).push(`${p.label} conflicts with nearby furniture or chair pullback`);
      }
    });
    for (const [index,part] of solids.entries()) {
      if (!part.useDepthMm) continue;
      const use=cabinetUse(part);
      if (!fits(use,resting.filter(item=>item.index!==index).map(item=>item.shape),0) ||
          footprints.some(item=>item.index!==index && solids[item.index].role==='dining-chair' && overlaps(item.shape,use,0))) {
        reasons.push(part.label+' has a blocked use space');
      }
    }
    const access = accessFor(solids);
    let route = reasons.length ? null : space.walk(shapes,access);
    let chairUse = route ? 'together' : 'unverified';
    if (!route && !reasons.length && solids.some(part=>part.role==='dining-chair')) {
      const restingShapes = resting.map(item=>item.shape);
      const restingRoute = space.walk(restingShapes,access);
      const eachChairPasses = restingRoute && footprints.filter(({index})=>solids[index].role==='dining-chair')
        .every(({index,shape})=>space.walk([...resting.filter(other=>other.index!==index).map(other=>other.shape),shape],access));
      if (eachChairPasses) {
        route = restingRoute;
        chairUse = 'individually';
      }
    }
    if(!route && !reasons.length)reasons.push(`No sampled ${space.minimum} mm route connects the recorded door approaches, stair access and active room functions`);
    const routeShapes = chairUse==='individually' ? resting.map(item=>item.shape) : shapes;
    return {route,reasons:[...new Set(reasons)],review:[...new Set(review)],shapes:routeShapes,solids,chairUse,crossTraffic:circulationConflict(route,solids)};
  };
  if (preserveFurnished) {
    const table = existingDining && fromCad(existingDining);
    const referenceParts = cadFurniture.map(item=>{
      const shape = fromCad(item);
      const diningChair = item.seatStyle==='dining' || item.kind==='dining chair';
      let front = shape.front;
      if (diningChair && table) {
        const offset = sub(shape.position,table.position);
        const side = offset[0]*table.right[0]+offset[1]*table.right[1];
        const end = offset[0]*table.front[0]+offset[1]*table.front[1];
        // Chairs beside a rectangular table face its edge. Aim a round table towards its centre.
        front = existingDining.kind==='round table' ? unit(sub(table.position,shape.position))
          : Math.abs(side)-table.width/2 > Math.abs(end)-table.depth/2
            ? table.right.map(n=>-Math.sign(side)*n) : table.front.map(n=>-Math.sign(end)*n);
      }
      const role = diningChair ? 'dining-chair' : ({
        'dining table':'dining-table','coffee table':'coffee-table','side table':'side-table',chair:'armchair'
      })[item.kind] ?? item.kind;
      return {
        id:item.id,label:item.name??item.kind,role,position:shape.position,
        size:[shape.width,item.height??800,shape.depth],
        angle:angle(front)
      };
    });
    const referenceAccess = () => {
      const solids = referenceParts.filter(isSolid);
      const access = accessFor(solids);
      const resting = solids.flatMap(occupied);
      const routeWidth = (shapes,stops) => space.walk(shapes,stops)?.widthMm ?? null;
      return {
        emptyRouteMm:routeWidth([],stairs),
        restingThroughRouteMm:routeWidth(resting,stairs),
        restingActivityRouteMm:routeWidth(resting,access),
        throughRoute:space.inspectRoute(resting,stairs),
        finerThroughRoute:space.inspectRoute(resting,stairs,2),
        activityRoute:space.inspectRoute(resting,access),
        singleTableCounterfactuals: solids.filter(part=>part.role==='coffee-table').map(part=>({
          id:part.id,position:part.position,
          throughRouteMm:routeWidth(solids.filter(other=>other!==part).flatMap(occupied),stairs)
        })),
        counterfactuals:[
          ['dining-chair'], ['coffee-table'], ['dining-chair','coffee-table']
        ].map(roles=>{
          const without = solids.filter(part=>!roles.includes(part.role)).flatMap(occupied);
          return {omittedRoles:roles,throughRouteMm:routeWidth(without,stairs)};
        }),

        footprints:referenceParts.map(({role,label,position,size,angle})=>({role,label,position,size,angle})),
        recordedDoors:doors.map(door=>({id:door.id??door.pathId,spanMm:Math.round(door.span),
          evidence:door.source??(door.bounds?'Measured opening':'CAD swing mark')}))
      };
    };
    return {
      parts:[], displayItems:cadFurniture, alternatives:[], condition:'Existing furniture retained',
      notes:['Existing CAD furniture is retained as drawn. Check circulation and openings in the clearance review before approving the layout.'],
      layoutAudit:{bounds:b,openings,stairs,existing,check,wallHeight,actual,evaluateUse,overlapsFan:()=>false,
        doorZones:space.doorZones,referenceParts,referenceAccess}
    };
  }

  const longAxis=depth>=width?1:0;
  const zonePoints=(long,short)=>longAxis?at(short,long):at(long,short);
  const sofaKey=`residential:${room.id}:sofa`;
  const compactSofaIds = [...new Set([...(choices?.sofa ?? []),'curated-living-v3-02','sofa_02'])]
    .filter(id => native(id)?.[0] <= 1900 && !sectionals.has(id));
  const secondaryKey = `residential:${room.id}:sofa-secondary`;
  finishPhase('room geometry');
  const seating=[];
  const preferredSofas = choices?.sofa ?? [amber.assets.sofa,'sofa_02','curated-scheme-005-01'];
  const matchingSectional = context.profile?.id==='terracotta' ? 'curated-scheme-006-01' : 'curated-scheme-005-01';
  const availableSofas = [...new Set([...preferredSofas,...(choices?[matchingSectional]:[])])];
  const sofaCandidates = availableSofas.flatMap(id => {
    const size = native(id);
    if (!size) return [];
    const compact = conceptDimensions(id,2000,800);
    return [{id,size},...(sectionals.has(id)||size.every((n,i)=>n===compact[i]) ? [] : [{id,size:compact,conceptSized:true}])];
  });
  if(choices){
    const id=availableSofas.find(x=>sectionals.has(x)&&native(x));
    if(id)for(const size of sizes('sectional'))sofaCandidates.push({id,size,conceptSized:true});
  }
  for(const {id:sofaId,size,conceptSized} of !wantsSeating||existingSofa?[]:sofaCandidates){
    if(locks[sofaKey]&&sofaId!==locks[sofaKey].assetId)continue;
    const sectional = sectionals.has(sofaId);
    const wallSites=walls.flatMap(w=>{
      const corner = (size[0]/2+125)/w.length;
      const fractions = sectional ? [corner,1-corner,.5].filter(t=>t>0&&t<1) : [.2,.32,.46,.62,.78];
      return fractions.map(t=>({front:w.inward,point:add(add(w.a,w.tangent,w.length*t),w.inward,size[2]/2+125)}));
    });
    const floatingSites = choices && !sectional && width>=3800 && depth>=3800
      ? [.32,.68].flatMap(t=>[[1,0],[-1,0],[0,1],[0,-1]].map(front=>({
        front,point:zonePoints(t,.5),floating:true
      }))) : [];
    const sites = locks[sofaKey] ? [null] : [...wallSites,...floatingSites];
    for(const site of sites){
      const sofa = site
        ? conceptSized ? concept('sofa',sofaId,site.point,site.front,size) : make('sofa',sofaId,site.point,site.front)
        : locks[sofaKey];
      const placed=effective(sofa),shape=footprint(placed);
      const sofaShapes = occupied(placed);
      if(sofaShapes.some(s=>!fits(s)||windowConflict(placed,s)))continue;
      const frame=(x,y)=>add(add(placed.position,shape.right,x),shape.front,y);
      const coffeeOptions=(choices?.['coffee-table']??[amber.assets.coffee,amber.assets.smallCoffee,'modern_coffee_table_01']).flatMap(id=>[0,-360,360].map(offset=>({id,offset})));
      for(const {id:coffeeId,offset} of [...coffeeOptions,{id:null,offset:0}]){
        const parts=[sofa],solids=[...sofaShapes];const trial=[];
        if(!coffeeId&&context.overrides?.['coffee-table'])continue;
        if(coffeeId){const depth=native(coffeeId)[2];const coffee=make('coffee-table',coffeeId,frame(sectional ? offset-size[0]*.16 : offset,size[2]*(sectional ? .12 : .5)+seatedGap+depth/2),shape.front,{parent:sofa.id});const f=footprint(effective(coffee));if(!fits(f,solids))continue;parts.push(coffee);solids.push(f);}
        const layouts=[{name:'Opposing seat',sites:[[0,size[2]/2+2250],[-500,size[2]/2+2180],[500,size[2]/2+2180]]},{name:'Angled end seat',sites:[[-size[0]/2-480,850],[size[0]/2+480,850],[-size[0]/2-450,1200],[size[0]/2+450,1200]]}];
        for(const layout of layouts){
          const ids=choices?.armchair??[amber.assets.chair,'curated-living-v3-03'];let chair;
          for(const id of ids){if(!native(id))continue;
            for(const [x,y] of layout.sites){const point=frame(x,y);const p=make('armchair',id,point,unit(sub(frame(0,950),point)),{parent:sofa.id});if(fits(footprint(effective(p)),solids,110)){chair=p;break;}}
            if(chair){trial.push({name:layout.name,chair});chair=null;}
          }
        }
        const paired=trial.flatMap(a=>a.name==='Opposing seat'?trial.filter(b=>b.name==='Angled end seat'&&!overlaps(footprint(a.chair),footprint(b.chair),105)).map(b=>({name:'Two-chair conversation',chair:a.chair,second:{...b.chair,id:`residential:${room.id}:armchair-second`}})):[]);
        const sofaPairs = [];
        if (!sectional && coffeeId) {
          const secondaryIds = locks[secondaryKey] ? [locks[secondaryKey].assetId] : compactSofaIds;
          const gap = size[2]/2 + seatedGap + native(coffeeId)[2];
          for (const id of secondaryIds) {
            const secondarySize = conceptDimensions(id,1450,800);
            const [secondWidth,,secondDepth] = secondarySize;
            const balconySites = doors.filter(door=>door.portalRole==='balcony').flatMap(door=>[-1,1].map(side=>({
              name:'Sofa pair by balcony',front:door.inward,
              position:add(add(door.center,right(door.inward),side*(door.span/2+secondWidth/2+230)),door.inward,secondDepth/2+180)
            }))).filter(site=>length(sub(site.position,placed.position))>=1400 && length(sub(site.position,placed.position))<=3100);
            for (const arrangement of [
              ...balconySites,
              ...[-1,1].map(side=>({name:'Two sofas along wall',
                position:frame(side*(size[0]/2+secondWidth/2+150),(secondDepth-size[2])/2),front:shape.front})),
              {name:'Facing sofa pair', position:frame(0,gap + seatedGap + secondDepth/2), front:shape.front.map(n=>-n)},
              ...[-1,1].map(side=>({name:'Perpendicular sofa pair',
                position:frame(side*(size[0]/2 + secondDepth/2 + 100),size[2]/2 + secondWidth/2 + 130),
                front:shape.right.map(n=>-side*n)}))
            ]) {
              const second = locks[secondaryKey] ?? concept('sofa',id,arrangement.position,arrangement.front,secondarySize,{key:'sofa-secondary',parent:sofa.id});
              const actualSecond = effective(second);
              const shape = footprint(actualSecond);
              if (!fits(shape,solids,110) || windowConflict(actualSecond,shape)) continue;
              sofaPairs.push({name:arrangement.name,second,sofaPair:true});
              const companion = trial.find(({chair})=>!overlaps(footprint(effective(chair)),shape,110))?.chair;
              if (companion) sofaPairs.push({name:arrangement.name+' + chair',second,chair:companion,sofaPair:true});
              if (choices && companion && arrangement.name==='Two sofas along wall') {
                const chairSize=companion.size;
                for (const facingGap of [950,1200,1500]) {
                  const position=add(second.position,arrangement.front,secondDepth/2+facingGap+chairSize[2]/2);
                  const extraChair={...companion,id:companion.id+'-secondary',position,
                    angle:angle(arrangement.front.map(n=>-n)),parent:second.id,
                    relationship:{...companion.relationship,parent:second.id}};
                  if (!fits(footprint(extraChair),[...solids,shape,footprint(companion)],80)) continue;
                  sofaPairs.push({name:'Two sofas with separate conversation seats',second,chair:companion,extraChair,sofaPair:true});
                  break;
                }
              }
            }
          }
        }
        for(const option of [...paired,...trial,...sofaPairs,{name:'Sofa seating'}]){
          const group=[...parts,...[option.chair,option.second,option.extraChair].filter(Boolean)];
          if (locks[secondaryKey] && !group.some(part=>part.id===secondaryKey)) continue;
          const ratio=coffeeId?native(coffeeId)[0]/size[0]:.5;
          let compatibility=0;
          if(choices){
            const chairs=[option.chair,option.second].filter(part=>part?.role==='armchair');
            const conversationCost=chairs.reduce((cost,chair)=>cost+
              Math.max(0,Math.abs(length(sub(chair.position,sofa.position))-2000)-550)/1800,0);
            const chairWeight=chairs.reduce((sum,chair)=>sum+chair.size[0]*chair.size[2],0)/(size[0]*size[2]);
            const authoredPair=sofaId===context.profile.sofas[0]&&choices['coffee-table'].includes(coffeeId);
            compatibility=2+Number(authoredPair)*.25
              -(preferredSofas.includes(sofaId)?preferredSofas.indexOf(sofaId)*.6:1.2)
              -Math.max(0,choices.armchair.indexOf(option.chair?.assetId))*.35
              -Math.max(0,choices['coffee-table'].indexOf(coffeeId))*.5
              -Math.abs(ratio-.5)*2-conversationCost-Math.max(0,chairWeight-.72)*1.2;
          }
          const score=8+Number(Boolean(option.extraChair))*3+compatibility-Number(Boolean(site?.floating))*.8-Number(Boolean(conceptSized))*.45+Number(Boolean(option.chair))*4+Number(Boolean(option.second))*2+Number(Boolean(option.sofaPair))*2-Number(Boolean(offset))*.25+Number(Boolean(coffeeId))*3+Number(coffeeId===amber.assets.coffee)+Number(sofaId===amber.assets.sofa)*2+Number(option.chair?.assetId===amber.assets.chair)*.5;
          seating.push({parts:group,shapes:group.flatMap(p=>occupied(effective(p))),label:sectional?`Sectional · ${option.name}`:site?.floating?`Floating · ${option.name}`:option.name,signature:`${sectional?'sectional:':site?.floating?'floating:':''}${option.name}:${Math.round(shape.front[0])}:${Math.round(shape.front[1])}`,score});
        }
      }
    }
  }
  if(existingSofa)seating.push({parts:[],shapes:[],label:'Existing CAD sofa',signature:'retained-sofa',score:12});
  if(!wantsSeating&&!existingSofa)seating.push({parts:[],shapes:[],label:null,signature:'no-lounge',score:0});
  finishPhase('seating generation');
  const dining=[];
  const tableChoices=choices?choices['dining-table'].flatMap(id=>id==='interior_38792'?[{id,count:4}]:diningCapacities(native(id)?.[0]??0,native(id)?.[2]??0,440).map(count=>({id,count}))):[{id:amber.assets.diningTable,count:6},{id:amber.assets.diningTable,count:4},{id:'studio-dining-oak-table',count:4},{id:'interior_38792',count:4}];
  const diningSizes = tableChoices.flatMap(({id,count}) => {
    const size = native(id);
    if (!size) return [];
    const compact = conceptDimensions(id,1500,750);
    return [{id,count,size},...(count<=5 && id!=='interior_38792' && compact.some((n,i)=>n!==size[i])
      ? [{id,count,size:compact,compactTable:true}] : [])];
  });
  if(choices){
    // Model a proposed table independently of the original product's dimensions.
    // Retain its proxy and concept evidence until a matching product is approved.
    const id=choices['dining-table'].find(x=>x!=='interior_38792');
    if(id)for(const size of sizes('dining table')){
      const nativeSize=native(id);
      if([0,2].some(i=>size[i]/nativeSize[i]<.76||size[i]/nativeSize[i]>1.38))continue;
      for(const count of diningCapacities(size[0],size[2],440))
        diningSizes.push({id,count,size,compactTable:true});
    }
  }
  for(const {id,count,size,compactTable} of !wantsDining||existingDining?[]:diningSizes){
    const round=id==='interior_38792';
    const sites = [];
    const benchId = 'interior_16497';
    const benchSize = native(benchId);
    const banquetteSizes = [];
    if (benchSize && count===4 && size[0]>=benchSize[0]) banquetteSizes.push(benchSize);
    if (choices && benchSize && count>=5 && size[0]>=1650) {
      // A sized joinery concept. Its GLB is a visual proxy and its capacity
      // is computed from its planning width.
      const width = Math.min(size[0], 1950);
      banquetteSizes.push([width, benchSize[1], Math.round(benchSize[2]*.82)]);
    }
    for(const long of [.22,.28,.36,.5,.64,.72,.78])for(const cross of [.29,.39,.5,.61,.71])
      for(const front of round?[[0,-1]]:[[0,-1],[1,0]])sites.push({center:zonePoints(long,cross),front});
    if (kitchenPortal) {
      for (const offset of [-900,-450,0,450,900]) {
        for (const depth of [1350,1800,2300]) {
          const center = add(add(kitchenPortal.center,kitchenPortal.inward,depth),right(kitchenPortal.inward),offset);
          for (const front of round?[kitchenPortal.inward]:[kitchenPortal.inward,right(kitchenPortal.inward)]) sites.push({center,front});
        }
      }
    }
    if (!round) {
      for (const wall of walls.filter(wall=>wall.length >= size[2]+1500)) {
        for (const fraction of [.3,.5,.7]) {
          const center = add(add(wall.a,wall.tangent,wall.length*fraction),wall.inward,size[0]/2+160);
          const facing = right(wall.tangent);
          const blockedEnd = facing[0]*wall.inward[0]+facing[1]*wall.inward[1] > 0 ? -1 : 1;
          sites.push({center,front:wall.tangent,wallEnd:true,blockedEnd});
          if (wall.length < size[0]+950) continue;
          for (const benchDimensions of banquetteSizes) {
            const benchDepth = benchDimensions[2];
            const benchCenter = add(add(wall.a,wall.tangent,wall.length*fraction),wall.inward,benchDepth/2+95);
            sites.push({center:add(benchCenter,wall.inward,benchDepth/2+size[2]/2+40),
              front:wall.inward,benchCenter,benchDimensions});
          }
        }
      }
    }
    for(const {center,front,wallEnd,blockedEnd,benchCenter,benchDimensions} of sites){
      const table=compactTable ? concept('dining-table',id,center,front,size) : make('dining-table',id,center,front);
      const tableShapes=occupied(effective(table));if(tableShapes.some(shape=>!fits(shape)))continue;
      const bench = benchCenter && (benchDimensions === benchSize
        ? make('dining-bench',benchId,benchCenter,front,{parent:table.id})
        : concept('dining-bench',benchId,benchCenter,front,benchDimensions,{parent:table.id}));
      const benchShape = bench && footprint(effective(bench));
      if (benchShape && !fits(benchShape,tableShapes,15)) continue;
      const diningSolids = benchShape ? [...tableShapes,benchShape] : tableShapes;
      
      for(const {id:chairId,size:cs,adjusted} of [
        ...[amber.assets.diningChair,'interior_16500','dining_chair_02'].map(id=>({id,size:native(id)})),
        {id:'interior_16500',size:conceptDimensions('interior_16500',440,410),adjusted:true}
      ]){
        // A native case preserves its authored chair spacing. Coordinated floor
        // planning searches the full capacity range.
        const patterns = round ? [{ends:[]}] : choices
          ? diningSeatArrangements(size[0],size[2],cs[0],count,{blockedEnd:wallEnd?blockedEnd:undefined,benchWidth:bench?.size[0]})
          : [{ends:[],sides:(bench?[1]:[-1,1]).map(side=>({side,offsets:count===6?[-.31,0,.31]:[-.23,.23]}))}];
        for(const pattern of patterns){
        const seats=[];
        if(round){for(const outward of [[0,1],[0,-1],[1,0],[-1,0]])seats.push([add(center,outward,size[0]/2),outward]);}
        else for(const {side,offsets} of pattern.sides)for(const offset of offsets) {
          seats.push([add(add(center,right(front),size[0]*offset),front,size[2]/2*side),front.map(value=>value*side)]);
        }
        for(const end of pattern.ends) {
          const outward = right(front).map(value=>value*end);
          seats.push([add(center,outward,size[0]/2),outward]);
        }
        const chairs=seats.map(([edge,out],index)=>{
          const position=add(edge,out,cs[2]/2+25);
          const facing=out.map(value=>-value);
          const link={key:`dining-chair-${index+1}`,parent:table.id};
          return adjusted ? concept('dining-chair',chairId,position,facing,cs,link) : make('dining-chair',chairId,position,facing,link);
        });
        const sweeps=chairs.map(p=>{const q=effective(p);return chairSweep(q,footprint(q).front.map(n=>-n));});
        const restingChairs = chairs.map(chair=>footprint(effective(chair)));
        if(sweeps.some((s,i)=>!fits(s,[...diningSolids,...restingChairs.filter((_,index)=>index!==i)],15)))continue;
        const direction=round?'round':Math.abs(front[longAxis])>.5?'crosswise':'lengthwise';
        const seatsCount = chairs.length + diningBenchCapacity(bench?.size[0]);
        dining.push({parts:[table,...chairs,...(bench?[bench]:[])],shapes:[...diningSolids,...sweeps],label:`${seatsCount} seats · ${bench?'banquette ':wallEnd?'wall-end ':''}${direction}`,signature:`${seatsCount}:${bench?'banquette-':wallEnd?'wall-end-':''}${direction}`,score:10-Number(Boolean(compactTable))*.45-Number(Boolean(adjusted))*.35+count*(choices&&stairs.length&&!context.preferSix?0.45:2)-(choices?choices['dining-table'].indexOf(id)*.9:0)+Number(id===amber.assets.diningTable)+Number(chairId===amber.assets.diningChair)*.5});
        }
      }
    }
  }
  if(existingDining)dining.push({parts:[],shapes:[],label:'Existing CAD dining',signature:'retained-dining',score:16});
  else if(!wantsDining)dining.push({parts:[],shapes:[],label:null,signature:'no-dining',score:0});
  finishPhase('dining generation');
  function retainDiverse(groups,limit){
    const bins=new Map(),kept=[];
    // Allocate spatial samples across capacities and main seating types before
    // letting small pose variations exhaust the routing budget.
    const buckets=new Map();
    for(const group of [...groups].sort((a,b)=>b.score-a.score)){
      const sofas=group.parts.filter(p=>p.role==='sofa').length;
      const capacity=group.parts.reduce((sum,p)=>sum+livingPlaces(p),0);
      const sofaParts=group.parts.filter(part=>part.role==='sofa');
      const first=sofaParts[0];
      const second=sofaParts[1];
      const relativeFacing=second?Math.cos((first.angle-second.angle)*Math.PI/180):null;
      const arrangement=second?(relativeFacing>.7?'parallel':relativeFacing<-.7?'opposing':'perpendicular'):
        (sectionals.has(first?.assetId)?'sectional':'single');
      const family=sofas ? [arrangement,capacity,Math.round(first.angle/90)%4].join('/') : group.signature;
      if(!buckets.has(family))buckets.set(family,[]);
      buckets.get(family).push(group);
    }
    function* interleave(){
      const lists=[...buckets.values()];
      for(let i=0;lists.length;i++){
        for(let j=lists.length-1;j>=0;j--){
          if(i<lists[j].length)yield lists[j][i];
          else lists.splice(j,1);
        }
      }
    }
    for(const group of interleave()){
      const [x,y]=group.parts[0]?.position??[b.minX,b.minY];
      const key=[group.signature,group.parts[0]?.assetId,group.parts[0]?.conceptSized??false,Math.round((x-b.minX)/500),Math.round((y-b.minY)/500)].join(':');
      const count=bins.get(key)??0;
      if(count>=2)continue;
      bins.set(key,count+1);
      if(bins.size>limit&&count===0){bins.delete(key);continue;}
      kept.push(group);
    }
    return kept;
  }
  const seatPool=choices?retainDiverse(seating,240):seating;
  const diningPool=choices?retainDiverse(dining,180):dining;
  const pairings=[];
  const arrivalCosts = new Map([...seatPool,...diningPool].map(group=>[group,arrivalCost(group.shapes)]));
  const kitchenDistances = new Map(diningPool.map(group=>[group,kitchenPortal && group.parts[0]
    ? length(sub(group.parts[0].position,kitchenPortal.center))/550 : 0]));
  const rejectedFamilies = new Map();
  const mayRepairOverlap = combined && choices && context.effort && !Object.keys(locks).length && !existingDining && !existingSofa;
  for(const s of seatPool)for(const d of diningPool){
    const diningDistance = kitchenDistances.get(d);
    const clash = s.shapes.some(a=>d.shapes.some(b=>overlaps(a,b,85)));
    if (clash) {
      if (mayRepairOverlap && s.parts.length && d.parts.length) {
        const location = d.parts[0].position.map((n,i)=>Math.round((n-[b.minX,b.minY][i])/1250)).join('/');
        const key = [s.signature,d.signature,location].join('|');
        const score = s.score+d.score-diningDistance;
        const previous = rejectedFamilies.get(key);
        if (!previous || previous.score < score) {
          // Skip deeply interpenetrating pairs. Reserve repair for near misses.
          if (!s.shapes.some(a=>d.shapes.some(b=>overlaps(a,b,-415)))) {
            rejectedFamilies.set(key,{s,d,score});
          }
        }
      }
      continue;
    }
    pairings.push({s,d,score:s.score+d.score-arrivalCosts.get(s)-arrivalCosts.get(d)-diningDistance});
  }
  pairings.sort((a,b)=>b.score-a.score);
  finishPhase('pair screening');
  const auditFailures = Object.create(null);
  const families = context.trace ? new Map() : null;
  let repeatedCells = 0;
  let auditedPairs = 0;
  const accepted=[],signatures=new Set(),failures={pair:seatPool.length*diningPool.length-pairings.length,route:0};
  function consider(s,d,refine=false){
    const signature=`${s?.signature??'none'}|${d?.signature??'none'}`;
    const family = families && (families.get(signature) ?? {checked:0,duplicate:0,passed:0,failed:0,shown:0});
    if (family) families.set(signature,family);
    const [x,y] = d?.parts[0]?.position ?? [0,0];
    const [sx,sy] = s?.parts[0]?.position ?? [0,0];
    const cell = `${signature}:${Math.round(x/650)}:${Math.round(y/650)}:${Math.round(sx/850)}:${Math.round(sy/850)}`;
    if(!refine && signatures.has(cell)){
      repeatedCells++;
      if (family) family.duplicate++;
      return "retained layout cell";
    }
    auditedPairs++;
    if (family) family.checked++;
    const baseParts=[...(s?.parts??[]),...(d?.parts??[])];
    let parts=baseParts;
    let audit=check(parts.map(effective));
    const sofa=parts.find(part=>part.role==='sofa');
    if (choices && sofa && !room.suggestedLounge && !audit.reasons.length) {
      const pose=effective(sofa);
      const facing=footprint(pose).front;
      const mediaFit = {...space,fits:(shape,others,gap)=>fits(shape,others,gap)};
      for (const compact of [false,true]) {
        const secondary = parts.find(part=>part.id===secondaryKey);
        const viewpoints = secondary && length(sub(footprint(secondary).front,facing))<.15
          ? [pose.position,add(pose.position,sub(secondary.position,pose.position),.35)] : [pose.position];
        const focal=viewpoints.flatMap(position=>sofaFocalWalls(walls,position,facing,{
          width:compact?1140:1560,minimumDistance:compact?1950:2550,offsets:[0,-425,425,-800,800]
        }));
        const suggestions = focal.flatMap(wall => {
          const media = mediaWall(baseParts.map(effective),mediaFit,[wall],basePart,{compact});
          if (!media.length) return [];
          const candidate = [...baseParts,...media];
          const screens = evaluateUse(candidate.map(effective),null).screenViews;
          const cost = screens.reduce((sum,view)=>sum+Number(!view.visible)+Math.max(0,view.offAxis-35)/90,0);
          return [{candidate,cost}];
        }).sort((a,b)=>a.cost-b.cost);
        for (const {candidate} of suggestions) {
          const checked=check(candidate.map(effective));
          if (checked.reasons.length) continue;
          parts=candidate;
          audit=checked;
          break;
        }
        if (parts!==baseParts) break;
      }
    }
    if (audit.reasons.length) {
      failures.route++;
      if (family) family.failed++;
      if (context.trace) for (const reason of audit.reasons) {
        auditFailures[reason] = (auditFailures[reason] ?? 0) + 1;
      }
      return audit.reasons[0];
    }
    const use = evaluateUse(parts.map(effective),audit.route,audit.chairUse);
    const pinch = sampledPinch(audit,room,existing,pointDistance)?.width ?? 0;
    const kitchenIndex = kitchenPortal && doors.indexOf(kitchenPortal);
    const kitchenPath = Number.isInteger(kitchenIndex) && kitchenIndex > 0 ? audit.route.paths[kitchenIndex-1] ?? [] : [];
    const diningPath = audit.route.paths.at(-1) ?? [];
    let common = 0;
    while (common < kitchenPath.length && common < diningPath.length && kitchenPath[common]===diningPath[common]) common++;
    const knownKitchenRouteCost = kitchenPortal && d?.parts.length
      ? (diningPath.length+kitchenPath.length-2*common)*.06 : 0;
    signatures.add(cell);
    if (family) family.passed++;
    const hasMedia = parts.some(part=>part.role==='media-console');
    const companion = parts.filter(part=>part.role==='sofa'||part.role==='armchair').length>1;
    const missingCoffee = parts.some(part=>part.role==='sofa') && !parts.some(part=>part.role==='coffee-table');
    const label=[wantsSeating&&(s?.label??'Living omitted'),wantsDining&&(d?.label??'Dining omitted')].filter(Boolean).join(' / ');
    accepted.push({s,d,parts,audit,use,pinch,signature,score:(s?.score??0)+(d?.score??0)+Number(hasMedia)*5+Number(companion)*2-Number(audit.chairUse==='individually')*.4-arrivalCost(audit.shapes)-audit.crossTraffic*5-use.penalty-Number(missingCoffee)*3-knownKitchenRouteCost-(kitchenPortal && d?.parts[0] ? length(sub(d.parts[0].position,kitchenPortal.center))/550 : 0)-Math.max(0,800-pinch)/8,label});
  }
  const overlapRepair = { seeds:0, audited:0, passed:0 };
  if (mayRepairOverlap) {
    const limits = layoutBudget(context.effort);
    const deadline = performance.now()+limits.timeMs*.10;
    const seeds = diverse([...rejectedFamilies.values()].sort((a,b)=>b.score-a.score),
      pair=>pair.s.signature+'|'+pair.d.signature).slice(0,limits.width*3);
    const seen = new Set();
    repair: for (const {s,d} of seeds) {
      if (performance.now()>=deadline) break;
      overlapRepair.seeds++;
      const axis = unit(sub(d.parts[0].position,s.parts[0].position));
      const table = footprint(d.parts[0]);
      const moves = relativeSeparations(s.shapes,d.shapes,
        [axis,table.front,table.right,table.front.map(n=>-n),table.right.map(n=>-n)],
        {clearance:85,maxMove:750});
      for (const offset of moves) for (const share of [.5,0,1]) {
        if (performance.now()>=deadline || overlapRepair.audited>=limits.width*3) break repair;
        const lounge = translateGroup(s,offset.map(n=>-n*share));
        const meal = translateGroup(d,offset.map(n=>n*(1-share)));
        const key = [...lounge.parts,...meal.parts].map(p=>[p.role,p.assetId,...p.position.map(Math.round),p.angle,...p.size].join('/')).join('|');
        if (seen.has(key) || [...lounge.shapes,...meal.shapes].some(shape=>!fits(shape,[],15))) continue;
        seen.add(key);
        overlapRepair.audited++;
        const prior = accepted.length;
        consider(lounge,meal,true);
        if (accepted.length>prior) {
          overlapRepair.passed++;
          accepted.at(-1).fromOverlapRepair = true;
        }
      }
    }
  }
  // Give each physically different family a routing attempt before spending the
  // rest of the budget on nearby variants of the highest-scoring group.
  const triedFamilies = new Set();
  for (const {s,d} of pairings) {
    const family = `${s.label}|${d.signature}`;
    if (triedFamilies.has(family)) continue;
    triedFamilies.add(family);
    consider(s,d);
    if (triedFamilies.size>=10) break;
  }
  for (const match of [
    ({d,s})=>d.signature.startsWith('4:') && s.parts.some(part=>part.role==='coffee-table'),
    ({s})=>s.parts.some(part=>part.id===secondaryKey),
    ({s})=>s.parts.filter(part=>part.role==='armchair'||part.role==='sofa').length>=2,
    ({d})=>d.signature.startsWith('5:'),
    ({d})=>d.signature.includes('banquette')
  ]) {
    if (accepted.some(match)) continue;
    let attempts = 0;
    for (const pairing of pairings.filter(match)) {
      const count = accepted.length;
      consider(pairing.s,pairing.d);
      if (accepted.length>count || ++attempts>=4) break;
    }
  }
  if (choices) {
    for (const matches of [
      ({s})=>s.signature.startsWith('sectional:'),
      ({s})=>s.signature.startsWith('floating:'),
      ({s})=>s.label?.includes('Two-chair conversation'),
      ({d})=>d.signature.includes(':round')
    ]) {
      let attempts = 0;
      for (const {s,d} of pairings) {
        if (!matches({s,d})) continue;
        if (accepted.some(matches)) break;
        consider(s,d);
        if (++attempts>=12) break;
      }
    }
  }
  if (choices && diningPool.length && seatPool.length) {
    // Reserve trials for distinct capacities and configurations. A six-chair
    // table with five reachable places does not satisfy a six-place trial.
    const reachable = item => item.use.diningAccess.filter(seat=>seat.reachable).length;
    const capacities = [...new Set(diningPool.map(group=>parseInt(group.signature,10)).filter(Number.isFinite))]
      .sort((a,b)=>b-a);
    const width = layoutBudget(context.effort).width;
    const stop = performance.now()+layoutBudget(context.effort).timeMs*.15;
    let best = accepted.reduce((n,item)=>Math.max(n,reachable(item)),0);
    const queues = capacities.filter(capacity=>capacity>best).map(capacity=>({
      capacity,
      candidates:diverse(pairings.filter(({d})=>parseInt(d.signature,10)===capacity),
        ({s,d})=>s.signature+'|'+d.signature)
    }));
    let tried = 0;
    reserve: for (let round=0;round<Math.max(6,Math.ceil(width/2));round++) {
      for (const {capacity,candidates} of queues) {
        if (performance.now()>=stop || tried>=Math.max(12,width)) break reserve;
        if (best>=capacity || !candidates[round]) continue;
        const {s,d} = candidates[round];
        const prior = accepted.length;
        consider(s,d,true);
        tried++;
        if (accepted.length>prior) best=Math.max(best,reachable(accepted.at(-1)));
      }
    }
  }
  const complete = item => item.parts.some(part=>part.role==='media-console') &&
    item.parts.filter(part=>['sofa','armchair'].includes(part.role)).length>=2 &&
    item.parts.some(part=>part.role==='dining-table') &&
    item.use.diningAccess.every(seat=>seat.reachable);
  if (choices && !accepted.some(complete)) {
    let attempts = 0;
    for (const {s,d} of pairings) {
      if (!d.signature.startsWith('4:') || s.parts.filter(part=>['sofa','armchair'].includes(part.role)).length<2) continue;
      const prior = accepted.length;
      consider(s,d);
      if ((accepted.length>prior && complete(accepted.at(-1))) || ++attempts>=36) break;
    }
  }
  if (choices && !accepted.some(item=>complete(item) && item.s.parts.some(part=>part.id===secondaryKey))) {
    let attempts = 0;
    for (const {s,d} of pairings) {
      if (!s.parts[0]?.conceptSized || !s.parts.some(part=>part.id===secondaryKey)) continue;
      const prior = accepted.length;
      consider(s,d);
      if ((accepted.length>prior && complete(accepted.at(-1))) || ++attempts>=18) break;
    }
  }
  finishPhase('seed audits');
  const capacityTrials = new Map();
  if (choices) {
    const limits = layoutBudget(context.effort);
    const lounges = new Map(seatPool.map(group=>[group,group.parts.reduce((sum,part)=>sum+livingPlaces(part),0)]));
    const queues = new Map();
    for (const pair of pairings) {
      const key = lounges.get(pair.s)+' living / '+parseInt(pair.d.signature,10)+' dining';
      if (!queues.has(key)) queues.set(key,[]);
      const candidates = queues.get(key);
      if (candidates.length<limits.width*6) candidates.push(pair);
    }
    const stop = performance.now()+limits.timeMs*.25;
    const active = [...queues].map(([key,candidates])=>({
      key,
      candidates:diverse(candidates,({s,d})=>s.signature+'|'+d.signature).slice(0,limits.width),
      trial:{checked:0,accepted:0}
    }));
    capacity: for (let round=0;round<limits.width;round++) {
      for (const {key,candidates,trial} of active) {
        if (performance.now()>=stop) break capacity;
        const pair = candidates[round];
        if (!pair) continue;
        capacityTrials.set(key,trial);
        trial.checked++;
        const before = accepted.length;
        consider(pair.s,pair.d,true);
        trial.accepted += accepted.length-before;
      }
    }
  }
  finishPhase('capacity audits');
  if (context.effort) {
    searchLayouts({ candidates:pairings, effort:context.effort, trace:context.trace, stageName:"scheduled Amber pairings", evaluate({s,d}) {
      const before=accepted.length;
      const reason=consider(s,d);
      const value=accepted.length>before ? accepted.at(-1) : null;
      return value ? {value,score:value.score} : {reason};
    }});
  } else {
    for(const {s,d} of pairings){if(accepted.length>=12)break;consider(s,d);}
  }
  finishPhase('scheduled search');
  if (!combined && choices && context.effort && !Object.keys(locks).length) {
    const {width, timeMs} = layoutBudget(context.effort);
    const deadline = performance.now() + timeMs * .15;
    const seeds = diverse([...accepted].sort((a,b)=>b.score-a.score), item=>item.signature).slice(0,width);
    const key = wantsSeating ? "s" : "d";
    refineSingleRoom: for (const distance of [125,250,450]) {
      for (const seed of seeds) for (const offset of [[distance,0],[-distance,0],[0,distance],[0,-distance]]) {
        if (performance.now() >= deadline) break refineSingleRoom;
        const trial = {...seed,[key]:translateGroup(seed[key],offset)};
        consider(trial.s,trial.d,true);
      }
    }
  }
  let discreteWaitMs = 0;
  // Revisit promising combined layouts. Move dining as a unit, retaining
  // chair orientations and pullback envelopes. Reuse the full acceptance audit.
  if (combined && choices && context.effort && !existingDining && !existingSofa) {
    const budget = ({low:48,medium:160,high:480})[context.effort] ?? 96;
    const capacity = d => Number.parseInt(d.signature,10)||0;
    const seatsIn = s => s.parts.filter(p=>['armchair','sofa'].includes(p.role)).length;
    const seeds = [...accepted].sort((a,b)=>b.score-a.score).slice(0,12);
    const queue = [];
    for(const {s,d} of seeds){
      if(!s?.parts.length || !d?.parts.length)continue;
      const near=(a,b)=>length(sub(a.parts[0].position,b.parts[0].position));
      const richer=seatPool.filter(x=>seatsIn(x)>seatsIn(s)).sort((a,b)=>near(a,s)-near(b,s)).slice(0,6);
      const larger=diningPool.filter(x=>capacity(x)>capacity(d)).sort((a,b)=>near(a,d)-near(b,d)).slice(0,6);
      for(let k=0;k<6;k++){
        if(richer[k])queue.push([richer[k],d]);
        if(larger[k])queue.push([s,larger[k]]);
      }
    }
    const seen=new Set();
    for(const p of pairings){
      const key=p.s.label+'|'+p.d.signature;
      if(!seen.has(key)){queue.push([p.s,p.d]);seen.add(key);}
      if(seen.size>=32)break;
    }
    let attempts=0;
    repair: for(const distance of [0,250,500,850])for(const [s,d] of queue){
      if(d.parts.some(p=>locks[p.id]))continue;
      for(const axis of distance?[[1,0],[-1,0],[0,1],[0,-1]]:[[0,0]]){
        const move=p=>({...p,position:add(p.position,axis,distance)});
        const shifted={...d,parts:d.parts.map(move),shapes:d.shapes.map(move)};
        if(shifted.shapes.some(a=>!fits(a,s.shapes,15)))continue;
        consider(s,shifted);
        if(++attempts>=budget)break repair;
      }
    }
  }
  const geometryKey=({s,d})=>[...s.parts,...d.parts].map(p=>[p.role,...p.position.map(Math.round),Math.round(p.angle||0),...p.size.map(Math.round)].join('/')).join('|');
  const layoutFamily=({s,d,parts})=>[s?.label,d?.signature,parts.filter(p=>p.role==='armchair').length,parts.some(p=>p.role==='television')].join('|');
  if(combined && choices && context.effort && !existingDining && !existingSofa){
    const limits=layoutBudget(context.effort);
    const refinementDeadline = performance.now()+limits.timeMs*1.2;
    const starters=diverse(accepted.slice().sort((a,b)=>b.score-a.score),layoutFamily).slice(0,limits.width);
    const move=(group,v)=>({...group,parts:group.parts.map(p=>({...p,position:add(p.position,v)})),shapes:group.shapes.map(p=>({...p,position:add(p.position,v)}))});
    function* expand({s,d}){
      const sofa=s.parts.find(p=>p.role==='sofa');
      if(!sofa)return;
      const target=s.parts.find(p=>p.role==='coffee-table')?.position??add(sofa.position,footprint(sofa).front,1100);
      const n=s.parts.filter(p=>p.role==='armchair').length;
      for(const [radius,delta] of [[1250,180],[1550,420],[1850,75]])for(let i=0;i<12;i++){
        if(i<4){
          const v=[[delta,0],[-delta,0],[0,delta],[0,-delta]][i];
          if(!d.parts.some(p=>locks[p.id]))yield {s,d:move(d,v)};
          if(!s.parts.some(p=>locks[p.id]))yield {s:move(s,v),d};
        }
        if(n>=4)continue;
        const a=i*Math.PI/6,position=add(target,[Math.cos(a),Math.sin(a)],radius);
        for(const id of choices.armchair??[amber.assets.chair]){
          if(!native(id))continue;
          const chair=make('armchair',id,position,unit(sub(target,position)),{key:'extra-seat-'+n,parent:sofa.id});
          const shape=footprint(chair);
          if(!fits(shape,[...s.shapes,...d.shapes],45)||windowConflict(chair,shape))continue;
          yield {s:{...s,parts:[...s.parts,chair],shapes:[...s.shapes,shape],score:s.score+3,label:s.label+' + lounge seat',signature:s.signature+'+seat'},d};
          break;
        }
      }
    }
    const known=new Set(accepted.map(geometryKey));
    const report=explore({seeds:starters,key:geometryKey,expand,family:layoutFamily,width:limits.width,
      budget:limits.width*14,deadline:performance.now()+limits.timeMs*.25,evaluate(pair){
        const key=geometryKey(pair);if(known.has(key))return null;
        known.add(key);
        const before=accepted.length;
        consider(pair.s,pair.d,true);
        return accepted.length>before?accepted.at(-1):null;
      }});
    // Destroy either functional group, rebuild from multiple families, then
    // repair offsets against the retained group. Never mutate locked geometry.
    const quality=x=>x.score-20*x.use.diningAccess.filter(a=>!a.reachable).length-8*Number(x.audit.route.tight);
    const trials={lns:0,continuous:0,cp:0,joint:0};
    const assess=(s,d,phase)=>{
      trials[phase]++;
      const before=accepted.length;
      consider(s,d,true);
      return accepted.length===before?null:accepted.at(-1);
    };
    const top=()=>diverse(accepted.slice().sort((a,b)=>quality(b)-quality(a)),layoutFamily);
    
    if(!Object.keys(locks).length){
      // Reopen complete layouts. Try a larger dining group in the same zone,
      // including quarter turns, and shift both groups before dropping seats.
      const richerStart=accepted.length;
      const repairStats={tested:0,passed:0,extraChair:0,sixPlus:0};
      const repairLimit=limits.width*12;
      const capacityRepairDeadline = Math.min(refinementDeadline,performance.now()+limits.timeMs*.35);
      const reserve=diverse(top(),x=>x.d.signature+'|'+x.s.parts.length).slice(0,12);
      const meals=diverse(diningPool.filter(g=>parseInt(g.signature)>=6&&!g.parts.some(p=>p.role==='dining-bench')),g=>g.signature).slice(0,20);
      const rotate=g=>{
        const origin=g.parts[0].position;
        const at=p=>add(origin,right(sub(p,origin)));
        return {...g,label:g.label.replace(/crosswise|lengthwise/g,x=>x==='crosswise'?'lengthwise':'crosswise'),signature:g.signature+':turned',
          parts:g.parts.map(p=>({...p,position:at(p.position),angle:((p.angle||0)+90)%360})),
          shapes:g.shapes.map(p=>({...p,position:at(p.position),front:right(p.front),right:right(p.right)}))};
      };
      function attempt(s,d,chair=false){
        if(performance.now()>=capacityRepairDeadline||repairStats.tested>=repairLimit||
           s.shapes.some(a=>d.shapes.some(b=>overlaps(a,b,15))))return;
        const key=geometryKey({s,d});if(known.has(key))return;
        known.add(key);repairStats.tested++;
        const result=assess(s,d,'joint');
        if(result){repairStats.passed++;if(chair)repairStats.extraChair++;if(parseInt(d.signature)>=6)repairStats.sixPlus++;}
      }
      function* companionTrials(s,d){
        for(const p of s.parts.filter(part=>part.role==='armchair')){
          const f=footprint(p);
          for(const side of [-1,1])for(const gap of [100,260])for(const offset of [0,180,-180]){
            const position=add(add(p.position,f.right,side*(f.width+gap)),f.front,offset);
            const focus=s.parts.find(piece=>piece.role==='coffee-table')??s.parts[0];
            const chair=make('armchair',p.assetId,position,unit(sub(focus.position,position)),{
              key:'paired-'+s.parts.length,parent:s.parts[0].id,size:p.size
            });
            const shape=footprint(chair);
            if(!fits(shape,s.shapes,25)||windowConflict(chair,shape))continue;
            yield [{...s,parts:[...s.parts,chair],shapes:[...s.shapes,shape],score:s.score+4,
              label:s.label+' + paired chair',signature:s.signature+':pair'},d,true];
          }
        }
      }
      function* diningTrials(s,d){
        const axis=unit(sub(s.parts[0].position,d.parts[0].position));
        for(const shift of [0,180,350,-180,-350]){
          const lounge=move(s,axis.map(n=>n*shift));
          for(const donor of meals)for(const group of [donor,rotate(donor)]){
            const delta=sub(d.parts[0].position,group.parts[0].position);
            for (const sideways of [0,-300,300]) {
              const displacement=add(add(delta,axis,-shift*.5),right(axis),sideways);
              yield [lounge,move(group,displacement),false];
            }
          }
        }
      }
      const streams=reserve.flatMap(({s,d})=>[diningTrials(s,d),companionTrials(s,d)]);
      while (streams.length && repairStats.tested<repairLimit && performance.now()<capacityRepairDeadline) {
        const stream=streams.shift(), next=stream.next();
        if (next.done) continue;
        streams.push(stream);
        const [s,d,chair]=next.value;
        if (d.shapes.every(shape=>fits(shape,[],15))) attempt(s,d,chair);
      }
      for (const {s,d} of accepted.slice(richerStart)) {
        if (repairStats.tested>=repairLimit || performance.now()>=capacityRepairDeadline) break;
        for (const trial of companionTrials(s,d)) attempt(...trial);
      }
      initialNotes.push('Combined capacity repair '+JSON.stringify(repairStats));


      if(context.discreteSolve && seatPool.length && diningPool.length && refinementDeadline-performance.now()>500){
        // Choose a main sofa, optional companion group, coffee table and dining.
        // Preserve relative facing by remapping children to the chosen primary.
        const zone=g=>g.parts[0].position.map(v=>Math.round(v/900)).join('/');
        const anchors=diverse([...starters.map(x=>x.s),...seatPool],g=>zone(g)+'/'+g.parts[0].angle).slice(0,18);
        const blocks=[];
        for(const base of anchors){
          const primary=base.parts[0],axis=footprint(primary);
          const pack=parts=>({parts,shapes:parts.flatMap(occupied),score:parts.length*2});
          const extras=[pack([])],coffee=[pack([])];
          const seen=new Set();
          for(const donor of [base,...seatPool]){
            const origin=footprint(donor.parts[0]);
            if(length(sub(origin.front,axis.front))>.01)continue;
            const children=donor.parts.slice(1).map(p=>({...p,parent:primary.id,position:add(p.position,sub(primary.position,donor.parts[0].position))}));
            for(const [pool,parts] of [[extras,children.filter(p=>p.role!=='coffee-table')],[coffee,children.filter(p=>p.role==='coffee-table')]]){
              if(!parts.length||pool.length>=20)continue;
              const key=JSON.stringify(parts.map(p=>[p.role,p.position,p.size]));
              if(seen.has(key))continue;
              seen.add(key);
              const group=pack(parts);
              if(group.shapes.every(sh=>fits(sh,occupied(primary),20)))pool.push(group);
            }
          }
          blocks.push({base,extras,coffee});
        }
        // Partition by primary pose. Remove incompatible domains before solving.
        // A known feasible arrangement supplies a seed for each occupied pose.
        const meals=[...starters.map(x=>x.d),...diverse(diningPool,d=>zone(d)+d.signature).slice(0,120)];
        const clash=(a,b)=>a.shapes.some(x=>b.shapes.some(y=>overlaps(x,y,15)));
        const jobs=[];
        for(const {base,extras,coffee} of blocks){
          const a={parts:[base.parts[0]],shapes:occupied(base.parts[0])};
          const seenMeals=new Set();
          const dining=meals.filter(d=>{
            const k=geometryKey({s:base,d});
            if(seenMeals.has(k)||clash(a,d))return false;
            seenMeals.add(k);return true;
          });
          if(!dining.length)continue;
          const groups=[extras,coffee,dining];
          const problem=compatibilityProblem(groups,clash,Math.max(4,limits.width));
          jobs.push({a,groups,problem});
        }
        try{
          const requestedAt = performance.now();
          let answers;
          try {
            const seconds = context.effort==='high'?6:3;
            const deadlineMs = Math.max(1,Math.min(seconds*1000+3500,
              Math.floor(refinementDeadline-requestedAt)));
            answers=context.discreteSolve({batch:jobs.map(j=>j.problem),seconds,deadlineMs}).batch;
          } finally {
            discreteWaitMs += Math.round(performance.now()-requestedAt);
          }
          const beforeCP=accepted.length;
          let novel=0;
          const prior=new Set(accepted.map(geometryKey));
          cpSolutions: for(let k=0;k<limits.width;k++)for(const [i,answer] of answers.entries()){
            if (trials.cp>=limits.width*5 || performance.now()>=refinementDeadline) break cpSolutions;
            const indices=answer.solutions[k];if(!indices)continue;
            const {a,groups}=jobs[i];
            const [b,c,d]=indices.map((v,i)=>groups[i][v]);
            const parts=[...a.parts,...b.parts,...c.parts];
            const label='Recombined '+parts.map(p=>p.role).join(' + ');
            const candidate={parts,shapes:parts.flatMap(occupied),label,signature:label,score:8+b.score+c.score};
            const key=geometryKey({s:candidate,d});
            if (prior.has(key)) continue;
            prior.add(key);
            if (assess(candidate,d,'cp')) novel++;
          }
          initialNotes.push('CP-SAT proposed '+trials.cp+' discrete combinations. '+novel+' new layouts passed geometry and were added. '+answers.length+' anchor problems solved.');
        }catch(error){initialNotes.push('CP-SAT unavailable. Continuing geometric search. '+error.message);}
      }
      const stop=Math.min(refinementDeadline,performance.now()+limits.timeMs*.5);
      for(let round=0;round<3 && performance.now()<stop;round++){
        const parents=top().slice(0,Math.min(8,limits.width));
        for(const parent of parents){
          for(const side of ['s','d']){
            const pool=side==='s'?seatPool:diningPool;
            const candidates=diverse(pool.filter(g=>g!==parent[side]).sort((a,b)=>
              length(sub(a.parts[0].position,parent[side].parts[0].position))-length(sub(b.parts[0].position,parent[side].parts[0].position))),g=>g.signature);
            for(const donor of candidates.slice(round*3,round*3+3)){
              for(const delta of [[0,0],[300,0],[-300,0],[0,300],[0,-300]]){
                if(performance.now()>=stop)break;
                const replacement=move(donor,delta);
                const s=side==='s'?replacement:parent.s,d=side==='d'?replacement:parent.d;
                if(s.shapes.some(a=>d.shapes.some(b=>overlaps(a,b,15))))continue;
                const key=geometryKey({s,d});if(known.has(key))continue;
                known.add(key);
                if(assess(s,d,'lns'))break;
              }
            }
          }
        }
      }

      for(const parent of top().slice(0,limits.results)){
        if (performance.now()>=refinementDeadline) break;
        let bestPoint=null;
        refine([0,0,0,0],v=>{
          if(v.every(x=>!x))return quality(parent);
          const item=assess(move(parent.s,v.slice(0,2)),move(parent.d,v.slice(2)),'continuous');
          if(!item)return -Infinity;
          // Keep the trajectory internally. Only its best point enters the picker.
          accepted.pop();
          if(quality(item)>quality(parent)&&(!bestPoint||quality(item)>quality(bestPoint)))bestPoint=item;
          return quality(item);
        },237.5,limits.width*5,Math.min(refinementDeadline,performance.now()+limits.timeMs*.06));
        if(bestPoint)accepted.push(bestPoint);
      }
    }
    initialNotes.push('Additional geometry audits: '+JSON.stringify(trials));

    initialNotes.push('Joint refinement checked '+report.checked+' variations and retained '+report.best.length+' arrangement families.');
  }

  if (choices && wantsDining && context.effort) {
    // An inaccessible chair contributes no usable capacity. Try preserving the
    // arrangement and its checked approaches with fewer physical chairs.
    const limit=layoutBudget(context.effort).width;
    const reachableLounge=item=>{
      const reached=new Set(item.use.loungeAccess.filter(seat=>seat.reachable).map(seat=>seat.id));
      return item.parts.reduce((count,part)=>count+(reached.has(part.id)?livingPlaces(part):0),0);
    };
    const diningPlaces=item=>item.use.diningAccess.filter(seat=>seat.reachable).length;
    const balance=item=>Math.min(reachableLounge(item),diningPlaces(item));
    const seeds=accepted.filter(item=>{
      const accessible=item.use.diningAccess.filter(seat=>seat.reachable).length;
      return item.d?.parts.length && accessible>=4 && accessible<item.use.diningAccess.length;
    }).sort((a,b)=>balance(b)-balance(a)||diningPlaces(b)-diningPlaces(a)||b.score-a.score);
    const contenders=diverse(seeds,item=>[item.signature,diningPlaces(item),reachableLounge(item)].join('|')).slice(0,limit);
    let retainedRepairs=0;
    for (const {s,d,use} of contenders) {
      const blocked=new Set(use.diningAccess.filter(seat=>!seat.reachable).map(seat=>seat.id));
      const removal=d.parts.filter(part=>blocked.has(part.id) && part.role==='dining-chair' && !locks[part.id] && !edits[part.id] && !scales[part.id]);
      if (removal.length!==blocked.size) continue;
      const parts=d.parts.filter(part=>!blocked.has(part.id));
      const shapes=parts.flatMap(part=>{
        const placed=effective(part);
        return part.role==='dining-chair'
          ? [chairSweep(placed,footprint(placed).front.map(n=>-n))] : occupied(placed);
      });
      const capacity=use.diningAccess.length-removal.length;
      const before=accepted.length;
      consider(s,{...d,parts,shapes,score:d.score-removal.length*2,
        label:d.label.replace(/^\d+ seats/,capacity+' seats'),
        signature:d.signature.replace(/^\d+:/,capacity+':')},true);
      retainedRepairs+=accepted.length-before;
    }
    initialNotes.push('Dining capacity repairs: '+retainedRepairs+' accepted of '+contenders.length+' shortlisted layouts.');
  }

  finishPhase('refinement');
  if (choices) {
    accepted.forEach(item=>{if(complete(item))item.score+=8;});
  }
  const missingSeatApproaches = item => item.use.diningAccess.filter(seat=>!seat.reachable).length;
  if(choices)for(const item of accepted){
    const usable=item.use.diningAccess.filter(seat=>seat.reachable).length;
    const quality=seatingQuality(item.parts,footprint,walls);
    item.score+=usable*2.4+quality.estimated+quality.served*1.5+quality.facing-quality.wallPenalty;
  }
  // Prefer usable capacity for combined-room options. Keep higher-capacity
  // proposals with unresolved chair approaches available for review.
  const functional = item => item.parts.some(p=>p.role==='television') && item.parts.filter(p=>livingPlaces(p)>0).length>=2 && item.parts.some(p=>p.role==='dining-table');
  const capacitiesFor = new Map();
  function capacityOf(item) {
    if (!capacitiesFor.has(item)) capacitiesFor.set(item,{
      lounge:item.parts.reduce((n,p)=>n+livingPlaces(p),0),
      dining:item.use.diningAccess.filter(seat=>seat.reachable).length,
      missing:missingSeatApproaches(item)
    });
    return capacitiesFor.get(item);
  }
  const fullyAccessibleCapacityOptions = choices ? capacityFrontier(accepted,capacityOf) : [];
  const passingBeforeSelection = accepted.length;
  const bestReachableDining = accepted.reduce((best,item)=>
    Math.max(best,item.use.diningAccess.length-missingSeatApproaches(item)),0);
  accepted.sort((a,b)=>Number(Boolean(choices)&&functional(b))-Number(Boolean(choices)&&functional(a)) || Number(missingSeatApproaches(a)>0)-Number(missingSeatApproaches(b)>0) || Number(choices&&complete(b))-Number(choices&&complete(a)) || Number(a.audit.route.tight)-Number(b.audit.route.tight) || b.score-a.score);
  const resultLimit = context.effort ? layoutBudget(context.effort).results : 3;
  if (accepted.length>resultLimit && pairings.length) {
    const family = item => item.s.label?.replace(/ \+ chair$/,'') ?? item.d.label;
    const dining = item => item.d.signature.split(':').at(-1);
    const seats = item => item.use.diningAccess.filter(seat=>seat.reachable).length;
    const best = accepted[0];
    const ranked = [best];
    const arrangement = item => {
      const sofas=item.parts.filter(part=>part.role==='sofa');
      const primary=sofas[0] && footprint(sofas[0]);
      const secondary=sofas[1] && footprint(sofas[1]);
      const table=item.parts.find(part=>part.role==='dining-table');
      const face=primary && secondary && primary.front[0]*secondary.front[0]+primary.front[1]*secondary.front[1];
      const seating=secondary ? (face>.7?'parallel':face<-.7?'facing':'corner pair') :
        (sectionals.has(sofas[0]?.assetId)?'sectional':primary?'single sofa':'chairs');
      const tableAxis=table ? Math.abs(footprint(table).front[longAxis])>.7?'crosswise':'lengthwise' : 'no dining';
      const tableZone=table ? Math.min(2,Math.max(0,Math.floor(3*(table.position[longAxis]-[b.minX,b.minY][longAxis])/(longAxis?depth:width)))) : -1;
      return [seating,tableAxis,tableZone].join('|');
    };

    const withIntent = (predicate, score, label) => {
      const candidate = accepted.filter(item=>!ranked.includes(item) && predicate(item) &&
        ranked.every(previous=>family(previous)!==family(item) || dining(previous)!==dining(item) || seats(previous)!==seats(item)))
        .sort((a,b)=>score(b)-score(a))[0];
      if (candidate) {
        candidate.intent = label;
        ranked.push(candidate);
        return true;
      }
      return false;
    };
    if (choices) {
      const loungeSeats=item=>capacityOf(item).lounge;
      const balanced=item=>Math.min(seats(item),loungeSeats(item))*100
        +seats(item)*3+loungeSeats(item)*3-missingSeatApproaches(item)*80+item.score*.1;
      // Keep one balanced, verified capacity alternative before specialised
      // intents. A high chair count with inaccessible places stays a review item.
      const balancedCapacity = new Set(fullyAccessibleCapacityOptions.filter(item=>
        loungeSeats(item)>=Math.min(4,loungeSeats(best)) &&
        (loungeSeats(item)>loungeSeats(best) || seats(item)>seats(best))));
      withIntent(item=>balancedCapacity.has(item), balanced, 'Capacity alternative');
      withIntent(item=>functional(item) && !missingSeatApproaches(item) &&
        seats(item)>=Math.max(2,seats(best)-1) &&
        loungeSeats(item)>=Math.max(2,loungeSeats(best)-1) &&
        (!item.audit.route.tight || best.audit.route.tight) &&
        ranked.every(previous=>arrangement(previous)!==arrangement(item)),
        item=>item.score,'Different room arrangement');

      const twoSofas = item=>item.parts.filter(p=>p.role==='sofa').length>=2 && seats(item)>=2;
      if (!withIntent(item=>twoSofas(item)&&!missingSeatApproaches(item), balanced, 'Two-sofa living and dining')) {
        withIntent(twoSofas, balanced, 'Two-sofa living and dining · access review');
      }
      const loungeMinimum = Math.min(4, loungeSeats(best));
      const hosting = item => seats(item)>=4 && loungeSeats(item)>=loungeMinimum &&
        (seats(item)>seats(best) || family(item)!==family(best));
      const hostingScore = item => seats(item)*100 + Math.min(loungeSeats(item),seats(item))*4
        + item.score*.1 - Number(item.audit.route.tight)*8;
      if (!withIntent(item=>hosting(item)&&!missingSeatApproaches(item), hostingScore, 'Hosting')) {
        withIntent(hosting, item=>hostingScore(item)-missingSeatApproaches(item)*20, 'Hosting · access review');
      }
      withIntent(item=>item.parts.filter(p=>p.role==='armchair').length>=2&&!missingSeatApproaches(item),
        item=>item.score,'Conversation group');
      withIntent(item=>item.use.screenViews.some(view=>view.visible&&view.offAxis<=35),
        item=>item.use.screenViews.filter(view=>view.visible&&view.offAxis<=35).length*6+item.score, 'TV and conversation');
      withIntent(item=>seats(item)>=4 && item.pinch>=800,
        item=>Math.min(item.pinch,1200)/25+item.score, 'Open circulation');
    }
    const remaining = accepted.filter(item=>!ranked.includes(item));
    remaining.sort((a,b)=>Number(family(b)!==family(best))-Number(family(a)!==family(best)));
    accepted.splice(0,accepted.length,...[...ranked,...diverse(remaining,layoutFamily)].slice(0,resultLimit));
  }
  if(!accepted.length){
    for(const s of seating.sort((a,b)=>b.score-a.score)){consider(s,null);if(accepted.length>=3)break;}
    if(!accepted.length)for(const d of dining.sort((a,b)=>b.score-a.score)){consider(null,d);if(accepted.length>=3)break;}
  }
  if (families) for (const item of accepted) families.get(item.signature).shown++;
  function renderAlternative(index) {
    const notes = [...initialNotes];
    const selected=accepted[Math.min(Math.max(0,Number(index)||0),accepted.length-1)];
    // Refine the chosen layout between grid positions before attaching lights and d�cor.
    // Translate each group rigidly so chair orientation and pullback remain consistent.
    let parts=selected?[...selected.parts]:[];
    let optionLabel = selected?.label;
    if(selected?.s?.parts.length && selected.d?.parts.length){
      const clearance=audit=>sampledPinch(audit,room,existing,pointDistance)?.width ?? 0;
      let best=clearance(selected.audit);
      let bestArrival = arrivalCost(selected.audit.shapes);
      let bestTraffic = selected.audit.crossTraffic;
      let bestUse = evaluateUse(parts.map(effective),selected.audit.route,selected.audit.chairUse);
      const repairs = [];
      const initial=best;
      for(const group of [selected.d,selected.s]){
        if(group.parts.some(p=>locks[p.id]) || (group===selected.s && parts.some(p=>p.role==='media-console')))continue;
        const ids=new Set(group.parts.map(p=>p.id));
        const origin=parts;
        const needsChairAccess = group===selected.d && bestUse.diningAccess.some(seat=>!seat.reachable);
        const offsets = needsChairAccess ? [80,160,240,360] : [80,160];
        const directions = needsChairAccess
          ? [[1,0],[-1,0],[0,1],[0,-1],...[[-1,-1],[-1,1],[1,-1],[1,1]].map(unit)]
          : [[1,0],[-1,0],[0,1],[0,-1]];
        for(const step of offsets){
          for(const direction of directions){
            const candidate=origin.map(p=>ids.has(p.id)
              ? {...p,position:add(p.position,direction,step)} : p);
            const audit=check(candidate.map(effective));
            if(audit.reasons.length)continue;
            const width=clearance(audit);
            const arrival = arrivalCost(audit.shapes);
            const candidateUse = evaluateUse(candidate.map(effective),audit.route,audit.chairUse);
            if (candidateUse.penalty > bestUse.penalty + .01 || width < Math.min(best,800)-1) continue;
            if (arrival > bestArrival || audit.crossTraffic > bestTraffic ||
                (arrival === bestArrival && audit.crossTraffic === bestTraffic &&
                  candidateUse.penalty >= bestUse.penalty - .01 && width < best + 5)) continue;
            if (needsChairAccess && candidateUse.diningAccess.filter(seat=>seat.reachable).length >
                bestUse.diningAccess.filter(seat=>seat.reachable).length) {
              repairs.push('Shifted the complete dining group to improve approach to a chair.');
            }
            bestUse = candidateUse;
            bestTraffic = audit.crossTraffic;
            bestArrival = arrival;
            best=width;
            parts=candidate;
          }
        }
      }
      for (const sofa of parts.filter(part=>part.role==='sofa'&&!locks[part.id]&&!edits[part.id]&&!scales[part.id])) {
        const shape=footprint(sofa);
        const back=add(shape.position,shape.front,-shape.depth/2);
        const wallSites=walls.flatMap(wall=>{
          const delta=sub(back,wall.a);
          const along=delta[0]*wall.tangent[0]+delta[1]*wall.tangent[1];
          const gap=delta[0]*wall.inward[0]+delta[1]*wall.inward[1];
          if (length(sub(shape.front,wall.inward))>.05 || gap<=125 || gap>=500 ||
              along<shape.width/2 || along>wall.length-shape.width/2) return [];
          if (![-1,0,1].every(side=>wall.supported(add(wall.a,wall.tangent,along+side*shape.width/2)))) return [];
          return [{wall,gap}];
        }).sort((a,b)=>a.gap-b.gap);
        attach: for (const {wall,gap} of wallSites) for (const setback of [65,125]) {
          const candidate=parts.map(part=>part===sofa
            ? {...part,position:add(part.position,wall.inward,setback-gap)} : part);
          const audit=check(candidate.map(effective));
          if (audit.reasons.length || !audit.route || arrivalCost(audit.shapes)>bestArrival ||
              audit.crossTraffic>bestTraffic || (best>=800&&audit.route.tight)) continue;
          const width=clearance(audit);
          if (width<Math.min(best,800)-1) continue;
          const use=evaluateUse(candidate.map(effective),audit.route,audit.chairUse);
          const before=seatingQuality(parts.map(effective),footprint,walls);
          const after=seatingQuality(candidate.map(effective),footprint,walls);
          if (use.penalty>bestUse.penalty+.01 || after.served<before.served || after.facing<before.facing) continue;
          parts=candidate;
          best=width;
          bestArrival=arrivalCost(audit.shapes);
          bestTraffic=audit.crossTraffic;
          bestUse=use;
          repairs.push('Placed a sofa closer to its backing wall after checking circulation and seating use.');
          break attach;
        }
      }
      const table = parts.find(part=>part.role==='dining-table');
      const blockedChairIds = new Set([
        ...bestUse.diningAccess.filter(seat=>!seat.reachable).map(seat=>seat.id),
        ...bestUse.views.filter(view=>view.confirmed).flatMap(view=>view.samples.flatMap(sample=>sample.blockers.map(blocker=>blocker.id)))
      ]);
      for (const chair of parts.filter(part=>part.role==='dining-chair' && blockedChairIds.has(part.id) && !locks[part.id])) {
        const replacementId = [palette.diningChair, 'dining_chair_02'].find(id=>id!==chair.assetId && native(id));
        if (!replacementId || !table) continue;
        const size = native(replacementId);
        const outward = footprint(chair).front.map(value=>-value);
        const replacement = {...chair,assetId:replacementId,label:getLibraryAsset(replacementId).label,size,
          quote:{...chair.quote,name:getLibraryAsset(replacementId).label},
          position:add(chair.position,outward,(size[2]-chair.size[2])/2)};
        const candidate = parts.map(part=>part.id===chair.id ? replacement : part);
        const audit = check(candidate.map(effective));
        if (audit.reasons.length || arrivalCost(audit.shapes)>bestArrival || audit.crossTraffic>bestTraffic) continue;
        const width = clearance(audit);
        if (width < Math.min(best,800)-1) continue;
        const candidateUse = evaluateUse(candidate.map(effective),audit.route,audit.chairUse);
        if (candidateUse.penalty >= bestUse.penalty - .01) continue;
        bestUse = candidateUse;
        bestArrival = arrivalCost(audit.shapes);
        bestTraffic = audit.crossTraffic;
        best = width;
        parts = candidate;
        repairs.push(`Replaced ${chair.label} with ${replacement.label} to improve access or visibility.`);
      }
      notes.push(...repairs);
      if(best>initial+5)notes.push(`Group placement improved sampled interior clearance from ${Math.round(initial)} to ${Math.round(best)} mm.`);
    }
    // Fit the complete dining group to a measured kitchen partition. Keep the
    // lounge fixed so its conversation group cannot disappear during this move.
    let wallFit;
    const diningGroup=selected?.d?.parts??[];
    const kitchens=adjacentRooms.filter(r=>r.kind==='kitchen' && typeof r.contains==='function');
    if (choices && kitchens.length && diningGroup.length && diningGroup.every(p=>!locks[p.id]&&!edits[p.id]&&!scales[p.id])) {
      const ids=new Set(diningGroup.map(p=>p.id));
      const meal=parts.filter(p=>ids.has(p.id)), table=meal.find(p=>p.role==='dining-table');
      const lounge=parts.filter(p=>!ids.has(p.id));
      const baseline=check(parts.map(effective));
      const accessible=(group,audit)=>evaluateUse(group.map(effective),audit.route,audit.chairUse).diningAccess.filter(x=>x.reachable).length;
      const before=accessible(parts,baseline);
      let bestGain=0;
      let tested=0;
      const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
      const wallSearchDeadline = performance.now()+layoutBudget(context.effort).timeMs*.20;
      kitchenWalls: for(const wall of walls.filter(w=>w.id && w.length>=table.size[0])) {
        for(const fraction of [.5,.44,.56,.38,.62]){
          const anchor=add(wall.a,wall.tangent,wall.length*fraction);
          if(!kitchens.some(k=>[180,350,550].some(d=>k.contains(add(anchor,wall.inward,-d)))))continue;
          for(const sign of [1,-1]){
            const yaw=(angle(wall.inward)+(sign<0?180:0))-table.angle;
            const rad=yaw*Math.PI/180, c=Math.cos(rad), s=Math.sin(rad);
            const aligned=meal.map(p=>{
              const [x,y]=sub(p.position,table.position);
              return {...p,position:[x*c-y*s,x*s+y*c],angle:p.angle+yaw};
            });
            for(const compact of [false,true]){
            if(compact && !aligned.some(p=>p.role==='dining-bench'))continue;
            const adjusted=aligned.map(p=>{
              if(!compact)return p;
              const chair=p.role==='dining-chair', bench=p.role==='dining-bench';
              const depth=Math.min(p.size[2],chair?430:bench?480:750);
              const shift=chair||bench ? (table.size[2]-Math.min(table.size[2],750)+p.size[2]-depth)/2 : 0;
              return {...p,conceptSized:true,size:[p.size[0],p.size[1],depth],
                position:add(p.position,footprint(p).front,shift)};
            });
            const shapes=adjusted.map(p=>p.role==='dining-chair'?chairSweep(p,footprint(p).front.map(v=>-v)):footprint(p));
            const radius=(shape,axis)=>Math.abs(dot(shape.front,axis))*shape.depth/2+Math.abs(dot(shape.right,axis))*shape.width/2;
            const back=Math.max(...shapes.map(q=>radius(q,wall.inward)-dot(q.position,wall.inward)));
            for(const gap of [145,170,200,250]){
              const centre=add(anchor,wall.inward,back+gap);
              const gain=dot(sub(table.position,centre),wall.inward);
              if(gain<100||gain<=bestGain)continue;
              const movedMeal=adjusted.map(p=>({...p,position:add(centre,p.position)}));
              const movable=lounge.filter(p=>p.role==='armchair'&&!locks[p.id]&&!edits[p.id]&&!scales[p.id]);
              const coffee=lounge.find(p=>p.role==='coffee-table');
              function* arrangements(){
                yield lounge;
                if(!coffee)return;
                const top=footprint(coffee);
                for(const distance of [220,360,500]){
                  yield lounge.map(p=>movable.includes(p)?{...p,position:add(p.position,wall.inward,distance)}:p);
                }
                if(movable.length===2){
                  const across=right(wall.inward);
                  for(const distance of [1550,1750,1950]){
                    const middle=add(coffee.position,wall.inward,-distance);
                    for(const offset of [-500,-250,0,250]){
                      yield lounge.map(p=>{
                        const i=movable.indexOf(p);
                        if(i<0)return p;
                        const position=add(add(middle,across,offset+(i?500:-500)),wall.inward,i?75:-75);
                        return {...p,position,angle:angle(unit(sub(coffee.position,position)))};
                      });
                    }
                  }
                  const sofa=lounge.find(p=>p.role==='sofa');
                  const axis=footprint(sofa);
                  const target=coffee.position;
                  const turn=(chair,position)=>({...chair,position,angle:angle(unit(sub(target,position)))});
                  for(const distance of [950,1150,1350]){
                    const opposite=add(target,axis.front,distance);
                    for(const side of [-1,1]){
                      const first=turn(movable[0],add(opposite,axis.right,side*500));
                      for(const other of [add(opposite,axis.right,-side*500),
                        add(target,axis.right,-side*1200),add(target,axis.right,-side*1450),
                        add(add(target,axis.right,-side*1200),axis.front,-350)]){
                        yield [...lounge.filter(p=>!movable.includes(p)),first,turn(movable[1],other)];
                      }
                    }
                  }
                }
                for(const chair of movable){
                  for(const side of [-1,1])for(const offset of [0,-400,400]){
                    const position=add(add(top.position,top.front,side*(top.depth/2+chair.size[2]/2+420)),top.right,offset);
                    const turned={...chair,position,angle:angle(unit(sub(top.position,position)))};
                    yield lounge.map(p=>p===chair?turned:p);
                  }
                }
              }
              for(const arrangement of arrangements()){
                if (performance.now()>=wallSearchDeadline) break kitchenWalls;
                const candidate=[...arrangement,...movedMeal];
                const audit=check(candidate.map(effective));tested++;
                if(audit.reasons.length||!audit.route||accessible(candidate,audit)<before||
                   (!baseline.route?.tight&&audit.route.tight)||audit.crossTraffic>baseline.crossTraffic||
                   arrivalCost(audit.shapes)>arrivalCost(baseline.shapes))continue;
                bestGain=gain;wallFit={candidate,gain,wall:wall.id,delta:yaw};
                break;
              }
            }
          }
        }
      }
      }
      if(wallFit){
        parts=wallFit.candidate;
        const orientation=Math.abs(footprint(parts.find(p=>p.role==='dining-table')).front[longAxis])>.5?'crosswise':'lengthwise';
        optionLabel=optionLabel.replace(/crosswise|lengthwise/g,orientation);
        notes.push('Dining aligned to kitchen wall '+wallFit.wall+'; table moved '+Math.round(wallFit.gain)+' mm toward it.');}
      notes.push('Kitchen-wall placement audits: '+tested+'.');
    }
    // Treat serving surfaces as functional furniture before styling the room.
    // Add a compact end table only when it improves actual seating coverage.
    if (choices && selected && native(palette.sideTable)) {
      const size=native(palette.sideTable);
      const quality=group=>seatingQuality(group.map(effective),footprint,walls).served;
      const baseline=check(parts.map(effective));
      const seats=parts.filter(part=>livingPlaces(part)>0);
      const originalServed=quality(parts);
      if (baseline.route && originalServed<seatingQuality(parts.map(effective),footprint,walls).estimated) {
        let best;
        for (const seat of seats) {
          const pose=footprint(effective(seat));
          for (const side of [-1,1]) for (const forward of [0,pose.depth*.34]) {
            const offset=side*(pose.width/2+size[0]/2+55);
            const position=add(add(pose.position,pose.right,offset),pose.front,forward);
            const endTable=make('side-table',palette.sideTable,position,pose.front,{key:'seating-end-table',parent:seat.id});
            const candidate=[...parts,endTable];
            const served=quality(candidate);
            if (served<=(best?.served??originalServed)) continue;
            const audit=check(candidate.map(effective));
            if (audit.reasons.length || !audit.route || audit.route.widthMm<baseline.route.widthMm ||
                audit.crossTraffic>baseline.crossTraffic || arrivalCost(audit.shapes)>arrivalCost(baseline.shapes)) continue;
            const access=evaluateUse(candidate.map(effective),audit.route,audit.chairUse);
            const baselineAccess=evaluateUse(parts.map(effective),baseline.route,baseline.chairUse);
            if (access.penalty>baselineAccess.penalty+.01) continue;
            best={candidate,served};
          }
        }
        if (best) {
          parts=best.candidate;
          notes.push('Added a side table to bring '+(best.served-originalServed)+' more seating places within table reach.');
        }
      }
    }
    const furnitureTrials = {};
    if (choices && selected) {
      const diningAnchor=parts.find(part=>part.role==='dining-table');
      const loungeAnchor=parts.find(part=>part.role==='sofa');
      for (const [role,anchor,label] of [['sideboard',diningAnchor,'Dining sideboard'],['bookcase',loungeAnchor,'Living room bookcase']]) {
        if (!anchor || cadFurniture.some(item=>item.kind===role)) continue;
        const stats=furnitureTrials[role]={proposed:0,checked:0,fitFailures:0,useFailures:0,routeFailures:0,shown:0};
        const useDepthMm=furnitureFamily({role}).accessMm??650;
        const candidates=[];
        for (const size of sizes(role)) for (const wall of walls) {
          const [wide,,deep]=size;
          if (wall.length<wide+120) continue;
          const along=(anchor.position[0]-wall.a[0])*wall.tangent[0]+(anchor.position[1]-wall.a[1])*wall.tangent[1];
          const edge=wide/2+60;
          const samples=new Set([edge,wall.length-edge,wall.length/2,along,along-850,along+850].map(value=>Math.max(edge,Math.min(wall.length-edge,value))));
          for (const t of samples) {
            stats.proposed++;
            if (![-1,0,1].every(side=>wall.supported(add(wall.a,wall.tangent,t+side*wide/2)))) { stats.fitFailures++; continue; }
            const position=add(add(wall.a,wall.tangent,t),wall.inward,deep/2+55);
            if (length(sub(position,anchor.position))>(role==='sideboard'?2300:2800)) { stats.fitFailures++; continue; }
            const [,height]=size;
            const panel=22;
            const box=(name,size,offset,material='wood')=>({name,size,offset,material});
            const primitives=role==='sideboard' ? [
              box('Cabinet body',[wide,height,deep-20],[0,height/2,-10]),
              ...[-1,1].flatMap(sign=>[
                box('Door front',[wide/2-10,height-45,20],[sign*wide/4,height/2,deep/2-10]),
                box('Pull',[80,12,12],[sign*90,height*.72,deep/2-6],'metal')
              ])
            ] : [
              ...[-1,1].map(sign=>box('Side panel',[panel,height,deep],[sign*(wide-panel)/2,height/2,0])),
              box('Back panel',[wide-panel*2,height,panel],[0,height/2,(panel-deep)/2]),
              ...[panel/2,height/3,height*2/3,height-panel/2].map(y=>box('Shelf',[wide-panel*2,panel,deep-panel],[0,y,panel/2]))
            ];
            const part=basePart(role,label,position,size,{
              angle:angle(wall.inward),material:'wood',shape:'box',useDepthMm,primitives,
              relationship:{caseId,role,parent:null},quote:{kind:'furniture',evidence:'Dimensioned storage concept. Confirm product, fixing and price.'}
            });
            candidates.push({part,score:wide/350-length(sub(position,anchor.position))/850});
          }
        }
        const baseline=check(parts.map(effective));
        if (!baseline.route) continue;
        const before=evaluateUse(parts.map(effective),baseline.route,baseline.chairUse);
        const occupiedBefore=baseline.solids.flatMap(occupied);
        const seen=new Set();
        for (const {part} of candidates.sort((a,b)=>b.score-a.score)) {
          const pose=effective(part);
          const key=JSON.stringify([pose.position,pose.angle,pose.size]);
          if (seen.has(key)) continue;
          seen.add(key);
          if (!fits(footprint(pose),occupiedBefore,15) || windowConflict(pose,footprint(pose))) { stats.fitFailures++; continue; }
          if (!fits(cabinetUse(pose),occupiedBefore,0)) { stats.useFailures++; continue; }
          stats.checked++;
          const candidate=[...parts,part], audit=check(candidate.map(effective));
          if (!audit.route || audit.route.widthMm<baseline.route.widthMm ||
              audit.crossTraffic>baseline.crossTraffic || arrivalCost(audit.shapes)>arrivalCost(baseline.shapes)) { stats.routeFailures++; continue; }
          const after=evaluateUse(candidate.map(effective),audit.route,audit.chairUse);
          if (after.diningAccess.some((seat,index)=>before.diningAccess[index]?.reachable&&!seat.reachable) ||
              after.loungeAccess.some((seat,index)=>before.loungeAccess[index]?.reachable&&!seat.reachable) ||
              after.penalty>before.penalty+.01) { stats.useFailures++; continue; }
          parts=candidate;
          stats.shown++;
          notes.push(label+' added with a checked '+useDepthMm+' mm front use space.');
          break;
        }
      }
    }
    const finalFurnitureAudit = selected && check(parts.map(effective));
    const use = finalFurnitureAudit ? evaluateUse(parts.map(effective),finalFurnitureAudit.route,finalFurnitureAudit.chairUse) : null;
    if (finalFurnitureAudit?.chairUse==='individually') notes.push('Circulation passes with the chairs in place and with each chair pulled out individually.');
    for (const seat of use?.loungeAccess ?? []) {
      if (!seat.reachable) notes.push((parts.find(part=>part.id===seat.id)?.label ?? 'Seat')+': review the seated approach.');
    }
    if (use?.screenViews.some(view=>!view.visible || view.offAxis>55)) notes.push('The TV is screened or offset from at least one seat. Review the viewing angle and conversation arrangement.');
    for(const seat of use?.diningAccess??[]){
      if(!seat.reachable || seat.method?.includes('first') || seat.method?.includes('before')){
        notes.push(seat.id.split(':').slice(2).join(' ')+' � '+seat.method+'.');
      }
    }
    if (use?.diningAccess.some(seat=>!seat.reachable)) notes.push('One or more dining seats need a closer access check with chairs pulled out.');
    const sofaPairCount = seating.filter(group=>group.parts.some(part=>part.id===secondaryKey)).length;
    if (sofaPairCount) notes.push(`Tested ${sofaPairCount} locally fitting two-sofa groups against dining and circulation candidates.`);
    if (parts.some(part=>part.id===secondaryKey)) notes.push('Two sofas form one conversation group. Review secondary seating at the nearest opening.');
    const adjusted = parts.filter(part=>part.conceptSized);
    if (adjusted.length) notes.push(`Concept dimensions adjusted for ${[...new Set(adjusted.map(part=>part.label))].join(', ')}. Verify supplier sizes before quoting.`);
    if (choices && wantsSeating && !room.suggestedLounge && !parts.some(part=>part.role==='media-console')) notes.push('A media console needs review: no tested focal-wall assembly passed both fit and access for this option.');
    const arrivalIntrusions = finalFurnitureAudit ? arrivalCost(finalFurnitureAudit.shapes) / 6 : 0;
    if (finalFurnitureAudit?.crossTraffic) notes.push('A sampled through-route passes close to the seating conversation area. Review circulation with the room in use.');
    if (arrivalIntrusions) notes.push('Furniture overlaps a preferred arrival area. Review access at the entry in use.');
    const sofa=parts.find(p=>p.role==='sofa'),coffee=parts.find(p=>p.role==='coffee-table'),table=parts.find(p=>p.role==='dining-table');
    const attach=(role,id,parent,extra={})=>make(role,id,parent.position,[0,-1],{supportId:parent.id,lift:parent.size[1],...extra});
    function tabletop(role,ids,parent,maxHeight=Infinity){
      if(!parent)return false;
      for(const id of ids){const size=native(id);if(!size||size[0]+120>parent.size[0]||size[2]+120>parent.size[2]||size[1]>maxHeight)continue;
        parts.push(attach(role,id,parent,{quote:{kind:'decor',optional:true}}));return true;}
      return false;
    }
    if(sofa){
      const f=footprint(effective(sofa));
      if(coffee){
        const center=add(sofa.position,sub(coffee.position,sofa.position),.61);
        for(const [w,d] of [[2700,1900],[2300,1550],[1900,1250]]){
          const rug=make('rug',palette.rug,center,f.front,{size:[w,14,d],parent:sofa.id});
          const shape=footprint(rug);
          if(fitsFloor(room,shape)&&!space.doorZones.some(z=>overlaps(shape,z))&&!stairs.some(s=>overlaps(shape,s.zone))&&(!table||!overlaps(shape,footprint(table),120))){parts.push(rug);break;}
        }
        if(!tabletop('coffee-decor',[palette.books,palette.bowl],coffee))notes.push('Coffee décor omitted after checking books and bowl against the tabletop.');
      }
      let lit=false;
      const plannedEndTable=parts.find(part=>part.role==='side-table');
      if (plannedEndTable) {
        parts.push(attach('table-lamp',palette.tableLamp,plannedEndTable,{fixtureDefinition:'dome',light:{offset:[0,310,0],direction:[0,-1,0],power:12,size:.1}}));
        lit=true;
      }
      for(const side of lit?[]:[1,-1]){
        const p=make('side-table',palette.sideTable,add(sofa.position,f.right,side*(f.width/2+315)),f.front,{parent:sofa.id});
        if(check([...parts,p].map(effective)).reasons.length)continue;
        parts.push(p,attach('table-lamp',palette.tableLamp,p,{fixtureDefinition:'dome',light:{offset:[0,310,0],direction:[0,-1,0],power:12,size:.1}}));lit=true;break;
      }
      const wallAnchor = add(sofa.position,f.front,-f.depth/2-55);
      const art=make('art',palette.art,wallAnchor,f.front,{parent:sofa.id,lift:1250,quote:{kind:'decor',optional:true}});
      const clearWall = part => onClearWall(part,f.front) && fitsFloor(room,footprint(part)) &&
        !space.glazed.some(zone=>overlaps(zone,footprint(part))) && !space.doorZones.some(zone=>overlaps(zone,footprint(part)));
      const artFits = clearWall(art);
      if (!lit) {
        const spacing = artFits ? art.size[0]/2 + 260 : 0;
        for (const side of [1,-1]) {
          const position = add(wallAnchor,f.right,side*spacing);
          const sconce=make('reading-sconce','studio-opal-reader',position,f.front,{parent:sofa.id,lift:1350,light:{power:8,size:.14,offset:[0,90,60],direction:[0,-1,0]},quote:{kind:'lighting',optional:true}});
          if (!clearWall(sconce) || (artFits && overlaps(footprint(sconce),footprint(art),90))) continue;
          parts.push(sconce);
          notes.push('Reading light: offset wall sconce proposal. Verify fixing and wiring.');
          lit = true;
          break;
        }
        if (!lit) notes.push('Reading light needs architect review: no table support or clear wall mount beside the artwork.');
      }
      if (artFits) parts.push(art);
    }
    const overlapsFan = pendant => fans.some(fan => overlaps(footprint(pendant),fromCad(fan),100));
    if(table){
      const pendant=attach('pendant',palette.pendant,table,{lift:table.size[1]+800,fixtureDefinition:'pendant',light:{offset:[0,35,0],direction:[0,-1,0],power:74,size:.46}});
      if (overlapsFan(pendant)) notes.push('Dining pendant omitted pending review of the ceiling fan envelope and mounting heights.');
      else if(pendant.lift+pendant.size[1]<=wallHeight+5)parts.push(pendant);
      else notes.push('Dining light needs architect review: existing shade and drop exceed available ceiling height.');
      if(!tabletop('dining-decor',[palette.branches,palette.bowl],table,700))notes.push('Dining décor omitted after checking branches and bowl against the tabletop.');
    }
    if(cadFurniture.length)notes.push('Existing CAD furniture is retained at its drawn position and checked as an obstruction.');
    if(wantsSeating&&!sofa&&!existingSofa)notes.push('Living function omitted: no tested seating arrangement clears the room and access targets.');
    if(wantsDining&&!table&&!existingDining)notes.push('Dining function omitted after testing native-size dining groups and orientations. Door, stair, pullback and route constraints took priority.');
    else if(table&&selected.d.signature.startsWith('4:'))notes.push('Four dining seats. Six-seat arrangements were tested; the selected layout prioritizes clear access.');
    if(sofa?.assetId==='sofa_02')notes.push('Compact sofa substituted at its native size.');
    if(table&&table.assetId!==amber.assets.diningTable)notes.push(`Native dining substitute: ${table.label}.`);
    if(coffee&&coffee.assetId!==amber.assets.coffee)notes.push(`Native coffee-table substitute: ${coffee.label}.`);
    if(sofa&&!coffee)notes.push('Coffee table omitted after testing two native Amber tables and a shallower model at three seated positions.');
    if(sofa && parts.filter(p=>p.role==='armchair'||p.role==='sofa').length===1)notes.push('No companion seating was selected for this arrangement.');
    if(parts.some(p=>p.assetId==='curated-living-v3-03'))notes.push('Compact lounge chair substituted at its native size.');
    if(sofa)notes.push('Optional tree omitted to keep floor space and tabletops available for the primary furniture and fixtures.');
    if(stairs.length!==structure.filter(i=>i.kind==='stairs').length)notes.push('Stair access needs review: CAD entry point unavailable.');
    for(const door of doors.filter(o=>o.span<800))notes.push(`Architect review: existing CAD opening span is ${Math.round(door.span)} mm, below the 800 mm interior route target. Layout keeps the approach clear. Verify actual clear opening.`);
    notes.push(`Tested ${seating.length} seating and ${dining.length} dining groups. ${failures.pair} combinations clashed before routing and ${failures.route} failed access checks among the combinations evaluated.`);
    
    notes.push('Concept allowances: '+space.preferred+' mm preferred route, '+space.minimum+' mm search minimum and 800 mm stair landing, 450 mm dining-chair pullback, 400 mm seated reach. Door swings use conservative approach envelopes. Verify opening clear widths and site clearances.');
    const cameraAccess=choices?check(parts.map(effective)).route:null;
    if(cameraAccess?.tight)notes.push('Tight circulation: sampled '+cameraAccess.widthMm+' mm route. Verify clearances before approval.');
    if(choices&&!cameraAccess)notes.push('Final route unresolved. Review the edited furniture and doorway geometry.');
    const quality=seatingQuality(parts.map(effective),footprint,walls);
    const accessible=use?.diningAccess.filter(seat=>seat.reachable).length??0;
    notes.push(quality.estimated+" estimated living places; "+quality.served+" within table reach. Dining approaches passed: "+accessible+" of "+(use?.diningAccess.length??0)+".");
    return {parts,notes,use,furnitureTrials,capacity:{...quality,diningAccessible:accessible,trials:Object.fromEntries(capacityTrials)},cameraAccess,circulation:cameraAccess,roomUse,routeWidthMm:cameraAccess?.widthMm,optionLabel:selected?.intent ? selected.intent+' / '+optionLabel : optionLabel,planningStatus:!cameraAccess?'unresolved':cameraAccess.tight?'tight':doors.some(o=>o.inferredRole||o.span<space.preferred)?'review':'accepted',profile:context.profile,alternatives:accepted.map(x=>x.intent?`${x.intent} · ${x.label}`:x.label),condition:combined?'Bare \u00b7 Amber layout study':roomUse==='dining'?'Dining layout study':'Lounge layout study',caseId,layoutAudit:{bounds:b,openings,stairs,existing,check,wallHeight,actual,evaluateUse,overlapsFan,doorZones:space.doorZones}};
  }
  finishPhase('final ranking');
  context.trace?.({ stage:"planner-summary", summary:{
    name:"Amber full search", profile:context.profile?.id ?? null, phaseMs,
    seatingGroups:seating.length, diningGroups:dining.length,
    seatingPool:seatPool.length, diningPool:diningPool.length,
    pairsPrunedByOverlap:failures.pair, overlapRepair, auditedPairs, repeatedCells,
    failedPairAudits:failures.route, failures:auditFailures,
    families:families && Object.fromEntries(families),
    passingBeforeSelection, bestReachableDining, discreteWaitMs,
    capacityFrontier:[...new Map(fullyAccessibleCapacityOptions.map(item=>{
      const {lounge,dining} = capacityOf(item);
      return [lounge+'/'+dining,{lounge,dining}];
    })).values()],
    selected:accepted.length,
    selectedFromOverlapRepair:accepted.filter(item=>item.fromOverlapRepair).length
  } });
  alternativeCache?.set(cacheKey, renderAlternative);
  return renderAlternative(alternative);
}

function sampledPinch(audit,room,existing,pointDistance) {
  const paths=audit.route?.paths??(audit.route?[audit.route.path]:[]);
  const samples=paths.flatMap(path=>path.flatMap((p,i)=>i?[add(path[i-1],sub(p,path[i-1]),.5),p]:[p]));
  let pinch;
  for(const point of samples){
    let radius=Math.min(1800,...[...existing,...audit.shapes].map(s=>pointDistance(point,s)));
    for(let i=0;i<16;i++){
      const direction=[Math.cos(i*Math.PI/8),Math.sin(i*Math.PI/8)];
      if(room.contains(add(point,direction,radius)))continue;
      let lo=0,hi=radius;
      for(let bit=0;bit<8;bit++){const mid=(lo+hi)/2;if(room.contains(add(point,direction,mid)))lo=mid;else hi=mid;}
      radius=lo;
    }
    if(!pinch||radius*2<pinch.width)pinch={point,width:radius*2,label:'sampled path'};
  }
  return pinch;
}

export function reviewAmberLayout(design,parts,room,geometry) {
  const info=design.layoutAudit;if(!info)return null;
  parts=info.referenceParts ?? parts;
  const audit=info.check(parts,true);
  const {pointDistance}=geometry;
  const paths=audit.route?.paths??(audit.route?[audit.route.path]:[]);
  let pinch=sampledPinch(audit,room,info.existing,pointDistance);
  const interiorPinch=pinch;
  for(const opening of info.openings.filter(o=>o.kind==='door'))if(!pinch||opening.span<pinch.width)pinch={point:opening.center,width:opening.span,label:'door span'};
  const warnings=[...audit.reasons,...(audit.review??[]).map(note=>`Verify drawn clearance � ${note}`)];
  const edited=parts.map(info.actual);
  for(const p of edited.filter(p=>p.role==='pendant')){
    if (info.overlapsFan(p)) warnings.push('Pendant overlaps a plan-marked ceiling fan. Verify blade sweep and mounting heights.');
    const parent=edited.find(q=>q.id===p.supportId);
    if(!parent||length(sub(p.position,parent.position))>40||p.lift-(parent.lift??0)-parent.size[1]<740||p.lift+p.size[1]>info.wallHeight+5||!room.contains(p.position))warnings.push('Pendant needs review at its edited table centre, drop or ceiling mount.');
  }
  for(const p of edited.filter(p=>p.supportId&&p.role!=='pendant')){
    const support=edited.find(q=>q.id===p.supportId);
    const shape=geometry.footprint(p);
    if(p.role==='table-lamp')shape.width=shape.depth=amber.geometry.lampBaseMm;
    const top=support&&{...geometry.footprint(support),width:support.size[0]-120,depth:support.size[2]-120};
    const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>add(add(p.position,shape.right,x*shape.width/2),shape.front,y*shape.depth/2));
    if(!top||corners.some(pt=>pointDistance(pt,top)>1)||Math.abs((p.lift??0)-(support.lift??0)-support.size[1])>15){
      warnings.push(`${p.label} needs tabletop-support review after the edit.`);
    }
  }
  return {paths,pinch,interiorPinch,chairUse:audit.chairUse,use:info.evaluateUse(edited,audit.route,audit.chairUse),edited,warnings,referenceAccess:info.referenceAccess?.(),shapes:audit.shapes,openings:info.openings,stairs:info.stairs,existing:info.existing,bounds:info.bounds,solids:audit.solids,feasible:!warnings.length&&!!audit.route,thresholdReview:info.openings.some(o=>o.kind==='door'&&o.span<800),doorZones:info.doorZones};
}

