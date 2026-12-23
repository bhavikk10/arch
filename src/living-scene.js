import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { pathBounds } from "./drawing-figures.js";
import { detectOpenings } from "./openings.js";
import { roomBoxUV, surfaceMaterial } from "./surface-textures.js";

const metres = value => value / 1000;
const horizontalScans = new Set(["ash", "blackOak", "bamboo", "europeanWalnut", "cherry"]);
const timber = 0x98714e;
const satinMetal = { label: "Satin blackened metal", color: 0x342d26, roughness: .36, metalness: .76 };
const warmLight = [1, .75, .49];

function material(name, finish = {}, defaults = {}) {
  return new THREE.MeshStandardMaterial({
    name: finish.label ? `${name} · ${finish.label}` : name,
    color: finish.color ?? defaults.color ?? 0xf4eee4,
    ...surfaceMaterial(finish.map, { colorMap: finish.colorMap !== false, normalStrength: finish.normalStrength }),
    roughness: finish.roughness ?? defaults.roughness ?? .78,
    metalness: finish.metalness ?? defaults.metalness ?? 0
  });
}

function grainUV(geometry, finish, position, direction) {
  if (!finish?.map) return;
  roomBoxUV(geometry, finish.map, position);
  const grain = finish.grain === true ? direction : finish.grain;
  if (!["horizontal", "vertical"].includes(grain) || (grain === "horizontal") === horizontalScans.has(finish.map)) return;
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), -uv.getX(i));
}

function addMesh(root, name, geometry, surface, position, pickables) {
  const mesh = new THREE.Mesh(geometry, surface);
  mesh.name = name;
  mesh.position.set(...position);
  mesh.castShadow = mesh.receiveShadow = true;
  if (pickables) {
    mesh.userData = { ...root.userData, color: surface.color.getHex() };
    pickables.push(mesh);
  }
  root.add(mesh);
  return mesh;
}

function componentBox(root, pickables) {
  return (name, width, height, depth, x, y, z, surface, finish, radius = 0, grain = "horizontal") => {
    if (Math.min(width, height, depth) < .001) return;
    const geometry = radius > 0 ? new RoundedBoxGeometry(width, height, depth, 2, radius)
      : new THREE.BoxGeometry(width, height, depth);
    grainUV(geometry, finish, [x + root.position.x, y + root.position.y, z + root.position.z], grain);
    return addMesh(root, name, geometry, surface, [x, y, z], pickables);
  };
}

function television(box, { width, height, depth }, cabinetMount) {
  const chassis = material("Powder-coated display casing", { color: 0x222326, roughness: .36, metalness: .20 });
  const frame = material("Anodized display bezel", { color: 0x202124, roughness: .24, metalness: .56 });
  const glass = new THREE.MeshPhysicalMaterial({ name: "Low-reflection display glass", color: 0x161a20,
    roughness: .31, metalness: .08, clearcoat: .36, clearcoatRoughness: .31 });
  const mount = material("Steel VESA mount", satinMetal);
  const bezel = Math.min(.007, height * .018);
  const face = Math.min(.005, depth * .16);
  const rimDepth = Math.min(.019, depth * .36);
  const mountDepth = (depth - rimDepth - face) * .65;
  const bracketHeight = height * .52;
  if (cabinetMount) {
    for (const x of [-width * .31, width * .31]) {
      box("TV stand foot", width * .061, .026, depth * 2.3, x, .013, depth * 1.15, mount, null, .002);
    }
  } else {
    box("VESA wall plate", width * .40, bracketHeight * .85, mountDepth * .28,
      0, height / 2, mountDepth * .14, mount, null, .002);
    for (const x of [-width * .12, width * .12]) {
      box("VESA mounting arm", width * .034, bracketHeight, mountDepth * .76,
        x, height / 2, mountDepth * .62, mount, null, .002);
    }
  }
  const chassisDepth = depth - rimDepth - face - mountDepth;
  box("Display rear electronics housing", width * .79, height * .70, chassisDepth,
    0, height * .47, mountDepth + chassisDepth / 2, chassis, null, .008);
  box("Display aluminum frame", width, height, rimDepth,
    0, height / 2, depth - face - rimDepth / 2, frame, null, .004);
  const screen = box("Display glass", width - 2 * bezel, height - 2 * bezel, face,
    0, height / 2 + bezel * .2, depth - face / 2, glass, null, .003);
  if (screen) screen.castShadow = false;
}

