import amber from '../references/amber-case/case.json' with {type:'json'};
export {amber};
export function amberBounds(p){
 const a=(p.angle??0)*Math.PI/180,w=Math.abs(Math.cos(a))*p.size[0]+Math.abs(Math.sin(a))*p.size[2],d=Math.abs(Math.sin(a))*p.size[0]+Math.abs(Math.cos(a))*p.size[2];
 return {minX:p.position[0]-w/2,maxX:p.position[0]+w/2,minY:p.position[1]-d/2,maxY:p.position[1]+d/2};
}
const intersects=(a,b,gap=0)=>a.minX<b.maxX+gap&&a.maxX>b.minX-gap&&a.minY<b.maxY+gap&&a.maxY>b.minY-gap;
export function applyAmber({room,drawing,openings=[],lookup,wallHeight=3048,locks={}}){
 const bounds=room.bounds,swap=bounds.maxX-bounds.minX>bounds.maxY-bounds.minY;
 const W=swap?bounds.maxY-bounds.minY:bounds.maxX-bounds.minX,L=swap?bounds.maxX-bounds.minX:bounds.maxY-bounds.minY;
 const obstacles=(drawing.items??[]).filter(x=>x.bounds&&room.contains([(x.bounds.minX+x.bounds.maxX)/2,(x.bounds.minY+x.bounds.maxY)/2]));
 if(obstacles.some(x=>!/stairs|column|structural/.test(x.kind)))return {parts:[],displayItems:[],condition:'needs review',notes:['Amber case held: furnished CAD positions must be reviewed/unlocked before applying a bare-room layout.']};
 const zones=[...openings,...(room.openings??[])].flatMap(o=>{
  const b=o.bounds??(o.center&&{minX:o.center[0]-450,maxX:o.center[0]+450,minY:o.center[1]-100,maxY:o.center[1]+100});
  if(!b)return [];const margin=o.kind==='window'?250:Math.max(900,o.span??900);return [{...b,minX:b.minX-margin,maxX:b.maxX+margin,minY:b.minY-margin,maxY:b.maxY+margin}];
 });
 const solid=p=>!p.supportId&&!['rug','art','pendant'].includes(p.role);
 const solutions=[];
 for(const mirror of [false,true]){
  const parts=[],notes=[],review=[];
  const point=(u,v)=>{u=mirror?W-u:u;return swap?[bounds.minX+v,bounds.minY+u]:[bounds.minX+u,bounds.minY+v];};
  const angle=a=>{const local=mirror?-a:a;return ((swap?270-local:local)+360)%360;};
  const candidate=(role,key,u,v,a=0,extra={})=>{
   const asset=lookup(amber.assets[key]);if(!asset)return null;
   const p={id:`residential:${room.id}:amber:${role}`,role,label:asset.label,assetId:asset.id,position:point(u,v),angle:angle(a),size:[asset.size.width,asset.size.height,asset.size.depth].map(x=>x*1000),material:'wood',shape:'box',designCase:'amber',relationship:{caseId:'amber',role,parent:extra.parent??null,anchor:extra.anchor??'room boundary'},quote:{name:asset.label,kind:/lamp|pendant/.test(role)?'lighting':'furniture',quantity:1,unit:'each',evidence:'Architect-applied Amber relational case; catalogue licence/rates remain subject to review.'},...extra};
   return locks[p.id]?{...locks[p.id],locked:true}:p;
  };
  const fits=(p,collision=true)=>{
   if(!p)return false;const b=amberBounds(p);
   if(![[b.minX,b.minY],[b.minX,b.maxY],[b.maxX,b.minY],[b.maxX,b.maxY]].every(q=>room.contains(q)))return false;
   if(zones.some(z=>intersects(b,z))||obstacles.some(o=>intersects(b,o.bounds,100)))return false;
   const local=[point(W-amber.geometry.aisle,0),point(W,L)];const aisle={minX:Math.min(...local.map(x=>x[0])),maxX:Math.max(...local.map(x=>x[0])),minY:Math.min(...local.map(x=>x[1])),maxY:Math.max(...local.map(x=>x[1]))};
   if(intersects(b,aisle))return false;
   return !collision||parts.filter(solid).every(q=>!intersects(b,amberBounds(q),(/chair/.test(p.role)&&q.role==='coffee-table')?350:45));
  };
  const add=p=>{parts.push(p);return p;};
  const sofa=candidate('sofa','sofa',120+lookup(amber.assets.sofa).size.depth*500,2800,90,{anchor:'clear long wall'});
  if(!fits(sofa))continue;add(sofa);
  const inner=120+sofa.size[2];let coffee;
  for(const key of ['coffee','smallCoffee']){const size=lookup(amber.assets[key]).size;const p=candidate('coffee-table',key,inner+400+size.depth*500,2800,90,{parent:sofa.id});if(fits(p)){coffee=add(p);if(key==='smallCoffee')notes.push('Adapted: smaller native coffee table; no mesh stretch.');break;}}
  if(!coffee)review.push('Coffee table omitted: no seated-reach arrangement fits.');
  const dining=candidate('dining-table','diningTable',1650,L-1800,90,{anchor:'end dining zone'});
  if(fits(dining)){
   const chairs=[];for(const side of [-1,1])for(const dv of [-450,450])chairs.push(candidate(`dining-chair-${side}-${dv}`,'diningChair',1650+side*860,L-1800+dv,side<0?90:270,{parent:dining.id}));
   const valid=chairs.every(p=>{const b=amberBounds(p),pull={...b,minX:b.minX-Math.abs(Math.sin(p.angle*Math.PI/180))*400,maxX:b.maxX+Math.abs(Math.sin(p.angle*Math.PI/180))*400,minY:b.minY-Math.abs(Math.cos(p.angle*Math.PI/180))*400,maxY:b.maxY+Math.abs(Math.cos(p.angle*Math.PI/180))*400};return fits(p)&&[[pull.minX,pull.minY],[pull.maxX,pull.maxY]].every(q=>room.contains(q))&&!zones.some(z=>intersects(pull,z));});
   if(valid){add(dining);chairs.forEach(add);}else review.push('Dining group held: chair pullout/opening clearance needs architect review.');
  }else review.push('Dining group held: end zone does not fit.');
  let first;for(const v of [850,1420,1850]){const p=candidate('armchair','chair',W-amber.geometry.aisle-520,v,180,{parent:coffee?.id??sofa.id});if(fits(p)){first=add(p);if(v!==850)notes.push('Adapted: armchair moved beyond entry swing clearance.');break;}}if(!first)review.push('Primary armchair omitted at entry/opening.');
  const second=candidate('secondary-chair','secondaryChair',W-amber.geometry.aisle-520,3700,270,{parent:coffee?.id??sofa.id});if(fits(second))add(second);else notes.push('Adapted: opposing second chair omitted to preserve aisle and table clearance.');
  const rug=candidate('rug','rug',Math.min(1550,(W-800)/2),2700,0,{parent:sofa.id,lift:1});if(rug){rug.size=[Math.min(W-900,2900),rug.size[1],3450];add(rug);}
  const side=candidate('side-table','sideTable',480,4300,0,{parent:sofa.id});if(fits(side)){add(side);const lamp=candidate('table-lamp','tableLamp',480,4300,0,{supportId:side.id,parent:side.id,lift:side.size[1],fixtureDefinition:'dome',light:{offset:[0,310,0],direction:[0,-1,0],power:12,size:.1}});if(amber.geometry.lampBaseMm+120<Math.min(side.size[0],side.size[2]))add(lamp);else review.push('Table lamp needs a wider support.');}
  if(coffee){const b=candidate('books','books',0,0,0,{supportId:coffee.id,parent:coffee.id,position:[...coffee.position],lift:coffee.size[1],quote:{kind:'decor',optional:true}});if(b.size[0]+120<Math.max(coffee.size[0],coffee.size[2])&&b.size[2]+120<Math.min(coffee.size[0],coffee.size[2]))add(b);}
  if(parts.includes(dining)){
   add(candidate('pendant','pendant',1650,L-1800,0,{parent:dining.id,supportId:dining.id,lift:dining.size[1]+800,fixtureDefinition:'pendant',light:{offset:[0,35,0],direction:[0,-1,0],power:74,size:.46}}));
   const vase=candidate('branches','branches',1650,L-1800,0,{parent:dining.id,supportId:dining.id,lift:dining.size[1],quote:{kind:'decor',optional:true}});if(vase.size[0]+120<dining.size[2])add(vase);
  }
  const art=candidate('art','art',55,2800,90,{parent:sofa.id,anchor:'clear sofa wall span',lift:1250});if(art&&fits(art,false))add(art);else review.push('Artwork omitted: opening or insufficient clear wall span.');
  const tree=candidate('tree','tree',600,5500,0,{anchor:'perimeter pocket'});if(fits(tree))add(tree);else notes.push('Optional tree omitted; no clear corner.');
  const lining=candidate('wall-panelling','art',(W-900)/2+50,L-30,0,{anchor:'clear dining end wall',size:[W-900,wallHeight,45],material:'wood',assetId:null,label:'Amber walnut dining lining · proposal',quote:{kind:'wall finish',quantity:(W-900)*wallHeight/1e6,unit:'m²',optional:true,evidence:'Parametric proposal; verify elevation and fixing.'}});if(fits(lining,false))add(lining);else review.push('Walnut lining omitted at opening; architect to resolve another backdrop.');
  for(const p of parts.filter(p=>p.locked)){if(!fits(p,false))review.push('Locked '+p.label+' needs review; position retained.');}
  notes.push(mirror?'Adapted: seating and dining mirrored away from obstructed preferred wall.':'Preferred wall retained.');
  notes.push(...review.map(x=>'Architect review: '+x),'Amber finishes: oak floor, clay sofa wall, chalk remainder; walnut dining lining is a proposal pending elevation/opening review.');
  solutions.push({parts,notes,review,mirror,condition:'bare Â· Amber case',displayItems:[],alternatives:['Amber relational arrangement'],caseId:'amber',score:parts.filter(solid).length*10-review.length*3,circulation:{widthMm:800,path:[point(W-400,450),point(W-400,L-450)]}});
 }
 const best=solutions.sort((a,b)=>b.score-a.score)[0];return best??{parts:[],displayItems:[],condition:'needs review',notes:['Amber: no safe initial seating wall. Architect review required.']};
}
/** Test a native replacement in the already-placed group, before visual retrieval. */
export function amberCoffeeFit({asset,design,room}){
 if(!asset?.kinds?.includes('coffee table')||asset.mount!=='floor')return {fits:false,reason:'Requires a floor-mounted coffee table'};
 const s=asset.size;if(!s||s.height<.28||s.height>.52)return {fits:false,reason:'Tabletop height outside Amber seating range'};
 const sofa=design.parts.find(p=>p.role==='sofa'),old=design.parts.find(p=>p.role==='coffee-table');if(!sofa||!old)return {fits:false,reason:'Missing seating anchors'};
 const a=sofa.angle*Math.PI/180,reach=sofa.size[2]/2+amber.geometry.coffeeReach+s.depth*500;
 const p={...old,assetId:asset.id,size:[s.width,s.height,s.depth].map(v=>v*1000),position:[sofa.position[0]+Math.sin(a)*reach,sofa.position[1]-Math.cos(a)*reach]};const b=amberBounds(p);
 if(![[b.minX,b.minY],[b.minX,b.maxY],[b.maxX,b.minY],[b.maxX,b.maxY]].every(q=>room.contains(q)))return {fits:false,reason:'Outside room'};
 const solid=design.parts.filter(q=>q.id!==old.id&&!q.supportId&&!['rug','art','pendant','wall-panelling'].includes(q.role));
 for(const q of solid){const gap=/chair/.test(q.role)?350:q.role==='sofa'?399:45;if(intersects(b,amberBounds(q),gap))return {fits:false,reason:'Conflicts with '+q.role+' clearance'};}
 // Do not encroach beyond the established seating footprint into its clear aisle.
 const oldB=amberBounds(old),sideways=Math.abs(Math.sin(a))>.5;
 if(sideways && (a>Math.PI?b.minX<oldB.minX-40:b.maxX>oldB.maxX+40))return {fits:false,reason:'Would reduce the reserved aisle'};
 return {fits:true,part:p,note:'Native dimensions; seated reach re-anchored to sofa. Style, finish and product rights still require review.'};
}
/** Resolve hard support anchors against normal app edits. Soft layout relationships remain editable independently. */
export function resolveAmberAnchors(parts,placements={},scales={}){
 const source=new Map(parts.map(p=>[p.id,p])),resolved=new Map(),poses=new Map(),notes=[];
 const resolve=id=>{
  if(resolved.has(id))return resolved.get(id);const p=source.get(id);if(!p)return null;
  const parentId=p.supportId??(p.role.startsWith('dining-chair')||p.role==='dining-bench'?p.relationship?.parent:null),parent=source.get(parentId);let next={...p};
  if(parent){
   const pose=world(parentId),delta=pose.angle-(parent.angle??0),angle=delta*Math.PI/180,dx=p.position[0]-parent.position[0],dy=p.position[1]-parent.position[1];
   const moved=Math.abs(pose.position[0]-parent.position[0])+Math.abs(pose.position[1]-parent.position[1])+Math.abs(delta)+Math.abs(pose.lift-(parent.lift??0))+Math.abs(pose.height-(parent.size?.[1]??0))>.01;
   if(p.locked){if(moved)notes.push('Architect review: locked '+p.label+' retains its position while its parent changed.');}
   else next={...p,position:[pose.position[0]+dx*Math.cos(angle)-dy*Math.sin(angle),pose.position[1]+dx*Math.sin(angle)+dy*Math.cos(angle)],angle:(p.angle??0)+delta,lift:(p.lift??0)+pose.lift-(parent.lift??0)+(p.supportId?pose.height-(parent.size?.[1]??0):0)};
  }
  resolved.set(id,next);return next;
 };
 const world=id=>{
  if(poses.has(id))return poses.get(id);const p=resolve(id),edit=placements[id],offset=edit?.offset??[0,0,0],pose={position:[p.position[0]+offset[0],p.position[1]+offset[1]],lift:(p.lift??0)+offset[2],angle:(p.angle??0)+(edit?.yaw??0),height:(p.size?.[1]??0)*(scales[id]?.[1]??1)};poses.set(id,pose);return pose;
 };
 return {parts:parts.map(p=>resolve(p.id)),notes};
}
