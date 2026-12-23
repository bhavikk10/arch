import { curatedSchemes, schemeCandidates } from "./curated-catalogue.js";

export const presentationModes = {
  "case:coordinated":"Coordinated design",
  "case:amber-layouts":"Amber � layout alternatives",
  "case:amber":"Amber � reusable living/dining case",
  current: "2C baseline",
  curated: "Curated · current catalogue",
  upgraded: "Curated · asset study",
  automatic: "Generate · presentation",
  ...Object.fromEntries(Object.values(curatedSchemes).filter(scheme=>scheme.roomTypes.some(type=>/living|dining|drawing/.test(type)))
    .map(scheme=>[`curated:${scheme.id}`,scheme.label])),
  ...(import.meta.env?.DEV && { "v3-trial":"V3 reference assets · local trial" })
};

const trials = {
  sofa:["01","02"], lounge:["03","04"], diningChair:["10","11"], diningTable:["09"],
  "coffee table":["05","06"], "side table":["07","08"]
};

const models = {
  sofa: ["interior_25866","sofa_03","sofa_02","chinese_sofa"],
  lounge: ["modern_arm_chair_01","ArmChair_01","GreenChair_01"],
  diningChair: ["interior_16500","interior_38785","painted_wooden_chair_01","dining_chair_02"],
  diningTable: ["dining_table","wooden_table_02","interior_16494"],
  "coffee table": ["modern_coffee_table_01","coffee_table_round_01"],
  "side table": ["studio-drum-table","side_table_01","side_table_tall_01"]
};

export function presentationDecisions(items, { mode, lookup, protectedIds = new Set(), approvedIds = [] }) {
  if (!mode) return {};
  return Object.fromEntries(items.flatMap(item => {
    const role = item.kind === "chair" || item.kind === "armchair" || item.kind === "dining chair"
      ? (item.seatStyle === "dining" || item.id.includes(":chair:") ? "diningChair" : "lounge")
      : item.kind === "dining table" ? "diningTable" : item.kind;
    const standard = role === "diningTable" && mode !== "curated"
      ? ["studio-dining-oak-table", ...models.diningTable] : models[role] ?? [];
    const scheme=mode.startsWith("curated:")?curatedSchemes[mode.slice(8)]:null;
    const preferred=schemeCandidates(scheme,role);
    const candidates = mode === "v3-trial" ? [...(trials[role] ?? []).map(id=>`trial-v3-${id}`),...standard]
      : [...preferred,...standard];
    if (!candidates.length) return [];
    const requested=candidates[0];
    const base={role,requested,cadSize:[item.size?.width,item.size?.depth],group:item.id.split(":chair:")[0]};
    if (mode==="current" || protectedIds.has(item.id) || item.locked || !item.size?.width || !item.size?.depth) return [[item.id,{
      ...base,status:"preserved",reason:item.locked?"Locked CAD placement":protectedIds.has(item.id)?"Architect's model override or display edit":
        mode==="current"?"CAD display deliberately retained by this study":"Measured footprint unavailable"
    }]];
    const requestedSize=lookup(requested)?.size;
    const ratios=requestedSize?[item.size.width/(1000*requestedSize.width),item.size.depth/(1000*requestedSize.depth)]:null;
    if (approvedIds.includes(item.id) && role==="diningChair" && ratios && Math.min(...ratios)>=.52 && Math.max(...ratios)<=1.28) {
      return [[item.id,{...base,assetId:requested,status:"approved",reason:"Architect approved a display fit inside the measured CAD footprint",ratios}]];
    }
    const ranked = candidates.flatMap((id,index) => {
      const size = lookup(id)?.size;
      if (!size) return [];
      const width = item.size.width / (size.width * 1000);
      const depth = item.size.depth / (size.depth * 1000);
      const fits = Math.min(width, depth) >= (role === "diningTable" ? .60 : .64)
        && Math.max(width, depth) <= 1.28 && Math.max(width / depth, depth / width) <= 1.40;
      const score = Math.abs(Math.log(width / depth)) + .22 * (Math.abs(Math.log(width)) + Math.abs(Math.log(depth))) + index * .06;
      return fits ? [{id, score:score - (id.startsWith("trial-v3-") || preferred.includes(id) ? 1 : 0)}] : [];
    }).sort((a,b) => role === "diningTable" && mode === "curated"
      ? candidates.indexOf(a.id) - candidates.indexOf(b.id) : a.score - b.score);
    const assetId = ranked[0]?.id;
    return [[item.id,{...base,assetId,status:assetId===requested?"matched":assetId?"fallback":"preserved",ratios,
      reason:assetId===requested?"Preferred model fits":!requestedSize?"Preferred model unavailable locally":
        ratios && Math.min(...ratios)<(role==="diningTable"?.60:.64)?"Preferred model exceeds the fit limit for this CAD footprint":
          "The compatible shortlist ranked a better footprint match"}]];
  }));
}