function cabinetUnit(box, { width, height, depth, finish }, layout) {
  const design = layout.conceptId;
  const front = material("Finished cabinet front", finish);
  const outside = material("Cabinet finished ends", finish);
  const inside = material("Cabinet interior", { color: design === "walnut" ? 0x40342d : 0x655b50 });
  const accent = layout.finishes?.accent;
  const hardware = material("Cabinet hardware", accent?.id === "brass" ? { ...satinMetal, ...accent } : satinMetal);
  const capFinish = layout.finishes?.panel ?? finish;
  const cap = capFinish === finish ? outside : material("Cabinet cap", capFinish);
  const board = Math.min(.020, height * .08, depth * .12);
  const top = design === "oak" ? board * 1.44 : board;
  const toe = design === "oak" ? Math.min(.065, height * .18) : 0;
  const cavityHeight = height - top - toe - 2 * board;
  const cavityBottom = toe + board;
  const frontZ = depth - board * 1.3;
  const doorThickness = board * .92;
  const innerW = width - 2 * board;
  const carcassDepth = frontZ - doorThickness / 2;
  const columns = Math.max(2, Math.min(6, Math.round(width / (["linen", "ash"].includes(design) ? .68 : .54))));
  const bay = innerW / columns;
  const openBay = ["walnut", "graphite"].includes(design) && columns > 2 ? Math.floor(columns / 2) : -1;
  const seam = Math.min(.003, bay * .025);

  if (toe) box("Recessed cabinet plinth", width - board * 4, toe, depth - board * 4,
    0, toe / 2, depth / 2 - board / 2, inside, null, .003);
  box(design === "oak" ? "Thick cabinet top cap" : "Cabinet cap", width, top, depth,
    0, height - top / 2, depth / 2, cap, capFinish, .004);
  box("Cabinet base board", width, board, carcassDepth,
    0, toe + board / 2, carcassDepth / 2, outside, finish, .002);
  box("Cabinet rear panel", innerW, height - top - toe - board, board,
    0, (height - top + toe + board) / 2, board / 2, inside);
  for (const side of [-1, 1]) {
    box("Finished cabinet end", board, height - top - toe, depth,
      side * (width - board) / 2, (height - top + toe) / 2, depth / 2, outside, finish, .003, "vertical");
  }
  for (let i = 0; i < columns; i++) {
    const x = (i + .5 - columns / 2) * bay;
    const lower = cavityBottom + seam;
    const upper = cavityBottom + cavityHeight + board - seam;
    const panelHeight = upper - lower;
    const panelW = bay - 2 * seam;
    if (i) box("Cabinet internal divider", board, cavityHeight, carcassDepth - board,
      x - bay / 2, cavityBottom + cavityHeight / 2, (carcassDepth + board) / 2, inside);
    if (i === openBay) {
      box("Open media equipment shelf", panelW, board, carcassDepth - board,
        x, cavityBottom + cavityHeight * .52, (carcassDepth + board) / 2, outside, finish, .003);
      continue;
    }
    const split = design === "linen" && columns > 2 && (i === 0 || i === columns - 1);
    const panels = split ? [[lower, lower + panelHeight * .55 - seam], [lower + panelHeight * .55 + seam, upper]]
      : [[lower, upper]];
    for (const [bottom, topOfPanel] of panels) {
      box(split ? "Stacked drawer front" : "Slab door front", panelW, topOfPanel - bottom, doorThickness,
        x, (bottom + topOfPanel) / 2, frontZ, front, finish, .002, design === "linen" ? "vertical" : "horizontal");
      const pullWidth = Math.min(design === "linen" ? .075 : .15, panelW * .54);
      const pullDepth = Math.min(.009, board * .48);
      box(design === "linen" ? "Edge tab pull" : "Recessed channel pull", pullWidth, Math.min(.011, (topOfPanel - bottom) * .14),
        pullDepth, x, topOfPanel - Math.min(.025, (topOfPanel - bottom) * .22), frontZ + doorThickness / 2 + pullDepth / 2,
        hardware, null, .002);
    }
  }
}

