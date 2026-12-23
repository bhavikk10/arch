import { MathUtils, Vector3 } from "three";

const walkingKeys = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

export function createSceneWalkthrough(canvas, camera, controls, draw, onChange) {
  const held = new Set();
  let session, pointer, frame, lastFrame;
  let yaw = 0, pitch = 0;

  function look() {
    const level = Math.cos(pitch);
    const direction = new Vector3(Math.sin(yaw) * level, Math.sin(pitch), -Math.cos(yaw) * level);
    controls.target.copy(camera.position).add(direction);
    camera.lookAt(controls.target);
    canvas.dataset.walkPosition = JSON.stringify(camera.position.toArray());
    draw();
  }

  function move(forward, strafe) {
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const [x, z] = session.space.move([camera.position.x, camera.position.z],
      [forward * sin + strafe * cos, -forward * cos + strafe * sin]);
    camera.position.x = x;
    camera.position.z = z;
  }

  function tick(time) {
    frame = undefined;
    if (!session || !held.size) return;
    const dt = Math.min(.05, lastFrame ? (time - lastFrame) / 1000 : 1 / 60);
    lastFrame = time;
    const direction = (positive, negative) => Number(positive.some(key => held.has(key))) - Number(negative.some(key => held.has(key)));
    yaw += 1.5 * dt * direction(["ArrowRight"], ["ArrowLeft"]);
    const forward = direction(["KeyW", "ArrowUp"], ["KeyS", "ArrowDown"]);
    const strafe = direction(["KeyD"], ["KeyA"]);
    const distance = 1.34 * dt / Math.max(1, Math.hypot(forward, strafe));
    move(forward * distance, strafe * distance);
    look();
    frame = requestAnimationFrame(tick);
  }

  function clearKeys() {
    held.clear();
    cancelAnimationFrame(frame);
    frame = lastFrame = undefined;
  }

  function stop({ focus = false } = {}) {
    if (!session) return false;
    clearKeys();
    if (pointer && canvas.hasPointerCapture(pointer.id)) canvas.releasePointerCapture(pointer.id);
    pointer = undefined;
    const { saved } = session;
    session = undefined;
    camera.position.copy(saved.position);
    controls.target.copy(saved.target);
    Object.assign(camera, { fov: saved.fov, near: saved.near, far: saved.far });
    Object.assign(controls, { enabled: true, minDistance: saved.minDistance, maxDistance: saved.maxDistance });
    camera.updateProjectionMatrix();
    controls.update();
    delete canvas.dataset.walkPosition;
    canvas.removeAttribute("tabindex");
    onChange(false, focus);
    draw();
    return true;
  }

  canvas.addEventListener("keydown", event => {
    if (!session) return;
    if (event.code === "Escape") {
      event.preventDefault();
      stop({ focus: true });
      return;
    }
    if (!walkingKeys.has(event.code)) return;
    event.preventDefault();
    held.add(event.code);
    if (frame === undefined) frame = requestAnimationFrame(tick);
  });
  canvas.addEventListener("keyup", event => {
    held.delete(event.code);
    if (!held.size) clearKeys();
  });
  canvas.addEventListener("blur", clearKeys);
  window.addEventListener("blur", clearKeys);
  canvas.addEventListener("pointerdown", event => {
    if (!session || event.button !== 0 || pointer) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (!session || event.pointerId !== pointer?.id) return;
    yaw += (event.clientX - pointer.x) * .005;
    pitch = MathUtils.clamp(pitch - (event.clientY - pointer.y) * .005, -1.15, 1.15);
    Object.assign(pointer, { x: event.clientX, y: event.clientY });
    look();
  });
  canvas.addEventListener("lostpointercapture", () => { pointer = undefined; });

  return {
    get active() { return Boolean(session); },
    start({ point, eye, target, space, far }) {
      if (session) stop();
      session = { space, saved: { position: camera.position.clone(), target: controls.target.clone(),
        fov: camera.fov, near: camera.near, far: camera.far, minDistance: controls.minDistance, maxDistance: controls.maxDistance } };
      const [x, z] = point;
      yaw = Math.atan2(target[0] - x, z - target[1]);
      pitch = 0;
      camera.position.set(x, eye, z);
      Object.assign(camera, { fov: 53, near: .035, far });
      camera.updateProjectionMatrix();
      controls.enabled = false;
      canvas.tabIndex = 0;
      onChange(true);
      look();
      canvas.focus({ preventScroll: true });
    },
    step(action) {
      if (!session) return;
      if (action === "left") yaw -= .29;
      if (action === "right") yaw += .29;
      if (action === "forward") move(.34, 0);
      if (action === "back") move(-.34, 0);
      look();
    },
    stop
  };
}
