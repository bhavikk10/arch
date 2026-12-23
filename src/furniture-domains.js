import {assetCatalog,getLibraryAsset,frontFacingDimensions,plannedModelFits} from './asset-library.js';

// Dimensions in millimetres, always W,H,D. Keep observed triples together.
const defaults={
 desk:[[800,750,360],[1000,750,440],[1200,750,550]],
 'media console':[[780,240,220],[950,260,260],[1100,270,300]],
 sofa:[[1450,850,800],[1800,850,850],[2100,880,900],[2400,900,950]],
 sectional:[[2600,900,1550],[3100,900,1850]],
 armchair:[[650,830,700],[780,880,850]],
 'coffee table':[[750,400,450],[950,410,550],[1200,420,650]],
 'dining table':[[1100,750,700],[1450,750,800],[1800,750,900],[2300,750,950],[2900,750,1050]],
 wardrobe:[[800,2200,450],[1400,2300,600],[2000,2300,600]],
 bed:[[1400,1050,2000],[1500,1050,2000],[1600,1050,2000],[1800,1050,2000]],
 bench:[[900,450,380],[1300,450,420]],sideboard:[[1000,800,350],[1600,850,450]],
 nightstand:[[320,480,320],[450,520,400]],
 'side table':[[350,480,350],[480,520,450]],
 'dining chair':[[430,780,450],[490,850,520]],
 'office chair':[[490,830,510],[600,950,600]],
 dresser:[[800,810,400],[1200,870,480]],
 television:[[900,520,75],[1230,710,80]],
 bookcase:[[650,1600,280],[950,1950,350]],
 divider:[[950,1600,220],[1450,1800,300]]
 
};
const aliases={bedside:'nightstand','lounge-chair':'armchair','desk-chair':'office chair','dining-bench':'bench'};
const kind=p=>aliases[p.role]??p.role.replaceAll('-',' ');
// Planning allowances are concept defaults. Exact manufacturer and site data can override them.
const behaviours = {
  sofa: {function:"conversation", placement:["wall","freestanding"], operation:{accessMm:450}, seats:{widthPerSeatMm:550, armAllowanceMm:180}},
  sectional: {function:"conversation", placement:["corner","wall","freestanding"], operation:{accessMm:450}},
  armchair: {function:"conversation", placement:["corner","freestanding"], operation:{accessMm:450}, seats:{count:1}},
  "coffee table": {function:"conversation", placement:["freestanding"], operation:{}, companions:["sofa","armchair"]},
  "side table": {function:"surface", placement:["freestanding"], operation:{}, companions:["sofa","armchair"]},
  "dining table": {function:"dining", placement:["freestanding","wall"], operation:{}, companions:["dining chair","bench"]},
  "dining chair": {function:"dining", placement:["freestanding"], operation:{accessMm:450,pullbackMm:450}, seats:{count:1}},
  bench: {function:"seating", placement:["wall","freestanding"], operation:{openSides:["front","end"]}},
  bed: {function:"sleep", placement:["wall"], operation:{openSides:["left","right","foot"]}, companions:["nightstand"]},
  nightstand: {function:"bedside surface", placement:["freestanding","wall"], operation:{}, companions:["bed"]},
  wardrobe: {function:"storage", placement:["wall"], operation:{accessMm:750,doorTypes:["sliding","hinged"]}},
  dresser: {function:"storage", placement:["wall"], operation:{movement:"drawers"}},
  bookcase: {function:"storage", placement:["wall"], operation:{openSides:["front"]}},
  sideboard: {function:"storage", placement:["wall"], operation:{openSides:["front"]}},
  desk: {function:"work", placement:["wall","corner","freestanding"], operation:{accessMm:750}, companions:["office chair"]},
  "office chair": {function:"work", placement:["freestanding"], operation:{movement:"pullback"}, seats:{count:1}},
  "media console": {function:"media", placement:["wall","floating"], operation:{openSides:["front"]}, companions:["television"]},
  television: {function:"media", placement:["wall","on furniture"], operation:{}, companions:["media console"]},
  divider: {function:"zoning", placement:["freestanding"], operation:{}}
};

