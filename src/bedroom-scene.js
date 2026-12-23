import * as THREE from "three";

const labels = {
  "lounge-lamp":"Side-table lamp",wardrobe:"Wardrobe",dresser:"Dresser",tv:"Wall-mounted TV","media-console":"Floating media console","lounge-chair":"Lounge chair","lounge-table":"Side table",
  bed: "Bed from drawing", bedding: "Layered bedding", headwall: "Fitted upholstered headwall",
  wash: "Continuous headwall light", bedside: "Bedside table", reader: "Wall reading light",
  desk: "Window desk", "desk-chair": "Desk chair", art: "Framed print", rug: "Bound wool rug", curtain: "Track drapery"
};
const palette = {
  oak: new THREE.MeshStandardMaterial({color:0xb39572,roughness:.69}),
  textile: new THREE.MeshStandardMaterial({color:0xd8c7ae,roughness:.93}),
  seam: new THREE.MeshStandardMaterial({color:0xe9d8bb,roughness:.82}),
  screen: new THREE.MeshStandardMaterial({color:0x181d22,roughness:.32}),
  sheer: new THREE.MeshStandardMaterial({color:0xf0e6d3,roughness:.92,side:THREE.DoubleSide,transparent:true,opacity:.63,depthWrite:false}),
  drape: new THREE.MeshStandardMaterial({color:0xb19a79,roughness:.94,side:THREE.DoubleSide}),
  diffuser: new THREE.MeshStandardMaterial({color:0xffebd0,emissive:0xffcc85,emissiveIntensity:1.2,roughness:.45})
};

export function bedroomLabel(piece) {
  if (piece.role==="bed" && !piece.cadId) return "Proposed bed";
  return labels[piece.role]+(piece.side ? ` · ${piece.side<0?"left":"right"}` : "");
}

