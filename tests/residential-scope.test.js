import assert from "node:assert/strict";
import test from "node:test";
import { quoteFor, quoteCsv } from "../src/quote.js";
import { floorBrief, mergeResidentialLocks, quoteWithResidentialScope } from "../src/residential-scope.js";

const basin={id:"B4",kind:"washbasin",name:"Basin block"};
const vanity={id:"residential:R1:vanity",label:"Vanity",position:[800,300],size:[900,840,450],
  quote:{name:"Vanity assembly",kind:"vanity",unit:"assembly",quantity:1,evidence:"B4 included",replacesCadIds:["B4"]}};
const decor={id:"residential:R1:art",label:"Print",position:[0,0],size:[300,420,30],quote:{kind:"art",optional:true}};

test("floor defaults reach every room and override only fields specified", () => {
  const value=floorBrief({budget:"essential",timber:"walnut"},{metal:"chrome",lighting:"not-a-preset"});
  assert.deepEqual(value,{budget:"essential",flooring:"continuous",timber:"walnut",metal:"chrome",lighting:"daylight"});
});

test("locked position is retained and a conflicting quote is held without silencing its evidence",()=>{
  const proposed={...vanity,position:[1500,300]};
  const change=mergeResidentialLocks([proposed],{[vanity.id]:vanity});
  assert.deepEqual(change.parts[0].position,vanity.position);
  assert.equal(change.parts[0].hold,true);
  const items=quoteWithResidentialScope([basin],change.parts);
  const result=quoteFor(items,{[vanity.id]:{rate:"18000"}});
  assert.equal(result.rows.find(r=>r.id===vanity.id).status,"Needs layout review");
  assert.equal(result.rows.find(r=>r.id===basin.id).status,"Needs rate");
  assert.equal(result.pricedPaise,0);
});

test("packaged basin stays visible, decoration opts in, area and length keep their units",()=>{
  const m2={id:"residential:R1:area",label:"Finish",quote:{quantity:2.05,kind:"finish",unit:"m²"}};
  const items=quoteWithResidentialScope([basin],[vanity,decor,m2]);
  const edits={B4:{rate:"3500"},[vanity.id]:{rate:"20000"},[m2.id]:{rate:"900"},[decor.id]:{rate:"1000"}};
  const result=quoteFor(items,edits);
  assert.equal(result.rows.find(r=>r.id===basin.id).status,"Included in assembly");
  assert.equal(result.rows.find(r=>r.id===decor.id).status,"Optional");
  assert.equal(result.pricedPaise,2_184_500);
  assert.match(quoteCsv(result),/Included in assembly/);
  assert.equal(quoteFor(items,{...edits,[decor.id]:{supply:"priced",rate:"1000"}}).pricedPaise,2_284_500);
});
