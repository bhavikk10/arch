import * as THREE from "three";
import { roomBoxUV, surfaceMaterial } from "./surface-textures.js";

const metre = value => value / 1000;

export function workspaceEmitter(fixture, root, { selected = false, shadows = false, artificial = 1 } = {}) {
  const position = fixture.emitterOffset ?? [0,-25,0];
  const direction = new THREE.Vector3(...(fixture.direction ?? [0,-1,0])).normalize();
  if (!direction.lengthSq()) direction.y = -1;
  const color = Array.isArray(fixture.color) ? fixture.color : [1,.79,.61];
  const beam = THREE.MathUtils.clamp(fixture.beam ?? 65, 5, 170);
  const softness = THREE.MathUtils.clamp(fixture.softness ?? .3, 0, 1);
  const power = fixture.visible === false ? 0 : Math.max(0,fixture.power ?? 20);
  const shape = fixture.shape ?? "spot";
  const size = fixture.size ?? .16;
  const source = new THREE.Object3D();
  source.position.set(...position.map(metre));
  source.name = `${fixture.label} · emitter`;
  source.userData.interiorLight = { workspace:true, id:fixture.id, shape, beam, softness, power, size,
    rectangleHeight:fixture.rectangleHeight, color, direction:direction.toArray(), shade:fixture.emission };
  root.add(source);
  const preview = shape === "point"
    ? new THREE.PointLight(new THREE.Color(...color),power*artificial*1.6,12,2)
    : new THREE.SpotLight(new THREE.Color(...color),power*artificial*3.5,12,THREE.MathUtils.degToRad(beam/2),softness,2);
  preview.position.copy(source.position);
  preview.userData.residentialPreviewLight = true;
  if (shape !== "point") {
    preview.target.position.copy(source.position).add(direction);
    preview.target.userData.residentialPreviewLight = true;
    root.add(preview.target);
    preview.castShadow = shadows && power > 0;
    preview.shadow.mapSize.set(512,512);
    preview.shadow.normalBias = .012;
    preview.shadow.radius = THREE.MathUtils.clamp(size*6,1,5);
  }
  root.add(preview);
  if (selected && shape === "spot") {
    const length = .9, radius = Math.min(1.65,Math.tan(THREE.MathUtils.degToRad(beam/2))*length);
    const ring = Array.from({length:25},(_,i)=>{
      const angle = i/24*Math.PI*2;
      return new THREE.Vector3(Math.cos(angle)*radius,Math.sin(angle)*radius,length);
    });
    const points = ring.slice(1).flatMap((point,i)=>[ring[i],point]);
    for (const i of [0,6,12,18]) points.push(new THREE.Vector3(),ring[i]);
    const guide = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({color:0xd17b3c,transparent:true,opacity:.68,toneMapped:false}));
    guide.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),direction);
    guide.position.copy(source.position);
    guide.userData.lightingGuide = true;
    root.add(guide);
  }
  return source.position;
}

export function workspaceFixtureBody(fixture, height) {
  const lift = fixture.lift ?? 0;
  if (fixture.shape === "linear" || fixture.shape === "rectangle") {
    const length = Math.max(40,(fixture.size ?? .65)*1000);
    const width = Math.max(20,(fixture.rectangleHeight ?? .045)*1000);
    return [
      {name:"Luminaire housing",material:"metal",size:[length,22,width],offset:[0,13,0]},
      {name:"Lower diffuser",material:"warm",size:[length-8,4,width-8],offset:[0,2,0]}
    ];
  }
  if (fixture.mount === "suspended") {
    const drop = Math.max(0,height-lift);
    return [
      {name:"Shade",shape:"cylinder",material:"brass",size:[420,100,420],offset:[0,65,0]},
      {name:"Lower diffuser",shape:"cylinder",material:"warm",size:[365,15,365],offset:[0,9,0]},
      ...(drop > 160 ? [
        {name:"Suspension",shape:"cylinder",material:"metal",size:[11,drop-100,11],offset:[0,(drop+100)/2,0]},
        {name:"Ceiling canopy",shape:"cylinder",material:"brass",size:[100,20,100],offset:[0,drop-10,0]}
      ] : [])
    ];
  }
  if (fixture.mount === "tabletop" || fixture.mount === "floor") {
    const high = fixture.mount === "floor" ? 1270 : 330;
    return [
      {name:"Base",shape:"cylinder",material:"brass",size:[180,29,180],offset:[0,14.5,0]},
      {name:"Stem",shape:"cylinder",material:"metal",size:[20,high,20],offset:[0,high/2,0]},
      {name:"Dome shade",shape:"cylinder",material:"ceramic",size:[290,118,290],offset:[0,high+47,0]},
      {name:"Lower diffuser",shape:"cylinder",material:"warm",size:[265,8,265],offset:[0,high-12,0]}
    ];
  }
  return [
    {name:"Fixture body",shape:"cylinder",material:"metal",size:[94,60,94],offset:[0,32,0]},
    {name:"Lower diffuser",shape:"cylinder",material:"warm",size:[77,6,77],offset:[0,2,0]}
  ];
}

