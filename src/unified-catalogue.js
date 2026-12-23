import catalogue from '../references/unified-catalogue/runtime.json' with {type:'json'};
export const unifiedAssets=catalogue.assets;
export const unifiedById=new Map(unifiedAssets.map(asset=>[asset.id,asset]));
// Physical constraints exclude candidates before any visual/semantic preference ranking.
export function retrieveAssets({query='',kind,roomType,maxWidth,maxDepth,status='approved',limit=24}={},candidates=unifiedAssets) {
 const words=query.toLowerCase().split(/\s+/).filter(Boolean);
 return candidates.filter(a=>a.review.status===status && !a.exactDuplicateOf && (status!=='approved'||(a.frontAxis && a.mount && a.size)) &&
  (!kind||a.kinds.includes(kind)) && (!roomType||a.roomTypes.includes(roomType)) &&
  (!maxWidth||a.size?.width<=maxWidth) && (!maxDepth||a.size?.depth<=maxDepth))
 .map(a=>({asset:a,score:words.reduce((n,w)=>n+Number(JSON.stringify([a.label,a.kinds,a.attributes,a.schemeMemberships]).toLowerCase().includes(w)),0)}))
 .filter(x=>!words.length||x.score>0).sort((a,b)=>b.score-a.score||a.asset.id.localeCompare(b.asset.id)).slice(0,limit).map(x=>x.asset);
}
