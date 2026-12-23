import { elevationPreview, interiorWallFaces, pointOnWall, rankElevations } from "./elevation-assignment.js";
import { kitchenElevationOffset } from "./kitchen-elevations.js";

function paint(canvas, frame, paths) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const scale = Math.min((width - 18) / Math.max(1, frame.width), (height - 18) / Math.max(1, frame.height));
  const left = (width - frame.width * scale) / 2;
  const bottom = (height + frame.height * scale) / 2;
  ctx.fillStyle = "#f4f8f4";
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, bottom - frame.height * scale, frame.width * scale, frame.height * scale);
  ctx.clip();
  for (const { points, color, weight } of paths) {
    ctx.beginPath();
    for (const [i, [x, y]] of points.entries()) {
      if (i) ctx.lineTo(left + x * scale, bottom - y * scale);
      else ctx.moveTo(left + x * scale, bottom - y * scale);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = weight;
    ctx.stroke();
  }
  ctx.restore();
}

export function createWallReview(panel, save, onPreview) {
  const get = name => panel.querySelector(`#wall-review-${name}`);
  let context;
  let faces = [];
  let selected;
  let candidate;
  let flipped = false;
  let expanded = false;
  let visible = false;
  let assignments = {};
  let ranking = new Map();

  function ranked(face) {
    if (!face) return [];
    if (!ranking.has(face.id)) ranking.set(face.id, rankElevations(context.full, context.plan,
      context.elevations, face, context.linked, context.openings));
    return ranking.get(face.id);
  }

  function preview() {
    if (!expanded || panel.hidden) return { faces: [] };
    const wall = faces.find(face => face.id === selected);
    const match = ranked(wall).find(({ figure }) => figure.id === candidate);
    const offset = match && kitchenElevationOffset(context.plan, match.profile, wall, flipped);
    return { faces, wall, elevation: match && elevationPreview(match.profile, wall, flipped, context.height, offset) };
  }

  function selectWall(id) {
    const face = faces.find(entry => entry.id === id);
    if (!face || !expanded || !visible) return false;
    if (selected === id) return true;
    const saved = assignments[id];
    const available = ranked(face);
    const pending = selected ? null : candidate;
    selected = id;
    candidate = available.find(({ figure }) => figure.id === (pending ?? saved?.viewId))?.figure.id
      ?? available.find(option => option.suggested)?.figure.id;
    flipped = saved?.viewId === candidate && saved?.flipped === true;
    get("list").hidden = true;
    render();
    return true;
  }

  function choose(id) {
    candidate = id;
    flipped = assignments[selected]?.viewId === id && assignments[selected]?.flipped === true;
    get("list").hidden = true;
    render();
  }

  function render() {
    panel.hidden = !visible || !faces.length || !context?.elevations.length;
    get("toggle").setAttribute("aria-expanded", String(expanded));
    get("body").hidden = !expanded;
    const savedCount = faces.filter(face => context?.elevations.some(figure => figure.id === assignments[face.id]?.viewId)).length;
    const status = savedCount ? `${savedCount} wall ${savedCount === 1 ? "assignment" : "assignments"} saved.` : "";
    get("summary").textContent = status || (expanded ? "Click a wall or choose an elevation thumbnail." : "Match the drawing elevations to the room walls.");
    if (panel.hidden || !expanded) { onPreview({ faces: [] }); return; }
    const wall = faces.find(face => face.id === selected);
    const options = ranked(wall ?? faces[0]);
    const match = options.find(({ figure }) => figure.id === candidate);
    if (wall && !match) get("summary").textContent = [status, "No clear match for this wall. Choose an elevation to preview it."].filter(Boolean).join(" ");
    const saved = assignments[selected];
    const confirmed = saved?.viewId === candidate && saved?.flipped === flipped;
    const wallButtons = get("faces");
    wallButtons.replaceChildren();
    const minX = Math.min(...faces.map(face => face.start[0]));
    const minY = Math.min(...faces.map(face => face.start[1]));
    const frame = { width: faces[0].width, height: faces[1].width };
    const miniPaths = [];
    for (const face of faces) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.wallSide = face.side;
      button.setAttribute("aria-pressed", String(face === wall));
      button.textContent = assignments[face.id]?.viewId ? `${face.label} ✓` : face.label;
      button.addEventListener("click", () => selectWall(face.id));
      wallButtons.append(button);
      for (const range of face.ranges) miniPaths.push({
        points: range.map(along => pointOnWall(face, along)).map(([x, y]) => [x - minX, y - minY]),
        color: face === wall ? "#218257" : "#5b6f66", weight: face === wall ? 5 : 2
      });
    }
    paint(get("plan"), frame, miniPaths);
    const cards = get("options");
    const shown = options.length <= 3 || !match || options.slice(0, 3).includes(match) ? options.slice(0, 3) : [...options.slice(0, 2), match];
    cards.replaceChildren();
    for (const option of shown) {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-pressed", String(option === match));
      const title = document.createElement("span");
      title.textContent = option.figure.label;
      const canvas = document.createElement("canvas");
      canvas.width = 210;
      canvas.height = 111;
      canvas.setAttribute("aria-hidden", "true");
      const draft = option === match && flipped ? { ...option.profile, paths: option.profile.paths.map(points =>
        points.map(([x, y]) => [option.profile.width - x, y])) } : option.profile;
      paint(canvas, draft, draft.paths.map(points => ({ points, color: "#396658", weight: 1.05 })));
      button.append(canvas, title);
      button.addEventListener("click", () => choose(option.figure.id));
      cards.append(button);
    }
    get("detail").hidden = !match;
    get("confirm").disabled = !wall || !match || confirmed;
    get("confirm").textContent = confirmed ? "Confirmed" : "Confirm";
    get("flip").disabled = !wall;
    get("flip").setAttribute("aria-pressed", String(flipped));
    get("alternative").disabled = options.length < 2;
    if (match) {
      const span = wall && Math.abs(wall.width - match.profile.width) > 5
        && `Wall ${Math.round(wall.width)} mm · elevation ${Math.round(match.profile.width)} mm`;
      const evidence = wall ? [wall.label, ...match.evidence, span, flipped && "Preview flipped", confirmed && "Saved"].filter(Boolean).join(". ")
        : "Click a wall in the plan or 3D view to preview this elevation.";
      get("evidence").textContent = evidence;
    }
    get("list").replaceChildren(...options.map(({ figure }) => new Option(figure.label, figure.id)));
    get("list").value = candidate ?? "";
    onPreview(preview());
  }

  get("toggle").addEventListener("click", () => { expanded = !expanded; render(); });
  get("flip").addEventListener("click", () => { flipped = !flipped; render(); });
  get("alternative").addEventListener("click", () => { get("list").hidden = false; get("list").focus(); });
  get("list").addEventListener("change", event => choose(event.target.value));
  get("confirm").addEventListener("click", () => {
    if (!selected || !ranked(faces.find(face => face.id === selected)).some(({ figure }) => figure.id === candidate)) return;
    assignments = { ...assignments, [selected]: { viewId: candidate, flipped } };
    save(assignments);
    render();
  });

  return {
    open(next) {
      if (next?.plan !== context?.plan) { selected = null; candidate = null; flipped = false; expanded = false; }
      context = next;
      faces = next ? interiorWallFaces(next.plan) : [];
      assignments = next?.assignments ?? {};
      ranking = new Map();
      render();
    },
    show(value) { visible = value; render(); },
    setHeight(height) { if (context) { context.height = height; if (expanded && visible) render(); } },
    selectWall,
    preview
  };
}