function lightMarker(root, name, source, { power, size, direction }, color = warmLight) {
  const marker = new THREE.Group();
  marker.name = name;
  marker.position.set(...source);
  marker.userData.interiorLight = { power, color, size, direction };
  root.add(marker);
}

function shelfWash(root, box, width, depth) {
  const luminous = new THREE.MeshStandardMaterial({ name: "Warm shelf diffuser", color: 0xffedcf,
    emissive: 0xffb55f, emissiveIntensity: 1.8, roughness: .48 });
  const strip = box("Inset warm shelf diffuser", width * .80, .003, Math.min(.015, depth * .14),
    0, .0015, depth * .24, luminous, null, .001);
  if (strip) strip.castShadow = false;
  lightMarker(root, "Shelf LED wall wash", [0, -.018, depth * .24],
    { power: Math.min(20, width * 9), size: Math.max(.12, width * .56), direction: [0, -.95, -.31] });
}

function renderComponent(root, pickables, component, layout) {
  const { kind, name, finish } = component;
  const dims = { width: metres(component.width), height: metres(component.height), depth: metres(component.depth), finish };
  const { width, height, depth } = dims;
  const box = componentBox(root, pickables);
  if (kind === "screen") return television(box, dims, layout.candidate?.mount === "cabinet");
  if (kind === "cabinet") return cabinetUnit(box, dims, layout);
  const surface = material(name, finish);
  box(name, width, height, depth, 0, height / 2, depth / 2, surface, finish, kind === "shelf" ? .004 : .002,
    kind === "shelf" ? "horizontal" : "vertical");
  if (kind === "shelf" && layout.conceptId === "walnut" && height >= .022) shelfWash(root, box, width, depth);
}

function styleCabinet(root, layout, offsetSign) {
  const cabinets = layout.components.filter(part => part.kind === "cabinet" && part.width >= 550 && part.depth >= 220)
    .sort((a, b) => a.offset - b.offset);
  if (!cabinets.length) return;
  const placement = (cabinet, fraction, halfWidth, height) => {
    const offset = cabinet.offset + cabinet.width * fraction;
    const elevation = cabinet.bottom + cabinet.height;
    const depth = cabinet.projection + cabinet.depth - Math.min(125, cabinet.depth * .32);
    const blocked = layout.components.some(part => part !== cabinet
      && Math.abs(part.offset - offset) <= part.width / 2 + halfWidth && part.bottom < elevation + height
      && part.bottom + part.height > elevation && part.projection + part.depth > depth - 75);
    if (!blocked) return [metres(offset * offsetSign), metres(elevation), metres(depth)];
  };
  const styling = new THREE.Group();
  styling.name = "Living-room styling";
  const books = placement(cabinets[0], -.27, 125, 68);
  if (books) {
    const [bookX, elevation, z] = books;
    const coverColors = layout.conceptId === "walnut" ? [0xc6b49a, 0x5a615e] : [0x777766, 0xc0a386];
    const pages = material("Book pages", { color: 0xd8d0bb });
    const box = componentBox(styling);
    coverColors.forEach((color, index) => {
      const cover = material("Linen book cover", { color });
      const x = bookX + (index * .015 - .007);
      const y = elevation + index * .029;
      const w = .225 - index * .026;
      for (const cap of [.002, .024]) box("Book cover", w, .004, .151, x, y + cap, z, cover, null, .001);
      box("Book spine", w, .023, .005, x, y + .013, z + .070, cover, null, .001);
      box("Book page block", w - .007, .019, .143, x, y + .013, z - .001, pages);
    });
  }
  const vase = placement(cabinets.at(-1), .29, 72, 193);
  if (vase) {
    const profile = [[0, 0], [.036, 0], [.047, .010], [.058, .042], [.060, .071], [.050, .107],
      [.032, .134], [.025, .162], [.025, .182], [.019, .182], [.019, .160], [.023, .132],
      [.039, .102], [.049, .068], [.047, .044], [.032, .010], [0, .010]];
    const geometry = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 40);
    const glaze = material("Handmade glazed ceramic", { color: layout.conceptId === "linen" ? 0x88776a : 0xbc9e7d, roughness: .40 });
    addMesh(styling, "Ceramic bud vase", geometry, glaze, vase);
  }
  if (styling.children.length) root.add(styling);
}

