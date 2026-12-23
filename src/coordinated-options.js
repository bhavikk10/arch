import {getLibraryAsset} from './asset-library.js';
import {nativeCandidate} from './coordinated-design.js';

export function applyCoordinatedChanges(parts,changes={}){
  return parts.map(part=>{
    const change=changes[part.id];
    if(!change||part.locked)return part;
    const asset=change.assetId&&getLibraryAsset(change.assetId);
    return {...part,...change,...(asset?{label:asset.label,quote:{...part.quote,name:asset.label,
      evidence:'Architect-selected native-size catalogue replacement. Verify product and rate.'}}:{})};
  });
}

export function fitObjectOptions(result,target,ids,validate){
  if(target.locked)return [];
  const unique=[...new Set(ids)].filter(id=>id!==target.assetId&&nativeCandidate(id,target.role));
  const candidates=[];
  const supported=result.parts.filter(p=>p.supportId===target.id);
  const nearbyTable=target.role==='sofa'?result.parts.find(p=>p.role==='coffee-table'&&p.relationship?.parent===target.id):null;
  const tableChildren=nearbyTable?result.parts.filter(p=>p.supportId===nearbyTable.id):[];
  if(supported.some(p=>p.locked))return [];
  for(const id of unique){
    const asset=getLibraryAsset(id),s=asset.size,size=[s.width,s.height,s.depth].map(n=>n*1000);
    const angle=target.angle*Math.PI/180;
    for(const offset of [0,100,-100,200,-200]){
      const changes={[target.id]:{assetId:id,size,position:[target.position[0]+Math.cos(angle)*offset,target.position[1]+Math.sin(angle)*offset]}};
      for(const child of supported){
        changes[child.id]={position:changes[target.id].position,lift:(child.lift??0)+size[1]-target.size[1]};
      }
      const valid=()=>validate(applyCoordinatedChanges(result.parts,changes));
      if(!valid()&&nearbyTable&&!nearbyTable.locked&&!tableChildren.some(p=>p.locked)){
        const gap=Math.max(90,(size[2]-target.size[2])/2);
        const delta=[Math.sin(angle)*gap,-Math.cos(angle)*gap];
        for(const part of [nearbyTable,...tableChildren]){
          changes[part.id]={position:part.position.map((value,index)=>value+delta[index])};
        }
      }
      if(valid()){
        candidates.push({id,label:asset.label,changes});
        break;
      }
    }
  }
  return candidates;
}
