import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { workspaceEmitter, workspaceFixtureBody } from "../src/residential-scene.js";

test("fixture emitter follows its translated and rotated model, with dimming applied once", () => {
  const root = new THREE.Group();
  root.position.set(2, 1.5, 3);
  root.rotation.y = Math.PI / 2;
  workspaceEmitter({id:"pendant",label:"Pendant",shape:"spot",power:12,dim:.4,beam:82,emission:.2,
    direction:[1,-1,0],emitterOffset:[100,-20,0]},root,{selected:true,artificial:.5});
  root.updateMatrixWorld(true);
  const marker = root.children.find(node=>node.userData.interiorLight);
  assert.deepEqual(marker.getWorldPosition(new THREE.Vector3()).toArray().map(value=>Math.round(value*100)/100),[2,1.48,2.9]);
  assert.equal(marker.userData.interiorLight.power,12);
  assert.equal(marker.userData.interiorLight.beam,82);
  assert.equal(marker.userData.interiorLight.shade,.2);
  assert.equal(root.children.find(node=>node.isSpotLight).intensity,21);
  assert.ok(root.children.find(node=>node.userData.lightingGuide));
});

test("a hanging fixture keeps the canopy at the ceiling as its shade drops", () => {
  for (const lift of [1500,1800]) {
    const canopy = workspaceFixtureBody({mount:"suspended",lift},2700).find(part=>part.name==="Ceiling canopy");
    assert.equal(lift+canopy.offset[1]+canopy.size[1]/2,2700);
  }
});
