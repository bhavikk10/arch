const frameAspect = 16 / 9;

function subjectOf(mesh) {
  const name = mesh.name.replaceAll("_", " ");
  if (/sink|basin/i.test(name)) return "sink";
  if (/cooktop|glass hob|refrigerator|microwave/i.test(name)) return "appliance";
  if (/cabinet|cupboard|pantry|crockery|worktop|shelf/i.test(name)) return "cabinet";
  if (mesh.userData.id && !/window glass|opening frame|wall at opening/i.test(name)) return "furniture";
  if (/window glass|opening frame/i.test(name)) return "window";
  return "shell";
}

export async function scoreViewSuggestions(room, { ceiling = 2.7, interior, selectedId } = {}) {
  const { Box3, PerspectiveCamera, Raycaster, Vector2, Vector3 } = await import("three");
  room.updateMatrixWorld(true);
  const records = [];
  const bounds = new Box3();
  let floor;
  room.traverseVisible(mesh => {
    if (!mesh.isMesh || !mesh.geometry.attributes.position) return;
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
    if (box.isEmpty()) return;
    bounds.union(box);
    const name = mesh.name.replaceAll("_", " ");
    if (name === "Room floor") floor = box;
    // Keep clear glazing out of the occlusion test. The opaque frames still participate.
    if (name === "Window glass") return;
    records.push({ name, mesh, box, subject: subjectOf(mesh) });
  });
  if (bounds.isEmpty()) return [];
  floor ??= bounds;
  const size = bounds.getSize(new Vector3());
  const floorSize = floor.getSize(new Vector3());
  const roomCenter = bounds.getCenter(new Vector3());
  const span = Math.max(.15, size.x, size.y, size.z);
  const raycaster = new Raycaster();
  const screen = new Vector2();
  const scratch = new Vector3();
  const camera = new PerspectiveCamera(41, frameAspect, .012, Math.max(100, span * 15));
  const cornerPoints = box => [box.min.x, box.max.x].flatMap(x =>
    [box.min.y, box.max.y].flatMap(y => [box.min.z, box.max.z].map(z => new Vector3(x, y, z))));

  function aim(pose) {
    camera.fov = pose.fov;
    camera.position.fromArray(pose.position);
    camera.lookAt(...pose.target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }

  function nearest(x, y) {
    raycaster.setFromCamera(screen.set(x, y), camera);
    const candidates = [];
    for (const record of records) {
      const impact = raycaster.ray.intersectBox(record.box, scratch);
      if (impact) candidates.push({ record, distance: camera.position.distanceToSquared(impact) });
    }
    candidates.sort((a, b) => a.distance - b.distance);
    let closest;
    let limit = Infinity;
    for (const { record, distance } of candidates) {
      if (distance > limit * limit && !record.box.containsPoint(camera.position)) break;
      const hit = raycaster.intersectObject(record.mesh, false)[0];
      if (hit && hit.distance < limit) {
        closest = record;
        limit = hit.distance;
      }
    }
    return closest;
  }

  function coverage() {
    const subjects = new Set();
    let image = 0;
    let detail = 0;
    for (const x of [-.84, -.56, -.28, 0, .28, .56, .84]) {
      for (const y of [-.8, -.4, 0, .4, .8]) {
        const record = nearest(x, y);
        if (!record) continue;
        image++;
        if (record.subject !== "shell") { detail++; subjects.add(record.subject); }
      }
    }
    return { image: image / 35, detail: detail / 35, variety: subjects.size };
  }

  function focusScore(target) {
    // Project the entire group so small bright faucets cannot score well when clipped.
    const projected = target.corners.map(point => point.clone().project(camera));
    if (projected.some(point => point.z <= -1 || point.z >= 1)) return null;
    const left = Math.min(...projected.map(point => point.x));
    const right = Math.max(...projected.map(point => point.x));
    const bottom = Math.min(...projected.map(point => point.y));
    const top = Math.max(...projected.map(point => point.y));
    if (left < -.98 || right > .98 || bottom < -.97 || top > .97) return null;
    const area = (right - left) * (top - bottom) / 4;
    if (area < .024) return null;
    let visible = 0;
    for (const u of [.08, .29, .5, .71, .92]) for (const v of [.13, .38, .62, .87]) {
      if (target.members.has(nearest(left + u * (right - left), bottom + v * (top - bottom)))) visible++;
    }
    if (visible < 3) return null;
    if (target.landmarks.length && !target.landmarks.some(({ record, point }) => {
      const { x, y } = point.clone().project(camera);
      return nearest(x, y) === record;
    })) return null;
    return visible * 3 + area * 38 - Math.abs(.35 - area) * 12;
  }

  function surfaceSamples(record) {
    const { geometry, matrixWorld } = record.mesh;
    const { position } = geometry.attributes;
    const { index } = geometry;
    const count = Math.floor((index?.count ?? position.count) / 3);
    const stride = Math.max(1, Math.floor(count / 15));
    const points = [];
    const point = new Vector3();
    for (let triangle = 0; triangle < count; triangle += stride) {
      const center = new Vector3();
      for (let i = 0; i < 3; i++) {
        const vertex = triangle * 3 + i;
        center.add(point.fromBufferAttribute(position, index ? index.getX(vertex) : vertex));
      }
      points.push({ record, point: center.multiplyScalar(1 / 3).applyMatrix4(matrixWorld) });
    }
    return points;
  }

  function makePose(position, target, fov = 41) {
    return { position: position.toArray(), target: target.toArray(), fov };
  }

  function roomPose(direction, fov) {
    const view = new Vector3(...direction).normalize();
    const right = new Vector3(0, 1, 0).cross(view).normalize();
    const up = view.clone().cross(right).normalize();
    const slope = Math.tan(fov * Math.PI / 360) * .88;
    const distance = Math.max(...cornerPoints(bounds).map(corner => {
      const point = corner.sub(roomCenter);
      return point.dot(view) + Math.max(Math.abs(point.dot(right)) / (slope * frameAspect), Math.abs(point.dot(up)) / slope);
    }));
    return makePose(roomCenter.clone().addScaledVector(view, distance), roomCenter, fov);
  }

  const isometric = [[1, 1.22, 1], [-1, 1.22, 1], [-1, 1.22, -1], [1, 1.22, -1]];
  const exterior = isometric.map(direction => {
    const pose = roomPose(direction, 36);
    aim(pose);
    const view = coverage();
    return { pose, score: view.image * 45 + view.detail * 70 + view.variety * 3, title: "Elevated overview" };
  }).sort((a, b) => b.score - a.score);

  const subjects = records.filter(record => record.subject !== "shell" && record.subject !== "window");
  const positions = [];
  if (subjects.length && floorSize.x > .4 && floorSize.z > .4) {
    for (const u of [.14, .32, .5, .68, .86]) for (const v of [.1, .29, .5, .71, .9]) {
      positions.push(new Vector3(floor.min.x + floorSize.x * u, Math.min(1.53, ceiling * .66), floor.min.z + floorSize.z * v));
    }
    if (interior?.position) positions.push(new Vector3(...interior.position));
  }
  const eyePositions = positions.filter(point => records.every(({ box }) => {
    const padding = .075;
    // Leave standing room below the camera as well as clearance at the lens.
    return point.x < box.min.x - padding || point.x > box.max.x + padding || point.z < box.min.z - padding
      || point.z > box.max.z + padding || point.y < box.min.y - padding || box.max.y < .18;
  }));

  const targetGroups = [
    { title: "Sink detail", records: records.filter(record => record.subject === "sink") },
    { title: "Cooktop detail", records: records.filter(record => /cooktop|glass hob/i.test(record.name)) },
    { title: "Storage detail", records: records.filter(record => /refrigerator|pantry door|crockery glazed/i.test(record.name)) }
  ];
  if (selectedId) {
    const selection = subjects.filter(record => record.mesh.userData.id === selectedId);
    if (selection.length && !targetGroups.some(group => selection.some(record => group.records.includes(record)))) {
      targetGroups.push({ title: "Selected object", records: selection });
    }
  }
  const targets = targetGroups.filter(target => target.records.length).map(target => {
    const box = target.records.reduce((group, record) => group.union(record.box), new Box3());
    const landmarks = target.title === "Sink detail" ? target.records.filter(record => /mixer neck|faucet|tap/i.test(record.name))
      .flatMap(surfaceSamples) : [];
    return { ...target, center: box.getCenter(new Vector3()), corners: cornerPoints(box), members: new Set(target.records), landmarks };
  });

  const eyeViews = [];
  const details = [];
  const minimumOverviewDistance = Math.max(.8, Math.max(floorSize.x, floorSize.z) * .43);
  const requiredVariety = Math.min(3, new Set(records.filter(record => record.subject !== "shell").map(record => record.subject)).size);
  for (const position of eyePositions) {
    const away = roomCenter.clone().sub(position);
    away.y = 0;
    const overall = roomCenter.clone().addScaledVector(away, .45);
    overall.y = Math.min(1.17, ceiling * .52);
    const directions = [overall];
    if (interior?.target && position.distanceToSquared(new Vector3(...interior.position)) < .0001) {
      directions.push(new Vector3(...interior.target));
    }
    for (const target of directions) {
      const distance = Math.hypot(position.x - target.x, position.z - target.z);
      if (distance < minimumOverviewDistance) continue;
      const pose = makePose(position, target, 44);
      aim(pose);
      const view = coverage();
      if (view.image >= .55 && view.detail >= .115 && view.variety >= requiredVariety) eyeViews.push({ pose, title: "Room overview",
        score: view.image * 20 + view.detail * 42 + view.variety * 25 + Math.min(12, distance / span * 16) });
    }
    for (const target of targets) {
      if (position.distanceTo(target.center) < .5) continue;
      const pose = makePose(position, target.center);
      aim(pose);
      const score = focusScore(target);
      if (score !== null) details.push({ pose, title: target.title, score });
    }
  }

  function distinct(a, b) {
    const ax = new Vector3(...a.pose.position);
    const bx = new Vector3(...b.pose.position);
    if (ax.distanceTo(bx) < .16) return false;
    const look = (view, origin) => new Vector3(...view.pose.target).sub(origin).normalize();
    return ax.distanceTo(bx) > span * .28 || look(a, ax).dot(look(b, bx)) < .93;
  }

  const overview = eyeViews.sort((a, b) => b.score - a.score)[0] ?? exterior[0];
  const results = [overview];
  const candidates = [...details.sort((a, b) => b.score - a.score), ...exterior];
  for (const candidate of candidates) {
    if (results.length === 3) break;
    if (results.some(view => view === candidate || !distinct(candidate, view))) continue;
    if (results.some(view => view.title === candidate.title) && candidate.title !== "Elevated overview") continue;
    results.push(candidate);
  }
  return results.map((view, index) => ({ ...view, id: `view-${index + 1}`,
    title: results.slice(0, index).some(other => other.title === view.title) ? "Reverse overview" : view.title }));
}

export function createViewSuggestions(viewport, getScene) {
  const section = document.createElement("section");
  section.className = "view-suggestions";
  section.hidden = true;
  section.setAttribute("aria-label", "Suggested render views");
  const actions = document.createElement("div");
  actions.className = "view-suggestion-actions";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "button plain";
  trigger.textContent = "Suggest render views";
  const status = document.createElement("span");
  status.className = "source-layer";
  status.setAttribute("role", "status");
  const cards = document.createElement("div");
  cards.className = "view-suggestion-cards";
  actions.append(trigger, status);
  section.append(actions, cards);
  viewport.after(section);

  let generation = 0;
  function invalidate() {
    generation++;
    cards.replaceChildren();
    status.textContent = "";
    trigger.disabled = false;
  }

  trigger.addEventListener("click", async () => {
    const scene = getScene();
    if (!scene || trigger.disabled) return;
    const request = ++generation;
    trigger.disabled = true;
    status.textContent = "Checking framing and visibility…";
    cards.replaceChildren();
    try {
      const options = await scene.suggestViews();
      if (request !== generation || section.hidden) return;
      for (const option of options) {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "view-suggestion-card";
        card.setAttribute("aria-pressed", "false");
        try {
          const thumbnail = document.createElement("img");
          thumbnail.src = scene.capture(option.pose, 240, 135);
          thumbnail.width = 240;
          thumbnail.height = 135;
          thumbnail.alt = "";
          card.append(thumbnail);
        } catch { /* The camera remains usable when capture is unavailable. */ }
        const caption = document.createElement("span");
        caption.textContent = option.title;
        card.append(caption);
        card.onclick = () => {
          scene.restorePose(option.pose);
          for (const child of cards.children) child.setAttribute("aria-pressed", String(child === card));
          status.textContent = `${option.title} selected. Render or save this angle.`;
        };
        cards.append(card);
      }
      status.textContent = options.length ? "Choose an angle to preview it." : "Open a model to suggest views.";
    } catch {
      if (request === generation) status.textContent = "Could not suggest views for this model.";
    } finally {
      if (request === generation) trigger.disabled = false;
    }
  });

  return { invalidate, setActive(active) {
    if (section.hidden === !active) return;
    section.hidden = !active;
    if (!active) invalidate();
  } };
}
