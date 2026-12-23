import geometry from "../references/catalogue-placement/asset-geometry.json" with { type: "json" };
import livingPresentationAssets from "../references/living-presentation/approved-assets.json" with { type: "json" };

import residentialAssets from "../references/residential-coverage/approved-assets.json" with {type:"json"};

const measuredById = new Map(geometry.map(asset => [asset.id, asset]));
const roles = [
  ["studio-bed-upholstered", "Soft upholstered platform", "Bedroom", ["bed"], ["bedroom"], "floor", "close-up", 35],
  ["studio-bed-spindle", "Open spindle timber bed", "Bedroom", ["bed"], ["bedroom"], "floor", "close-up", 35],
  ["studio-bed-platform", "Low headless timber platform", "Bedroom", ["bed"], ["bedroom"], "floor", "close-up", 35],
  ["studio-duvet-stack", "Soft draped linen stack", "Textiles", ["bedding", "duvet"], ["bedroom"], "mattress", "overview only", 0],
  ["studio-quilt-stack", "Channel quilt and turned linen", "Textiles", ["bedding", "quilt"], ["bedroom"], "mattress", "close-up", 0],
  ["studio-open-nightstand", "Compact open bedside drawer", "Tables", ["side table", "nightstand"], ["bedroom","living room"], "floor", "close-up", 260],
  ["studio-drum-table", "Round pedestal side table", "Tables", ["side table", "nightstand"], ["bedroom","living room"], "floor", "close-up", 120],
  ["studio-angled-reader", "Angled wall reading light", "Lighting", ["lighting","sconce"], ["bedroom","living room"], "wall", "close-up", 100],
  ["studio-opal-reader", "Shielded opal wall reader", "Lighting", ["lighting","sconce"], ["bedroom","living room"], "wall", "close-up", 100],
  ["studio-floor-reader", "Cantilever floor reading light", "Lighting", ["lighting","floor lamp"], ["bedroom","living room"], "floor", "close-up", 200],
  ["studio-bound-rug", "Bound wool area rug", "Textiles", ["rug"], ["bedroom","living room"], "floor", "close-up", 35],
  ["studio-abstract-print", "Framed earth and ink print", "Decor", ["art","decoration"], ["bedroom","living room"], "wall", "close-up", 80]
];

const bedroomAssets = roles.map(([id,label,category,kinds,roomTypes,mount,quality,clearanceMm]) => {
  const measured = measuredById.get(id);
  const [width,height,depth] = measured.sizeMm.map(value => value / 1000);
  return {
    ...measured, id, label, category, kinds, roomTypes, size: { width, height, depth }, front: "+Z",
    mount, anchors: {
      normalized: mount === "wall" ? "back face and measured mounting height" :
        mount === "mattress" ? "mattress plan centre and top" : "footprint centre on floor",
      rawOriginFromFloorMm: measured.rawOriginFromFloorMm
    },
    clearanceMm, quality, thumbnails: ["front","three-quarter","side"].map(angle => `objects/thumbs/${id}-${angle}.jpg`),
    source: { name: "Project-authored studio asset", path: measured.source, license: "Project-authored geometry; embedded Poly Haven maps CC0-1.0" },
    sku: null
  };
});

export const studioAssets = [...bedroomAssets,...[...residentialAssets, ...livingPresentationAssets].map(asset => {
  const [width,height,depth] = asset.sizeMm.map(value => value/1000);
  return {...asset,size:{width,height,depth}};
})];

export const livingCatalogue = {
  sofa: ["sofa_02","sofa_03"], armchair: ["modern_arm_chair_01","mid_century_lounge_chair"],
  table: ["modern_coffee_table_01","coffee_table_round_01","studio-drum-table"],
  rug: ["studio-bound-rug"], lighting: ["studio-floor-reader","studio-opal-reader"],
  combinations: [
    { label: "Books and ceramic", assets: ["book_encyclopedia_set_01","ceramic_vase_01"], support: "console or wide sideboard" },
    { label: "Plant and carved bowl", assets: ["potted_plant_04","wooden_bowl_02"], support: "wide coffee table" },
    { label: "Print and baskets", assets: ["studio-abstract-print","wicker_basket_01","wicker_basket_02"], support: "wall plus floor or console" }
  ]
};
export const crossRoomAssets = new Set(["potted_plant_04", "potted_plant_01", "potted_plant_02", "ceramic_vase_01",
  "wooden_bowl_02", "interior_38813", "interior_38815","interior_38814","industrial_wall_lamp"]);
