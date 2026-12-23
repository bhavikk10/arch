import { MathUtils, Vector3 } from "three";

export function framePerspective(camera, controls, bounds, direction, aspect) {
  const right = new Vector3(0, 1, 0).cross(direction).normalize();
  const up = direction.clone().cross(right).normalize();
  const tanVertical = Math.tan(MathUtils.degToRad(camera.fov / 2)) * .85;
  const tanHorizontal = tanVertical * Math.max(.12, aspect);
  const center = bounds.getCenter(new Vector3());
  let distance = .00001;
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        const corner = new Vector3(x, y, z).sub(center);
        const depth = corner.dot(direction);
        distance = Math.max(distance, depth + Math.abs(corner.dot(right)) / tanHorizontal,
          depth + Math.abs(corner.dot(up)) / tanVertical);
      }
    }
  }
  controls.target.copy(center);
  camera.position.copy(center).addScaledVector(direction, distance);
  camera.near = distance / 1000;
  camera.far = distance * 40;
  camera.updateProjectionMatrix();
  controls.minDistance = distance * .08;
  controls.maxDistance = distance * 8;
  controls.update();
}
