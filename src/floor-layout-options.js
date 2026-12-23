import { auditFloorFurniture, layoutBudget } from "./layout-search.js";
import { describeRoomSpace } from "./room-spatial.js";

export function roomOptionNeedsReview(option) {
  const status = option?.result?.planningStatus;
  return ["tight","review","unresolved"].includes(status) || option?.audit?.feasible===false ||
    option?.result?.access?.connected===false || /needs review/i.test(option?.result?.condition ?? "");
}

const bedroomSolids = new Set(["bed", "wardrobe", "dresser", "desk", "desk-chair", "lounge-chair", "lounge-table", "bedside", "media-console"]);
const elevatedSolids = new Set(["vanity", "shower-screen", "glazing divider"]);
const overlays = /^(?:rug|art|wall-panelling|curtain|stair|wet-floor|concept-shower|kitchen-worktop|kitchen-hob|kitchen-sink|kitchen-upper|kitchen-wall|reading-sconce|pendant|television|table-lamp|basin-mixer|mirror|rain-shower|shower-shelf|paper-holder|towel-rail)\b/;

export function floorOptionItems(roomId, result) {
  const parts = (result?.parts ?? []).filter(part => part.size && !part.supportId &&
    !overlays.test(part.role) && (!part.lift || elevatedSolids.has(part.role)));
  const pieces = (result?.pieces ?? []).filter(piece => bedroomSolids.has(piece.role));

  return [...parts, ...pieces].flatMap(item => {
    const footprint = {
      roomId,
      position: item.position,
      width: item.size?.[0] ?? item.width,
      depth: item.size?.[2] ?? item.depth,
      angle: item.angle,
      label: item.label ?? item.role
    };
    if (!footprint.position || !(footprint.width > 0 && footprint.depth > 0)) return [];
    if (!(item.useDepthMm > 0)) return [footprint];
    const yaw = (item.angle ?? 0) * Math.PI / 180;
    const distance = (footprint.depth + item.useDepthMm) / 2;
    const [x,y] = footprint.position;
    return [footprint,{
      ...footprint, position:[x+Math.sin(yaw)*distance,y-Math.cos(yaw)*distance],
      depth:item.useDepthMm, label:footprint.label+" use space", clearanceOnly:true
    }];
  });
}

export function floorPortalApproaches(rooms, drawing, openings) {
  const approaches = [];
  for (const room of rooms) {
    const { portals } = describeRoomSpace(room,drawing,openings,rooms);
    for (const portal of portals) {
      if (!portal.adjacentRooms.length || !(portal.span > 0) ||
          approaches.some(approach=>Math.hypot(...approach.position.map((value,i)=>value-portal.center[i]))<180)) continue;
      const [x,y] = portal.inward;
      approaches.push({
        roomId:"shared doorway approaches",
        position:portal.center,
        width:Math.min(600,portal.span),
        depth:1500,
        angle:Math.atan2(-x,y)*180/Math.PI,
        label:"Shared doorway approach"
      });
    }
  }
  return approaches;
}
export function combineFloorOptions(roomChoices, effort, fixedFurniture = []) {
  const rooms = roomChoices.filter(room => room.options.length);
  const budget = layoutBudget(effort);
  const deadline = performance.now() + budget.timeMs;
  const losses = rooms.map(room => room.options.map((option, rank) =>
    rank + Number(roomOptionNeedsReview(option))));
  const remainingLoss = Array(rooms.length + 1).fill(0);
  for (let index = rooms.length - 1; index >= 0; index--) {
    remainingLoss[index] = remainingLoss[index + 1] + Math.max(...losses[index]);
  }

  // Enumerate complete arrangements in order of total rank loss. The suffix
  // limit skips prefixes that cannot reach the current rank.
  const indices = Array(rooms.length).fill(0);
  function* selections(index, loss) {
    if (index === rooms.length) {
      if (loss === 0) yield indices;
      return;
    }
    const first = Math.max(0, loss - remainingLoss[index + 1]);
    for (const [optionIndex, optionLoss] of losses[index].entries()) {
      if (optionLoss < first || optionLoss > loss) continue;
      indices[index] = optionIndex;
      yield* selections(index + 1, loss - optionLoss);
    }
  }

  const passing = [];
  let fallback;
  let checked = 0;
  search: for (let loss = 0; loss <= remainingLoss[0]; loss++) {
    for (const selection of selections(0, loss)) {
      if (checked >= budget.candidates || (checked > 0 && performance.now() >= deadline)) break search;
      const furniture = rooms.flatMap((room, index) => room.options[selection[index]].items);
      const conflicts = auditFloorFurniture([...furniture, ...fixedFurniture]);
      checked++;

      if (!conflicts.length || !fallback || conflicts.length < fallback.conflicts.length) {
        const result = {
          selection: Object.fromEntries(rooms.map((room, index) => [room.id, selection[index]])),
          conflicts,
          score: 0 - loss
        };
        if (conflicts.length) fallback = result;
        else passing.push(result);
      }
      if (passing.length === budget.results) break search;
    }
  }
  return passing.length ? passing : [fallback];
}
export async function optimiseFloor(rooms,effort,fixed,solve){
  const fallback=()=>combineFloorOptions(rooms,effort,fixed);
  if(!rooms.length)return fallback();
  const limit=layoutBudget(effort).results;
  const blocked=[],excluded=[];
  const scores=rooms.map(r=>r.options.map((o,i)=>-i-Number(roomOptionNeedsReview(o))));
  for(const [i,r] of rooms.entries())for(const [a,o] of r.options.entries()){
    if(auditFloorFurniture([...fixed,...o.items]).length)excluded.push([i,a]);
    for(let j=0;j<i;j++)for(const [b,p] of rooms[j].options.entries()){
      if(auditFloorFurniture([...o.items,...p.items]).length)blocked.push([i,a,j,b]);
    }
  }
  try{
    const answer=await solve({scores,blocked,excluded,limit});
    const out=answer.solutions.map((indices,k)=>{
      const selection=Object.fromEntries(rooms.map((r,i)=>[r.id,indices[i]]));
      const conflicts=auditFloorFurniture([...fixed,...rooms.flatMap((r,i)=>r.options[indices[i]].items)]);
      return {selection,conflicts,score:indices.reduce((v,a,i)=>v+scores[i][a],0),solver:'CP-SAT',status:answer.statuses[k]};
    }).filter(x=>!x.conflicts.length);
    if(out.length)return out;
  }catch(error){console.warn('Floor CP-SAT fallback',error)}
  return fallback().map(o=>({...o,solver:'enumeration fallback'}));
}
