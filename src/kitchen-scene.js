import * as THREE from "three";
import { roomBoxUV, surfaceMaterial } from "./surface-textures.js";
import { premiumSurfaces } from "./premium-materials.js";
import { frontReveal, upperFront as measuredUpperFront } from "./kitchen-takeoff.js";

function roundedOutline(bounds, inset, radius, project) {
  const { minX, minY, maxX, maxY } = bounds;
  const corners = [[maxX - inset - radius, maxY - inset - radius], [minX + inset + radius, maxY - inset - radius],
    [minX + inset + radius, minY + inset + radius], [maxX - inset - radius, minY + inset + radius]];
  return corners.flatMap(([x, y], index) => Array.from({ length: 7 }, (_, step) => {
    const angle = (index + step / 6) * Math.PI / 2;
    const [px, z] = project(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
    return new THREE.Vector2(px, -z);
  }));
}

function rectangle({ minX, minY, maxX, maxY }, project) {
  return [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]].map(point => {
    const [x, z] = project(...point);
    return new THREE.Vector2(x, -z);
  });
}

export function addKitchen(group, project, stage, wallHeight) {
  const { layout, finishes, grain, maps, baseFinish, upperFinish } = stage;
  const timber = maps.end;
  const frontTexture = baseFinish.map;
  const makeFront = (finish, name) => new THREE.MeshStandardMaterial({
    name: finish.label ? `${name} · ${finish.label}` : name, color: finish.color,
    ...surfaceMaterial(finish.map, finish.grain ? {} : { colorMap: false, normalStrength: .055 }), roughness: finish.grain ? .82 : .65
  });
  const front = makeFront(baseFinish, "Cabinet front");
  const upperFront = upperFinish === baseFinish ? front : makeFront(upperFinish, "Upper cabinet front");
  const customFronts = new Map();
  const panel = timber ? new THREE.MeshStandardMaterial({ name: "Cabinet end panel",
    color: grain ? premiumSurfaces[timber]?.color ?? 0xfffaf3 : 0xded3c9,
    ...surfaceMaterial(timber), roughness: .80 }) : front;
  const upperPanel = upperFinish.id ? upperFront : panel;
  const upperPanelMap = upperFinish.id ? upperFinish.map : timber ?? maps.front;
  const body = new THREE.MeshStandardMaterial({ name: "Cabinet carcass", color: finishes.carcass, roughness: .62 });
  const stone = new THREE.MeshStandardMaterial({ name: "Kitchen worktop", color: finishes.counter,
    ...surfaceMaterial(maps.worktop), roughness: .78 });
  const metal = new THREE.MeshStandardMaterial({ name: "Satin cabinet hardware", color: finishes.handle, roughness: .32, metalness: .76 });
  const steel = new THREE.MeshStandardMaterial({ name: "Brushed stainless steel", color: 0xd1d6d7, roughness: .30, metalness: .88 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x262b2b, roughness: .28 });
  const tile = new THREE.MeshStandardMaterial({ name: "Kitchen backsplash", color: 0xfffcf7, ...surfaceMaterial(maps.backsplash) });
  const glass = new THREE.MeshStandardMaterial({ name: "Smoked cupboard glass", color: 0x818981, roughness: .15,
    opacity: .48, transparent: true });
  const selectable = [];

  function addMesh(name, geometry, material) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  function box(name, minX, minY, maxX, maxY, base, top, material, texture) {
    if (maxX - minX < 1 || maxY - minY < 1 || top - base < 1) return;
    const geometry = new THREE.BoxGeometry((maxX - minX) / 1000, (top - base) / 1000, (maxY - minY) / 1000);
    const [x, z] = project((minX + maxX) / 2, (minY + maxY) / 2);
    const position = [x, (base + top) / 2000, z];
    roomBoxUV(geometry, texture, position);
    const mesh = addMesh(name, geometry, material);
    mesh.position.set(...position);
    return mesh;
  }

  function slab(name, outline, holes, base, height, material, texture) {
    const shape = new THREE.Shape(outline);
    shape.holes = holes.map(hole => new THREE.Path(hole));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: height / 1000, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, base / 1000, 0);
    roomBoxUV(geometry, texture);
    return addMesh(name, geometry, material);
  }

  function bar(name, from, to, radius, material) {
    const start = new THREE.Vector3(...from);
    const end = new THREE.Vector3(...to);
    const axis = end.clone().sub(start);
    const mesh = addMesh(name, new THREE.CylinderGeometry(radius, radius, axis.length(), 16), material);
    mesh.position.copy(start).addScaledVector(axis, .5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
  }

  function pull(x, y, height, facing, length = 144) {
    const [baseX, centerZ] = project(x, y);
    const px = baseX + facing * .028;
    const py = height / 1000;
    const half = length / 2000;
    for (const end of [-1, 1]) {
      const z = centerZ + end * (half - .011);
      bar("Pull mounting post", [baseX, py, z], [px, py, z], .0042, metal);
    }
    bar("Pull handle", [px, py, centerZ - half], [px, py, centerZ + half], .0054, metal);
  }

  function uprightPull(x, y, height, facing, length, material) {
    const [baseX, z] = project(x, y);
    const px = baseX + facing * .027;
    const py = height / 1000;
    const half = length / 2000;
    for (const end of [-1, 1]) {
      const gripHeight = py + end * (half - .014);
      bar("Pull mounting post", [baseX, gripHeight, z], [px, gripHeight, z], .0045, material);
    }
    bar("Pull handle", [px, py - half, z], [px, py + half, z], .006, material);
  }

  function markSink(mesh) {
    if (!mesh) return;
    mesh.userData = { id: layout.sink.id, color: steel.color.getHex() };
    selectable.push(mesh);
  }

  function addSink(bounds, side, top) {
    const { minX, minY, maxX, maxY } = bounds;
    const divide = (minY + maxY) / 2;
    const bowls = [{ minX, maxX, minY, maxY: divide }, { minX, maxX, minY: divide, maxY }];
    const outer = roundedOutline(bounds, 0, 12, project);
    const bowlOpenings = bowls.map(bowl => roundedOutline(bowl, 24, 44, project));
    slab("Stainless sink lip and divider", outer, bowlOpenings, top, 3, steel);

    for (const bowl of bowls) {
      const rings = [[24, 44, top + 3], [27, 45, top - 1], [31, 46, top - 11], [45, 51, top - 153],
        [56, 50, top - 170], [66, 46, top - 173]];
      const positions = [];
      const indices = [];
      for (const [inset, radius, height] of rings) {
        for (const point of roundedOutline(bowl, inset, radius, project)) positions.push(point.x, height / 1000, -point.y);
      }
      const ringSize = bowlOpenings[0].length;
      for (let ring = 0; ring < rings.length - 1; ring++) {
        for (let i = 0; i < ringSize; i++) {
          const a = ring * ringSize + i;
          const b = ring * ringSize + (i + 1) % ringSize;
          indices.push(a, b, a + ringSize, b, b + ringSize, a + ringSize);
        }
      }
      const shell = new THREE.BufferGeometry();
      shell.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      shell.setIndex(indices);
      shell.computeVertexNormals();
      addMesh("Pressed stainless basin", shell, steel);
      markSink(slab("Inset sink base", roundedOutline(bowl, 66, 46, project), [], top - 175, 2, steel.clone()));
      const [x, z] = project((minX + maxX) / 2, (bowl.minY + bowl.maxY) / 2);
      bar("Sink drain cup", [x, (top - 173) / 1000, z], [x, (top - 172) / 1000, z], .035, dark);
      const drain = addMesh("Sink drain ring", new THREE.TorusGeometry(.03, .003, 8, 36), steel);
      drain.position.set(x, (top - 170) / 1000, z);
      drain.rotation.x = -Math.PI / 2;
    }

    addTap(bounds, side, top);
  }

  function addTap({ minX, minY, maxX, maxY }, side, top) {
    const tapX = side === "right" ? maxX - 21 : minX + 21;
    const tapY = (minY + maxY) / 2;
    const [x, z] = project(tapX, tapY);
    const reach = Math.min(161, (maxX - minX) * .42);
    const [spoutX] = project(tapX + (side === "right" ? -reach : reach), tapY);
    const height = top / 1000;
    bar("Sink mixer base", [x, height, z], [x, height + .047, z], .026, steel);
    const curve = new THREE.CatmullRomCurve3([[x, height + .03, z], [x, height + .225, z], [x, height + .268, z],
      [(x + spoutX) / 2, height + .322, z], [spoutX, height + .267, z], [spoutX, height + .225, z]]
      .map(point => new THREE.Vector3(...point)));
    addMesh("Sink mixer neck", new THREE.TubeGeometry(curve, 36, .0095, 14, false), steel);
    bar("Sink mixer lever", [x, height + .087, z + .012], [x, height + .115, z + .06], .004, steel);
  }

  function addHob({ x, y, side }, top) {
    const start = group.children.length;
    const back = side === "top";
    const [width, depth] = back ? [300, 220] : [200, 290];
    box("Glass hob", x - width, y - depth, x + width, y + depth, top, top + 7, dark);
    const outline = new THREE.MeshStandardMaterial({ color: 0x6d7171, roughness: .51 });
    for (const xOffset of [-width * .47, width * .47]) {
      for (const yOffset of [-depth * .48, depth * .48]) {
        const radius = xOffset < 0 ? .083 : .067;
        const plate = addMesh("Hob ring", new THREE.TorusGeometry(radius, .0008, 6, 40), outline);
        const [cx, cz] = project(x + xOffset, y + yOffset);
        plate.position.set(cx, (top + 7.6) / 1000, cz);
        plate.rotation.x = -Math.PI / 2;
      }
    }
    for (const mesh of group.children.slice(start)) {
      Object.assign(mesh.userData, { objectId: `part:hob:${side}`, objectLabel: "Cooktop" });
    }
  }

  function cabinetBox(side, name, a, b, near, far, low, high, material, texture) {
    const edge = side === "top" ? layout.envelope.maxY : side === "left" ? layout.envelope.minX : layout.envelope.maxX;
    if (side === "top") return box(name, a, edge - far, b, edge - near, low, high, material, texture);
    if (side === "left") return box(name, edge + near, a, edge + far, b, low, high, material, texture);
    return box(name, edge - far, a, edge - near, b, low, high, material, texture);
  }

  function drawnFront(side, part, low, high, depth, upper = false) {
    const gap = frontReveal;
    const custom = upper && stage.frontFinishes?.[part.id];
    if (custom && !customFronts.has(custom.id)) customFronts.set(custom.id, makeFront(custom, "Upper cabinet front"));
    const faceDepth = upper ? depth : depth - 17;
    const face = cabinetBox(side, `Cabinet ${part.kind}`, part.from + gap, part.to - gap, faceDepth - 19, faceDepth,
      low + gap, high - gap, custom ? customFronts.get(custom.id) : upper ? upperFront : front,
      custom?.map ?? (upper ? upperFinish.map : frontTexture));
    if (!face) return;
    face.userData = { cabinetId: part.id, elevation: part.source, drawnBottomMm: part.drawnLow ?? part.low, drawnTopMm: part.drawnHigh ?? part.high,
      bottomMm: low, topMm: high, cabinetDimensions: [part.to - part.from, high - low, depth],
      finishZone: upper ? "upper" : "base", finishId: custom?.id ?? (upper ? upperFinish : baseFinish).id ?? "scheme" };
    if (upper) Object.assign(face.userData, { depthMm: depth, sourceDepthMm: part.depth, depthBasis: part.depthBasis });
    const center = (part.from + part.to) / 2;
    const grip = upper ? low + 68 : high - 50;
    const length = Math.min(136, (part.to - part.from) * .42);
    if (side !== "top") {
      const x = side === "left" ? layout.envelope.minX + faceDepth : layout.envelope.maxX - faceDepth;
      pull(x, center, grip, side === "left" ? 1 : -1, length);
    } else {
      const [x, z] = project(center, layout.envelope.maxY - faceDepth);
      const half = length / 2000;
      const y = grip / 1000;
      for (const offset of [-half * .82, half * .82]) bar("Pull mounting post", [x + offset, y, z], [x + offset, y, z + .027], .0042, metal);
      bar("Pull handle", [x - half, y, z + .027], [x + half, y, z + .027], .0054, metal);
    }
  }

  const drawnWalls = layout.elevation?.walls ?? {};
  const worktopThickness = layout.elevation?.counter?.thickness ?? 29;
  function drawnBase(side, top) {
    const wall = drawnWalls[side];
    if (!wall?.base.length) return false;
    const activeTop = top - worktopThickness;
    for (const front of wall.base) {
      const ceiling = Math.abs(front.high - (wall.counter.height - wall.counter.thickness)) < 2 ? activeTop : Math.min(front.high, activeTop);
      drawnFront(side, front, front.low, ceiling, layout.depth);
    }
    return true;
  }

  for (const run of layout.runs) {
    const { side, minX, minY, maxX, maxY } = run;
    const sink = layout.sinkRun === side ? layout.sink.bounds : null;
    const top = layout.counterHeight;
    const mouth = side === "left" ? maxX : minX;
    const facing = side === "left" ? 1 : -1;
    const faceX = mouth - facing * 19;
    const panelX = side === "left" ? [faceX - 19, faceX] : [faceX, faceX + 19];
    const wallEdge = side === "left" ? minX : maxX;
    const splashX = side === "left" ? [wallEdge, wallEdge + 8] : [wallEdge - 8, wallEdge];
    box("Ceramic backsplash", splashX[0], minY, splashX[1], maxY, top, top + 535, tile, maps.backsplash);
    const plinth = drawnWalls[side]?.plinth ?? 95;
    box("Recessed plinth", minX + 55, minY + 12, maxX - 55, maxY - 12, 0, plinth, body);
    box("Cabinet carcass", minX + 40, minY + 17, maxX - 40, maxY - 17, plinth, top - (sink ? 180 : worktopThickness + 3), body);
    const [baseX, endX] = side === "left" ? [minX + 8, faceX - 1] : [faceX + 1, maxX - 8];
    for (const y of [minY, maxY - 18]) box("Cabinet finished end", baseX, y, endX, y + 18, plinth, top - worktopThickness, panel, timber ?? frontTexture);
    const count = Math.max(1, Math.round((maxY - minY) / 540));
    const module = (maxY - minY) / count;
    if (!drawnBase(side, top)) for (let index = 0; index < count; index++) {
      const lo = minY + index * module;
      const hi = lo + module;
      const center = (lo + hi) / 2;
      if (!sink && count >= 3 && index % 3 === 1) {
        box("Cabinet drawer", panelX[0], lo + 2, panelX[1], hi - 2, top - 215, top - 34, front, frontTexture);
        box("Cabinet drawer", panelX[0], lo + 2, panelX[1], hi - 2, top - 460, top - 219, front, frontTexture);
        box("Cabinet drawer", panelX[0], lo + 2, panelX[1], hi - 2, 98, top - 464, front, frontTexture);
        for (const offset of [84, 274, 522]) pull(faceX, center, top - offset, facing);
      } else {
        box("Cabinet door", panelX[0], lo + 2, panelX[1], hi - 2, 98, top - 34, front, frontTexture);
        pull(faceX, center, top - 85, facing);
      }
    }
    const sinkStart = group.children.length;
    if (sink && sink.maxX - sink.minX >= 290 && sink.maxY - sink.minY >= 540) {
      slab("Worktop", rectangle(run, project), [roundedOutline(sink, 9, 13, project)], top - worktopThickness, worktopThickness, stone, maps.worktop);
      addSink(sink, side, top);
    } else if (sink) {
      const { minX: x1, minY: y1, maxX: x2, maxY: y2 } = sink;
      slab("Worktop", rectangle(run, project), [rectangle(sink, project)], top - worktopThickness, worktopThickness, stone, maps.worktop);
      markSink(box("Inset sink base", x1, y1, x2, y2, top - 114, top - 105, steel.clone()));
      for (const [a, b, c, d] of [[x1, y1, x1 + 9, y2], [x2 - 9, y1, x2, y2], [x1, y1, x2, y1 + 9], [x1, y2 - 9, x2, y2]]) {
        box("Stainless sink wall", a, b, c, d, top - 105, top + 2, steel);
      }
      addTap(sink, side, top);
    } else box("Worktop", minX, minY, maxX, maxY, top - worktopThickness, top, stone, maps.worktop);
    if (sink) for (const mesh of group.children.slice(sinkStart)) {
      if (mesh.name === "Worktop") continue;
      Object.assign(mesh.userData, { objectId: layout.sink.id, objectLabel: "Sink" });
    }
    if (!drawnWalls[side]?.upper.length && side === "left" && maxY - minY > 1700 && wallHeight > top + 1350 && layout.hob?.side !== side) {
      const start = minY + (maxY - minY) * .48;
      const end = Math.min(start + 1220, maxY - 180);
      box("Proposed overhead cupboard", minX, start, minX + 301, end, top + 565, top + 1220, upperPanel, upperPanelMap);
      for (let n = 0; n < 2; n++) {
        const low = start + (end - start) * n / 2;
        const high = start + (end - start) * (n + 1) / 2;
        box("Overhead cupboard front", minX + 301, low + 2, minX + 319, high - 2, top + 565, top + 1220, upperFront, upperFinish.map);
        pull(minX + 319, (low + high) / 2, top + 617, 1, 112);
      }
    }
    if (layout.hob?.side === side) addHob(layout.hob, top);
  }

  if (layout.topRun) {
    const { minX, minY, maxX, maxY } = layout.topRun;
    const top = layout.counterHeight;
    const left = Math.max(minX, layout.runs.find(run => run.side === "left")?.maxX ?? minX);
    const right = Math.min(maxX, layout.runs.find(run => run.side === "right")?.minX ?? maxX);
    const count = Math.max(1, Math.round((right - left) / 500));
    const module = (right - left) / count;
    const plinth = drawnWalls.top?.plinth ?? 95;
    box("Worktop", left, minY, right, maxY, top - worktopThickness, top, stone, maps.worktop);
    box("Back cabinet plinth", left, minY + 55, right, maxY - 14, 0, plinth, body);
    box("Back cabinet carcass", left, minY + 34, right, maxY - 8, plinth, top - worktopThickness, body);
    if (!drawnBase("top", top)) for (let i = 0; i < count; i++) {
      const x = left + i * module;
      box("Cabinet door", x + 2, minY + 19, x + module - 2, minY + 37, 98, top - 34, front, frontTexture);
      const [cx, cz] = project(x + module / 2, minY + 19);
      const height = (top - 82) / 1000;
      for (const offset of [-.058, .058]) {
        bar("Pull mounting post", [cx + offset, height, cz], [cx + offset, height, cz + .027], .0042, metal);
      }
      bar("Pull handle", [cx - .069, height, cz + .027], [cx + .069, height, cz + .027], .0054, metal);
    }
    if (layout.hob?.side === "top") {
      addHob(layout.hob, top);
      const { x } = layout.hob;
      const aboveHob = drawnWalls.top?.upper.filter(part => part.from <= x + 30 && part.to >= x - 30) ?? [];
      const cabinetBottom = aboveHob.length ? Math.min(...aboveHob.map(part => layout.cabinetEdits[part.id] ?? part.low)) : null;
      const base = cabinetBottom ? cabinetBottom - 53 : top + 750;
      const satin = new THREE.MeshStandardMaterial({ name: "Satin extractor steel", color: 0x92999a, roughness: .46, metalness: .88 });
      box("Cooktop hood", x - 309, maxY - 348, x + 309, maxY - 12, base, base + 51, satin);
      box("Cooktop hood underside", x - 285, maxY - 333, x + 285, maxY - 42, base - 2, base + 1, dark);
      box("Cooktop hood control fascia", x - 301, maxY - 350, x + 301, maxY - 348, base + 9, base + 21, dark);
      for (const dx of [203, 225, 247, 269]) {
        const [px, pz] = project(x + dx, maxY - 350);
        const py = (base + 15) / 1000;
        bar("Extractor control", [px, py, pz], [px, py, pz + .0016], .0025, steel);
      }
      box("Cooktop chimney", x - 139, maxY - 186, x + 139, maxY - 22, base + 51, cabinetBottom ?? wallHeight - 22, satin);
    }
  }

  for (const { kind, bounds, height, sourceNoteId } of layout.tallUnits ?? []) {
    const first = group.children.length;
    const { minY, maxY } = bounds;
    const left = (bounds.minX + bounds.maxX) / 2 < (layout.envelope.minX + layout.envelope.maxX) / 2;
    const drawn = layout.elevation?.tall[kind];
    const safeDepth = layout.envelope.maxX - layout.envelope.minX - layout.depth - 1000;
    const requestedDepth = drawn?.depth <= safeDepth ? drawn.depth : bounds.maxX - bounds.minX;
    const minX = left ? bounds.minX : bounds.maxX - requestedDepth;
    const maxX = left ? bounds.minX + requestedDepth : bounds.maxX;
    const facing = left ? 1 : -1;
    const doorX = left ? maxX - 15 : minX + 15;
    const gap = 6;
    const top = Math.min(wallHeight - 20, kind === "fridge" ? Math.min(height, (drawn?.top ?? height + 30) - 30) : drawn?.top ?? height);
    const rear = left ? minX + gap : doorX + 12;
    const frontEdge = left ? doorX - 12 : maxX - gap;
    const panelX = left ? [doorX - 16, doorX] : [doorX, doorX + 16];
    const start = minY + gap;
    const end = maxY - gap;
    box("Tall unit recessed plinth", rear + 16, start + 12, frontEdge - 16, end - 12, 0, 94, body);
    if (kind === "fridge") {
      box("Refrigerator body", rear, start, frontEdge, end, 36, top, dark);
      const split = top * .37;
      box("Refrigerator freezer door", panelX[0], start, panelX[1], end, 39, split - 3, steel);
      box("Refrigerator upper door", panelX[0], start, panelX[1], end, split + 3, top, steel);
      uprightPull(doorX, start + 53, split + 175, facing, 282, steel);
      uprightPull(doorX, start + 53, split - 132, facing, 174, steel);
    } else if (kind === "crockery") {
      for (const y of [start, end - 18]) box("Crockery unit finished end", rear, y, frontEdge, y + 18, 93, top, panel, timber ?? frontTexture);
      const shelves = drawn?.shelves.length ? [96, ...drawn.shelves, top - 12] : Array.from({ length: 5 }, (_, i) => 96 + (top - 105) * i / 4);
      for (const level of shelves) {
        box("Crockery shelf", rear, start, frontEdge, end, level - 8, level + 9, panel, timber ?? frontTexture);
      }
      for (const y of [start, end - 34]) box("Crockery frame", panelX[0], y, panelX[1], y + 34, 94, top, front, frontTexture);
      for (const level of [94, top - 34]) box("Crockery frame", panelX[0], start + 34, panelX[1], end - 34, level, level + 34, front, frontTexture);
      box("Crockery glazed shutter", doorX - 2, start + 34, doorX + 1, end - 34, 128, top - 34, glass);
      uprightPull(doorX, end - 16, 1050, facing, 170, metal);
    } else {
      if (drawn?.shelves.length) {
        for (const y of [start, end - 18]) box("Pantry end panel", rear, y, frontEdge, y + 18, 94, top, panel, timber ?? frontTexture);
        for (const y of [101, ...drawn.shelves, top - 10]) box("Pantry shelf", rear, start, frontEdge, end, y - 9, y + 10, panel, timber ?? frontTexture);
      } else box("Pantry carcass", rear, start, frontEdge, end, 94, top, panel, timber ?? frontTexture);
      box("Pantry door", panelX[0], start + 2, panelX[1], end - 2, 95, top - 1, front, frontTexture);
      uprightPull(doorX, end - 55, 1110, facing, 246, metal);
    }
    if (sourceNoteId) for (const piece of group.children.slice(first)) {
      Object.assign(piece.userData, { sourceNoteId, objectId: `part:${kind}:${sourceNoteId}`,
        objectLabel: { fridge: "Refrigerator", pantry: "Pantry", crockery: "Crockery unit" }[kind],
        objectDimensions: [maxY - minY, top, maxX - minX] });
    }
  }
  for (const [side, detail] of Object.entries(drawnWalls)) {
    for (const item of detail.upper) {
      const measured = measuredUpperFront(layout, item, wallHeight);
      if (!measured) continue;
      const { low, high, depth } = measured;
      cabinetBox(side, "Elevation upper carcass", item.from + 1, item.to - 1, 0, depth - 19, low, high, upperPanel, upperPanelMap);
      drawnFront(side, { ...measured, drawnLow: item.low, drawnHigh: item.high, depth: item.depth }, low, high, depth, true);
    }
    if (detail.raisedFront) {
      const part = detail.raisedFront;
      cabinetBox(side, "Raised drawer carcass", part.from, part.to, 0, part.depth - 19, part.low, part.high, upperPanel, upperPanelMap);
      drawnFront(side, part, part.low, part.high, part.depth, true);
    }
    if (detail.niche) {
      const { from, to, low, high, id, source, depth } = detail.niche;
      cabinetBox(side, "Microwave niche sill", from, to, 8, depth, low - 19, low, upperPanel, upperPanelMap);
      for (const x of [from, to - 18]) cabinetBox(side, "Microwave niche jamb", x, x + 18, 8, depth, low, high, upperPanel, upperPanelMap);
      const microwave = cabinetBox(side, "Microwave in drawn niche", from + 38, to - 38, Math.max(18, depth - 395), depth - 17, low + 6, Math.min(high - 26, low + 313), steel);
      if (microwave) microwave.userData = { cabinetId: id, elevation: source };
      cabinetBox(side, "Microwave glass and control panel", from + 51, to - 102, depth - 17, depth - 13, low + 28, Math.min(high - 40, low + 291), dark);
    }
    for (const shelf of detail.cornerShelves) {
      cabinetBox(side, "Drawn corner shelf", shelf.from, shelf.to, 5, 304.8, shelf.low, shelf.high, upperPanel, upperPanelMap);
    }
  }
  return selectable;
}
