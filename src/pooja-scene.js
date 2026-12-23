import * as THREE from "three";

export function poojaMeshes(item, height) {
  const { width, depth } = item.size;
  const { variant, timber, stone, metal, backing } = item.pooja;
  const w = width / 1000, d = depth / 1000, h = height;
  const screened = variant !== "open";
  const meshes = [];
  const wood = new THREE.MeshStandardMaterial({ name: item.pooja.finish, color: timber, roughness: .68 });
  const inset = new THREE.MeshStandardMaterial({ color: backing, roughness: .77 });
  const slab = new THREE.MeshStandardMaterial({ color: stone, roughness: .57 });
  const brass = new THREE.MeshStandardMaterial({ color: metal, roughness: .37, metalness: .48 });
  const diffuser = new THREE.MeshStandardMaterial({ color: 0xffe4b8, emissive: 0xffc878, emissiveIntensity: .65 });

  function part(name, geometry, x, y, z, material) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.position.set(x, y, z);
    mesh.userData = { id: item.id, color: material.color.getHex() };
    mesh.castShadow = material !== diffuser;
    mesh.receiveShadow = true;
    meshes.push(mesh);
    return mesh;
  }

  function box(name, sx, sy, sz, x, y, z, material = wood) {
    return part(name, new THREE.BoxGeometry(sx, sy, sz), x, y, z, material);
  }

  const top = h * .37;
  const plinth = h * .041;
  const stoneThickness = h * .032;
  const storageHeight = top - plinth - stoneThickness;
  const storageY = plinth + storageHeight / 2;
  box("Recessed plinth", w * .87, plinth, d * .8, 0, plinth / 2, d * .035);
  box("Closed storage", w * .97, storageHeight, d * .92, 0, storageY, d * .016);
  for (const side of [-1, 1]) {
    box("Storage door", w * .46, storageHeight * .94, d * .045, side * w * .24, storageY, -d * .454);
    box("Recessed brass pull", w * .095, h * .008, d * .018, side * w * .10, storageY + storageHeight * .27, -d * .48, brass);
  }
  box("Prayer platform", w, stoneThickness, d, 0, top - stoneThickness / 2, 0, slab);

  const capDepth = d * (screened ? .96 : .48);
  const capZ = d * .48 - capDepth / 2;
  const capHeight = h * .040;
  const ceiling = h - capHeight;
  const nicheHeight = ceiling - top;
  box("Canopy", w * .96, capHeight, capDepth, 0, h - capHeight / 2, capZ);
  box("Back panel", w * .91, nicheHeight, d * .075, 0, top + nicheHeight / 2, d * .43);
  const panelWidth = w * .73;
  const panelBottom = top + h * .045;
  const panelTop = ceiling - h * .075;
  const panel = new THREE.Shape();
  panel.moveTo(-panelWidth / 2, panelBottom);
  panel.lineTo(panelWidth / 2, panelBottom);
  panel.lineTo(panelWidth / 2, panelTop - h * .11);
  panel.quadraticCurveTo(panelWidth / 2, panelTop, 0, panelTop);
  panel.quadraticCurveTo(-panelWidth / 2, panelTop, -panelWidth / 2, panelTop - h * .11);
  panel.closePath();
  part("Arched inset", new THREE.ExtrudeGeometry(panel, { depth: d * .042, bevelEnabled: false }), 0, 0, d * .36, inset);
  box("LED housing", w * .69, h * .019, d * .12, 0, ceiling - h * .0095, d * .125, brass);
  box("Warm LED task light", w * .62, h * .005, d * .07, 0, ceiling - h * .020, d * .125, diffuser);

  if (screened) {
    const frame = w * .025;
    const screenWidth = w * .208;
    const screenZ = -d * .403;
    const centerY = top + nicheHeight / 2;
    const screenName = variant === "slatted" ? "Slatted screen" : "Lattice screen";
    for (const side of [-1, 1]) {
      const centerX = side * (w * .457 - screenWidth / 2);
      const left = centerX - screenWidth / 2, right = centerX + screenWidth / 2;
      for (const x of [left + frame / 2, right - frame / 2]) {
        box(screenName, frame, nicheHeight, d * .10, x, centerY, screenZ);
      }
      for (const y of [top + frame / 2, ceiling - frame / 2]) {
        box(screenName, screenWidth, frame, d * .10, centerX, y, screenZ);
      }
      if (variant === "slatted") {
        for (const offset of [-.24, 0, .24]) {
          box(screenName, frame * .66, nicheHeight, d * .075, centerX + screenWidth * offset, centerY, screenZ);
        }
      } else {
        const span = screenWidth - frame;
        const rows = 8;
        const pitch = nicheHeight / rows;
        const length = Math.hypot(span, pitch);
        for (let i = 0; i < rows; i++) {
          const y = top + (i + .5) * pitch;
          for (const slant of [-1, 1]) {
            box(screenName, frame * .43, length, d * .063, centerX, y, screenZ).rotation.z = slant * Math.atan2(span, pitch);
          }
        }
      }
    }
  }
  return meshes;
}