// Layout coordinates are in CAD millimetres. Positive local Z points into the room.
export function buildLivingScene(layout, project) {
  const root = new THREE.Group();
  const pickables = [];
  if (!layout?.components?.length) return { root, pickables };
  const [x, z] = project(...layout.point);
  const projectedAxis = ([dx, dy]) => {
    const [px, pz] = project(layout.point[0] + dx, layout.point[1] + dy);
    return new THREE.Vector2(px - x, pz - z).normalize();
  };
  const normal = projectedAxis(layout.normal);
  const tangent = projectedAxis(layout.tangent);
  const offsetSign = Math.sign(tangent.dot(new THREE.Vector2(normal.y, -normal.x))) || 1;
  root.name = layout.name ? `Living media wall · ${layout.name}` : "Living media wall";
  root.position.set(x, 0, z);
  root.rotation.y = Math.atan2(normal.x, normal.y);
  for (const component of layout.components) {
    const { id, name, finish } = component;
    const part = new THREE.Group();
    part.name = name;
    part.position.set(metres(component.offset * offsetSign), metres(component.bottom), metres(component.projection));
    part.userData = { id, componentId: id, objectLabel: name, conceptZone: component.conceptZone ?? "Living room",
      pathId: component.pathId, finishId: finish?.id, finishLabel: finish?.label,
      mount: layout.candidate?.mount, sourceIds: component.sourceIds ?? layout.candidate?.sourceIds, concept: true,
      objectDimensions: [component.width, component.height, component.depth] };
    renderComponent(part, pickables, component, layout);
    root.add(part);
  }
  styleCabinet(root, layout, offsetSign);
  root.updateMatrixWorld(true);
  return { root, pickables };
}

const stylingColors = {
  oak: { rug: 0xb9ad96, binding: 0x968776, frame: 0x6c5844, paper: 0xe0cab3, dark: 0x6e715f, warm: 0xa67659 },
  linen: { rug: 0xc4bcb0, binding: 0xa59d90, frame: 0x928575, paper: 0xe5ded0, dark: 0x7f8681, warm: 0xb59783 },
  walnut: { rug: 0x948778, binding: 0x6e6054, frame: 0x504039, paper: 0xd8c0a5, dark: 0x504941, warm: 0x91684f }
};
const shift = ([x, y], [u, v], distance) => [x + u * distance, y + v * distance];
const subtract = ([ax, ay], [bx, by]) => [ax - bx, ay - by];
const dot = ([ax, ay], [bx, by]) => ax * bx + ay * by;
const itemCenter = item => item.modelCenter ?? [(item.bounds.minX + item.bounds.maxX) / 2, (item.bounds.minY + item.bounds.maxY) / 2];
const boundsCorners = ({ minX, minY, maxX, maxY }) => [[minX, minY], [minX, maxY], [maxX, minY], [maxX, maxY]];
const textiles = { map: "linen", colorMap: false, roughness: .93 };

function stylingOpenings(drawing, room) {
  const raw = drawing.paths.filter(path => /door|swing|glaz|window|win[-_ ]?cill/i.test(path.layer ?? "")).map(pathBounds);
  const modeled = detectOpenings(drawing).map(opening => opening.bounds);
  const marked = (room.openings ?? []).map(({ center: [x, y] }) =>
    ({ minX: x - 280, minY: y - 280, maxX: x + 280, maxY: y + 280 }));
  return [...raw, ...modeled, ...marked];
}

function wallForArt(sofa, forward, width, room, paths, openings) {
  let best;
  for (const path of paths) {
    if (path.role !== "wall") continue;
    for (const [index, a] of path.points.slice(0, path.closed ? undefined : -1).entries()) {
      const b = path.points[(index + 1) % path.points.length];
      const delta = subtract(b, a);
      const length = Math.hypot(...delta);
      if (length < width + 270) continue;
      const tangent = delta.map(value => value / length);
      let normal = [-tangent[1], tangent[0]];
      if (dot(normal, forward) < 0) normal = normal.map(value => -value);
      if (dot(normal, forward) < .97) continue;
      const along = dot(subtract(itemCenter(sofa), a), tangent);
      const span = width / 2 + 110;
      if (along < span || along > length - span) continue;
      const point = shift(a, tangent, along);
      const distance = dot(subtract(itemCenter(sofa), point), normal);
      if (distance < sofa.size.depth * .23 || distance > sofa.size.depth / 2 + 410 || distance >= (best?.distance ?? Infinity)) continue;
      if ([-span, 0, span].some(x => !room.contains(shift(shift(point, tangent, x), normal, 135)))) continue;
      const obscured = openings.some(bounds => {
        const relative = boundsCorners(bounds).map(corner => subtract(corner, point));
        return [-1, 1].every(sign => relative.some(offset => dot(tangent, offset) * sign < span)
          && relative.some(offset => dot(normal, offset) * sign < 120));
      });
      if (!obscured) best = { point, normal, distance, pathId: path.id };
    }
  }
  return best;
}

