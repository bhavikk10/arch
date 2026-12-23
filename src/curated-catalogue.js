import catalogue from "../references/curated-catalogue/catalogue.json" with {type:"json"};

export const curatedSchemes=Object.fromEntries(catalogue.schemes.map(scheme=>[scheme.id,scheme.id==="living-v3"?{
  ...scheme,additions:[...scheme.additions,{id:"studio-floor-reader",role:"reading corner lamp",mount:"floor",
    reason:"A slender floor reader can mark the end of the seating wall. Use only with a clear base and reading approach.",
    quote:"optional proposed fixture",emitter:"Existing floor reader definition"}]
}:scheme]));
export const curatedAssets=catalogue.assets.map(asset=>({...asset,
  source:{name:asset.pack ?? asset.sourcePack ?? "Curated pack",url:"/api/curated-catalogue/asset/"+encodeURIComponent(asset.id),...asset.source},
  url:"/api/curated-catalogue/asset/"+encodeURIComponent(asset.id)}));
const byId=new Map(curatedAssets.map(asset=>[asset.id,asset]));
export function schemeWallRoles(scheme,items) {
  return Object.entries(scheme?.finish?.surfaces ?? {}).flatMap(([role,finish])=>{
    const kind=role==="wall_behind_dining"?"dining table":role==="wall_behind_sofa"?"sofa":role==="headboard_wall"?"bed":null;
    const item=kind && items.find(item=>item.kind===kind && item.bounds);
    return item && finish.map ? [{role,point:placementPoint(item),finish}] : [];
  });
}
export function resolveWallRole(points,roles) {
  if(points.length<2)return;
  return roles.map(role=>{
    const distance=Math.min(...points.map((a,i)=>{
      const b=points[(i+1)%points.length],dx=b[0]-a[0],dy=b[1]-a[1];
      const t=Math.max(0,Math.min(1,((role.point[0]-a[0])*dx+(role.point[1]-a[1])*dy)/(dx*dx+dy*dy||1)));
      return Math.hypot(role.point[0]-a[0]-t*dx,role.point[1]-a[1]-t*dy);
    }));
    return {...role,distance};
  }).filter(role=>role.distance<950).sort((a,b)=>a.distance-b.distance)[0]?.finish;
}
const roles={
  sofa:"sofa", lounge:"chair", diningChair:"dining chair", diningTable:"dining table",
  "coffee table":"coffee table","side table":"side table",bed:"bed",nightstand:"nightstand"
};
export function schemeCandidates(scheme,role) {
  const kind=roles[role];
  if(!kind || !scheme)return [];
  return (scheme.core ?? []).filter(id=>{
    const asset=byId.get(id);
    if (!asset?.size || asset.frontAxis!=="+Z" || asset.orientationStatus==="pending") return false;
    return asset.kinds.includes(kind) && (role!=="lounge" || !asset.kinds.includes("dining chair"));
  });
}

export const placementPoint = item=>item.modelCenter ?? [(item.bounds.minX+item.bounds.maxX)/2,(item.bounds.minY+item.bounds.maxY)/2];

export function resolveSchemeAddition(addition, items, lookup, room) {
  const asset=lookup(addition.id);
  if(!asset?.size)return {reason:"Asset is unavailable in this library."};
  if(addition.mount==="floor"){
    const support=items.find(item=>item.kind==="side table" && !item.locked && item.bounds);
    if(!support||!room)return {reason:"A reviewed seating side table is needed to locate the reader."};
    const point=placementPoint(support), halfW=asset.size.width*500,halfD=asset.size.depth*500;
    const candidates=[[650,0],[-650,0],[0,650],[0,-650],[850,0],[-850,0]].map(([x,y])=>[point[0]+x,point[1]+y]);
    const position=candidates.find(([x,y])=>[-1,1].every(a=>[-1,1].every(b=>room.contains([x+a*(halfW+70),y+b*(halfD+70)]))) &&
      items.every(item=>!item.bounds || /rug|art|light/.test(item.kind) || x+halfW+70<item.bounds.minX ||
        x-halfW-70>item.bounds.maxX || y+halfD+70<item.bounds.minY || y-halfD-70>item.bounds.maxY));
    return position?{support,asset,position,lift:0}:{reason:"No clear floor-lamp footprint beside the seating group."};
  }
  const kind=addition.supportKind ?? (/night|bedside/i.test(addition.support ?? "")?"nightstand":/console/i.test(addition.support ?? "")?"side table":"coffee table");
  const supports=items.filter(item=>item.bounds && item.kind===kind);
  const support=supports.find(item=>!item.locked && item.size?.width>=asset.size.width*1000+120 &&
    item.size?.depth>=asset.size.depth*1000+120);
  if(!support)return {reason:"No clear unlocked "+kind+" with 120 mm of total edge clearance."};
  return {support,asset};
}
