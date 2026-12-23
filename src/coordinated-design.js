import { amber } from './amber-case.js';
import { getLibraryAsset } from './asset-library.js';

export const coordinatedMode='case:coordinated';
export const coordinatedCases=[
  {id:'amber',label:'Amber oak',description:'Warm cream classic contemporary honey oak brass limestone clay',scheme:'living-v3',assets:amber.assets,
    sofas:[amber.assets.sofa,'curated-living-v3-02'],chairs:[amber.assets.chair,'curated-living-v3-03'],coffee:[amber.assets.coffee,amber.assets.smallCoffee,'modern_coffee_table_01'],dining:['studio-dining-oak-table',amber.assets.diningTable],
    finish:{floor:amber.finishes.main_floor,wall:amber.finishes.remaining_walls,feature:amber.finishes.wall_behind_sofa}},
  {id:'walnut',label:'Walnut and moss',description:'Mid-century vintage olive moss textile walnut timber tailored rectangular light exposed legs sage',scheme:'scheme-005',
    assets:{...amber.assets,tableLamp:'local-457217f8ca3bb875d457',art:'curated-scheme-005-13',rug:'curated-scheme-005-06',branches:'curated-scheme-006-19'},
    sofas:['local-1e8d82c24f026e64f83c','local-c36d06c24983d9a5ae6a'],chairs:['local-ce41e23c2bc3d9dfcaea','curated-living-v3-03'],
    coffee:['local-81f1051420a69fe68441','modern_coffee_table_01'],dining:['studio-dining-oak-table','interior_16494'],
    finish:{floor:{map:'wood',color:0x927152},wall:{map:'plaster',color:0xe0dccc},feature:{map:'plaster',color:0x9da389}}},
  {id:'terracotta',label:'Terracotta and chalk',description:'Sculptural curved organic terracotta rust rounded boucle contrast light chalk honed travertine',scheme:'scheme-006',
    assets:{...amber.assets,tableLamp:'curated-scheme-006-09',rug:'curated-scheme-004-05',books:'curated-scheme-006-21',branches:'curated-scheme-006-19'},
    sofas:['local-991e7fa0c7313af5bd8f','local-ea165e8aefee9e80c62c'],chairs:['curated-scheme-006-02','curated-living-v3-03'],
    coffee:['local-411ef82ee6f17a93b657','curated-scheme-005-04','modern_coffee_table_01'],dining:['interior_38792','studio-dining-oak-table'],
    finish:{floor:{map:'travertine',color:0xeddfc8},wall:{map:'plaster',color:0xf0e5d7},feature:{map:'plaster',color:0xb28c7a}}}
];

export function resolveDesignBrief(input={},room,locks={}){
  const text=String(input.text??'').trim().slice(0,1000);
  const budget=['essential','balanced','premium'].includes(input.budget)?input.budget:'balanced';
  const chosen=coordinatedCases.find(c=>c.id===input.scheme)?.id??null;
  return {text,budget,chosen,seed:1,room:{kind:room.kind,widthMm:room.bounds.maxX-room.bounds.minX,depthMm:room.bounds.maxY-room.bounds.minY},
    lockedIds:Object.keys(locks),semantic:input.semantic??{},references:input.references??[]};
}

export function rankDesignCases(brief){
  const terms=brief.text.toLowerCase().match(/[a-z]{3,}/g)??[];
  return coordinatedCases.map((c,i)=>{
    const termsMatched=terms.filter(term=>c.description.toLowerCase().includes(term)).length;
    const visual=Number(brief.semantic.cases?.[c.scheme]??0);
    const constrained=Math.min(brief.room.widthMm,brief.room.depthMm)<3500;
    return {...c,score:Number(c.id===brief.chosen)*100+termsMatched*2+visual*4+(constrained&&c.id==='walnut'?.25:0)-i*.001};
  }).sort((a,b)=>b.score-a.score);
}

const kinds={sofa:'sofa',armchair:'armchair','coffee-table':'coffee table','dining-table':'dining table'};
export function nativeCandidate(id,role){
  const asset=getLibraryAsset(id);
  const meta=asset?.catalogue??asset;
  const s=asset?.size;
  if(!s||!Object.values(s).every(n=>Number.isFinite(n)&&n>.12&&n<5))return false;
  if(meta.review?.status==='rejected'||!asset.kinds.includes(kinds[role]??role))return false;
  if(meta.validation?.issues?.some(issue=>/^(invalid model|invalid dimensions|missing buffer|missing texture)/.test(issue)))return false;
  // Legacy catalogue models retain the prior calibrated loader convention.
  if(asset.unifiedRecord&&(!meta.frontAxis||meta.mount!=='floor'))return false;
  return true;
}

export function designAssetChoices(profile,brief,overrides={}){
  const pools={sofa:profile.sofas,armchair:profile.chairs,'coffee-table':profile.coffee,'dining-table':profile.dining};
  return Object.fromEntries(Object.entries(pools).map(([role,ids])=>{
    const candidates=ids.filter(id=>nativeCandidate(id,role));
    const price=id=>{
      const asset=getLibraryAsset(id);
      const data=asset?.catalogue?.pricing??asset?.pricing;
      return data?.verified&&data.currency==='INR'&&Number.isFinite(data.amount)?data.amount:null;
    };
    const prices=candidates.map(price).filter(value=>value!==null);
    const maxPrice=prices.length?Math.max(...prices):0;
    const score=(id,i)=>{
      const amount=price(id);
      const budgetScore=brief.budget==='essential'&&maxPrice>0&&amount!==null?-(amount/maxPrice)*.5:0;
      return -i*.35+(brief.semantic.assets?.[id]??0)*2+budgetScore;
    };
    const ranked=candidates.map((id,i)=>({id,score:score(id,i)})).sort((a,b)=>b.score-a.score).map(a=>a.id);
    return [role,overrides[role]&&ranked.includes(overrides[role])?[overrides[role]]:ranked];
  }));
}

export async function matchDesignReferences(text,references,search,caseList=coordinatedCases){
  const cases={},assets={};
  const ids=[...new Set(caseList.flatMap(c=>[...c.sofas,...c.chairs,...c.coffee,...c.dining]))];
  const requests=references.flatMap(ref=>[
    ...(!ref.objectsOnly?[{type:'scheme',image:ref.image,limit:20}]:[]),
    {type:'asset',image:ref.crop||ref.image,eligibleIds:ids,limit:30}
  ]);
  if(text)requests.push({type:'scheme',text,limit:20},{type:'asset',text,eligibleIds:ids,limit:30});
  const result=await Promise.allSettled(requests.map(request=>search(request)));
  for(const [i,response] of result.entries()){
    if(response.status!=='fulfilled')continue;
    for(const hit of response.value.results??[]){
      if(requests[i].type==='scheme')for(const c of caseList){
        if(hit.id==='scheme-'+c.scheme||hit.memberships?.includes(c.scheme))cases[c.scheme]=Math.max(cases[c.scheme]??0,hit.score);
      }
      else for(const id of hit.assetIds??[])assets[id]=Math.max(assets[id]??0,hit.score);
    }
  }
  return {cases,assets,available:result.some(r=>r.status==='fulfilled'),queries:requests.length};
}
