import { RepeatWrapping, SRGBColorSpace, TextureLoader, Vector2 } from "three";
import { premiumSurfaces } from "./premium-materials.js";

const finishes = {
  plaster: { asset: "white_plaster_02", metres: 1, normal: .14 },
  wood: { asset: "oak_wood_planks", metres: 1.2, normal: .48, rotate: true },
  tile: { asset: "interior_tiles", metres: 1.9, normal: .65 },
  oak: { asset: "oak_veneer_01", metres: 1.83, normal: .36 },
  walnut: { asset: "walnut_veneer", metres: 1.8, normal: .33 },
  europeanWalnut: { asset: "european_walnut_veneer_05", metres: 1, normal: .27 },
  stone: { asset: "marble_slab", metres: .58, normal: .18 },
  backsplash: { asset: "long_white_tiles", metres: 1.27, normal: .60 },
  squareCeramic: { asset: "rounded_square_tiled_wall", metres: 2, normal: .50 },
  ash: { asset: "ash_veneer", metres: 1, normal: .30 },
  cherry: { asset: "cherry_veneer", metres: 1, normal: .28 },
  blackOak: { asset: "black_oak_veneer", metres: 1, normal: .36 },
  bamboo: { asset: "bamboo_veneer", metres: 1, normal: .24 },
  terrazzo: { asset: "terrazzo_slab", metres: .219, normal: .20 },
  granite: { asset: "granite_slab", metres: .421, normal: .22 },
  mosaic: { asset: "marble_mosaic_tiles", metres: 2, normal: .45 },
  parquet: { asset: "herringbone_parquet", metres: 3.4, normal: .42 },
  slate: { asset: "square_floor", metres: 2, normal: .48 },
  terrazzoTile: { asset: "terrazzo_tiles", metres: 2, normal: .43 },
  beigePlaster: { asset: "beige_wall_001", metres: 3, normal: .14 },
  greyPlaster: { asset: "plaster_grey_04", metres: 1.5, normal: .21 },
  linen: { asset: "rough_linen", metres: .271, normal: .38 },
  ...premiumSurfaces
};

const scans = new Map();
const mapLoads = new WeakMap();
const loader = new TextureLoader();

function loadMap(asset, suffix) {
  const path = `${import.meta.env.BASE_URL}materials/${asset}-${suffix}.jpg`;
  let texture;
  const ready = new Promise((resolve, reject) => {
    texture = loader.load(path, () => resolve(), undefined,
      () => reject(new Error(`Could not load material map ${asset}-${suffix}.`)));
  });
  texture.name = `${asset}-${suffix}`;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  texture.userData.mimeType = "image/jpeg";
  if (suffix === "diff") texture.colorSpace = SRGBColorSpace;
  // Keep texture loading out of the frame loop. The renderer and export wait as needed.
  mapLoads.set(texture, ready);
  ready.catch(() => scans.delete(asset));
  return texture;
}

export function surfaceMaterial(key, { colorMap = true, normalStrength } = {}) {
  const finish = finishes[key];
  if (!finish) return {};
  const { asset, normal } = finish;
  if (!scans.has(asset)) scans.set(asset, {});
  const scan = scans.get(asset);
  if (colorMap) scan.map ??= loadMap(asset, "diff");
  scan.roughnessMap ??= loadMap(asset, "rough");
  scan.normalMap ??= loadMap(asset, "nor_gl");
  const strength = normalStrength ?? normal;
  return { map: colorMap ? scan.map : null, roughnessMap: scan.roughnessMap, normalMap: scan.normalMap,
    normalScale: new Vector2(strength, strength), roughness: 1 };
}

export function loadedMaterialMaps(group) {
  const pending = new Set();
  group.traverse(({ material }) => {
    if (!material) return;
    for (const key of ["map", "normalMap", "roughnessMap"]) {
      const ready = mapLoads.get(material[key]);
      if (ready) pending.add(ready);
    }
  });
  return Promise.all(pending);
}

export function releaseUnusedMaterialMaps(group) {
  const active = new Set();
  group.traverse(({ material }) => {
    if (!material) return;
    for (const key of ["map", "normalMap", "roughnessMap"]) if (material[key]) active.add(material[key]);
  });
  for (const [asset, scan] of scans) {
    for (const [key, texture] of Object.entries(scan)) {
      if (active.has(texture)) continue;
      texture.dispose();
      delete scan[key];
    }
    if (!Object.keys(scan).length) scans.delete(asset);
  }
}

export function roomBoxUV(geometry, key, [dx, dy, dz] = [0, 0, 0]) {
  const finish = finishes[key];
  if (!finish) return geometry;
  const { position, normal, uv } = geometry.attributes;
  const { metres, metresV = metres, rotate } = finish;
  for (let i = 0; i < uv.count; i++) {
    const x = position.getX(i) + dx;
    const y = position.getY(i) + dy;
    const z = position.getZ(i) + dz;
    let u = x;
    let v = y;
    if (Math.abs(normal.getY(i)) > .5) v = -z;
    else if (Math.abs(normal.getX(i)) > .5) u = z;
    uv.setXY(i, (rotate ? v : u) / metres, (rotate ? -u : v) / metresV);
  }
  return geometry;
}
