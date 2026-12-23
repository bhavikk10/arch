import { EdgesGeometry, LoadingManager, Matrix4, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import dracoWasm from "three/addons/libs/draco/gltf/draco_decoder.wasm?url";
import dracoWrapper from "three/addons/libs/draco/gltf/draco_wasm_wrapper.js?url";

const fileBase = "https://cad-model.invalid/";
export const maxModelBytes = 100 * 1024 * 1024;
const maxTriangles = 500_000;

export function disposeModel(root) {
  const resources = new Set();
  const images = new Set();
  root.traverse(object => {
    if (object.geometry) resources.add(object.geometry);
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!material) continue;
      resources.add(material);
      for (const value of Object.values(material)) {
        if (value?.isTexture) {
          resources.add(value);
          if (typeof value.image?.close === "function") images.add(value.image);
        }
      }
    }
  });
  for (const resource of resources) resource.dispose();
  for (const image of images) image.close();
}

export function readModelGeometry(scanned) {
  const transform = new Matrix4();
  const fromParent = new Matrix4();
  const instance = new Matrix4();
  const vertex = new Vector3();
  const meshes = [];
  const lines = [];
  let triangleCount = 0;
  let lineCount = 0;
  let skipped = 0;
  scanned.updateWorldMatrix(true, true);
  if (scanned.parent) fromParent.copy(scanned.parent.matrixWorld).invert();
  scanned.traverseVisible(object => {
    if (!object.isMesh && !object.isLine && !object.isPoints) return;
    const position = object.geometry?.getAttribute("position");
    if ((!object.isMesh && !object.isLine) || !position || object.isSkinnedMesh || object.morphTargetInfluences?.some(Boolean)) {
      skipped++;
      return;
    }
    const count = object.geometry.index?.count ?? position.count;
    if (object.isLine) {
      const segments = object.isLineSegments ? Math.floor(count / 2) : Math.max(0, count - (object.isLineLoop ? 0 : 1));
      lineCount += segments;
      if (lineCount > maxTriangles) throw new Error("This model exceeds 500,000 line segments. Export a simplified room or split the model.");
      if (segments) lines.push({ object, position, count, segments });
      return;
    }
    const instances = object.isInstancedMesh ? object.count : 1;
    triangleCount += Math.floor(count / 3) * instances;
    if (triangleCount > maxTriangles) throw new Error("This model exceeds 500,000 triangles. Export a simplified room or split the model.");
    if (count >= 3 && instances) meshes.push({ object, position, count, instances });
  });
  if (!triangleCount) throw new Error("No static triangle meshes were found in the default model scene.");

  const triangles = new Float64Array(triangleCount * 9);
  const edgeGroups = [];
  let edgeCoordinates = 0;
  let offset = 0;
  const point = (positions, index) => {
    vertex.fromBufferAttribute(positions, index).applyMatrix4(transform);
    if (!Number.isFinite(vertex.x) || !Number.isFinite(vertex.y) || !Number.isFinite(vertex.z)) {
      throw new Error("The model contains non-finite geometry.");
    }
  };
  for (const { object, position, count, instances } of meshes) {
    const data = object.geometry.index;
    const edges = new EdgesGeometry(object.geometry, 15);
    try {
      const features = edges.getAttribute("position");
      const group = new Float64Array(features.count * instances * 3);
      let edgeOffset = 0;
      for (let n = 0; n < instances; n++) {
        transform.multiplyMatrices(fromParent, object.matrixWorld);
        if (object.isInstancedMesh) {
          object.getMatrixAt(n, instance);
          transform.multiply(instance);
        }
        for (let i = 0; i < count - count % 3; i++) {
          point(position, data ? data.getX(i) : i);
          vertex.toArray(triangles, offset);
          offset += 3;
        }
        for (let i = 0; i < features.count; i++) {
          point(features, i);
          vertex.toArray(group, edgeOffset);
          edgeOffset += 3;
        }
      }
      edgeGroups.push(group);
      edgeCoordinates += group.length;
    } finally {
      edges.dispose();
    }
  }
  const edges = new Float64Array(edgeCoordinates + lineCount * 6);
  let index = 0;
  for (const group of edgeGroups) {
    edges.set(group, index);
    index += group.length;
  }
  for (const { object, position, count, segments } of lines) {
    const data = object.geometry.index;
    transform.multiplyMatrices(fromParent, object.matrixWorld);
    for (let i = 0; i < segments; i++) {
      const start = object.isLineSegments ? i * 2 : i;
      const end = (start + 1) % count;
      point(position, data ? data.getX(start) : start);
      vertex.toArray(edges, index);
      point(position, data ? data.getX(end) : end);
      vertex.toArray(edges, index + 3);
      index += 6;
    }
  }
  return { triangles, edges, skipped, triangleCount };
}

export async function readGlTf(files) {
  const modelFiles = files.filter(file => /\.(?:glb|gltf)$/i.test(file.name));
  if (modelFiles.length !== 1) {
    throw new Error("Select one GLB or glTF file. Export SketchUp or 3ds Max models to GLB first.");
  }
  if (files.reduce((size, file) => size + file.size, 0) > maxModelBytes) throw new Error("Select up to 100 MB of local model files.");
  const root = modelFiles[0];
  const byName = new Map();
  for (const file of files) {
    if (byName.has(file.name)) throw new Error(`Two selected files share the name ${file.name}.`);
    byName.set(file.name, file);
  }

  const urls = new Map();
  const manager = new LoadingManager();
  manager.setURLModifier(url => {
    if (/^(?:data:|blob:)/i.test(url)) return url;
    const resolved = new URL(url, fileBase);
    if (resolved.origin !== new URL(fileBase).origin) throw new Error("Select local model assets. Remote references are unsupported.");
    const name = decodeURIComponent(resolved.pathname.split("/").at(-1));
    const asset = byName.get(name);
    if (!asset) throw new Error(`Missing local model asset ${name}. Select its companion files or export a self-contained GLB.`);
    if (!urls.has(name)) urls.set(name, URL.createObjectURL(asset));
    return urls.get(name);
  });

  const decoder = new DRACOLoader().setDecoderPath({ js: dracoWrapper, wasm: dracoWasm });
  const loader = new GLTFLoader(manager).setDRACOLoader(decoder).setMeshoptDecoder(MeshoptDecoder);
  let scene;
  try {
    const data = /\.glb$/i.test(root.name) ? await root.arrayBuffer() : await root.text();
    ({ scene } = await loader.parseAsync(data, fileBase));
    if (!scene) throw new Error("This file has no default scene.");
    return { name: root.name, scene, ...readModelGeometry(scene) };
  } catch (error) {
    if (scene) disposeModel(scene);
    throw error;
  } finally {
    decoder.dispose();
    for (const url of urls.values()) URL.revokeObjectURL(url);
  }
}