export function presentationDisplay(items, options) {
  return Object.fromEntries(Object.entries(presentationDecisions(items,options)).flatMap(([id,choice])=>
    choice.assetId?[[id,{assetId:choice.assetId,role:choice.role}]]:[]));
}

export const presentationLight = mode => mode === "automatic" || mode === "v3-trial" || mode?.startsWith("curated:") ? "living-presentation" : undefined;

export function decoratedV3(parts, items, roomId, lookup) {
  const pendantModel=lookup("studio-lighting-pendant")?"studio-lighting-pendant":"curated-living-v3-14";
  const domeModel=lookup("studio-lighting-dome")?"studio-lighting-dome":"curated-living-v3-13";
  const dome=lookup(domeModel), pendant=parts.find(part=>part.role==="pendant");
  const support=items.find(item=>item.kind==="side table" && item.bounds &&
    Math.min(item.size?.width ?? item.bounds.maxX-item.bounds.minX,item.size?.depth ?? item.bounds.maxY-item.bounds.minY)>=446);
  const center=item=>item.modelCenter ?? [(item.bounds.minX+item.bounds.maxX)/2,(item.bounds.minY+item.bounds.maxY)/2];
  const result=parts.map(part=>part===pendant && lookup(pendantModel) ? {...part,label:"Brass dining pendant",
    assetId:pendantModel,fixtureDefinition:"pendant",light:{...part.light,offset:[0,-20,0]},
    quote:{...part.quote,name:"Brass dining pendant"}} : part);
  if (dome && support) result.push({id:`residential:${roomId}:dome-table-lamp`,role:"table-lamp",label:"Dome table lamp",
    fixtureDefinition:"dome",assetId:domeModel,position:center(support),lift:support.height ?? 510,supportId:support.id,
    light:{offset:[0,310,0],direction:[0,-1,0],power:12,size:.1},
    quote:{kind:"lighting",evidence:"Visual proposal on the reviewed CAD side table."}});
  for (const [kind,legacy,role,label,height] of [["dining table","trial-v3-22","dining-branches","Dining vase and branches",760],
    ["coffee table","trial-v3-25","coffee-bowl","Shallow brass bowl",403]]) {
    const id=lookup(legacy)?legacy:legacy.replace("trial-v3-","curated-living-v3-");
    const item=items.find(item=>item.kind===kind && item.bounds);
    if (item && lookup(id)) result.push({id:`residential:${roomId}:${role}`,role,label,assetId:id,
      position:center(item),lift:item.height ?? height,quote:{kind:"decor",optional:true}});
  }
  return result;
}

export const presentationFinishes = {
  original: {label:"Reviewed finishes"},
  "oak-ivory": {label:"Honey oak and warm ivory",
    floor:{map:"wood",color:0xcda678}, wall:{map:"plaster",color:0xf1e4d0}},
  "stone-clay": {label:"Honed cream stone and clay",
    floor:{map:"creamMarble",color:0xf0dfc6}, wall:{map:"beigePlaster",color:0xca9d83}}
};

export function presentationFinish(id) {
  const finish = presentationFinishes[id];
  return finish?.floor ? finish : null;
}

export function presentationWallFinish(points, records) {
  if (!records.length || points.length < 2) return;
  const [a,b] = points.map((start,i)=>[start,points[(i+1)%points.length]]).reduce((longest, edge) =>
    Math.hypot(edge[1][0]-edge[0][0],edge[1][1]-edge[0][1]) >
    Math.hypot(longest[1][0]-longest[0][0],longest[1][1]-longest[0][1]) ? edge : longest, [points[0],points[1]]);
  const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
  if (!length) return;
  const hits = room => [.2,.5,.8].filter(t => [-220,0,220].some(offset =>
    room.contains([a[0]+dx*t-dy/length*offset,a[1]+dy*t+dx/length*offset]))).length;
  return records.find(({room})=>hits(room)>=2)?.finish.wall;
}
