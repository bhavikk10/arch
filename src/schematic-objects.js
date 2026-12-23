import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { objectCategories } from "./cad-symbols.js";

const ceramic = 0xf1efea;
const timber = 0x98714e;
const metal = 0x84979a;
const dark = 0x303534;
const upholstery = 0x8eaaa0;

const templates = {
  refrigerator: [1790, 0xbec8ca], range: [900, 0x9ba4a5], cooktop: [55, dark],
  "kitchen sink": [900, metal], washbasin: [840, ceramic], faucet: [170, metal],
  toilet: [760, ceramic], bathtub: [555, ceramic], stairs: [900, timber],
  "dining table": [740, timber], "round table": [480, timber], "coffee table": [400, timber], table: [720, timber],
  "side table": [500, timber], desk: [740, timber],
  sofa: [780, upholstery], chair: [830, upholstery], bed: [620, 0xe7dbcb],
  door: [2100, timber], window: [1200, 0x83b7bf], cabinet: [900, timber],
  column: [2700, 0xada9a2], lighting: [130, 0xe9dfba]
};

export function schematicHeight(kind, item) {
  if (kind === "stairs" && item?.treads?.length > 1) return (item.treads.length - 1) * 170;
  return templates[kind]?.[0];
}

export function schematicMeshes(kind, item, height, { detailedFurniture, wallHeight, faucetBase }) {
  if (!Object.hasOwn(templates, kind)) return [];
  if (!detailedFurniture && ["sofa", "chair", "bed", "coffee table", "dining table", "side table", "desk", "table"].includes(kind)) return [];
  const width = item.size.width / 1000;
  const depth = item.size.depth / 1000;
  if (Math.min(width, depth) < .015) return [];
  const w = width;
  const d = depth;
  const h = height;
  const color = templates[kind][1];
  const meshes = [];
  const materials = new Map();
  const mesh = (geometry, x, y, z, shade, glass = false) => {
    if (!materials.has(shade)) materials.set(shade, new THREE.MeshStandardMaterial({ color: shade,
      roughness: shade === metal ? .38 : .73, metalness: shade === metal ? .48 : 0,
      ...(glass && { transparent: true, opacity: .50 }) }));
    const result = new THREE.Mesh(geometry, materials.get(shade));
    result.position.set(x, y, z);
    result.name = objectCategories[kind];
    result.userData = { id: item.id, color: shade };
    result.castShadow = !glass;
    result.receiveShadow = true;
    meshes.push(result);
    return result;
  };
  const box = (sx, sy, sz, x = 0, y = sy / 2, z = 0, shade = color) =>
    mesh(new THREE.BoxGeometry(sx, sy, sz), x, y, z, shade);
  const oval = (sx, sy, sz, x = 0, y = sy / 2, z = 0, shade = color, top = 1) => {
    const result = mesh(new THREE.CylinderGeometry(top, 1, sy, 36), x, y, z, shade);
    result.scale.set(sx / 2, 1, sz / 2);
    return result;
  };
  const bathroomPart = (name, part) => {
    part.name = name;
    return part;
  };
  const rounded = (sx, sy, sz, x, y, z, shade) =>
    mesh(new RoundedBoxGeometry(sx, sy, sz, 2, Math.min(sx, sy, sz) * .18), x, y, z, shade);
  const bowl = (name, sx, sy, sz, top, z) => {
    // The inner profile returns to the centre below the rim, leaving a recessed interior.
    const profile = [[0, 0], [.46, 0], [.73, .17], [.96, .70], [1, .94], [.95, 1],
      [.84, .96], [.78, .71], [.55, .32], [.26, .18], [0, .18]];
    const geometry = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y * sy)), 48);
    const part = bathroomPart(name, mesh(geometry, 0, top - sy, z, color));
    part.scale.set(sx / 2, 1, sz / 2);
    part.material.roughness = .29;
    return part;
  };
  const rim = (sx, sy, sz, y, z, shade) => {
    const shape = new THREE.Shape();
    shape.absellipse(0, 0, sx / 2, sz / 2, 0, Math.PI * 2, false, 0);
    const hole = new THREE.Path();
    hole.absellipse(0, 0, sx * .40, sz * .40, 0, Math.PI * 2, true, 0);
    shape.holes.push(hole);
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: sy, bevelEnabled: false, curveSegments: 32 });
    const part = mesh(geometry, 0, y, z, shade);
    part.rotation.x = -Math.PI / 2;
    return part;
  };
  const legs = (sx, sz, up) => {
    const leg = Math.min(.065, sx * .105, sz * .105);
    for (const x of [-sx * .37, sx * .37]) for (const z of [-sz * .35, sz * .35]) box(leg, up, leg, x, up / 2, z, timber);
  };
  const extrudePlan = (shape, thickness, base, shade = color) => {
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 24 });
    mesh(geometry, 0, base, 0, shade).rotation.x = -Math.PI / 2;
  };
  const tableTop = () => {
    if (item.tabletop !== "capsule") {
      oval(w, .04, d, 0, h - .02);
      return;
    }
    const radius = d / 2;
    const offset = Math.max(0, (w - d) / 2);
    const shape = new THREE.Shape();
    shape.absarc(offset, 0, radius, -Math.PI / 2, Math.PI / 2, false);
    shape.absarc(-offset, 0, radius, Math.PI / 2, Math.PI * 1.5, false);
    shape.closePath();
    extrudePlan(shape, .04, h - .04);
  };

  switch (kind) {
    case "refrigerator":
      box(w, h, d * .94, 0, h / 2, d * .025);
      box(w * .97, h * .68, d * .055, 0, h * .348, -d * .47, 0xd8dedf);
      box(w * .97, h * .30, d * .055, 0, h * .85, -d * .47, 0xd8dedf);
      for (const y of [.57, .81]) box(w * .028, h * .12, d * .025, -w * .36, h * y, -d * .49, dark);
      break;
    case "range":
    case "cooktop": {
      const builtIn = kind === "cooktop";
      const base = builtIn ? .85 : 0;
      box(w, h * .95, d, 0, base + h * .475);
      box(w, h * .055, d, 0, base + h * .973, 0, dark);
      if (!builtIn) box(w * .78, h * .37, d * .014, 0, h * .45, -d * .496, dark);
      for (const x of [-w * .24, w * .24]) for (const z of [-d * .23, d * .23]) {
        const burner = Math.min(w, d) * (z < 0 ? .32 : .26);
        oval(burner, Math.min(.018, h * .18), burner, x, base + h, z, metal);
      }
      break;
    }
    case "toilet": {
      const longX = w > d;
      const sx = longX ? d : w;
      const sz = longX ? w : d;
      bathroomPart("Rounded toilet cistern", rounded(sx * .90, h * .52, sz * .29, 0, h * .74, sz * .34, color));
      bathroomPart("Dual flush button", oval(sx * .15, h * .006, sz * .09, 0, h * .994, sz * .34, metal));
      oval(sx * .62, h * .40, sz * .48, 0, h * .20, -sz * .11);
      bowl("Ceramic toilet bowl", sx, h * .23, sz * .72, h * .57, -sz * .13);
      bathroomPart("Toilet seat", rim(sx * .98, h * .028, sz * .70, h * .566, -sz * .13, 0xfffdf8));
      if (longX) for (const part of meshes) {
        part.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
        part.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), Math.PI / 2);
      }
      break;
    }
    case "washbasin": {
      bathroomPart("Washbasin support", rounded(w * .54, h * .84, d * .54, 0, h * .42, d * .04, 0xd5c6b1));
      bowl("Ceramic washbasin bowl", w, h * .18, d * .81, h, -d * .065);
      bathroomPart("Washbasin drain", oval(Math.min(w * .11, .05), h * .007, d * .11, 0, h * .855, -d * .065, metal));
      break;
    }
    case "kitchen sink": {
      const secondBowl = Math.max(w, d) > .79;
      const bowl = secondBowl ? .46 : .94;
      const alongX = w >= d;
      box(w, .035, d, 0, h - .102, 0, dark);
      for (const offset of secondBowl ? [-.25, .25] : [0]) {
        const sx = w * (alongX ? bowl : .92);
        const sz = d * (alongX ? .92 : bowl);
        const start = meshes.length;
        rim(sx, .045, sz, h - .055, alongX ? 0 : offset * d, color);
        if (alongX) meshes[start].position.x = offset * w;
      }
      break;
    }
    case "bathtub":
      bowl("Freestanding bathtub bowl", w, h, d, h, 0);
      bathroomPart("Bathtub drain", oval(Math.min(w * .07, .055), h * .012, Math.min(d * .10, .055), 0, h * .19, 0, metal));
      break;
    case "faucet": {
      const base = faucetBase ?? .82;
      const diameter = Math.min(.035, w, d);
      oval(diameter, h, diameter, 0, base + h / 2, d * .22);
      box(diameter, diameter, d * .64, 0, base + h - diameter / 2, -d * .06);
      break;
    }
    case "stairs": {
      const count = Math.max(2, item.treads?.length ?? Math.round(d / .25));
      // Cad coordinates are flipped along Z in the viewer.
      for (let step = 0; step < count; step++) {
        const rise = h * (step + 1) / count;
        box(w, rise, d / count, 0, rise / 2, d * (.5 - (step + .5) / count));
      }
      break;
    }
    case "door":
      box(w, h, Math.min(.055, d), 0, h / 2);
      box(Math.min(.04, w * .12), h, Math.min(.11, d), -w * .48, h / 2, 0, 0x715f50);
      break;
    case "window": {
      const sill = .9;
      const thickness = Math.min(.09, d);
      const frame = Math.min(.045, w * .12, h * .12);
      for (const x of [-w / 2 + frame / 2, w / 2 - frame / 2]) box(frame, h, thickness, x, sill + h / 2, 0, timber);
      for (const y of [sill + frame / 2, sill + h - frame / 2]) box(w, frame, thickness, 0, y, 0, timber);
      mesh(new THREE.BoxGeometry(w - frame * 2, h - frame * 2, thickness * .18), 0, sill + h / 2, 0, color, true);
      break;
    }
    case "lighting":
      oval(w, h, d, 0, Math.max(h / 2, wallHeight - h / 2));
      break;
    case "sofa":
    case "chair": {
      const seat = h * .57;
      const count = kind === "sofa" ? Math.max(2, Math.min(5, item.seatCount ?? Math.round(w / .66))) : 1;
      legs(w, d, seat * .62);
      if (item.seatStyle === "curved") {
        const arm = .10;
        const outer = new THREE.Shape();
        outer.moveTo(-w / 2, d / 2);
        outer.absellipse(0, 0, w / 2, d / 2, Math.PI, 2 * Math.PI, false);
        outer.lineTo(w / 2, d / 2);
        outer.closePath();
        extrudePlan(outer, seat * .39, seat * .62);
        const back = new THREE.Shape();
        back.moveTo(-w / 2, d / 2);
        back.absellipse(0, 0, w / 2, d / 2, Math.PI, 2 * Math.PI, false);
        back.lineTo(w / 2, d / 2);
        back.lineTo(w * (.5 - arm), d / 2);
        back.absellipse(0, 0, w * (.5 - arm), d * (.5 - arm), 2 * Math.PI, Math.PI, true);
        back.lineTo(w * (arm - .5), d / 2);
        back.closePath();
        extrudePlan(back, h - seat, seat);
        break;
      }
      box(w, seat * .40, d, 0, seat * .77);
      box(w, h * .49, d * .19, 0, h * .755, d * .405);
      if (kind === "sofa" || item.seatStyle === "armchair") {
        const arm = Math.min(.10, w * .123);
        for (const x of [(arm - w) / 2, (w - arm) / 2]) box(arm, h * .32, d, x, h * .65);
      }
      for (let i = 0; i < count; i++) box(w * .73 / count, seat * .19, d * .76,
        (i + .5 - count / 2) * w * .75 / count, seat * 1.04, -d * .045, 0xa4b8ae);
      break;
    }
    case "bed":
      box(w, h * .39, d, 0, h * .37, 0, timber);
      box(w * .95, h * .35, d * .92, 0, h * .73);
      box(w, h * .79, d * .055, 0, h * .605, d * .472, timber);
      for (const x of [-w * .22, w * .22]) box(w * .35, h * .1, d * .20, x, h * .95, d * .27, 0xf4eee7);
      break;
    case "round table":
      tableTop();
      oval(Math.min(.1, w * .16), h - .04, Math.min(.1, d * .16), 0, (h - .04) / 2, 0, timber);
      oval(w * .52, .035, d * .52);
      break;
    case "side table":
      if (item.tabletop === "round") {
        tableTop();
        oval(Math.min(.09, w * .16), h - .04, Math.min(.09, d * .16));
        oval(w * .55, .035, d * .55);
      } else {
        legs(w, d, h * .30);
        box(w * .96, h * .66, d * .96, 0, h * .63);
        box(w, .028, d, 0, h - .014);
        box(w * .85, h * .22, .018, 0, h * .77, -d * .481, 0xac805b);
        box(w * .20, .012, .021, 0, h * .77, -d / 2, dark);
      }
      break;
    case "desk": {
      const support = Math.min(.05, w * .08, d * .12);
      const top = Math.min(.04, h * .08);
      box(w, top, d, 0, h - top / 2);
      for (const z of [-(d - support) * .44, (d - support) * .44]) {
        box(support, h - top, support, -w * .44, (h - top) / 2, z);
      }
      const drawers = w * .26;
      const centre = w * .35;
      box(drawers, h - top, d * .89, centre, (h - top) / 2, d * .015);
      for (const y of [h * .27, h * .53, h * .79]) {
        box(drawers * .94, h * .245, .012, centre, y, -d * .434, 0xad8057);
        box(drawers * .38, .014, .015, centre, y + h * .055, -d * .449, dark);
      }
      break;
    }
    case "dining table":
    case "coffee table":
    case "table":
      if (item.tabletop === "capsule") {
        tableTop();
        legs(w * .75, d * .75, h - .04);
      } else {
        box(w, .045, d, 0, h - .0225);
        legs(w, d, h - .045);
      }
      break;
    case "cabinet": {
      if (!item.casework) {
        box(w, h, d);
        break;
      }
      const counter = Math.min(.03, h * .08);
      const toe = Math.min(.085, h * .16);
      const cuts = item.casework.cuts.map(cut => ({ kind: cut.kind, x0: cut.minX / 1000, x1: cut.maxX / 1000,
        z0: -cut.maxY / 1000, z1: -cut.minY / 1000 }));
      const breaks = [...new Set([-w / 2, w / 2, ...cuts.flatMap(cut => [cut.x0, cut.x1])])].sort((a, b) => a - b);
      for (let i = 1; i < breaks.length; i++) {
        const x0 = breaks[i - 1];
        const x1 = breaks[i];
        const x = (x0 + x1) / 2;
        const span = x1 - x0;
        if (span < .003) continue;
        const cut = cuts.find(gap => x > gap.x0 && x < gap.x1);
        if (cut?.kind === "range") continue;
        const sink = cut?.kind === "kitchen sink";
        const body = h - counter - toe - (sink ? Math.min(.19, h * .25) : 0);
        box(span, toe, d * .88, x, toe / 2, d * .06, dark);
        box(span, body, d * .98, x, toe + body / 2, d * .01);
        const surfaces = cut ? [[-d / 2, cut.z0], [cut.z1, d / 2]] : [[-d / 2, d / 2]];
        for (const [z0, z1] of surfaces) {
          if (z1 - z0 > .003) box(span, counter, z1 - z0, x, h - counter / 2, (z0 + z1) / 2, 0xb7b2a3);
        }
        const doors = Math.max(1, Math.round(span / .56));
        for (let door = 0; door < doors; door++) {
          const panel = span / doors;
          const center = x0 + panel * (door + .5);
          const panelHeight = h - toe - counter - .006;
          box(panel * .98, panelHeight, .018, center, toe + panelHeight / 2, -d / 2 + .009, 0x937554);
          box(Math.min(panel * .32, .15), .014, .018, center, h - counter - .068, -d / 2, dark);
        }
      }
      break;
    }
    default:
      box(w, kind === "column" ? wallHeight : h, d);
  }
  return meshes;
}
