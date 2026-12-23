export const premiumSurfaces = {
  smokedWalnut: { label: "Smoked walnut veneer", asset: "smoked_walnut_veneer", metres: 1, normal: .25, rotate: true,
    swatch: 0x846452, color: 0xbdb8ba },
  silverOak: { label: "Silver oak veneer", asset: "silver_oak_veneer_01", metres: 1, normal: .23, rotate: true, swatch: 0xc6aa87 },
  teak: { label: "Teak veneer", asset: "teak_veneer", metres: 1, normal: .27, rotate: true,
    swatch: 0xa87647, color: 0xe1edf5 },
  travertine: { label: "Vein-cut travertine", asset: "travertine_001", metres: 1.2, normal: .28, swatch: 0xb6ac98 },
  clayPlaster: { label: "Burnished clay plaster", asset: "clay_plaster", metres: 2, normal: .18, swatch: 0x8b785a },
  terracotta: { label: "Terracotta with charcoal insets", asset: "patterned_terracotta_tiling", metres: 2.152, normal: .44, swatch: 0x874b36 },
  plaidBoucle: { label: "Plaid wool bouclé", asset: "wool_boucle", metres: .315, metresV: .390, normal: .39, swatch: 0xa39479 },
  woolHerringbone: { label: "Stone-grey herringbone wool", asset: "poly_wool_herringbone", metres: .270, metresV: .276, normal: .34, swatch: 0x8f8c85 },
  brownLeather: { label: "Chestnut leather", asset: "brown_leather", metres: .4, normal: .26, swatch: 0x7c4a32 },
  creamMarble: { label: "Honed cream marble", asset: "marble_01", metres: 1.5, normal: .20, swatch: 0xded4bf },
  pearlMarble: { label: "Pearl marble grid", asset: "marble_tiles", metres: 2, normal: .27, swatch: 0xe5e1d8 },
  ivoryLimewash: { label: "Ivory limewash", asset: "white_plaster_rough_01", metres: 1, normal: .11, swatch: 0xece5d8 },
  pinstripePaper: { label: "Oat pinstripe wallpaper", asset: "oat_pinstripe", metres: .48, normal: .12, swatch: 0xe7dfd0 },
  ivoryLeather: { label: "Ivory leather", asset: "leather_white", metres: .30, normal: .25, swatch: 0xe3dbce },
  chalkCotton: { label: "Chalk waffle cotton", asset: "waffle_pique_cotton", metres: .281, metresV: .277, normal: .31, swatch: 0xe7e2d9 },
  pearlJacquard: { label: "Pearl quatrefoil jacquard", asset: "quatrefoil_jacquard_fabric", metres: .280, metresV: .284, normal: .29, swatch: 0xd4d8d7 }
};

export function premiumFinish(key) {
  const { label, swatch, color = 0xfffaf3 } = premiumSurfaces[key];
  return { label, swatch, color, map: key };
}