function framedRelief(root, sofa, width, height, support, colors, project) {
  const art = new THREE.Group();
  art.name = "Framed woven relief";
  art.userData = { wallPathId: support.pathId, arrangedFor: sofa.id, styling: true };
  const [x, z] = project(...support.point);
  const [nx, nz] = project(...shift(support.point, support.normal, 100));
  art.position.set(x, height, z);
  art.rotation.y = Math.atan2(nx - x, nz - z);
  const w = metres(width);
  const h = w * .55;
  const box = componentBox(art);
  const frame = material("Satin hardwood picture frame", { color: colors.frame });
  const matte = { ...textiles, color: colors.paper, normalStrength: .14 };
  const canvas = material("Linen relief ground", matte);
  box("Beveled hardwood frame", w, h, .036, 0, 0, .020, frame, null, .004);
  box("Inset linen ground", w - .052, h - .052, .006, 0, 0, .039, canvas, matte, .002);
  const depth = .043;
  const addLayer = (name, outline, color, z) => {
    const finish = { ...textiles, color, normalStrength: .12 };
    const geometry = new THREE.ShapeGeometry(outline, 24).scale(w, h, 1);
    grainUV(geometry, finish, [0, 0, 0], "vertical");
    addMesh(art, name, geometry, material(name, finish), [0, 0, depth + z]);
  };
  const low = new THREE.Shape();
  low.moveTo(-.387, -.275);
  low.bezierCurveTo(-.215, .045, -.015, .205, .333, .220);
  low.bezierCurveTo(.072, .052, -.047, -.143, -.086, -.295);
  low.lineTo(-.37, -.295);
  low.closePath();
  addLayer("Olive-gray woven contour", low, colors.dark, .001);
  const high = new THREE.Shape();
  high.moveTo(-.208, -.272);
  high.bezierCurveTo(-.071, -.034, .142, .089, .352, .065);
  high.bezierCurveTo(.216, .015, .128, -.118, .119, -.244);
  high.lineTo(-.161, -.299);
  high.closePath();
  addLayer("Clay woven contour", high, colors.warm, .002);
  root.add(art);
}

function rugFootprint(sofa, table, tangent, forward, room, openings) {
  const origin = itemCenter(sofa);
  const local = points => points.map(point => {
    const offset = subtract(point, origin);
    return [dot(tangent, offset), dot(forward, offset)];
  });
  const corners = local(boundsCorners(table.bounds));
  const extents = axis => corners.map(point => point[axis]);
  const rear = sofa.size.depth * .18;
  const left = Math.min(-sofa.size.width * .50, Math.min(...extents(0)) - 210);
  const right = Math.max(sofa.size.width * .50, Math.max(...extents(0)) + 210);
  const range = [Math.min(...extents(1)), Math.max(...extents(1))];
  if (range[1] > 2600 || range[0] < rear - 100) return;
  const blockers = openings.map(bounds => local(boundsCorners(bounds)));
  for (const margin of [320, 220, 125]) {
    const front = range[1] + margin;
    const center = [(left + right) / 2, (rear + front) / 2];
    const inside = [left, center[0], right].every(x => [rear, center[1], front].every(y =>
      room.contains(shift(shift(origin, tangent, x), forward, y))));
    const blocked = blockers.some(points => points.some(([x]) => x > left) && points.some(([x]) => x < right)
      && points.some(([, y]) => y > rear) && points.some(([, y]) => y < front));
    if (inside && !blocked) return { center: shift(shift(origin, tangent, center[0]), forward, center[1]),
      width: metres(right - left), depth: metres(front - rear) };
  }
}

