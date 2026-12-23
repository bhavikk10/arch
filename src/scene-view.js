import { residentialGeometry, workspaceEmitter, workspaceFixtureBody } from "./residential-scene.js";
import { presentationWallFinish } from "./living-presentation.js";
import { resolveWallRole } from "./curated-catalogue.js";
import { bedroomGeometry, bedroomLabel } from "./bedroom-scene.js";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { validModelPlacement, validModelScale } from "./model-scale.js";
import { scoreViewSuggestions } from "./view-suggestions.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { framePerspective } from "./scene-camera.js";
import { addKitchen } from "./kitchen-scene.js";
import { kitchenEnvelope, roomWallShell } from "./kitchen-design.js";
import { loadedMaterialMaps, releaseUnusedMaterialMaps, roomBoxUV, surfaceMaterial } from "./surface-textures.js";
import { finishes, openingParts } from "./openings.js";
import { clipElevationSegment, pointOnWall } from "./elevation-assignment.js";
import { fitPlannedModel, getLibraryAsset, loadLibraryAsset } from "./asset-library.js";
import { createWalkSpace } from "./walk-space.js";
import { createSceneWalkthrough } from "./scene-walkthrough.js";
import { schematicHeight, schematicMeshes } from "./schematic-objects.js";
import { objectCategories } from "./cad-symbols.js";
import { balconyRails } from "./floor-regions.js";
import { getFloorConceptStyle } from "./floor-design.js";
import { buildLivingScene, buildLivingStyling, applyLivingObjectFinishes, livingFinishSlots } from "./living-scene.js";
import { poojaMeshes } from "./pooja-scene.js";
import { kitchenLights } from "./kitchen-design.js";

const itemColors = {
  sofa: 0x8eaaa0, chair: 0xb49471, "coffee table": 0xb39268,
  "dining table": 0xa98962, table: 0xa98962, bed: 0x9caaa2, unknown: 0xb9b4a3
};

const assumedHeights = {
  sofa: 780, chair: 830, "coffee table": 400, "dining table": 740,
  table: 720, bed: 500, unknown: 600
};
const orbitPolarLimit = Math.PI * .49;

export const heightForKind = (kind, item) => item?.height ?? assumedHeights[kind] ?? schematicHeight(kind, item) ?? assumedHeights.unknown;

function signedArea(points) {
  let area = 0;
  const [originX, originY] = points[0];
  for (let index = 0; index < points.length; index++) {
    const [x, y] = points[index];
    const [nextX, nextY] = points[(index + 1) % points.length];
    area += (x - originX) * (nextY - originY) - (nextX - originX) * (y - originY);
  }
  return area / 2;
}

function livingAssetFor(kind, item) {
  if (kind === "sofa") return "sofa_02";
  if (kind === "chair") return item.seatStyle === "armchair" ? "modern_arm_chair_01" : "dining_chair_02";
  if (kind === "dining table") return "dining_table";
  if (kind === "coffee table") return "coffee_table_round_01";
}

function styleLivingFurniture(model, finishes, kind) {
  model.userData.materialSlots = [...livingFinishSlots(model, { kind })];
  applyLivingObjectFinishes(model, finishes, { kind });
}

function finishForPlanItem(style) {
  return {
    upholstery: { ...style.materials.textile, label: `${style.label} upholstery` },
    tables: { ...style.materials.casework, label: `${style.label} casework` }
  };
}

function floorFinishGeometry(region, project, y, wells) {
  const { minX, minY, maxX, maxY } = region.bounds;
  const step = Math.max(100, (maxX - minX) / 80, (maxY - minY) / 80);
  const vertices = [];
  for (let x = minX; x < maxX; x += step) for (let n = minY; n < maxY; n += step) {
    const right = Math.min(maxX, x + step), top = Math.min(maxY, n + step);
    const corners = [[x, n], [right, n], [right, top], [x, top]];
    if (wells.some(({ bounds }) => x < bounds.maxX && right > bounds.minX && n < bounds.maxY && top > bounds.minY)) continue;
    if (!corners.every(point => region.contains(point))) continue;
    const points = corners.map(point => {
      const [east, front] = project(...point);
      return [east, y, front];
    });
    for (const index of [0, 1, 2, 0, 2, 3]) vertices.push(...points[index]);
  }
  if (!vertices.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(vertices.length * 2 / 3), 2));
  geometry.computeVertexNormals();
  return geometry;
}

export function objectFootprint(paths) {
  let outline = null;
  let largestArea = .01;
  for (const path of paths) {
    if (!path.closed) continue;
    const area = Math.abs(signedArea(path.points));
    if (area > largestArea) {
      largestArea = area;
      outline = path;
    }
  }
  if (outline) return outline;

  // Bound open block linework in its measured orientation using its convex hull.
  const points = paths.flatMap(path => path.points)
    .sort(([ax, ay], [bx, by]) => ax - bx || ay - by);
  const half = ordered => {
    const stack = [];
    for (const point of ordered) {
      while (stack.length >= 2) {
        const [ax, ay] = stack.at(-2);
        const [bx, by] = stack.at(-1);
        const [cx, cy] = point;
        if ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) > 0) break;
        stack.pop();
      }
      stack.push(point);
    }
    return stack.slice(0, -1);
  };
  const hull = [...half(points), ...half(points.reverse())];
  return hull.length >= 3 && Math.abs(signedArea(hull)) > .01 ? { points: hull, closed: true } : null;
}