function finishes(key, brief) {
  if (key === "wood") return {color:brief.timber==="walnut" ? 0xc9ac93 : 0xeee1cc,
    map:brief.timber==="walnut" ? "europeanWalnut" : "ash", roughness:.67};
  if (key === "stone") return {color:0xe9ded1,map:"creamMarble",roughness:.77};
  if (key === "textile") return {color:0xe9dfce,map:"linen",roughness:.9};
  if (key === "metal" || key === "brass") return {
    color:brief.metal==="chrome" ? 0xdce2e4 : brief.metal==="black" ? 0x4c4843 : 0xc89765,roughness:.29,metalness:.84
  };
  if (key === "mirror") return {color:0xd2d6db,roughness:.07,metalness:.96};
  if (key === "glass") return {color:0xc6e1dd,roughness:.17,transparent:true,opacity:.24,side:THREE.DoubleSide,depthWrite:false};
  if (key === "warm") return {color:0xffedcd,emissive:0xffd391,emissiveIntensity:.75,roughness:.45};
  if (key === "wall") return {color:0xf0e4d1,map:"ivoryLimewash",roughness:.93};
  if (key === "dark") return {color:0x292d31,roughness:.66};
  return {color:0xf5eee4,roughness:.28};
}

function primitiveGeometry(spec, finish) {
  if (spec.beam) {
    const [a,b]=spec.beam.map(p=>new THREE.Vector3(...p.map(metre)));
    const width=metre(spec.width ?? 35);
    const mid=a.clone().lerp(b,.5);
    const delta=b.clone().sub(a);
    const geometry=new THREE.CylinderGeometry(width/2,width/2,delta.length(),12);
    const mesh=new THREE.Mesh(geometry,finish);
    mesh.position.copy(mid);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());
    return mesh;
  }
  const [w,h,d]=spec.size.map(metre);
  const geometry=spec.shape==="cylinder"
    ? new THREE.CylinderGeometry(w/2,w/2,h,32).scale(1,1,d/w)
    : new THREE.BoxGeometry(w,h,d);
  const mesh=new THREE.Mesh(geometry,finish);
  mesh.position.set(...(spec.offset ?? [0,spec.size[1]/2,0]).map(metre));
  mesh.rotation.y=THREE.MathUtils.degToRad(spec.angle ?? 0);
  return mesh;
}

export function residentialGeometry(part, root, project, brief) {
  const palette = new Map();
  function material(key) {
    if (palette.has(key)) return palette.get(key);
    const {map, ...props}=finishes(key,brief);
    const mat=new THREE.MeshStandardMaterial({name:`Residential ${key ?? "ceramic"}`,...props,...surfaceMaterial(map)});
    const finish={mat,map};
    palette.set(key,finish);
    return finish;
  }
  function add(mesh,map) {
    if (map) roomBoxUV(mesh.geometry,map);
    mesh.name ||= part.label;
    mesh.userData = {id:part.id,color:mesh.material.color.getHex()};
    mesh.castShadow = !mesh.material.transparent;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  }
  if (part.polygon?.length >= 3) {
    const [ox,oz]=project(...part.position);
    const shape=new THREE.Shape();
    for (const [index,point] of part.polygon.entries()) {
      const [x,z]=project(...point);
      shape[index ? "lineTo" : "moveTo"](x-ox,oz-z);
    }
    shape.closePath();
    const geometry=new THREE.ExtrudeGeometry(shape,{depth:metre(part.thickness ?? 12),bevelEnabled:false,curveSegments:1});
    geometry.rotateX(-Math.PI/2);
    const {mat,map}=material(part.material);
    add(new THREE.Mesh(geometry,mat),map);
  }
  const specs=part.primitives ?? (!part.assetId && !part.polygon && part.size ? [{...part,angle:0}] : []);
  for(const spec of specs) {
    if(!spec.beam && (!spec.size || spec.size.some(n=>!Number.isFinite(n)||n<=0))) continue;
    const {mat,map}=material(spec.material ?? part.material);
    const mesh=primitiveGeometry(spec,mat);
    mesh.name=spec.name ?? part.label;
    add(mesh,map);
  }
  if(part.light) {
    const node=new THREE.Object3D();
    const {offset, color:inputColor, direction:inputDirection, ...light}=part.light;
    const color=Array.isArray(inputColor) ? inputColor : Number.isFinite(inputColor)
      ? [16,8,0].map(shift=>((inputColor>>shift)&255)/255)
      : brief.lighting==="warm" ? [1,.76,.54] : [1,.88,.72];
    const direction=Array.isArray(inputDirection) ? inputDirection : [0,-1,0];
    node.name=`${part.label} · emission`;
    node.position.set(...(offset ?? [0,(part.size?.[1] ?? 100)*.5,0]).map(metre));
    node.userData.interiorLight={...light,color,direction};
    root.add(node);
    const preview=new THREE.PointLight(new THREE.Color(...color),Math.max(1,light.power*.25),1.8,2);
    preview.userData.residentialPreviewLight=true;
    preview.position.copy(node.position);
    root.add(preview);
  }
  return root.children.filter(node=>node.isMesh);
}
