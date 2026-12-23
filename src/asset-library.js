import { unifiedAssets, unifiedById } from './unified-catalogue.js';
import { studioAssets, crossRoomAssets } from "./studio-assets.js";
import { interiorModels, polyHavenModels } from "./asset-catalog-models.js";
import { curatedAssets } from "./curated-catalogue.js";

function catalogEntry(id, label, category, kinds, [width, height, depth], authors, sourceSlug) {
  return Object.freeze({
    id,
    label,
    category,
    kinds: Object.freeze(kinds),
    size: Object.freeze({ width, height, depth }),
    ...(crossRoomAssets.has(id) && { roomTypes: ["bedroom", "living room"] }),
    source: Object.freeze({
      name: sourceSlug ? "3DAssets.dev" : "Poly Haven",
      url: sourceSlug ? `https://3dassets.dev/assets/${sourceSlug}` : `https://polyhaven.com/a/${id}`,
      license: "CC0-1.0",
      authors: Object.freeze(authors)
    })
  });
}

// Nominal model dimensions are in metres, with height on the Y axis.
export const legacyAssetCatalog = Object.freeze([
  ...curatedAssets,
  ...studioAssets,
  catalogEntry("sofa_02", "Compact sofa", "Living room", ["sofa"], [1.81, .71, .82], ["Kirill Sannikov"]),
  catalogEntry("sofa_03", "Deep-seat sofa", "Living room", ["sofa"], [2.73, 1.12, .93], ["Fran Calvente"]),
  catalogEntry("modern_arm_chair_01", "Modern armchair", "Living room", ["chair", "armchair"], [.82, 1.02, .99], ["Vibrant Nordic"]),
  catalogEntry("mid_century_lounge_chair", "Mid-century lounge chair", "Living room", ["chair", "armchair"], [1.01, 1.17, 1.19], ["Kuutti Siitonen"]),
  catalogEntry("modern_coffee_table_01", "Rectangular coffee table", "Living room", ["coffee table", "table"], [1.20, .39, .60], ["Amin"]),
  catalogEntry("coffee_table_round_01", "Round coffee table", "Living room", ["coffee table", "table"], [1.30, .49, 1.30], ["Ulan Cabanilla"]),
  catalogEntry("dining_table", "Wood dining table", "Dining", ["dining table", "table"], [2.26, .88, 1.39], ["Aron Łyczek"]),
  catalogEntry("dining_chair_02", "Dining chair", "Dining", ["chair", "dining chair"], [.43, .97, .58], ["James Ray Cock"]),
  catalogEntry("bar_chair_round_01", "Round bar stool", "Kitchen", ["chair", "bar stool"], [.48, .75, .49], ["Dairon Sanchez"]),
  catalogEntry("vintage_day_bed", "Vintage daybed", "Bedroom", ["bed", "sofa"], [1.97, 1.13, .85], ["Aron Łyczek"]),
  catalogEntry("GothicBed_01", "Four-poster bed", "Bedroom", ["bed"], [1.49, 1.53, 2.04], ["Kirill Sannikov"]),
  catalogEntry("side_table_01", "Side table", "Bedroom", ["table", "coffee table", "side table", "nightstand"], [.55, .55, .45], ["James Ray Cock"]),
  catalogEntry("desk_lamp_arm_01", "Adjustable desk lamp", "Bedroom", ["decoration", "lighting", "table lamp"], [.20, .89, .61], ["Yann Kervran", "Kuutti Siitonen"]),
  catalogEntry("throw_pillows_01", "Throw pillows", "Decor", ["decoration"], [.94, .45, .45], ["Serhii Khromov"]),
  catalogEntry("potted_plant_04", "Tabletop plant", "Decor", ["decoration", "plant"], [.17, .27, .19], ["James Ray Cock"]),
  catalogEntry("ceramic_vase_01", "Ceramic vase", "Decor", ["decoration"], [.20, .40, .21], ["James Ray Cock"]),
  catalogEntry("book_encyclopedia_set_01", "Encyclopedia set", "Decor", ["decoration"], [.55, .24, .16], ["John Malcolm"]),
  catalogEntry("wooden_bowl_01", "Wooden bowl", "Kitchen", ["decoration"], [.31, .09, .31], ["Oliver Harries"]),
  catalogEntry("vintage_electric_kettle", "Electric kettle", "Kitchen", ["decoration", "small appliance"], [.32, .30, .25], ["SV Garip"]),
  catalogEntry("pot_enamel_01", "Enamel cooking pot", "Kitchen", ["decoration"], [.26, .18, .18], ["Kuutti Siitonen"]),
  catalogEntry("Sofa_01", "Victorian settee", "Living room", ["sofa"], [1.57, .80, .66], ["Kirill Sannikov"]),
  catalogEntry("GreenChair_01", "Green upholstered armchair", "Living room", ["chair", "armchair"], [.67, 1.06, .66], ["Kirill Sannikov"]),
  catalogEntry("old_bed_frame", "Metal single bed frame", "Bedroom", ["bed"], [.90, 1.20, 2.00], ["Luca B"]),
  catalogEntry("modern_wooden_cabinet", "Low wood sideboard", "Storage", ["other", "cabinet", "storage"], [2.44, .68, .52], ["Patrik Pangerl"]),
  catalogEntry("painted_wooden_cabinet_02", "Tall painted bookcase", "Storage", ["other", "cabinet", "shelf", "storage"], [1.00, 2.57, .72], ["Kirill Sannikov"]),
  catalogEntry("drawer_cabinet", "Open shelving with drawers", "Storage", ["other", "cabinet", "shelf", "storage"], [1.14, 1.88, .49], ["Ulan Cabanilla"]),
  catalogEntry("round_wooden_table_01", "Round wood dining table", "Dining", ["dining table", "table"], [1.40, 1.01, 1.40], ["Ulan Cabanilla"]),
  catalogEntry("wooden_cutting_board", "Wood cutting board", "Kitchen", ["decoration"], [.45, .04, .25], ["Kuutti Siitonen"]),
  catalogEntry("wooden_bowl_02", "Small wooden bowl", "Kitchen", ["decoration"], [.13, .07, .12], ["Kuutti Siitonen"]),
  catalogEntry("outdoor_table_chair_set_01", "Compact patio table and chairs", "Outdoor", ["other", "outdoor seating set"], [1.72, .86, .74], ["James Ray Cock"]),
  ...polyHavenModels.map(model => catalogEntry(...model)),
  ...interiorModels.map(([sourceId, label, category, kinds, size, sourceSlug]) =>
    catalogEntry(`interior_${sourceId}`, label, category, kinds, size, ["3D Assets"], sourceSlug))
]);