export function bedroomGeometry(piece, root) {
  function solid(name,x,y,z,w,h,d,finish) {
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),palette[finish].clone());
    mesh.name=name;
    mesh.position.set(x,y,z);
    root.add(mesh);
  }
  const w=piece.width/1000, h=piece.height/1000;
  if (piece.role==="bed" && !piece.assetId) {
    const d=piece.depth/1000;
    solid("Bed base",0,.19,0,w,.28,d,"oak");
    solid("Mattress",0,.40,.035,w*.97,.14,d-.075,"textile");
    solid("Headboard",0,h/2,-d/2+.035,w,h,.07,"oak");
    solid("Pillow",0,.51,-d*.29,w*.58,.08,.37,"seam");
  }
  if (piece.role==="lounge-lamp") {
    solid("Lamp base",0,.02,0,.10,.04,.10,"oak");
    solid("Lamp stem",0,.10,0,.022,.18,.022,"oak");
    solid("Lamp shade",0,.225,0,.175,.11,.175,"textile");
  }
  if (["wardrobe","dresser","media-console","tv","lounge-table","lounge-chair"].includes(piece.role)) {
    const d=piece.depth/1000;
    if (piece.role==="lounge-chair") {
      solid("Upholstered seat",0,.39,0,w,.16,d,"textile");
      solid("Upholstered back",0,.61,-d*.42,w,.37,.10,"textile");
      for(const x of [-1,1]) for(const z of [-1,1]) solid("Chair leg",x*w*.38,.15,z*d*.38,.04,.30,.04,"oak");
    } else if (piece.role==="tv") {
      solid("Dark screen",0,h/2,0,w,h,d,"screen");
    } else if (piece.role==="lounge-table") {
      solid("Table leg",0,h/2,0,w*.25,h,d*.25,"oak");
      solid("Table top",0,h-.02,0,w,.04,d,"oak");
    } else if (piece.role==="dresser") {
      solid("Dresser chassis",0,h/2,0,w,h,d-.04,"oak");
      for(let row=0;row<3;row++){
        const y=(row+.5)*h/3;
        solid("Drawer front",0,y,d/2-.015,w-.024,h/3-.014,.028,"oak");
        solid("Drawer pull",0,y,d/2-.004,w*.24,.018,.008,"screen");
      }
    } else {
      solid("Cabinet chassis",0,h/2,0,w,h,d-.03,"oak");
      for (const sign of [-1,1]) solid(piece.front==="sliding"?"Sliding front":"Cabinet front",sign*w/4,h/2,d/2,w/2-.014,h-.04,.024,"oak");
    }
  }
  if (piece.role==="desk" || piece.role==="desk-chair") {
    const d=piece.depth/1000;
    const surface = piece.role==="desk"?h:.45;
    solid(piece.role==="desk"?"Desktop":"Seat",0,surface-.025,0,w,.05,d,piece.role==="desk"?"oak":"textile");
    for (const x of [-1,1]) for (const z of [-1,1]) solid("Leg",x*(w/2-.036),(surface-.05)/2,z*(d/2-.036),.04,surface-.05,.04,"oak");
    if (piece.role==="desk-chair") solid("Chair back",0,(h+surface)/2,d/2-.03,w,h-surface,.055,"textile");
  }
  if(piece.role==="headwall") {
    solid("Pale timber backing",0,h/2,-.026,w,h,.074,"oak");
    const bays=Math.max(3,Math.round(w/.48));
    const pitch=(w-.09)/bays;
    for(let i=0;i<bays;i++) {
      const x=(i-(bays-1)/2)*pitch;
      solid("Upholstered headwall bay",x,h/2,.022,pitch-.013,h-.105,.061,"textile");
      solid("Upholstered top seam",x,h-.064,.053,pitch-.032,.016,.013,"seam");
    }
  }
  if(piece.role==="wash") {
    solid("Concealed light channel",0,0,-.043,w,.024,.036,"oak");
    solid("Continuous diffuser",0,.012,-.021,w-.038,.008,.012,"diffuser");
    const marker=new THREE.Object3D();
    marker.name="Headwall indirect light";
    marker.position.set(0,.034,-.024);
    marker.userData.interiorLight={power:28,size:w-.16,rectangleHeight:.065,direction:[0,.92,-.38],color:[1,.77,.54]};
    root.add(marker);
    for(const fraction of [-.35,0,.35]) {
      const glow=new THREE.PointLight(0xffd5a0,5,1.0,2);
      glow.position.set(w*fraction,.035,-.024);
      glow.userData.bedroomPreviewLight = true;
      root.add(glow);
    }
  }
  if(piece.role==="reader") {
    const marker=new THREE.Object3D();
    marker.name="Reading aim";
    marker.position.set(0,-.008,.153);
    marker.userData.interiorLight={power:11,size:.13,direction:[0,-1,.16],color:[1,.78,.60]};
    root.add(marker);
    const glow=new THREE.PointLight(0xffd2a6,3.6,1.35,2);
    glow.position.copy(marker.position);
    glow.userData.bedroomPreviewLight = true;
    root.add(glow);
  }
  if(piece.role==="curtain") {
    solid("Curtain track",0,h-.014,-.042,w,.028,.045,"oak");
    function fabric(name,left,right,z,amplitude,pitches,finish) {
      const xSteps=pitches*12, rows=17;
      const vertices=[], indices=[];
      for(let j=0;j<=rows;j++) for(let i=0;i<=xSteps;i++) {
        const u=i/xSteps,v=j/rows;
        vertices.push(left+(right-left)*u, .026+v*(h-.077)+.012*Math.sin(u*2*Math.PI*pitches)**2,
          z+amplitude*Math.sin(pitches*2*Math.PI*u+.3*v)*(1+.13*Math.sin(v*Math.PI)));
        const n=j*(xSteps+1)+i;
        if(i<xSteps && j<rows) indices.push(n,n+1,n+xSteps+2,n,n+xSteps+2,n+xSteps+1);
      }
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      const mesh=new THREE.Mesh(geometry,palette[finish].clone());
      mesh.name=name;
      root.add(mesh);
    }
    fabric("Pleated sheer",-w/2,w/2,-.013,.029,Math.max(11,Math.round(w/.105)),"sheer");
    for(const side of piece.stacks) {
      const [left,right]=side<0?[-w/2,-w/2+.237]:[w/2-.237,w/2];
      fabric("Drape stack",left,right,.052,.049,4,"drape");
    }
  }
}