function addRug(root, footprint, angle, colors, project) {
  const { center, width, depth } = footprint;
  const rug = new THREE.Group();
  rug.name = "Bound woven area rug";
  rug.userData.styling = true;
  const [x, z] = project(...center);
  rug.position.set(x, .002, z);
  rug.rotation.y = angle;
  function layer(name, halfWidth, halfDepth, edge, thickness, bottom, color) {
    const shape = new THREE.Shape();
    shape.moveTo(-halfWidth + edge, -halfDepth);
    shape.lineTo(halfWidth - edge, -halfDepth);
    shape.quadraticCurveTo(halfWidth, -halfDepth, halfWidth, -halfDepth + edge);
    shape.lineTo(halfWidth, halfDepth - edge);
    shape.quadraticCurveTo(halfWidth, halfDepth, halfWidth - edge, halfDepth);
    shape.lineTo(-halfWidth + edge, halfDepth);
    shape.quadraticCurveTo(-halfWidth, halfDepth, -halfWidth, halfDepth - edge);
    shape.lineTo(-halfWidth, -halfDepth + edge);
    shape.quadraticCurveTo(-halfWidth, -halfDepth, -halfWidth + edge, -halfDepth);
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 8 });
    geometry.rotateX(-Math.PI / 2);
    geometry.clearGroups();
    const finish = { ...textiles, color, normalStrength: .30 };
    grainUV(geometry, finish, [0, 0, 0], "horizontal");
    addMesh(rug, name, geometry, material(name, finish), [0, bottom, 0]);
  }
  layer("Stitched edge binding", width / 2, depth / 2, .052, .005, 0, colors.binding);
  layer("Tight woven rug field", width / 2 - .021, depth / 2 - .021, .035, .0035, .005, colors.rug);
  root.add(rug);
}

export function buildLivingStyling(layout, room, drawing, project) {
  const root = new THREE.Group();
  root.name = "Living seating-area styling";
  if (!layout || !room?.contains || !drawing?.items || !drawing.paths) return root;
  const items = drawing.items.filter(item => item.bounds && room.contains(itemCenter(item)));
  const sofas = items.filter(item => item.kind === "sofa" && item.size?.width >= 1100 && item.size?.depth > 0
    && Number.isFinite(item.angle))
    .sort((a, b) => b.size.width - a.size.width);
  if (!sofas.length) return root;
  const styleId = { graphite: "walnut", ash: "linen" }[layout.conceptId] ?? layout.conceptId;
  const colors = stylingColors[styleId] ?? stylingColors.oak;
  const openings = stylingOpenings(drawing, room);
  let rugAdded = items.some(item => item.kind === "rug");
  let artAdded = items.some(item => item.kind === "artwork");
  for (const sofa of sofas) {
    const angle = THREE.MathUtils.degToRad(sofa.angle);
    const tangent = [Math.cos(angle), Math.sin(angle)];
    const forward = [-Math.sin(angle), Math.cos(angle)];
    if (!artAdded) {
      const width = Math.min(1250, sofa.size.width * .61);
      const ceiling = layout.wallHeight ?? 2600;
      const height = Math.min(1510, ceiling - 150 - width * .275);
      const support = height - width * .275 >= 980 && wallForArt(sofa, forward, width, room, drawing.paths, openings);
      if (support) {
        framedRelief(root, sofa, width, metres(height), support, colors, project);
        artAdded = true;
      }
    }
    if (!rugAdded) {
      const tables = items.filter(item => item.kind === "coffee table")
        .map(table => ({ table, offset: subtract(itemCenter(table), itemCenter(sofa)) }))
        .filter(({ offset }) => dot(forward, offset) > 500 && dot(forward, offset) < 1950
          && Math.abs(dot(tangent, offset)) < sofa.size.width * .42)
        .sort((a, b) => Math.hypot(...a.offset) - Math.hypot(...b.offset));
      for (const { table } of tables) {
        const footprint = rugFootprint(sofa, table, tangent, forward, room, openings);
        if (!footprint) continue;
        addRug(root, footprint, angle, colors, project);
        rugAdded = true;
        break;
      }
    }
    if (artAdded && rugAdded) break;
  }
  return root;
}