import localTrialAssets from "../references/living-presentation/v3-local-assets.json" with {type:"json"};
const trialAssets = import.meta.env?.DEV ? localTrialAssets : [];
export const assetCatalog = Object.freeze([
  ...legacyAssetCatalog.map(asset=>{
    const record=unifiedById.get(asset.id);
    return {...asset,...(record?{label:record.label,category:record.category,kinds:record.kinds,review:record.review,attributes:record.attributes}:{}),catalogue:record};
  }),
  ...unifiedAssets.filter(asset=>!legacyAssetCatalog.some(old=>old.id===asset.id) && asset.review.status!=='rejected').map(asset=>({...asset,unifiedRecord:true}))
]);
const catalogById = new Map([...assetCatalog,...trialAssets].map(asset => [asset.id, asset]));
const templates = new Map();
const baseUrl = import.meta.env?.BASE_URL ?? "/";

export function getLibraryAsset(id) {
  return catalogById.get(id);
}

export function frontFacingDimensions([width,height,depth],frontAxis) {
  return frontAxis === "+X" || frontAxis === "-X" ? [depth,height,width] : [width,height,depth];
}

export function plannedModelFits(nativeMm,targetMm) {
  return nativeMm.every((value,index)=>value/targetMm[index]>=.86 && value/targetMm[index]<=1.12);
}

export function fitPlannedModel(model, size, targetMm, frontAxis) {
  const yaw = {"+Z":0,"-Z":Math.PI,"+X":-Math.PI/2,"-X":Math.PI/2}[frontAxis];
  if (yaw === undefined) throw new RangeError("Planned model needs a declared front");
  const [width,height,depth] = frontFacingDimensions(targetMm,frontAxis);
  if (!plannedModelFits([size.width*1000,size.height*1000,size.depth*1000],[width,height,depth])) {
    throw new RangeError("Loaded model dimensions differ from the planned envelope");
  }
  model.rotation.y = yaw;
  model.scale.set(width/(1000*size.width),height/(1000*size.height),depth/(1000*size.depth));
}

async function loadTemplate(asset) {
  const [{ Box3, Group, Vector3 }, { GLTFLoader }] = await Promise.all([
    import("three"),
    import("three/addons/loaders/GLTFLoader.js")
  ]);
  const { scene } = await new GLTFLoader().loadAsync(asset.url ?? `${baseUrl}objects/${asset.id}.glb`);
  // These models arrive with their long footprint axis along Z.
  if (asset.id === "modern_coffee_table_01" || asset.id === "outdoor_table_chair_set_01") scene.rotateY(Math.PI / 2);
  const bounds = new Box3().setFromObject(scene, true);
  const size = bounds.getSize(new Vector3());
  if (bounds.isEmpty() || ![size.x, size.y, size.z].every(value => Number.isFinite(value) && value > 0)) {
    throw new Error(`Invalid dimensions for ${asset.label}`);
  }

  const center = bounds.getCenter(new Vector3());
  scene.position.sub(new Vector3(center.x, bounds.min.y, center.z));
  const group = new Group();
  group.name = asset.label;
  group.userData = {
    assetId: asset.id,
    size: { width: size.x, height: size.y, depth: size.z }
  };
  group.add(scene);
  group.updateMatrixWorld(true);
  return group;
}

export async function loadLibraryAsset(id) {
  const asset = getLibraryAsset(id);
  if (!asset) throw new RangeError(`Unknown library asset: ${id}`);

  if (!templates.has(id)) {
    templates.set(id, loadTemplate(asset).catch(error => {
      templates.delete(id);
      throw error;
    }));
  }

  const instance = (await templates.get(id)).clone(true);
  const geometries = new Map();
  const materials = new Map();
  const cloneMaterial = material => {
    if (!materials.has(material)) materials.set(material, material.clone());
    return materials.get(material);
  };
  // Room teardown disposes geometry and materials on each placed instance.
  // The library keeps the underlying texture maps available for reuse.
  instance.traverse(object => {
    if (!object.isMesh) return;
    if (!geometries.has(object.geometry)) geometries.set(object.geometry, object.geometry.clone());
    object.geometry = geometries.get(object.geometry);
    object.material = Array.isArray(object.material)
      ? object.material.map(cloneMaterial)
      : cloneMaterial(object.material);
    object.castShadow = true;
    object.receiveShadow = true;
  });
  return instance;
}
