import {allocate} from './furniture-domains.js';
import {workerSolve} from './optimise.js';
import { assetCatalog } from "./asset-library.js";
import { designBedroom } from "./bedroom-design.js";
import { furnishPlan } from "./floor-design.js";
import { kitchenForRoom } from "./kitchen-design.js";
import { collectLayoutDiagnostics, layoutBudget } from "./layout-search.js";
import { designBathroom } from "./residential-bathroom.js";
import { auditAmberEdits, designLiving } from "./residential-living.js";
import { designStairs } from "./residential-stairs.js";
import { describeRoomSpace } from "./room-spatial.js";
import { roomDetailLinks } from "./room-detail-links.js";

const planners = new Map([
  ["bathroom", designBathroom],
  ["dining", designLiving],
  ["kitchen", kitchenForRoom],
  ["living", designLiving],
  ["stairs", designStairs]
]);

let boundaries;

function restoreRoom(snapshot) {
  const boundary = boundaries.get(snapshot.id);
  if (!boundary) throw new Error(`Room boundary is unavailable for ${snapshot.id}.`);
  return { ...boundary, ...snapshot, contains: boundary.contains };
}

function layoutKey(parts) {
  return JSON.stringify(parts.map(({ id, assetId, position, angle, lift, size, width, depth, height }) =>
    [id, assetId, position, angle, lift, size, width, depth, height]));
}

function planRoom({ id, kind, room: snapshot, adjacentRooms = [], input, effort, diagnostics }) {
  const report = diagnostics ? collectLayoutDiagnostics() : null;
  const withDiagnostics = (result, room, neighbours) => report ? {
    ...result, diagnostics: report.stages,
    ...(room && { spatial:describeRoomSpace(room,input.drawing,input.openings,neighbours) })
  } : result;
  const rooms = adjacentRooms.map(restoreRoom);
  if (kind === "generic") {
    const result = furnishPlan(input.drawing, rooms, input.selection, assetCatalog, new Set(input.specialisedRoomIds), effort, report?.trace, input.openings);
    result.surfaceRegions = result.surfaceRegions.map(({ contains, ...region }) => region);
    return withDiagnostics({ id, options: [{ layout: undefined, alternative: 0, result, audit: null }] });
  }

  const room = restoreRoom(snapshot);
  const plannerInput = { ...input, room, adjacentRooms: rooms, effort, discreteSolve:workerSolve, trace:report?.trace };
  const { results: limit } = layoutBudget(effort);
  const options = [];
  const seen = new Set();
  function retain(option, parts) {
    const key = layoutKey(parts);
    if (seen.has(key)) return;
    seen.add(key);
    options.push(option);
  }

  if (kind === "bedroom") {
    const {options: bedroomOptions, ...first}=designBedroom({...plannerInput,includeOptions:true});
    for (const [alternative,result] of (bedroomOptions ?? [first]).entries()) {
      retain({layout:result.selectedLayout??0,alternative,result,audit:null},result.pieces);
    }
    return withDiagnostics({ id, options }, room, rooms);
  }

  const planner = planners.get(kind);
  if (!planner) throw new Error(`Unsupported room planner: ${kind}.`);
  const alternativeCache = new Map();
  function evaluate(alternative) {
    const designed = planner({ ...plannerInput, alternative, alternativeCache });
    const { layoutAudit, ...result } = designed;
    const audit = planner === designLiving ? auditAmberEdits(designed, result.parts, room) : null;
    if (layoutAudit) {
      const { check, actual, evaluateUse, overlapsFan, referenceAccess, ...auditData } = layoutAudit;
      result.layoutAudit = auditData;
    }
    retain({ layout: undefined, alternative, result, audit }, result.parts);
    return result.alternatives?.length ?? 0;
  }

  const preferred = Math.min(limit - 1, Math.max(0, Math.trunc(input.alternative) || 0));
  const alternatives = evaluate(preferred);
  for (let alternative = 0; alternative < Math.min(alternatives, limit); alternative++) {
    if (alternative !== preferred) evaluate(alternative);
  }
  return withDiagnostics({ id, options }, room, rooms);
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "init") {
      const { fullDrawing, figure } = data;
      boundaries = new Map(roomDetailLinks(fullDrawing, figure, [figure]).map(room => [room.id, room]));
      return;
    }
    const result=planRoom(data.job);
    let offline=false;
    if(['living','dining','bedroom'].includes(data.job.kind))await allocate(result.options,data.job.input,async text=>{
      if(offline)return null;
      try{
        const response=await fetch('/api/semantic/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,type:'asset',limit:30}),signal:AbortSignal.timeout(6000)});
        if(!response.ok)throw Error('Search unavailable');
        return (await response.json()).results;
      }catch{offline=true;return null;}
    });
    self.postMessage({result});
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