export function createScene(host, onSelect, { onScale = () => {}, onPlacement = () => {}, onInspection = () => {}, onWalkthrough = () => {} } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0xeef2ed);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.id = "scene-canvas";
  renderer.domElement.setAttribute("aria-label", "Interactive three-dimensional room");
  host.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, .01, 1000);
  const room = new THREE.Group();
  scene.add(room);
  const wallOverlay = new THREE.Group();
  scene.add(wallOverlay);
  let groundGrid;
  let gridSpan = 0;
  let gridVisible = true;
  const ambient = new THREE.HemisphereLight(0xffffff, 0x839488, 2.2);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(0xfff8e7, 2.25);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = .022;
  scene.add(sun);
  const kitchenLight = new THREE.PointLight(0xffd4a6, 0);
  scene.add(kitchenLight);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.maxPolarAngle = orbitPolarLimit;
  controls.enableDamping = false;
  const resize = new TransformControls(camera, renderer.domElement);
  resize.setMode("scale");
  resize.setSpace("local");
  const resizeHelper = resize.getHelper();
  scene.add(resizeHelper);
  const selectionBox = new THREE.Box3();
  const selectionHelper = new THREE.Box3Helper(selectionBox, 0x26735a);
  selectionHelper.visible = false;
  scene.add(selectionHelper);
  const editable = new Map();
  const parts = new Map();
  const localDimensions = new WeakMap();
  let showHandles = false;
  let initialTransform;
  const baseTransforms = new WeakMap();
  let dragged = false;
  const ray = new THREE.Raycaster();
  let pickables = [];
  let surfaces = [];
  let fitted = new Set();
  let assetGeneration = 0;
  let assetLoads = [];
  let wallTargets = [];
  let projectWall;
  const wallTargetMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  let selected;
  let roomWidth = 8;
  let roomDepth = 8;
  let roomHeight = 2.7;
  let furnished = false;
  let pendingRender = false;
  let pointer;
  let studioEnvironment;
  let kitchenCamera;
  let walkWalls = [];
  let walkIgnored = new Set();
  let walkAnchors = [];
  const walk = createSceneWalkthrough(renderer.domElement, camera, controls, schedule, (active, focus) => {
    resize.enabled = !active;
    tintObjects(active ? undefined : selected);
    updateInspection();
    onWalkthrough(active, focus);
  });

  function draw() {
    pendingRender = false;
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (width === 0 || height === 0) return;
    if (renderer.domElement.clientWidth !== width || renderer.domElement.clientHeight !== height
        || camera.aspect !== width / height) {
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    renderer.render(scene, camera);
  }

  function schedule() {
    if (pendingRender) return;
    pendingRender = true;
    requestAnimationFrame(draw);
  }

  function setGrid(visible) {
    gridVisible = visible;
    renderer.domElement.dataset.grid = String(visible);
    if (groundGrid) groundGrid.visible = visible;
    schedule();
  }

  function resizeGrid(span) {
    const extent = Math.max(12, Math.ceil(span * 1.65 / 6) * 6);
    if (extent === gridSpan) return;
    if (groundGrid) { scene.remove(groundGrid); groundGrid.geometry.dispose(); groundGrid.material.dispose(); }
    groundGrid = new THREE.GridHelper(extent, Math.min(120, extent * 2), 0x8c9297, 0xb3b8bc);
    groundGrid.name = "Viewport grid";
    groundGrid.position.y = -.055;
    groundGrid.material.transparent = true;
    groundGrid.material.opacity = .68;
    groundGrid.material.toneMapped = false;
    scene.add(groundGrid);
    gridSpan = extent;
    setGrid(gridVisible);
  }

  function frame(bounds, direction) {
    framePerspective(camera, controls, bounds, direction, host.clientWidth / Math.max(1, host.clientHeight));
    schedule();
  }

  function fit(preset = "iso") {
    walk.stop();
    controls.maxPolarAngle = orbitPolarLimit;
    camera.fov = 36;
    const directions = { iso: [.68, 1.63, .78], top: [0, 1, .0001], front: [0, .04, 1] };
    const direction = new THREE.Vector3(...directions[preset]).normalize();
    const bounds = new THREE.Box3(new THREE.Vector3(-roomWidth / 2, -.051, -roomDepth / 2),
      new THREE.Vector3(roomWidth / 2, roomHeight, roomDepth / 2));
    frame(bounds, direction);
  }

  function focus(id) {
    walk.stop();
    room.updateMatrixWorld(true);
    const bounds = new THREE.Box3();
    for (const object of [...pickables, ...surfaces]) {
      if (object.userData.id === id) bounds.expandByObject(object);
    }
    if (!bounds.isEmpty()) frame(bounds, camera.position.clone().sub(controls.target).normalize());
  }

  function focusRegion(bounds) {
    if (!projectWall) return;
    walk.stop();
    const [minX, minZ] = projectWall(bounds.minX, bounds.maxY);
    const [maxX, maxZ] = projectWall(bounds.maxX, bounds.minY);
    frame(new THREE.Box3(new THREE.Vector3(minX, 0, minZ), new THREE.Vector3(maxX, 1.5, maxZ)),
      camera.position.clone().sub(controls.target).normalize());
  }

  function showPlanCamera(shot) {
    if (!projectWall) return;
    const [x, z] = projectWall(...shot.position);
    const [tx, tz] = projectWall(...shot.target);
    restorePose({ position: [x, shot.eye, z], target: [tx, shot.targetHeight, tz], fov: shot.fov });
  }

  function planRenderZone(bounds) {
    if (!projectWall || !bounds) return undefined;
    const [left, back] = projectWall(bounds.minX, bounds.maxY);
    const [right, front] = projectWall(bounds.maxX, bounds.minY);
    return [left, back, right, front];
  }

  function addPrism(points, height, material, project, texture) {
    const shape = new THREE.Shape();
    for (const [index, point] of points.entries()) {
      const [x, z] = project(...point);
      if (index === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    }
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    roomBoxUV(geometry, texture);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    room.add(mesh);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 18),
      new THREE.LineBasicMaterial({ color: 0x334a41, transparent: true, opacity: .29 }));
    mesh.add(edges);
    return mesh;
  }

  function addLine(points, closed, y, material, project) {
    const vertices = points.map(point => {
      const [x, z] = project(...point);
      return new THREE.Vector3(x, y, z);
    });
    const geometry = new THREE.BufferGeometry().setFromPoints(vertices);
    const object = closed ? new THREE.LineLoop(geometry, material) : new THREE.Line(geometry, material);
    room.add(object);
    return object;
  }

  function resetRoom() {
    resize.detach();
    editable.clear();
    parts.clear();
    selectionHelper.visible = false;
    assetGeneration++;
    assetLoads = [];
    renderer.domElement.dataset.libraryModels = "0";
    const geometries = new Set();
    const materials = new Set();
    room.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) materials.add(object.material);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    room.clear();
    pickables = [];
    surfaces = [];
    fitted = new Set();
  }

  function queueLibraryAsset(asset, transform, fallback = [], id = null, parent = room) {
    const generation = assetGeneration;
    if(parent.userData.displayTrace)parent.userData.displayLoadStatus="pending";
    const pending = loadLibraryAsset(asset.id).then(model => {
      if (generation !== assetGeneration) {
        model.traverse(object => {
          object.geometry?.dispose();
          object.material?.dispose();
        });
        return;
      }
      try {
        transform(model, model.userData.size);
      } catch (error) {
        model.traverse(object => {
          object.geometry?.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of materials) material?.dispose();
        });
        throw error;
      }
      model.name = `Library model · ${asset.label}`;
      model.userData = { ...model.userData, assetId: asset.id,
        ...(id && ((parent.userData.bedroomRole || parent.userData.residentialRole) && !parent.userData.cadId ? {proposalId:id} : {cadId:id})) };
      for (const object of fallback) {
        object.removeFromParent();
        object.geometry.dispose();
        if (object.isMesh) object.material.dispose();
      }
      pickables = pickables.filter(object => !fallback.includes(object));
      const selectableId = id ?? `part:accessory:${asset.id}`;
      model.traverse(object => {
        if (!object.isMesh) return;
        object.castShadow = object.receiveShadow = true;
        if (object.material?.color) {
          object.userData = { ...object.userData, id: selectableId, color: object.material.color.getHex() };
          pickables.push(object);
        }
      });
      if (id) parent.add(model);
      else {
        const pivot = new THREE.Group();
        pivot.name = asset.label;
        pivot.position.copy(model.position);
        model.position.set(0, 0, 0);
        pivot.add(model);
        parent.add(pivot);
        registerEditable(selectableId, pivot, currentRoomOptions);
      }
      localDimensions.delete(parent);
      if(parent.userData.displayTrace){parent.userData.actualDisplayAsset=asset.id;parent.userData.displayLoadStatus="loaded";}
      renderer.domElement.dataset.libraryModels = String(Number(renderer.domElement.dataset.libraryModels) + 1);
      tintObjects(selected);
      updateInspection();
      schedule();
    }).catch(error => {
      if(generation===assetGeneration && parent.userData.displayTrace){
        parent.userData.displayLoadStatus="failed";
        if(selected===id)updateInspection();
      }
      console.warn(`Library model ${asset.id} could not be loaded.`,error);
    });
    assetLoads.push(pending);
  }

  const assetsReady = () => Promise.all(assetLoads);

  function inspect(id = selected) {
    const pivot = editable.get(id);
    const part = parts.get(id);
    if (!pivot && !part) return null;
    const root = pivot ?? part;
    root.updateWorldMatrix(true, true);
    const size = new THREE.Vector3();
    if (pivot) {
      if (!localDimensions.has(pivot)) {
        const inverse = pivot.matrixWorld.clone().invert();
        const bounds = new THREE.Box3();
        const point = new THREE.Vector3();
        pivot.traverse(object => {
          const positions = object.geometry?.getAttribute("position");
          if (!positions) return;
          const local = new THREE.Matrix4().multiplyMatrices(inverse, object.matrixWorld);
          for (let i = 0; i < positions.count; i++) bounds.expandByPoint(point.fromBufferAttribute(positions, i).applyMatrix4(local));
        });
        localDimensions.set(pivot, bounds.getSize(new THREE.Vector3()));
      }
      size.copy(localDimensions.get(pivot));
    } else new THREE.Box3().setFromObject(part).getSize(size);
    const original = part?.userData.cabinetDimensions ?? part?.userData.openingDimensions
      ?? part?.userData.objectDimensions ?? size.toArray().map(value => value * 1000);
    const scale = pivot?.scale.toArray() ?? [1, 1, 1];
    const unlocked = !root.userData.caseLocked && !root.userData.residentialFixed && (!root.userData.bedroomRole || ["bed","bedside"].includes(root.userData.bedroomRole)) &&
      (!fitted.has(id) || currentRoomOptions.modelUnlocks?.has(id));
    const finishRoot = root.children.find(child => child.userData.assetId) ?? root;
    const materialSlots = new Set(finishRoot.userData.materialSlots);
    return { id, label: root.userData.objectLabel ?? root.name, original, scale, size: original.map((value, i) => value * scale[i]),
      placement: pivot && placementOf(pivot),
      editable: unlocked && Boolean(pivot) && original.every(value => value > 0),
      movable: unlocked && Boolean(pivot), fitted: fitted.has(id), cabinetId: part?.userData.cabinetId,
      pathId: root.userData.pathId, elevation: root.userData.elevation, noteId: root.userData.sourceNoteId,
      residentialSourceId:root.userData.residentialSourceId, materialSlots,displayTrace:root.userData.displayTrace,
      actualAsset:root.userData.actualDisplayAsset,loadStatus:root.userData.displayLoadStatus };
  }

  function updateInspection() {
    const root = editable.get(selected) ?? parts.get(selected);
    selectionHelper.visible = Boolean(root) && !walk.active;
    if (root) selectionBox.setFromObject(root);
    if (!resize.dragging) {
      const current = inspect();
      if (!walk.active && showHandles && (resize.mode === "scale" ? current?.editable : current?.movable)) resize.attach(editable.get(selected));
      else resize.detach();
    }
    onInspection(inspect());
    schedule();
  }

  resize.addEventListener("dragging-changed", event => { controls.enabled = !event.value; });
  function placementOf(pivot) {
    const base = baseTransforms.get(pivot);
    const delta = pivot.position.clone().sub(base.position);
    const degrees = THREE.MathUtils.radToDeg(pivot.rotation.y - base.yaw);
    return { offset: [delta.x, -delta.z, delta.y].map(value => Math.round(value * 1e6) / 1000),
      yaw: ((degrees % 360 + 540) % 360) - 180 };
  }

  function registerEditable(id, pivot, options) {
    baseTransforms.set(pivot, { position: pivot.position.clone(), yaw: pivot.rotation.y });
    const scale = options.objectScales?.[id];
    if (validModelScale(scale)) pivot.scale.multiply(new THREE.Vector3(...scale));
    const placement = options.modelPlacements?.[id];
    if (validModelPlacement(placement)) {
      const [east, north, up] = placement.offset;
      pivot.position.add(new THREE.Vector3(east / 1000, up / 1000, -north / 1000));
      pivot.rotation.y += THREE.MathUtils.degToRad(placement.yaw);
    }
    editable.set(id, pivot);
  }
  let currentRoomOptions = {};

  function enableFittedGeometry(groups, options) {
    for (const [id, part] of parts) {
      if (editable.has(id)) continue;
      fitted.add(id);
      if (!options.modelUnlocks?.has(id) && !options.objectScales?.[id] && !options.modelPlacements?.[id]) continue;
      if (part.isGroup) {
        registerEditable(id, part, options);
        continue;
      }
      const members = groups.get(id) ?? [part];
      const bounds = members.reduce((box, child) => box.expandByObject(child), new THREE.Box3());
      if (bounds.isEmpty()) continue;
      const pivot = new THREE.Group();
      pivot.name = `${part.userData.objectLabel ?? part.name} placement`;
      const { pathId, elevation, sourceNoteId, objectLabel, cadId } = part.userData;
      pivot.userData = { pathId, elevation, sourceNoteId, objectLabel: objectLabel ?? part.name, cadId };
      bounds.getCenter(pivot.position);
      pivot.position.y = bounds.min.y;
      room.add(pivot);
      for (const mesh of members) pivot.attach(mesh);
      registerEditable(id, pivot, options);
    }
  }

  resize.addEventListener("mouseDown", () => {
    const object = resize.object;
    initialTransform = { scale: object.scale.clone(), position: object.position.clone(), yaw: object.rotation.y };
    dragged = true;
  });
  resize.addEventListener("objectChange", () => {
    if (!resize.object) return;
    if (resize.mode === "scale") resize.object.scale.clampScalar(.05, 20);
    updateInspection();
  });
  resize.addEventListener("mouseUp", () => {
    const id = selected;
    const object = resize.object;
    if (!object || !initialTransform) return;
    if (resize.mode === "scale" && !initialTransform.scale.equals(object.scale)) {
      queueMicrotask(() => onScale(id, object.scale.toArray()));
    } else if (!initialTransform.position.equals(object.position) || initialTransform.yaw !== object.rotation.y) {
      const placement = placementOf(object);
      if (validModelPlacement(placement)) queueMicrotask(() => onPlacement(id, placement));
      else {
        object.position.copy(initialTransform.position);
        object.rotation.y = initialTransform.yaw;
        updateInspection();
      }
    }
  });

  function highlight(id) {
    selected = id;
    renderer.domElement.dataset.selected = id ?? "";
    tintObjects(walk.active ? undefined : id);
    updateInspection();
  }

  function setWallReview({ faces, wall, elevation }) {
    for (const mesh of wallTargets) mesh.geometry.dispose();
    wallTargets = [];
    for (const child of wallOverlay.children) { child.geometry.dispose(); child.material.dispose(); }
    wallOverlay.clear();
    renderer.domElement.dataset.wallFace = wall?.id ?? "";
    renderer.domElement.dataset.elevationPreview = String(Boolean(elevation));
    if (!projectWall || !faces.length) { schedule(); return; }
    const point = (face, along, y) => {
      const [x, z] = projectWall(...pointOnWall(face, along));
      return [x, y / 1000, z];
    };
    for (const face of faces) {
      for (const [a, b] of face.ranges) {
        const a0 = point(face, a, 0);
        const b0 = point(face, b, 0);
        const a1 = point(face, a, roomHeight * 1000);
        const b1 = point(face, b, roomHeight * 1000);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute([a0, b0, b1, a0, b1, a1].flat(), 3));
        const mesh = new THREE.Mesh(geometry, wallTargetMaterial);
        mesh.userData.id = face.id;
        wallTargets.push(mesh);
      }
    }
    if (wall) {
      const height = roomHeight * 1000;
      const outline = [[0, 0], [wall.width, 0], [wall.width, height], [0, height], [0, 0]];
      function addOverlay(paths, color) {
        const lines = paths.flatMap(points => points.slice(1).flatMap((end, index) => {
          const segment = clipElevationSegment(points[index], end, wall.width, height);
          return segment?.map(([x, y]) => point(wall, x, y)) ?? [];
        }));
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(lines.flat(), 3));
        const overlays = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, depthTest: false, toneMapped: false }));
        overlays.renderOrder = 10;
        wallOverlay.add(overlays);
      }
      addOverlay([outline, [[0, 110], [100, 110], [100, 0]],
        [[wall.width, 180], [wall.width - 180, 0]]], 0x278157);
      if (elevation) addOverlay(elevation.paths, 0x286978);
    }
    schedule();
  }

  function tintObjects(id) {
    for (const object of pickables) {
      if (object.userData.color != null) object.material.color.setHex(object.userData.id === id ? 0x75af78 : object.userData.color);
    }
  }

  function pose() {
    return { position: camera.position.toArray(), target: controls.target.toArray(), fov: camera.fov };
  }

  function restorePose(saved) {
    walk.stop();
    camera.fov = saved.fov ?? 36;
    camera.updateProjectionMatrix();
    camera.position.fromArray(saved.position);
    controls.target.fromArray(saved.target);
    const offset = camera.position.clone().sub(controls.target);
    const distance = offset.length();
    controls.maxPolarAngle = Math.max(orbitPolarLimit, Math.atan2(Math.hypot(offset.x, offset.z), offset.y));
    controls.minDistance = Math.min(controls.minDistance, distance);
    controls.maxDistance = Math.max(controls.maxDistance, distance);
    controls.update();
    schedule();
  }

  function capture(saved, width, height) {
    const exportCamera = camera.clone();
    exportCamera.fov = saved.fov ?? 36;
    const target = new THREE.Vector3().fromArray(saved.target);
    exportCamera.position.fromArray(saved.position);
    exportCamera.aspect = width / height;
    const distance = exportCamera.position.distanceTo(target);
    exportCamera.near = Math.max(.001, distance / 1000);
    exportCamera.far = Math.max(100, distance * 40);
    exportCamera.lookAt(target);
    exportCamera.updateProjectionMatrix();

    const originalSize = renderer.getSize(new THREE.Vector2());
    const pixelRatio = renderer.getPixelRatio();
    const showBounds = selectionHelper.visible;
    const showResize = resizeHelper.visible;
    try {
      selectionHelper.visible = resizeHelper.visible = false;
      tintObjects(undefined);
      wallOverlay.visible = false;
      if (groundGrid) groundGrid.visible = false;
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      renderer.render(scene, exportCamera);
      const image = renderer.domElement.toDataURL("image/jpeg", .94);
      if (!image.startsWith("data:image/jpeg;base64,")) throw new Error("The 3D view image could not be captured.");
      return image;
    } finally {
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(originalSize.x, originalSize.y, false);
      wallOverlay.visible = true;
      selectionHelper.visible = showBounds;
      resizeHelper.visible = showResize;
      if (groundGrid) groundGrid.visible = gridVisible;
      tintObjects(walk.active ? undefined : selected);
      schedule();
    }
  }

  function setDrawing(drawing, edits, wallHeight, resetCamera = true, roomOptions = {}) {
    currentRoomOptions = roomOptions;
    walk.stop();
    resetRoom();
    projectWall = undefined;
    walkWalls = [];
    walkIgnored = new Set();
    walkAnchors = [];
    renderer.domElement.dataset.openings = "0";
    const bounds = drawing?.viewBounds;
    if (!bounds) {
      releaseUnusedMaterialMaps(room);
      schedule();
      return;
    }
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    const project = (x, y) => [(x - centerX) / 1000, (centerY - y) / 1000];
    projectWall = project;
    walkAnchors = (roomOptions.walkAnchors ?? []).map(point => project(...point));
    roomWidth = Math.max(.15, (bounds.maxX - bounds.minX) / 1000);
    roomDepth = Math.max(.15, (bounds.maxY - bounds.minY) / 1000);
    const wallHeightMetres = wallHeight / 1000;
    roomHeight = wallHeightMetres;
    const stage = roomOptions.kitchen;
    const floorConcept = roomOptions.floorConcept;
    const living = roomOptions.living;
    const residential = roomOptions.residential ?? [];
    const lighting = roomOptions.lightingWorkspace;
    const lightingFixtures = lighting?.fixtures ?? [];
    const lightingSelection = new Set(lighting?.selectedIds ?? []);
    const originalShades = new WeakMap();
    const claimedFixtureIds = new Set();
    const linkedFixtures = new Map(lightingFixtures.filter(fixture=>fixture.linkedId).map(fixture=>[fixture.linkedId,fixture]));
    const shadowFixtures = lightingFixtures.filter(fixture=>fixture.shape !== "point" && fixture.dim > 0)
      .sort((a,b)=>Number(lightingSelection.has(b.id))-Number(lightingSelection.has(a.id)) || b.power*b.dim-a.power*a.dim)
      .slice(0,2);
    const finishRooms = residential.filter(record=>record.finish);
    const floorTheme = getFloorConceptStyle(roomOptions.floorScheme);
    const palette = floorTheme ? { floor: floorTheme.finishes.floor, wall: floorTheme.finishes.wall,
      floorMap: floorTheme.maps.floor, wallMap: floorTheme.maps.wall } : living?.layout.palette;
    furnished = Boolean(stage || floorConcept || living || residential.length);
    kitchenCamera = null;
    if (furnished && !studioEnvironment) {
      const generator = new THREE.PMREMGenerator(renderer);
      const studio = new RoomEnvironment();
      studioEnvironment = generator.fromScene(studio, .08).texture;
      studio.dispose();
      generator.dispose();
    }
    scene.environment = furnished ? studioEnvironment : null;
    scene.environmentIntensity = .43;
    renderer.toneMapping = furnished ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    const lights = stage?.lighting ?? kitchenLights[living?.light];
    sun.color.setHex(lights?.tint ?? 0xfff8e7);
    const brightness = stage?.brightness ?? 1;
    sun.intensity = lights ? .65 * lights.sun * brightness : 2.25;
    ambient.intensity = lights ? .55 * lights.ambient * brightness : 2.2;
    kitchenLight.intensity = lights ? lights.interior * brightness : 0;
    kitchenLight.position.set(0, wallHeightMetres - .28, .12);
    renderer.domElement.dataset.furnished = stage?.id ?? "";
    renderer.domElement.dataset.livingConcept = living?.layout.conceptId ?? "";
    renderer.domElement.dataset.floorScheme = floorTheme?.id ?? "";
    renderer.domElement.dataset.schematicObjects = "0";
    renderer.domElement.dataset.proposedObjects = String(floorConcept?.proposals.length ?? 0);
    renderer.domElement.dataset.residentialPieces = String(residential.flatMap(record=>record.parts).length);
    renderer.domElement.dataset.bedroomPieces = String(roomOptions.bedrooms?.flatMap(record => record.pieces).length ?? 0);
    const span = Math.max(roomWidth, roomDepth);
    resizeGrid(span);
    ray.params.Line.threshold = Math.max(.015, span * .009);
    sun.position.set(span * -.6, span * 1.4 + wallHeightMetres, span * .7);
    renderer.toneMappingExposure = 1;
    if (lighting) {
      const environment = lighting.environment ?? {};
      const confirmedDaylight = (lighting.apertures?.length ?? 0)>0 || (roomOptions.openings ?? []).some(opening=>{
        const review = roomOptions.reviews?.[opening.id];
        return review?.confirmed && review.exterior !== false &&
          (opening.kind === "window" || opening.kind === "skylight" || opening.glazed === true || review.glazed === true);
      });
      const azimuth = THREE.MathUtils.degToRad(environment.azimuth ?? 135);
      const elevation = THREE.MathUtils.degToRad(environment.elevation ?? 40);
      const distance = span*1.4;
      sun.position.set(Math.sin(azimuth)*Math.cos(elevation)*distance,Math.sin(elevation)*distance,
        -Math.cos(azimuth)*Math.cos(elevation)*distance);
      sun.intensity = confirmedDaylight ? Math.max(0,environment.daylight ?? 1)*(environment.sun ?? .35) : 0;
      sun.color.setHex(environment.sky === "overcast" ? 0xe4edff : (environment.elevation ?? 40)<25 ? 0xffd6ab : 0xfff3e2);
      ambient.intensity = .65+(confirmedDaylight ? (environment.daylight ?? 1)*(environment.fill ?? .6)*.75 : 0);
      scene.environmentIntensity = .23;
      kitchenLight.intensity = 0;
      renderer.toneMappingExposure = 2**(lighting.exposure ?? environment.exposure ?? 0);
    }
    sun.shadow.camera.left = sun.shadow.camera.bottom = -span * 1.5;
    sun.shadow.camera.right = sun.shadow.camera.top = span * 1.5;
    sun.shadow.camera.far = span * 5 + wallHeightMetres;
    sun.shadow.camera.updateProjectionMatrix();

    const floorColor = stage?.finishes.floor ?? palette?.floor ?? finishes.floor[roomOptions.floor]?.[1] ?? finishes.floor.pale[1];
    const wallColor = stage?.finishes.wall ?? palette?.wall ?? finishes.wall[roomOptions.wall]?.[1] ?? finishes.wall.sage[1];
    const floorTexture = roomOptions.floorTexture === "scheme" ? stage?.maps.floor ?? palette?.floorMap : roomOptions.floorTexture;
    const wallTexture = roomOptions.wallTexture === "scheme" ? stage?.maps.wall ?? palette?.wallMap : roomOptions.wallTexture;
    const floorSurface = surfaceMaterial(floorTexture);
    const wallSurface = surfaceMaterial(wallTexture);
    const descending = drawing.items.filter(item => item.stairDirection === "down" && item.stairSteps?.length);
    const slabShape = new THREE.Shape();
    const w = roomWidth / 2;
    const d = roomDepth / 2;
    slabShape.moveTo(-w, -d); slabShape.lineTo(w, -d); slabShape.lineTo(w, d); slabShape.lineTo(-w, d); slabShape.closePath();
    for (const { bounds: well } of descending) {
      const [left, bottom] = project(well.minX, well.minY);
      const [right, top] = project(well.maxX, well.maxY);
      const x0 = Math.max(-w + .001, left), x1 = Math.min(w - .001, right);
      const y0 = Math.max(-d + .001, -bottom), y1 = Math.min(d - .001, -top);
      if (x1 <= x0 || y1 <= y0) continue;
      const hole = new THREE.Path();
      hole.moveTo(x0, y0); hole.lineTo(x0, y1); hole.lineTo(x1, y1); hole.lineTo(x1, y0); hole.closePath();
      slabShape.holes.push(hole);
    }
    const floorGeometry = slabShape.holes.length ? new THREE.ExtrudeGeometry(slabShape, { depth: .05, bevelEnabled: false }) :
      new THREE.BoxGeometry(roomWidth, .05, roomDepth);
    if (slabShape.holes.length) floorGeometry.rotateX(-Math.PI / 2).translate(0, -.025, 0);
    roomBoxUV(floorGeometry, floorTexture);
    const floor = new THREE.Mesh(floorGeometry, new THREE.MeshStandardMaterial({
      name: "Room floor", color: floorSurface.map ? new THREE.Color(floorColor).lerp(new THREE.Color(0xffffff), .71) : floorColor,
      roughness: .86, ...floorSurface
    }));
    floor.name = "Room floor";
    floor.userData.id = "surface:floor";
    parts.set(floor.userData.id, floor);
    surfaces.push(floor);
    floor.position.y = -.026;
    floor.receiveShadow = true;
    room.add(floor);
    walkIgnored.add(floor);
    if (!stage && (roomOptions.floorTexture === "scheme" || finishRooms.length)) {
      const regions = floorConcept?.surfaceRegions ?? [];
      for (const [index, region] of regions.entries()) {
        const profile = getFloorConceptStyle(region.style);
        const finish = finishRooms.find(record=>record.room.id===region.id)?.finish.floor;
        if (!profile || (!finish && roomOptions.floorTexture !== "scheme")) continue;
        const bathroom = region.kind === "bathroom";
        const map = finish?.map ?? (bathroom ? "pearlMarble" : profile.maps.floor);
        if (!finish && profile.id === floorTheme?.id && map === floorTexture && !roomOptions.floorOverrides?.[region.id]) continue;
        const geometry = floorFinishGeometry(region, project, .0015 + (regions.length - index) * .00001, descending);
        if (!geometry) continue;
        roomBoxUV(geometry, map);
        const properties = surfaceMaterial(map);
        const color = new THREE.Color(finish?.color ?? (bathroom ? 0xf4f0e7 : profile.finishes.floor));
        if (properties.map) color.lerp(new THREE.Color(0xffffff), .71);
        const patch = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
          name:finish ? `Presentation floor · ${map}` : `${profile.label} room flooring`, color, ...properties
        }));
        patch.name = `Room flooring · ${profile.label}`;
        patch.userData = { roomId: region.id, scheme: profile.id };
        patch.receiveShadow = true;
        room.add(patch);
        walkIgnored.add(patch);
      }
    }
    const wall = new THREE.MeshStandardMaterial({ name: "Room walls", color: wallColor, roughness: .93,
      ...wallSurface, side: THREE.DoubleSide });
    const wallFinishes = new Map();
    function wallFinish(points) {
      const roomFinish=!stage && presentationWallFinish(points,finishRooms);
      const roles=roomFinish?finishRooms.filter(record=>record.finish.wall===roomFinish).flatMap(record=>record.finish.wallRoles ?? []):[];
      const finish=resolveWallRole(points,roles) ?? roomFinish;
      if (!finish) return { material:wall, map:wallTexture };
      if (!wallFinishes.has(finish)) wallFinishes.set(finish,new THREE.MeshStandardMaterial({
        name:`Room walls · ${finish.map}`, color:finish.color, ...surfaceMaterial(finish.map),
        roughness:finish.roughnessIntent ?? .93,side:THREE.DoubleSide
      }));
      return { material:wallFinishes.get(finish), map:finish.map };
    }
    const line = new THREE.LineBasicMaterial({ color: 0x687d74, transparent: true, opacity: .73 });
    const shell = roomOptions.reviewedPlan ? roomWallShell(drawing, stage?.layout.envelope ?? kitchenEnvelope(drawing)) : null;
    function registerWall(mesh, pathId) {
      mesh.name = "Wall";
      const id = pathId ? `surface:wall:${pathId}` : `surface:shell:${surfaces.length}`;
      mesh.userData = { id, pathId };
      parts.set(id, mesh);
      surfaces.push(mesh);
      walkIgnored.add(mesh);
    }
    function addWall(points, pathId) {
      const finish = wallFinish(points);
      registerWall(addPrism(points, wallHeightMetres, finish.material, project, finish.map), pathId);
      walkWalls.push({ points: points.map(point => project(...point)), closed: true });
    }
    if (shell) for (const points of shell.paths) addWall(points);
    const recognisedPaths = new Set([...drawing.items.flatMap(item => item.sourceIds ?? []), ...(living?.layout.candidate.sourceIds ?? [])]);
    for (const path of drawing.paths) {
      if (shell?.skip.has(path)) continue;
      if (path.role === "wall" && path.closed && Math.abs(signedArea(path.points)) > .01) {
        addWall(path.points, path.id);
      } else if (path.role === "wall") {
        // Draw open wall paths as measured vertical surfaces with no assumed thickness.
        const vertices = [];
        const count = path.closed ? path.points.length : path.points.length - 1;
        for (let index = 0; index < count; index++) {
          const [ax, az] = project(...path.points[index]);
          const [bx, bz] = project(...path.points[(index + 1) % path.points.length]);
          vertices.push(ax, 0, az, bx, 0, bz, bx, wallHeightMetres, bz,
            ax, 0, az, bx, wallHeightMetres, bz, ax, wallHeightMetres, az);
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
        geometry.computeVertexNormals();
        const finish = wallFinish(path.points);
        if (finish.material.map) {
          geometry.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(vertices.length * 2 / 3), 2));
          roomBoxUV(geometry, finish.map);
        }
        const surface = new THREE.Mesh(geometry, finish.material);
        surface.castShadow = true;
        surface.receiveShadow = true;
        room.add(surface);
        registerWall(surface, path.id);
        const points = path.points.map(point => project(...point));
        walkWalls.push({ points: path.closed ? [...points, points[0]] : points, closed: false });
      } else if (!stage && path.role !== "reference" && !recognisedPaths.has(path.id)) {
        addLine(path.points, path.closed, .012, line, project);
      }
    }
    const assemblies = new Map();
    const railingMaterial = new THREE.MeshStandardMaterial({ color: 0x758388, metalness: .4, roughness: .62 });
    if (roomOptions.reviewedPlan && !stage) {
      for (const { a, b, id } of balconyRails(drawing.paths)) {
        const [x, z] = project(...a);
        const [endX, endZ] = project(...b);
        const length = Math.hypot(endX - x, endZ - z);
        const rail = new THREE.Group();
        rail.name = "Balcony railing";
        rail.userData = { pathId: id };
        rail.position.set((x + endX) / 2, 0, (z + endZ) / 2);
        rail.rotation.y = Math.atan2(z - endZ, endX - x);
        const partId = `balcony:${id}`;
        const members = [];
        function tube(width, height, depth, east, up) {
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), railingMaterial.clone());
          mesh.position.set(east, up, 0);
          mesh.name = rail.name;
          mesh.userData = { id: partId, color: 0x758388 };
          rail.add(mesh);
          members.push(mesh);
        }
        for (const level of [.20, 1.02]) tube(length, .035, .028, 0, level);
        const bars = Math.ceil(length / .15);
        for (let i = 0; i <= bars; i++) tube(.020, 1.025, .02, length * (i / bars - .5), .5125);
        parts.set(partId, rail);
        assemblies.set(partId, members);
        pickables.push(...members);
        room.add(rail);
      }
    }
    railingMaterial.dispose();
    let openingCount = 0;
    for (const opening of roomOptions.openings ?? []) {
      const review = roomOptions.reviews?.[opening.id];
      const pieces = openingParts(opening, review, wallHeight);
      if (!pieces.length) continue;
      openingCount++;
      const openingMeshes = [];
      for (const part of pieces) {
        const { minX, minY, maxX, maxY } = part.bounds;
        const [left, back] = project(minX, maxY);
        const [right, front] = project(maxX, minY);
        const color = { wall: wallColor, frame: stage ? 0x514a40 : 0x7c6350, glass: stage ? 0xf7f9f8 : 0x79aeb8 }[part.style];
        const glass = part.style === "glass";
        const glazing = stage && glass;
        const material = part.style === "wall" ? wall : glazing
          ? new THREE.MeshPhysicalMaterial({ name: "Clear architectural glass", color, transmission: .98, roughness: .09,
            thickness: .006, ior: 1.49 })
          : new THREE.MeshStandardMaterial({
          color, roughness: glass ? .24 : .80, transparent: glass, opacity: glass ? .46 : 1
        });
        const geometry = new THREE.BoxGeometry(right - left, (part.top - part.bottom) / 1000, front - back);
        const position = [(left + right) / 2, (part.top + part.bottom) / 2000, (back + front) / 2];
        if (part.style === "wall") roomBoxUV(geometry, wallTexture, position);
        const mesh = new THREE.Mesh(geometry, part.style === "wall" ? material.clone() : material);
        mesh.name = glass ? "Window glass" : part.style === "frame" ? "Opening frame" : "Wall at opening";
        mesh.position.set(...position);
        mesh.castShadow = !glass;
        mesh.receiveShadow = true;
        mesh.userData = { id: opening.id, color,
          ...(glass && review.exterior === false && {daylightOpening:"interior"}),
          ...(glass && review.exterior === true && {daylightOpening:"exterior"}) };
        room.add(mesh);
        if (part.style !== "wall") openingMeshes.push(mesh);
      }
      pickables.push(...openingMeshes);
      assemblies.set(opening.id, openingMeshes);
      const anchor = openingMeshes.find(mesh => mesh.name === "Window glass") ?? openingMeshes[0];
      if (anchor) {
        anchor.userData.openingDimensions = [opening.span, roomOptions.reviews[opening.id].height,
          Math.min(opening.bounds.maxX - opening.bounds.minX, opening.bounds.maxY - opening.bounds.minY)];
        parts.set(opening.id, anchor);
      }
    }
    renderer.domElement.dataset.openings = String(openingCount);
    const sketchItems = floorConcept ? [...drawing.items, ...floorConcept.proposals] : drawing.items;
    const bedrooms = roomOptions.bedrooms ?? [];
    const presentationDisplays = Object.assign({}, ...residential.map(record => record.display));
    const replaced = new Set([...bedrooms.flatMap(record => record.excluded ?? []),
      ...residential.flatMap(record=>record.parts.flatMap(piece=>piece.hold ? [] :
        piece.replacesCadIds ?? piece.quote?.replacesCadIds ?? (piece.cadId ? [piece.cadId] : [])))]);
    for (const item of sketchItems) {
      if (replaced.has(item.id)) continue;
      if (stage?.layout.sinkRun && stage.layout.sink?.id === item.id) continue;
      if (stage && item.casework) continue;
      const edit = edits[item.id] ?? {};
      const kind = edit.kind ?? item.kind;
      const height = (edit.height ?? heightForKind(kind, item)) / 1000;
      const start = room.children.length;
      roomHeight = Math.max(roomHeight, height + .004);
      const color = itemColors[kind] ?? itemColors.unknown;
      const { minX, maxX, minY, maxY } = item.bounds;
      const center = item.modelCenter ?? [(minX + maxX) / 2, (minY + maxY) / 2];
      const [x, z] = project(...center);
      const inLiving = living && !item.proposed && living.room.contains(center);
      const presentationModel = presentationDisplays[item.id];
      const knownAsset = roomOptions.objectAssets?.[item.id] ?? item.assetId ?? presentationModel?.assetId;
      const conceptAsset = !knownAsset && inLiving ? livingAssetFor(kind, item) : null;
      const asset = getLibraryAsset(knownAsset ?? conceptAsset);
      const pivot = new THREE.Group();
      pivot.name = item.pooja ? item.name : item.stairDirection && item.stairDirection !== "unknown" ? `Stairs · ${item.stairDirection.toUpperCase()}` :
        objectCategories[kind] ?? item.name;
      pivot.userData = item.proposed ? { objectLabel: `Proposed ${objectCategories[kind] ?? kind}`, roomId: item.roomId, concept: true }
        : { cadId: item.id, sourceIds: item.sourceIds, stairDirection: item.stairDirection };
      pivot.userData.kind = kind;
      if(presentationModel) pivot.userData.displayTrace=presentationModel;
      if (item.pooja) { pivot.userData.objectLabel = item.name; pivot.userData.pooja = item.pooja.variant; }
      pivot.position.set(x, 0, z);
      pivot.rotation.y = item.angle * Math.PI / 180;
      const itemTheme = getFloorConceptStyle(item.style ?? floorConcept?.styles[item.id]);
      const themeColor = itemTheme && (kind === "cabinet" || kind === "desk" ? itemTheme.casework :
        /sofa|bed|chair|bench|seat/.test(kind) ? itemTheme.textile : undefined);
      let meshes3d = [];
      if (kind === "stairs" && item.stairSteps?.length) {
        const material = new THREE.MeshStandardMaterial({ color: 0x94755e, roughness: .83 });
        const local = (x, y) => [(x - item.origin[0]) / 1000, (item.origin[1] - y) / 1000];
        const fullRise = Math.max(...item.stairSteps.map(step => Math.abs(step.rise ?? 0))) / 1000;
        for (const step of item.stairSteps) {
          const thickness = step.rise == null ? .014 : .15;
          const up = step.rise == null ? .018 : step.rise * height / Math.max(.01, fullRise) / 1000;
          const mesh = addPrism(step.outline, thickness, material, local);
          mesh.position.y = up - thickness;
          mesh.name = item.stairDirection === "unknown" ? "Stair tread · direction unverified" :
            `Stair tread · ${item.stairDirection.toUpperCase()}`;
          mesh.userData = { id: item.id, color: 0x94755e };
          meshes3d.push(mesh);
        }
        if (item.stairDirection === "down") walkWalls.push({ points: [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]]
          .map(point => project(...point)), closed: true });
      } else if (kind === "pooja" && item.pooja) {
        meshes3d = poojaMeshes(item, height);
      } else {
        meshes3d = schematicMeshes(kind, item, height, { detailedFurniture: roomOptions.reviewedPlan && !stage,
          wallHeight: wallHeightMetres });
      }
      if (!meshes3d.length && item.proposed) {
        const proxy = new THREE.Mesh(new THREE.BoxGeometry(item.size.width / 1000, height, item.size.depth / 1000),
          new THREE.MeshStandardMaterial({ color: themeColor ?? 0xa5a99b }));
        proxy.position.y = height / 2;
        proxy.name = item.name;
        proxy.userData = { id: item.id, color: themeColor ?? 0xa5a99b };
        proxy.castShadow = proxy.receiveShadow = true;
        meshes3d.push(proxy);
      }
      if (meshes3d.length) {
        renderer.domElement.dataset.schematicObjects = String(Number(renderer.domElement.dataset.schematicObjects ?? 0) + 1);
        pivot.add(...meshes3d);
        const livingFinish = inLiving ? {
          upholstery: living.objectFinishes?.[item.id]?.textile ?? living.layout.finishes.upholstery,
          tables: living.objectFinishes?.[item.id]?.tables ?? living.layout.finishes.tables,
          legs: living.objectFinishes?.[item.id]?.legs
        } : null;
        if (livingFinish) styleLivingFurniture(pivot, livingFinish, kind);
        else if (itemTheme && !item.pooja) {
          pivot.userData.scheme = itemTheme.id;
          const finishes = finishForPlanItem(itemTheme);
          styleLivingFurniture(pivot, finishes, kind === "bed" ? "sofa" : kind);
        }
        room.add(pivot);
        pickables.push(...meshes3d);
        if (!item.proposed && ["door", "window", "toilet", "washbasin", "kitchen sink", "faucet", "column", "stairs"].includes(kind)) {
          parts.set(item.id, pivot);
          assemblies.set(item.id, meshes3d);
        } else registerEditable(item.id, pivot, roomOptions);
        if (asset && (asset.kinds.includes(kind) || kind === "outdoor seat" && asset.kinds.includes("chair"))) queueLibraryAsset(asset, (model, size) => {
          // Split dining symbols store the outward back direction. Keep the seat
          // facing inward even when an explicit asset bypasses presentation fitting.
          if (item.seatStyle === "dining" && ["trial-v3-10", "trial-v3-11", "interior_38785"].includes(asset.id)) {
            model.rotation.y = Math.PI;
          }
          if (presentationModel && knownAsset === presentationModel.assetId) {
            const width = item.size.width / (1000 * size.width);
            const depth = item.size.depth / (1000 * size.depth);
            const vertical = edit.height ? height / size.height : Math.max(.76,Math.min(1.06,Math.sqrt(width * depth)));
            model.scale.set(width,vertical,depth);
            if (/^(sofa|chair|armchair)$/.test(kind)) model.rotation.y = Math.PI;
            const upholstery = { color:kind === "sofa" ? 0xccae91 : 0xcdbfaf, map:"linen", colorMap:false, roughness:.9, normalStrength:.16 };
            if (!asset.id.startsWith("trial-v3-") && (kind === "sofa" && asset.id !== "sofa_02" || presentationModel.role === "lounge" || presentationModel.finishUpholstery)) {
              styleLivingFurniture(model, { upholstery }, kind);
            }
            return;
          }
          if (conceptAsset) {
            model.scale.set(item.size.width / (1000 * size.width), height / size.height, item.size.depth / (1000 * size.depth));
            if (kind === "sofa" || kind === "chair") model.rotation.y = Math.PI;
            styleLivingFurniture(model, livingFinish, kind);
            return;
          }
          const scale = Math.min(item.size.width / 1000 / size.width, item.size.depth / 1000 / size.depth);
          model.scale.set(scale, edit.height || (item.proposed && kind !== "kitchen sink") ? height / size.height : scale, scale);
          if (item.proposed && kind === "kitchen sink") model.position.y = Math.max(0, height - size.height * scale);
          if (livingFinish) styleLivingFurniture(model, livingFinish, kind);
          else if (itemTheme) styleLivingFurniture(model, finishForPlanItem(itemTheme), kind === "bed" ? "sofa" : kind);
        }, meshes3d, item.id, pivot);
        continue;
      }
      const outline = objectFootprint(item.paths);
      if (outline) {
        const material = new THREE.MeshStandardMaterial({ color, roughness: .84 });
        const mesh = addPrism(outline.points, height, material, project);
        mesh.userData = { id: item.id, color };
        pickables.push(mesh);
      }
      for (const path of item.paths) {
        if (path === outline) continue;
        const material = outline ? line : new THREE.LineBasicMaterial({ color });
        const segment = addLine(path.points, path.closed, height + .004, material, project);
        if (!outline) {
          segment.userData = { id: item.id, color };
          pickables.push(segment);
        }
      }
      const meshes = room.children.slice(start);
      room.add(pivot);
      for (const mesh of meshes) pivot.attach(mesh);
      if (!/(?:sink|basin|window|door|hob|cooktop|built.?in)/i.test(item.name) && meshes.length) registerEditable(item.id, pivot, roomOptions);
      else parts.set(item.id, pivot);
      if (asset?.kinds.includes(kind) && item.size.width > 0 && item.size.depth > 0) {
        queueLibraryAsset(asset, (model, size) => {
          const scale = Math.min(item.size.width / 1000 / size.width, item.size.depth / 1000 / size.depth);
          model.scale.set(scale, edit.height ? height / size.height : scale, scale);
        }, meshes, item.id, pivot);
      }
    }
    for (const { pieces, locks } of bedrooms) {
      const bedroomRoots = new Map();
      for (const piece of pieces) {
        const root = new THREE.Group();
        root.name = bedroomLabel(piece);
        const [x,z] = project(...piece.position);
        root.position.set(x,(piece.lift ?? 0)/1000,z);
        root.rotation.y = THREE.MathUtils.degToRad(piece.angle);
        root.userData = { objectLabel: root.name, bedroomRole: piece.role, roomId: piece.roomId,
          ...(piece.cadId ? {cadId:piece.cadId} : {concept:true,proposalId:piece.id}),
          ...(piece.wallId && {pathId:piece.wallId}), ...(piece.windowId && {windowId:piece.windowId}),
          ...(piece.stacks && {curtainStacks:piece.stacks}), caseLocked: Boolean(locks?.[piece.id]) };
        bedroomGeometry(piece,root);
        if (piece.visualProxy?.frontAxis && !root.children.some(child=>child.isMesh)) {
          residentialGeometry({id:piece.id,label:root.name,size:[piece.width,piece.height,piece.depth],material:"wood"},root,project,{});
        }
        const parent = bedroomRoots.get(piece.bedId);
        if (parent) {
          root.position.set(0,(piece.lift ?? 0)/1000,0);
          root.rotation.y = 0;
          parent.add(root);
          parts.set(piece.id,root);
        } else {
          room.add(root);
          registerEditable(piece.id,root,roomOptions);
          bedroomRoots.set(piece.id,root);
        }
        for (const mesh of root.children) if (mesh.isMesh) {
          mesh.castShadow = mesh.receiveShadow = true;
          mesh.userData = {id:piece.id,color:mesh.material.color.getHex()};
          pickables.push(mesh);
        }
        if (piece.role==="art" || piece.role==="wash" || piece.role==="curtain" || piece.role==="headwall" ||
            piece.role==="reader" || piece.role==="rug") walkIgnored.add(root);
        const asset = getLibraryAsset(piece.assetId);
        const proxy = piece.visualProxy;
        const fallback = proxy?.frontAxis ? root.children.filter(child=>child.isMesh) : [];
        if (asset) queueLibraryAsset(asset,(model,size) => {
          if (proxy?.frontAxis) {
            fitPlannedModel(model,size,[piece.width,piece.height,piece.depth],proxy.frontAxis);
            return;
          }
          if (["bed","bedding","rug"].includes(piece.role)) model.scale.set(
            piece.width/1000/size.width, 1, piece.depth/1000/size.depth);
          if (piece.role==="reader") model.position.set(0,-asset.rawOriginFromFloorMm/1000,.015);
          if (piece.role==="art") model.position.z=.024;
        },fallback,piece.id,root);
      }
    }
    function previewShade(fixture, mesh) {
      const material = mesh.material;
      if (!material || !Number.isFinite(fixture.emission) || !material.emissive?.getHex()) return;
      if (!originalShades.has(material)) originalShades.set(material,material.emissiveIntensity);
      mesh.userData.lightingOriginalEmission = originalShades.get(material);
      material.emissiveIntensity = mesh.userData.lightingOriginalEmission*Math.max(0,fixture.emission);
    }
    function fitFixtureModel(fixture, model) {
      model.updateMatrixWorld(true);
      if (fixture.mount === "suspended") {
        const bounds = new THREE.Box3().setFromObject(model,true);
        const delta = (wallHeight-(fixture.lift ?? 0))/1000-bounds.max.y;
        model.traverse(mesh=>{
          if (!mesh.isMesh || !/pendant suspension|ceiling canopy/i.test(mesh.name)) return;
          const stem = /suspension/i.test(mesh.name);
          const range = new THREE.Box3().setFromObject(mesh,true);
          const extent = Math.max(.001,range.max.y-range.min.y);
          const adjustment = stem ? Math.max(delta,-extent+.006) : delta;
          const positions = mesh.geometry.getAttribute("position");
          const inverse = mesh.matrixWorld.clone().invert();
          const point = new THREE.Vector3();
          for (let i=0;i<positions.count;i++) {
            point.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld);
            point.y += adjustment*(stem ? (point.y-range.min.y)/extent : 1);
            point.applyMatrix4(inverse);
            positions.setXYZ(i,point.x,point.y,point.z);
          }
          positions.needsUpdate = true;
          mesh.geometry.computeBoundingBox();
          mesh.geometry.computeBoundingSphere();
        });
      }
      model.traverse(mesh=>previewShade(fixture,mesh));
    }
    function bindWorkspace(fixture, group, meshes, bodyAsset) {
      claimedFixtureIds.add(fixture.id);
      group.userData.lightingFixtureId = fixture.id;
      parts.set(fixture.id,group);
      for (const mesh of meshes) {
        mesh.userData.id = fixture.id;
        previewShade(fixture,mesh);
      }
      const position = workspaceEmitter(fixture,group,{
        selected:lightingSelection.has(fixture.id) && Boolean(lighting?.editing),
        shadows:shadowFixtures.includes(fixture),
        artificial:lighting?.environment?.artificial ?? 1
      });
      if (!bodyAsset && !meshes.length || lightingSelection.has(fixture.id) && lighting?.editing) {
        const marker = new THREE.Mesh(new THREE.SphereGeometry(.054,12,8),
          new THREE.MeshBasicMaterial({color:0xe3a056,toneMapped:false}));
        marker.name = "Fixture editing marker";
        marker.position.copy(position);
        marker.userData = { lightingGuide:true,id:fixture.id,color:0xe3a056 };
        group.add(marker);
        pickables.push(marker);
      }
    }
    function fixturePrimitives(piece, fixture) {
      if (!fixture || fixture.mount !== "suspended" || !piece.primitives) return piece.primitives;
      const adjustment = (piece.lift ?? 0)-(fixture.lift ?? 0);
      return piece.primitives.flatMap(spec=>{
        if (spec.name === "Ceiling canopy") {
          return [{...spec,offset:[spec.offset[0],spec.offset[1]+adjustment,spec.offset[2]]}];
        }
        if (spec.name !== "Suspension") return [spec];
        if (spec.size[1]+adjustment<12) return [];
        return [{...spec,size:[spec.size[0],spec.size[1]+adjustment,spec.size[2]],
          offset:[spec.offset[0],spec.offset[1]+adjustment/2,spec.offset[2]]}];
      });
    }
    for (const design of residential) {
      for (const piece of design.parts) {
        const fixture = linkedFixtures.get(piece.id);
        const replacement = fixture?.assetId && fixture.assetId !== piece.assetId && getLibraryAsset(fixture.assetId);
        const group = new THREE.Group();
        group.name = piece.label;
        const [x,z] = project(...(fixture?.position ?? piece.position));
        group.position.set(x,(fixture?.lift ?? piece.lift ?? 0)/1000,z);
        group.rotation.y = THREE.MathUtils.degToRad(fixture?.angle ?? piece.angle ?? 0);
        group.userData = { objectLabel:piece.label, residentialRole:piece.role, residentialId:piece.id,
          roomId:design.room.id, concept:true, designCase:piece.designCase, caseRelationship:piece.relationship, caseLocked:piece.locked, residentialFixed:Boolean(piece.polygon),
          conceptHold:Boolean(piece.hold),
          quoteGroupId:piece.quoteGroupId, quoteStatus:piece.hold ? "Needs layout review" :
            piece.quote === null ? "Included in assembly" : piece.quote?.optional ? "Optional" : "Draft quantity", residentialSourceId:piece.cadId ?? piece.replacesCadIds?.[0] ??
            piece.quote?.replacesCadIds?.[0] ?? piece.sourceId, pathId:piece.pathId };
        room.add(group);
        const proxy = !fixture && piece.visualProxy;
        const displayed = fixture ? {...piece,light:null,primitives:replacement
          ? workspaceFixtureBody(fixture,wallHeight) : fixturePrimitives(piece,fixture)}
          : proxy?.frontAxis ? {...piece,assetId:undefined} : piece;
        const meshes = residentialGeometry(displayed,group,project,design.brief);
        pickables.push(...meshes);
        if (piece.polygon || piece.lift > 400 || /rug|rail|guard|light|mirror|trim|skirting/i.test(piece.role)) {
          walkIgnored.add(group);
        }
        registerEditable(piece.id,group,roomOptions);
        const asset = replacement || getLibraryAsset(piece.assetId);
        if (fixture) bindWorkspace(fixture,group,meshes,asset);
        if (asset) queueLibraryAsset(asset,(model,size)=>{
          if (proxy?.frontAxis) fitPlannedModel(model,size,piece.size,proxy.frontAxis);
          else if (!replacement && !piece.fixtureDefinition && piece.size) model.scale.set(piece.size[0]/(1000*size.width),piece.size[1]/(1000*size.height),piece.size[2]/(1000*size.depth));
          if (fixture) fitFixtureModel(fixture,model);
        },meshes,fixture?.id ?? piece.id,group);
      }
    }
    for (const fixture of lightingFixtures) {
      if (claimedFixtureIds.has(fixture.id) || !fixture.position) continue;
      const group = new THREE.Group();
      const [x,z] = project(...fixture.position);
      group.position.set(x,(fixture.lift ?? 0)/1000,z);
      group.rotation.y = THREE.MathUtils.degToRad(fixture.angle ?? 0);
      group.name = fixture.label;
      group.userData = {objectLabel:fixture.label};
      room.add(group);
      const body = {...fixture,light:null,primitives:workspaceFixtureBody(fixture,wallHeight)};
      const meshes = residentialGeometry(body,group,project,lighting.brief ?? {});
      pickables.push(...meshes);
      walkIgnored.add(group);
      const asset = fixture.assetId && getLibraryAsset(fixture.assetId);
      bindWorkspace(fixture,group,meshes,asset);
      if (asset) queueLibraryAsset(asset,model=>fitFixtureModel(fixture,model),meshes,fixture.id,group);
    }
    renderer.domElement.dataset.lightingFixtures = String(claimedFixtureIds.size);
    for (const aperture of lighting?.apertures ?? []) {
      const [x,z]=project(...aperture.position);
      const marker=new THREE.Object3D();
      marker.name="Reviewed daylight aperture "+aperture.id;
      marker.position.set(x,aperture.height/2000,z);
      marker.userData.daylightAperture={width:aperture.width/1000,height:aperture.height/1000,axis:aperture.axis};
      room.add(marker);
    }
    if (living) {
      const { root, pickables: mediaParts } = buildLivingScene(living.layout, project);
      room.add(root);
      if (!living.retainCabinetOnly) room.add(buildLivingStyling(living.layout,living.room,drawing,project));
      pickables.push(...mediaParts);
      for (const component of root.children) {
        if (!component.userData.id) continue;
        parts.set(component.userData.id, component);
      }
    }
    if (stage) {
      const start = room.children.length;
      pickables.push(...addKitchen(room, project, stage, wallHeight));
      const appliances = new Map();
      room.children.slice(start).forEach(part => {
        if (!part.isMesh) return;
        const centre = new THREE.Box3().setFromObject(part).getCenter(new THREE.Vector3());
        const key = centre.toArray().map(value => Math.round(value * 1000)).join(":");
        const id = part.userData.objectId ?? (part.userData.cabinetId ? `cabinet:${part.userData.cabinetId}` : `part:${part.name}:${key}`);
        part.userData.id = id;
        if (!parts.has(id)) parts.set(id, part);
        if (!assemblies.has(id)) assemblies.set(id, []);
        assemblies.get(id).push(part);
        if (part.userData.objectLabel === "Refrigerator") {
          if (!appliances.has(id)) appliances.set(id, []);
          appliances.get(id).push(part);
        }
        if (!pickables.includes(part)) pickables.push(part);
      });
      for (const [id, meshes] of appliances) {
        const bounds = meshes.reduce((box, mesh) => box.expandByObject(mesh), new THREE.Box3());
        const pivot = new THREE.Group();
        pivot.name = "Refrigerator";
        pivot.userData = { ...meshes[0].userData };
        bounds.getCenter(pivot.position);
        pivot.position.y = bounds.min.y;
        room.add(pivot);
        for (const mesh of meshes) pivot.attach(mesh);
        registerEditable(id, pivot, roomOptions);
      }
      const { envelope, runs, sink, sinkRun, counterHeight, elevation } = stage.layout;
      const accessory = getLibraryAsset(stage.accessory);
      if (accessory) {
        const site = runs.flatMap(run => [0.64, 0.82, 0.36].map(fraction => ({ run, y: run.minY + (run.maxY - run.minY) * fraction })))
          .find(({ run, y }) => {
            const niche = elevation?.walls[run.side]?.niche;
            return y > run.minY + 210 && y < run.maxY - 280 && (run.side !== sinkRun || !sink
              || y < sink.bounds.minY - 210 || y > sink.bounds.maxY + 210)
              && (!niche || y < niche.from - 210 || y > niche.to + 210)
              && (stage.layout.hob?.side !== run.side || Math.abs(y - stage.layout.hob.y) > 510);
          });
        if (site) queueLibraryAsset(accessory, (model, size) => {
          const [x, z] = project((site.run.minX + site.run.maxX) / 2, site.y);
          const scale = Math.min(1, .26 / size.width, .26 / size.depth, .34 / size.height);
          model.scale.setScalar(scale);
          model.position.set(x, counterHeight / 1000, z);
        });
      }
      const aisleLeft = runs.find(run => run.side === "left")?.maxX ?? envelope.minX;
      const aisleRight = runs.find(run => run.side === "right")?.minX ?? envelope.maxX;
      const span = aisleRight - aisleLeft;
      const fromLeft = sinkRun !== "left";
      const forward = envelope.maxY - envelope.minY;
      const [px, pz] = project(aisleLeft + span * (fromLeft ? .28 : .72), envelope.minY + Math.min(140, forward * .08));
      const [tx, tz] = project(aisleLeft + span * (fromLeft ? .66 : .34), envelope.minY + forward * .76);
      kitchenCamera = { position: [px, Math.min(1.43, wallHeightMetres * .62), pz],
        target: [tx, counterHeight / 1000 + .255, tz] };
      if (sinkRun && sink) {
        const [, sinkZ] = project(...sink.point);
        // Photograph the measured sink from the other end if it is directly beside the camera.
        if (pz - sinkZ < .82) {
          kitchenCamera.position[2] = project(aisleLeft, envelope.maxY - Math.min(140, forward * .08))[1];
          kitchenCamera.target[2] = project(aisleLeft, envelope.maxY - forward * .76)[1];
        }
      }
    }
    enableFittedGeometry(assemblies, roomOptions);
    releaseUnusedMaterialMaps(room);
    loadedMaterialMaps(room).then(schedule, schedule);
    if (resetCamera) fit();
    highlight(selected);
  }

  function interior() {
    walk.stop();
    controls.maxPolarAngle = orbitPolarLimit;
    camera.fov = kitchenCamera ? 41 : 36;
    camera.near = .012;
    camera.far = Math.max(35, roomDepth * 20);
    camera.updateProjectionMatrix();
    controls.minDistance = .15;
    controls.maxDistance = Math.max(10, roomDepth * 3);
    controls.target.fromArray(kitchenCamera?.target ?? [.025 * roomWidth, 1.24, -roomDepth * .35]);
    camera.position.fromArray(kitchenCamera?.position ?? [-.025 * roomWidth, Math.min(1.61, roomHeight * .72), roomDepth * .43]);
    controls.update();
    schedule();
  }

  function startWalkthrough(drawingPoint) {
    if (!projectWall || roomHeight < .9) return false;
    const eye = Math.min(1.58, roomHeight - .23);
    const obstacles = [...walkWalls];
    room.updateMatrixWorld(true);
    for (const child of room.children) {
      if (walkIgnored.has(child) || !(child.isMesh || child.isGroup)) continue;
      const { min, max } = new THREE.Box3().setFromObject(child);
      if (min.y > eye + .13 || max.y < .08 || max.x - min.x < .015 || max.z - min.z < .015) continue;
      obstacles.push({ closed: true, points: [[min.x, min.z], [max.x, min.z], [max.x, max.z], [min.x, max.z]] });
    }
    const space = createWalkSpace([-roomWidth / 2, -roomDepth / 2, roomWidth / 2, roomDepth / 2], obstacles);
    const horizontal = ([x, , z]) => [x, z];
    const interiorStart = kitchenCamera && horizontal(kitchenCamera.position);
    const candidates = drawingPoint ? [projectWall(...drawingPoint)] : [
      camera.position.y <= eye + .15 && horizontal(camera.position.toArray()),
      interiorStart, ...walkAnchors, [0, 0]
    ].filter(Boolean);
    let point;
    for (const candidate of candidates) {
      point = space.spawn(candidate, drawingPoint ? .64 : 2.4);
      if (point) break;
    }
    if (!point) return false;
    const target = !drawingPoint && kitchenCamera ? horizontal(kitchenCamera.target)
      : [point[0], point[1] - 1];
    walk.start({ point, eye, target, space, far: Math.max(35, roomDepth * 8, roomWidth * 8) });
    return true;
  }

  async function exportGlb({ renderOnly = false } = {}) {
    await assetsReady();
    const snapshot = room.clone(true);
    snapshot.name = currentRoomOptions.living ? "Living and dining concept" :
      currentRoomOptions.floorConcept ? "Floor furnishing concept" : furnished ? "Furnished kitchen concept" : "Schematic CAD room";
    snapshot.userData.schematic = true;
    snapshot.userData.cameraFov = camera.fov;
    const geometries = new Map();
    const materials = new Map();
    try {
      await loadedMaterialMaps(snapshot);
      const outlines = [];
      snapshot.traverse(object => {
        if (object.userData.lightingGuide || object.parent?.userData.lightingFixtureId && object.userData.residentialPreviewLight ||
            renderOnly && (object.isLine || object.userData.bedroomPreviewLight || object.userData.residentialPreviewLight)) outlines.push(object);
      });
      for (const outline of outlines) outline.removeFromParent();
      for (const mesh of snapshot.children) {
        // The outlines below each solid are drawn only to make the interactive preview easier to read.
        if (mesh.isMesh) for (const child of [...mesh.children]) if (child.isLineSegments) mesh.remove(child);
      }
      snapshot.traverse(object => {
        if (!object.geometry || !object.material) return;
        if (!geometries.has(object.geometry)) geometries.set(object.geometry, object.geometry.clone());
        object.geometry = geometries.get(object.geometry);
        const original = object.material;
        if (!materials.has(original)) materials.set(original, new Map());
        const variants = materials.get(original);
        const color = object.userData.color;
        if (!variants.has(color)) {
          const copy = object.isLine ? new THREE.MeshBasicMaterial({
            color: original.color, opacity: original.opacity, transparent: original.transparent
          }) : original.clone();
          if (color != null) copy.color.setHex(color);
          if (object.userData.lightingOriginalEmission !== undefined) copy.emissiveIntensity = object.userData.lightingOriginalEmission;
          variants.set(color, copy);
        }
        object.material = variants.get(color);
      });
      const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
      return await new GLTFExporter().parseAsync(snapshot, { binary: true });
    } finally {
      for (const geometry of geometries.values()) geometry.dispose();
      for (const variants of materials.values()) for (const material of variants.values()) material.dispose();
    }
  }

  renderer.domElement.addEventListener("pointerdown", event => {
    if (walk.active) return;
    dragged = resize.dragging;
    if (event.button === 0) pointer = { x: event.clientX, y: event.clientY, id: event.pointerId };
  });
  renderer.domElement.addEventListener("pointerup", event => {
    if (walk.active) return;
    if (event.pointerId !== pointer?.id) return;
    const start = pointer;
    pointer = undefined;
    if (dragged || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) return;
    const box = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      1 - ((event.clientY - box.top) / box.height) * 2
    ), camera);
    const targets = wallTargets.length ? pickables.concat(wallTargets) : pickables;
    const [hit] = ray.intersectObjects(targets, false).slice(0, 1).concat(ray.intersectObjects(surfaces, false).slice(0, 1));
    if (hit) onSelect(hit.object.userData.id,{additive:event.shiftKey || event.altKey || event.ctrlKey || event.metaKey});
  });
  renderer.domElement.addEventListener("pointercancel", () => { pointer = undefined; });
  controls.addEventListener("change", schedule);
  new ResizeObserver(schedule).observe(host);
  return {
    setDrawing, setWallReview, setGrid, select: highlight, fit, focus, focusRegion, showPlanCamera, planRenderZone,
    interior, draw: schedule, pose, restorePose, capture, exportGlb, assetsReady, inspect,
    startWalkthrough, stopWalkthrough: walk.stop, walkStep: walk.step,
    get walking() { return walk.active; },
    editableObjects() {
      return [...new Map([...parts, ...editable])].map(([id, pivot]) => [id, pivot.userData.pathId && !pivot.userData.bedroomRole && !pivot.userData.residentialRole
        ? `${pivot.name} · ${pivot.userData.pathId}` : pivot.userData.objectLabel ?? pivot.name]);
    },
    setScaleHandles(value, mode = "scale", snap = false) {
      showHandles = value;
      resize.setMode(mode);
      resize.setSpace(mode === "scale" ? "local" : "world");
      resize.showX = resize.showZ = mode !== "rotate";
      resize.showY = true;
      resize.setTranslationSnap(snap ? .01 : null);
      resize.setRotationSnap(snap ? Math.PI / 12 : null);
      updateInspection();
    },
    async suggestViews() {
      await assetsReady();
      await loadedMaterialMaps(room);
      return scoreViewSuggestions(room, { ceiling: roomHeight, interior: kitchenCamera, selectedId: selected });
    },
    zoom(factor) {
      if (walk.active) return;
      const offset = camera.position.clone().sub(controls.target);
      offset.setLength(THREE.MathUtils.clamp(offset.length() / factor, controls.minDistance, controls.maxDistance));
      camera.position.copy(controls.target).add(offset);
      controls.update();
      schedule();
    }
  };
}
