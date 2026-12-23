import { premiumSurfaces } from "./premium-materials.js";

export const surfaceTextures = {
  wall: {
    scheme: "Scheme finish",
    plain: "Smooth paint",
    plaster: "Fine plaster",
    beigePlaster: "Beige painted plaster",
    greyPlaster: "Mottled grey plaster",
    clayPlaster: premiumSurfaces.clayPlaster.label,
    ivoryLimewash: premiumSurfaces.ivoryLimewash.label,
    pinstripePaper: premiumSurfaces.pinstripePaper.label,
    travertine: premiumSurfaces.travertine.label
  },
  floor: {
    scheme: "Scheme finish",
    plain: "Smooth finish",
    wood: "Oak planks",
    tile: "Ceramic tiles",
    parquet: "Herringbone parquet",
    slate: "Charcoal stone tiles",
    terrazzoTile: "Terrazzo tiles",
    terracotta: premiumSurfaces.terracotta.label,
    creamMarble: premiumSurfaces.creamMarble.label,
    pearlMarble: premiumSurfaces.pearlMarble.label,
    travertine: premiumSurfaces.travertine.label
  }
};
