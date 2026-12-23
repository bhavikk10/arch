import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { framePerspective } from "./scene-camera.js";

export function createModelPreview(host, onPick = () => {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setClearColor(0xeef2ed);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.domElement.setAttribute("aria-label", "Imported 3D model");
  host.append(renderer.domElement);
  const scene = new THREE.Scene();
  const pivot = new THREE.Group();
  const upright = new THREE.Group();
  pivot.add(upright);
  scene.add(pivot);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x879385, 2.1));
  const light = new THREE.DirectionalLight(0xfff8e9, 2.3);
  light.position.set(4, 7, 3);
  scene.add(light);
  const camera = new THREE.PerspectiveCamera(38, 1, .001, 100);
  const controls = new OrbitControls(camera, renderer.domElement);
  const section = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
    color: 0x4d9aa4, opacity: .33, transparent: true, side: THREE.DoubleSide, depthWrite: false
  }));
  section.rotation.x = -Math.PI / 2;
  section.visible = false;
  scene.add(section);
  const pickedBounds = new THREE.Box3();
  const highlight = new THREE.Box3Helper(pickedBounds, 0x276e4a);
  highlight.visible = false;
  scene.add(highlight);
  const ray = new THREE.Raycaster();
  let pointer, selected, undo;
  const frame = new THREE.Box3();
  const isometric = new THREE.Vector3(.76, 1.06, 1).normalize();
  let pending = false;
  let renderedWidth;
  let renderedHeight;

  function draw() {
    pending = false;
    const { clientWidth: width, clientHeight: height } = host;
    if (!width || !height) return;
    if (width !== renderedWidth || height !== renderedHeight) {
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderedWidth = width;
      renderedHeight = height;
      if (!frame.isEmpty()) fit(camera.position.clone().sub(controls.target).normalize());
    }
    renderer.render(scene, camera);
  }

  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(draw);
  }

  new ResizeObserver(schedule).observe(host);
  controls.addEventListener("change", schedule);
  renderer.domElement.addEventListener("pointerdown", event => { pointer = [event.clientX, event.clientY]; });
  function selectedMatrix(target) {
    const { node, instance } = target;
    if (instance !== undefined) {
      const matrix = new THREE.Matrix4();
      node.getMatrixAt(instance, matrix);
      return matrix;
    }
    if (node.matrixAutoUpdate) node.updateMatrix();
    return node.matrix.clone();
  }

  function setMatrix(target, matrix) {
    const { node, instance } = target;
    if (instance !== undefined) {
      node.setMatrixAt(instance, matrix);
      node.instanceMatrix.needsUpdate = true;
      node.computeBoundingSphere();
    } else {
      node.matrixAutoUpdate = false;
      node.matrix.copy(matrix);
      node.matrixWorldNeedsUpdate = true;
    }
    node.updateWorldMatrix(true, true);
  }

  function showPicked() {
    const { node, instance } = selected;
    if (instance === undefined) pickedBounds.setFromObject(node);
    else {
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
      pickedBounds.copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld.clone().multiply(selectedMatrix(selected)));
    }
    onPick({ id: instance === undefined ? node.uuid : `${node.uuid}:${instance}`, label: node.name || "Unnamed mesh",
      cadId: node.userData.cadId ?? (node.userData.cabinetId && `cabinet:${node.userData.cabinetId}`),
      editable: selected.editable, canUndo: Boolean(undo), size: pickedBounds.getSize(new THREE.Vector3()).toArray().map(n => n * 1000) });
    schedule();
  }

  renderer.domElement.addEventListener("pointerup", event => {
    if (!pointer || Math.hypot(event.clientX - pointer[0], event.clientY - pointer[1]) > 5) return;
    const box = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2), camera);
    const hit = ray.intersectObject(upright, true).find(entry => entry.object.isMesh);
    highlight.visible = Boolean(hit);
    if (!hit) { selected = null; onPick(null); schedule(); return; }
    let node = hit.object;
    if (hit.instanceId === undefined) {
      while (node.parent !== upright && !node.userData.cadId && !node.userData.cabinetId) node = node.parent;
      if (!node.userData.cadId && !node.userData.cabinetId) node = hit.object;
    }
    let editable = true;
    node.traverse(part => { if (part.isSkinnedMesh || part.morphTargetInfluences?.length) editable = false; });
    selected = { node, instance: hit.instanceId, editable };
    showPicked();
  });

  function fit(direction = isometric) {
    framePerspective(camera, controls, frame, direction, host.clientWidth / Math.max(1, host.clientHeight));
    schedule();
  }

  return {
    show(model, options, bounds) {
      highlight.visible = false;
      selected = undo = null;
      onPick(null);
      upright.clear();
      upright.add(model.scene);
      upright.rotation.x = options.up === "z" ? -Math.PI / 2 : 0;
      pivot.rotation.y = options.quarterTurns * Math.PI / 2;
      upright.scale.setScalar(options.millimetres / 1000);
      this.setBounds(bounds);
      fit();
    },
    setBounds(bounds) {
      frame.min.set(bounds.minX / 1000, bounds.minZ / 1000, -bounds.maxY / 1000);
      frame.max.set(bounds.maxX / 1000, bounds.maxZ / 1000, -bounds.minY / 1000);
    },
    apply({ offset, turn, scale }) {
      if (!selected?.editable || offset.length !== 3 || offset.some(value => !Number.isFinite(value) || Math.abs(value) > 20_000)
        || !Number.isFinite(turn) || Math.abs(turn) > 360 || !Number.isFinite(scale) || scale < .05 || scale > 20) return false;
      const [right, forward, up] = offset;
      const centre = pickedBounds.getCenter(new THREE.Vector3());
      centre.y = pickedBounds.min.y;
      const delta = new THREE.Matrix4().makeTranslation(centre.x + right / 1000, centre.y + up / 1000, centre.z - forward / 1000)
        .multiply(new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(turn)))
        .multiply(new THREE.Matrix4().makeScale(scale, scale, scale))
        .multiply(new THREE.Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z));
      const { node, instance } = selected;
      const reference = instance === undefined ? node.parent : node;
      reference.updateWorldMatrix(true, false);
      const matrix = selectedMatrix(selected);
      undo = { target: selected, matrix };
      setMatrix(selected, reference.matrixWorld.clone().invert().multiply(delta).multiply(reference.matrixWorld).multiply(matrix));
      showPicked();
      return true;
    },
    undoEdit() {
      if (!undo) return false;
      setMatrix(undo.target, undo.matrix);
      undo = null;
      if (selected) showPicked();
      return true;
    },
    cut(bounds, height) {
      section.visible = Boolean(bounds) && Number.isFinite(height);
      if (section.visible) {
        const spanX = (bounds.maxX - bounds.minX) / 1000;
        const spanY = (bounds.maxY - bounds.minY) / 1000;
        section.position.set((bounds.minX + bounds.maxX) / 2000,
          (bounds.minZ + height) / 1000, -(bounds.minY + bounds.maxY) / 2000);
        section.scale.set(spanX * 1.05, spanY * 1.05, 1);
      }
      schedule();
    },
    fit
  };
}