const textileName = /fabric|upholster|linen|pillow|cushion|leather|velvet|\bsage\b|\bseat\b/i;
const frameName = /\b(?:legs?|feet|frame|base|steel|metal|walnut|timber|oak)\b/i;
const tabletopName = /\b(?:tabletop|table top|table surface|countertop)\b/i;
const seating = new Set(["sofa", "chair", "armchair", "bench", "chaise"]);
const solidTableAssets = new Set(["modern_coffee_table_01", "coffee_table_round_01", "side_table_01"]);
const cabinetAssets = /cabinet|wardrobe|sideboard|storage|carcass|drawers?/i;

function finishSlot(object, surface, asset, kind) {
  if (object.userData.finishSlot) return object.userData.finishSlot;
  const name = `${surface.name} ${object.name}`.replace(/[_-]/g, " ");
  if (seating.has(kind)) {
    if (!asset) return object.userData.color === timber ? "legs" : "textile";
    if (textileName.test(name) || asset === "sofa_03" && !/fringe/i.test(name) ||
        asset === "interior_25866" && surface.name === "soft") return "textile";
    if (frameName.test(name) && asset !== "sofa_02") return "legs";
  }
  if (kind?.includes("table") || kind === "desk") {
    if (!asset) {
      if (object.userData.color === timber) {
        object.geometry.computeBoundingBox();
        const { min, max } = object.geometry.boundingBox;
        if (max.y - min.y > Math.min(max.x - min.x, max.z - min.z)) return "legs";
      }
      if (object.userData.color !== 0x303534) return "tabletop";
    }
    if (tabletopName.test(name)) return "tabletop";
    if (frameName.test(name)) return "legs";
    if (solidTableAssets.has(asset)) return "tabletop";
  }
  if (kind === "cabinet" && (asset ? cabinetAssets.test(name) : object.userData.color === timber)) return "tabletop";
}

export function livingFinishSlots(root, { kind } = {}) {
  const slots = new Set();
  const asset = root.userData.assetId;
  root.traverse(object => {
    if (!object.isMesh) return;
    for (const surface of Array.isArray(object.material) ? object.material : [object.material]) {
      const slot = finishSlot(object, surface, asset, kind);
      if (slot) slots.add(slot);
    }
  });
  return slots;
}

export function applyLivingObjectFinishes(root, slots, { kind } = {}) {
  if (!slots) return;
  const asset = root.userData.assetId;
  const unused = new Set();
  const used = new Set();
  const variants = new Map();
  root.traverse(object => {
    if (!object.isMesh) return;
    let uvFinish;
    const replace = original => {
      const slot = finishSlot(object, original, asset, kind);
      const finish = slots[slot] ?? (slot === "textile" ? slots.upholstery : slot === "tabletop" ? slots.tables : undefined);
      if (!finish || typeof finish !== "object" || finish.id === "original") {
        used.add(original);
        return original;
      }
      const variantKey = asset ? original : finish;
      if (!variants.has(variantKey)) {
        const woven = slot === "textile" && !asset && !finish.map;
        const surface = woven ? { ...finish, map: "linen", colorMap: false, normalStrength: .20 } : finish;
        const variant = material(slot === "textile" ? "Living upholstery" : "Living furniture finish", surface,
          { roughness: slot === "textile" ? .9 : .68 });
        if (asset && !finish.map && slot === "textile") {
          variant.normalMap = original.normalMap;
          variant.roughnessMap = original.roughnessMap;
          if (original.normalScale) variant.normalScale.copy(original.normalScale);
        }
        variants.set(variantKey, { surface, material: variant });
      }
      unused.add(original);
      const variant = variants.get(variantKey);
      uvFinish = variant.surface;
      return variant.material;
    };
    if (Array.isArray(object.material)) object.material = object.material.map(replace);
    else {
      object.material = replace(object.material);
      if (uvFinish) object.userData.color = object.material.color.getHex();
    }
    // Schematic parts are generated in metres. Imported meshes keep their authored UVs.
    if (!asset && uvFinish && object.geometry.getAttribute("uv")) {
      grainUV(object.geometry, uvFinish, object.position.toArray(), "vertical");
    }
  });
  for (const original of unused) if (!used.has(original)) original.dispose();
}