const authoredSectionals = new Set(["curated-scheme-005-01","curated-scheme-006-01"]);

export function furnitureFamily(part) {
  return profiles.get(kind(part));
}

export function livingCapacity(part) {
  const family = furnitureFamily(part);
  const seats = family?.function === "conversation" && family.seats;
  if (!seats) return 0;
  if (seats.count) return seats.count;
  const width = part.size?.[0] ?? part.width;
  return width > 0 ? Math.max(1, Math.floor((width-seats.armAllowanceMm)/seats.widthPerSeatMm)) : 0;
}

// Tuples are fractional offsets and dimensions in the object's local right/front frame.
const rectangularBoxes = [[0,0,1,1]];
const sectionalBoxes = [[0,-.19,1,.62],[.35,.31,.30,.38]];
const roundTableBoxes = [-2,-1,0,1,2].map(i => [0,i/5,Math.sqrt(1-4*Math.max(0,(Math.abs(i)-.5)/5)**2),.2]);
export function localFootprintBoxes(part) {
  if (authoredSectionals.has(part.assetId)) return sectionalBoxes;
  if (part.role === "dining-table" && part.assetId === "interior_38792") return roundTableBoxes;
  return rectangularBoxes;
}

const dimensions=a=>['width','height','depth'].map(k=>Math.round(a.size?.[k]*1000));
const meta=a=>a.catalogue??a;
const sectional=a=>/sectional|chaise|l[- ]shaped/i.test(a?.label??'')||authoredSectionals.has(a?.id);
export const profiles=new Map();
function profile(k){
 if (!profiles.has(k)) {
   const behaviour = behaviours[k];
   profiles.set(k, {kind:k, proposals:defaults[k]??[], observed:[], ids:[],
     accessMm:behaviour?.operation.accessMm??null, ...behaviour});
 }
 return profiles.get(k);
}
Object.keys(defaults).forEach(profile);
for(const a of assetCatalog){
 const d=dimensions(a);
 if(meta(a).review?.status==='rejected'||!d.every(x=>x>0&&x<15000))continue;
 for(const raw of a.kinds??[]){
  const k=raw==='sofa'&&sectional(a)?'sectional':raw;
  if(['other','decoration','lighting','storage'].includes(k))continue;
  const p=profile(k);p.ids.push(a.id);p.observed.push(d);
 }
}
const sizeCache=new Map();
export function sizes(k){
 if(sizeCache.has(k))return sizeCache.get(k);
 const profile=profiles.get(k);
 if(!profile)return [];
 const defaults=profile.proposals;
 const observed=profile.observed.filter(size=>!defaults.length||defaults.some(typical=>
   size.every((dimension,i)=>dimension>=typical[i]*.7&&dimension<=typical[i]*1.4)));
 observed.sort((a,b)=>a[0]-b[0]||a[2]-b[2]);
 const result=[...defaults];
 for(const quantile of [.15,.5,.85]){
   const size=observed[Math.floor(quantile*(observed.length-1))];
   if(size&&!result.some(other=>size.every((dimension,i)=>Math.abs(dimension-other[i])<60)))result.push(size);
 }
 result.sort((a,b)=>a[0]-b[0]);
 sizeCache.set(k,result);
 return result;
}
export function rankModels(part,records=assetCatalog,visual={},allowConcept=false){
 const target=part.size??[part.width,part.height,part.depth];
 const k=kind(part),original=getLibraryAsset(part.assetId);
 if(!target.every(x=>x>0)||sectional(original))return [];
 return records.flatMap(a=>{
  const m=meta(a),license=m.source?.license??m.license;
  if(!a.kinds?.includes(k)||sectional(a)||!(m.review?.status==='approved'||allowConcept&&m.review?.status==='provisional')||!license||
     m.orientationStatus==='pending'||!['+Z','-Z','+X','-X'].includes(m.frontAxis)||m.mount!=='floor')return [];
  if(m.validation?.issues?.some(x=>/invalid|missing texture|missing buffer/i.test(x)))return [];
  const d=frontFacingDimensions(dimensions(a),m.frontAxis),ratio=d.map((x,i)=>x/target[i]);
  if(!plannedModelFits(d,target))return [];
  const error=ratio.reduce((s,x)=>s+Math.abs(Math.log(x)),0);
  return [{id:a.id,nativeMm:d,frontAxis:m.frontAxis,score:(visual[a.id]??0)*2-error,status:m.review?.status,visual:Object.hasOwn(visual,a.id)}];
 }).sort((a,b)=>b.score-a.score);
}
export async function allocate(options,input,search){
 const cache=new Map(),brief=input.brief??{};
 for(const {result} of options){
  // Alternatives can share generated objects. Keep visual choices local to each option.
  for(const key of ["parts","pieces"])if(result[key])result[key]=result[key].map(p=>({...p}));
  const visual={...brief.coordinated?.semantic?.assets};
  const style=brief.coordinated?.text||result.profile?.description||'contemporary residential';
  const report=[];
  for(const p of result.parts??result.pieces??[]){
   if(!['sofa','armchair','coffee-table','dining-chair','dining-table','bedside','lounge-chair','desk-chair','side-table'].includes(p.role))continue;
   if(p.locked||p.cadId||input.basis?.[p.id]?.customDisplay||p.sourceId||p.sku||p.quote?.sku||brief.caseLocks?.[p.id]||brief.caseEdits?.[p.id]||brief.caseScales?.[p.id]||input.choices?.[p.id]||input.choices?.[p.role])continue;
   const query=style+' '+kind(p);
   if(!cache.has(query))cache.set(query,await search(query).catch(()=>null));
   const hits=cache.get(query);
   for(const hit of hits??[])for(const id of hit.assetIds??[])visual[id]=Math.max(visual[id]??-Infinity,hit.score);
   const matches=rankModels(p,assetCatalog,visual,true).filter(x=>!p.options||p.options.includes(x.id));
   const suggestions=(hits??[]).flatMap(hit=>(hit.assetIds??[]).flatMap(id=>{
     const a=getLibraryAsset(id);if(!a||!a.kinds?.includes(kind(p))||meta(a).review?.status==='rejected')return [];
     const nativeMm=dimensions(a),target=p.size??[p.width,p.height,p.depth];
     if(!nativeMm.every((x,i)=>x>0&&Math.abs(x/target[i]-1)<=.25))return [];
     return [{id,label:a.label,nativeMm,status:meta(a).review?.status??'unreviewed',score:hit.score}];
   })).slice(0,3);
   const best=matches[0],old=p.assetId;
   // The reserved size stays fixed. Never reinterpret shape-dependent geometry
   // or replace an explicit model, a documented item or a quoted product.
   const interchangeable=['bedside','lounge-chair','desk-chair','armchair','dining-chair'].includes(p.role);
   if(best?.visual&&!(result.parts??result.pieces??[]).some(child=>child.supportId===p.id)&&interchangeable&&old&&best.id!==old&&!input.scales?.[p.id]&&!input.edits?.[p.id]&&!p.supportId&&!p.quote?.rate){
     p.assetId=best.id;
     if(best.status==='provisional')result.notes=[...(result.notes??[]),p.role+' uses a provisional concept model. Review appearance before issue.'];
     p.visualProxy={previous:old,nativeMm:best.nativeMm,frontAxis:best.frontAxis,status:best.status,reason:'Style match inside the planned dimensions. Verify supplier size.'};
   }
   report.push({suggestions,id:p.id,role:p.role,selected:p.assetId,previous:old,search:hits?'available':'offline',matches:matches.slice(0,3)});
  }
  result.assetAllocation=report;
  if(report.length)result.notes=[...(result.notes??[]),report.some(x=>x.search==="available")?"Local visual matching checked "+report.length+" objects. "+report.filter(x=>x.previous!==x.selected).length+" compatible visual replacements. Supplier selections remain unchanged.":"Visual search offline. Kept planned models."];
 }
}
