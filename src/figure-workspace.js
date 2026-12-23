export function defaultRoomUse(room){
        if (room.usable && /^lobby$/i.test(room.label) && room.dimensions &&
            Math.min(room.dimensions.width, room.dimensions.depth) >= 2300) {
          return { ...room, kind: "living", suggestedLounge: true, evidence: "Lobby seating suggested � keep through access" };
        }
  return room;
}
import { createPlan } from "./plan-view.js";
import { parseRoomLabel, roomDetailLinks } from "./room-detail-links.js";
import { detectFigures, figureRoles, proposedElevations, scopePlan, suggestCeiling } from "./drawing-figures.js";
import { conceptRoomTypes } from "./floor-design.js";

const mm = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

export function createFigureWorkspace(panel, apply) {
  const get = id => panel.querySelector(`#figure-${id}`);
  const preview = createPlan(get("canvas"), select);
  const role = get("role");
  const height = get("height");
  const overlay = get("draw-layer");
  const marquee = get("marquee");
  for (const [value, label] of Object.entries(figureRoles)) role.add(new Option(label, value));
  let drawing, key, active, selected, drag;
  let figures = [];
  let links = {};
  let roomLinks = {};
  let finalizedRooms = {};
  let roomUses = {};
  let roles = {};
  let manual = [];
  let scaleConfirmed = false;
  let requiresReview = false;
  let drawingArea = false;
  let drafts = {};
  let baseFigures = [];

  function save() {
    if (!key) return;
    try { localStorage.setItem(key, JSON.stringify({ roles, links, roomLinks, finalizedRooms, roomUses, manual, active })); } catch { /* Session review still works. */ }
  }

  function loadActive() {
    const figure = figures.find(figure => figure.id === active?.id && figure.role === "plan");
    if (!figure || !Number.isFinite(active.height) || active.height < 150 || active.height > 12000) return null;
    const scoped = scopePlan(drawing, figure);
    return scoped.viewBounds ? { figure, drawing: scoped, height: active.height } : null;
  }

  function refreshFigures() {
    figures = [...baseFigures, ...manual].map(figure => ({ ...figure, role: roles[figure.id] ?? figure.role }));
  }

  function select(id) {
    if (!figures.some(figure => figure.id === id)) return;
    selected = id;
    get("status").textContent = "";
    render();
  }

  function linked(figure) {
    if (!figure || figure.role !== "plan") return [];
    const ids = links[figure.id];
    return ids ? figures.filter(view => view.role === "elevation" && ids.includes(view.id)) : proposedElevations(figure, figures);
  }

  function projectRooms(figure) {
    return roomDetailLinks(drawing, figure, figures).map(room => {
      const use = roomUses[figure.id]?.[room.id];
      if (!Object.hasOwn(conceptRoomTypes, use)) {
        return defaultRoomUse(room);
      }
      return { ...room, kind: use, label: conceptRoomTypes[use], useOverride: use, evidence: "Room use assigned · CAD boundary" };
    });
  }

  function usePlan(figure, scoped, roomHeight) {
    active = { id: figure.id, height: roomHeight, elevations: linked(figure).map(view => view.id) };
    delete drafts[figure.id];
    selected = figure.id;
    save();
    render();
    apply({ figure, drawing: scoped, height: roomHeight }, false);
  }

  function renderRoomLinks(figure) {
    const rooms = figure?.role === "plan" && !figure.topic ? roomDetailLinks(drawing, figure, figures) : [];
    get("room-links").hidden = !rooms.length;
    const list = get("room-list");
    list.replaceChildren();
    get("room-count").textContent = rooms.length || "";
    for (const room of rooms) {
      const section = document.createElement("section");
      section.className = "asset-category";
      const name = document.createElement("h3");
      const dimensions = room.dimensions;
      name.textContent = room.label;
      const caption = document.createElement("p");
      caption.textContent = [dimensions && `${mm.format(dimensions.width)} × ${mm.format(dimensions.depth)} mm`,
        !room.detailCandidates.length && "Plan only", room.status === "ambiguous" && "Review options"].filter(Boolean).join(" · ");
      section.append(name, caption);
      for (const candidate of room.detailCandidates) {
        const actions = document.createElement("div");
        actions.className = "figure-room-actions";
        const review = document.createElement("button");
        review.type = "button";
        review.className = "button plain";
        review.textContent = `Review ${candidate.label}`;
        review.addEventListener("click", () => select(candidate.id));
        const link = document.createElement("button");
        link.type = "button";
        link.className = "button plain";
        const linked = roomLinks[figure.id]?.[room.id] === candidate.id;
        link.textContent = linked ? "Linked for review" : "Link detail";
        link.disabled = linked || !scaleConfirmed;
        link.addEventListener("click", () => {
          roomLinks[figure.id] = { ...roomLinks[figure.id], [room.id]: candidate.id };
          save();
          renderRoomLinks(figure);
        });
        actions.append(review, link);
        section.append(actions);
      }
      list.append(section);
    }
  }

  function render() {
    const focus = figures.find(figure => figure.id === selected);
    const elevations = linked(focus);
    const isPlan = focus?.role === "plan";
    get("intro").textContent = drawing?.viewBounds
      ? "Review the numbered areas or draw a rectangle. Zoom to read the original CAD labels."
      : "Open a drawing and choose its units to review figures.";
    get("draw").disabled = !drawing?.viewBounds;
    const list = get("list");
    list.replaceChildren();
    for (const [index, figure] of figures.entries()) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "figure-option";
      row.setAttribute("aria-pressed", String(figure.id === selected));
      const caption = document.createElement("span");
      caption.textContent = `${index + 1}. ${figure.label}`;
      const badge = document.createElement("small");
      badge.textContent = figure.id === active?.id ? "Active plan" : figureRoles[figure.role];
      row.append(caption, badge);
      row.addEventListener("click", () => { select(figure.id); list.children[index]?.focus(); });
      list.append(row);
    }
    preview.setRegions(figures.map((figure, index) => ({ ...figure, index: index + 1 })), selected);
    renderRoomLinks(focus);
    get("detail").hidden = !focus;
    if (!focus) return;
    role.value = focus.role;
    get("links").hidden = !isPlan;
    get("height-field").hidden = !isPlan;
    get("apply").hidden = !isPlan;
    get("apply").disabled = !isPlan || !scaleConfirmed;
    const options = get("elevations");
    options.replaceChildren();
    const available = figures.filter(view => view.role === "elevation");
    if (!available.length) options.textContent = "Assign an elevation role to link it here.";
    for (const view of available) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.dataset.elevation = view.id;
      input.checked = elevations.includes(view);
      input.addEventListener("change", () => {
        links[focus.id] = elevations.map(item => item.id).filter(id => id !== view.id);
        if (input.checked) links[focus.id].push(view.id);
        save();
        render();
        [...options.querySelectorAll("input")].find(control => control.dataset.elevation === view.id)?.focus();
      });
      label.append(input, document.createTextNode(view.label));
      options.append(label);
    }
    const evidence = suggestCeiling(drawing, elevations);
    const sameLinks = elevations.length === (active?.elevations ?? []).length
      && elevations.every(view => active.elevations.includes(view.id));
    height.value = drafts[focus.id] ?? (focus.id === active?.id && sameLinks ? active.height : evidence.value);
    get("height-note").textContent = evidence.figure
      ? `${mm.format(evidence.value)} mm from ${evidence.figure}${evidence.siteCheck ? " · marked as per site" : " · review before use"}`
      : "3,048 mm assumed when elevations do not give a height.";
  }

  function drawMode(on) {
    drawingArea = on;
    overlay.hidden = !on;
    get("draw").setAttribute("aria-pressed", String(on));
    if (!on) { drag = null; marquee.hidden = true; }
    get("status").textContent = on ? "Drag around the full figure, leaving space at its edges." : "";
  }

  get("draw").addEventListener("click", () => drawMode(!drawingArea));
  get("zoom").addEventListener("click", () => {
    const figure = figures.find(view => view.id === selected);
    if (figure) preview.fitRegion(figure.bounds);
  });
  get("fit").addEventListener("click", () => preview.fit());
  height.addEventListener("input", () => { if (selected) drafts[selected] = height.value; });
  overlay.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !drawingArea) return;
    drag = { x: event.clientX, y: event.clientY, id: event.pointerId };
    overlay.setPointerCapture(event.pointerId);
  });
  overlay.addEventListener("pointermove", event => {
    if (!drag || event.pointerId !== drag.id) return;
    const box = overlay.getBoundingClientRect();
    marquee.hidden = false;
    Object.assign(marquee.style, { left: `${Math.min(event.clientX, drag.x) - box.left}px`, top: `${Math.min(event.clientY, drag.y) - box.top}px`,
      width: `${Math.abs(event.clientX - drag.x)}px`, height: `${Math.abs(event.clientY - drag.y)}px` });
  });
  overlay.addEventListener("pointerup", event => {
    if (!drag || event.pointerId !== drag.id) return;
    const a = preview.pointAt(drag.x, drag.y);
    const b = preview.pointAt(event.clientX, event.clientY);
    drawMode(false);
    if (!a || !b || Math.abs(a[0] - b[0]) < 100 || Math.abs(a[1] - b[1]) < 100) return;
    const id = `custom:${Date.now()}-${manual.length}`;
    manual.push({ id, role: "unknown", label: `Selected figure ${manual.length + 1}`, bounds: {
      minX: Math.min(a[0], b[0]), maxX: Math.max(a[0], b[0]), minY: Math.min(a[1], b[1]), maxY: Math.max(a[1], b[1]) } });
    refreshFigures();
    save();
    select(id);
  });
  overlay.addEventListener("pointercancel", () => drawMode(false));
  role.addEventListener("change", () => {
    roles[selected] = role.value;
    refreshFigures();
    if (active?.id === selected && role.value !== "plan") {
      active = null;
      apply(null, requiresReview);
    }
    save();
    render();
    role.focus();
  });
  get("apply").addEventListener("click", () => {
    const figure = figures.find(view => view.id === selected && view.role === "plan");
    if (!scaleConfirmed || !figure || !height.reportValidity()) return;
    const scoped = scopePlan(drawing, figure);
    if (!scoped.viewBounds) {
      get("status").textContent = "This area contains no complete plan paths. Draw a larger area.";
      return;
    }
    usePlan(figure, scoped, height.valueAsNumber);
  });

  return {
    showEvidence(label) {
      const figure = figures.find(view => view.label === label && view.role === "elevation");
      if (!figure) return false;
      select(figure.id);
      preview.fitRegion(figure.bounds);
      return true;
    },
    open(next, fingerprint) {
      drawing = next;
      key = fingerprint && drawing ? `architectural-cad:figures:v1:${fingerprint}:${drawing.units.code}` : null;
      let saved;
      try { if (key) saved = JSON.parse(localStorage.getItem(key)); } catch { /* Unreadable review data can be replaced. */ }
      roles = saved?.roles ?? {};
      links = saved?.links ?? {};
      roomLinks = saved?.roomLinks ?? {};
      finalizedRooms = saved?.finalizedRooms ?? {};
      roomUses = saved?.roomUses ?? {};
      manual = Array.isArray(saved?.manual) ? saved.manual : [];
      active = saved?.active ?? null;
      const result = detectFigures(drawing);
      requiresReview = result.requiresReview;
      baseFigures = result.figures;
      if (!requiresReview && drawing?.viewBounds && !baseFigures.some(figure => figure.role === "plan") &&
        (drawing.notes.some(note => parseRoomLabel(note.text)) || drawing.paths.some(path => path.role === "wall"))) {
        baseFigures = [...baseFigures, { id: "project:floor", bounds: drawing.bounds ?? drawing.viewBounds, role: "plan", label: "Floor plan" }];
      }
      drafts = {};
      refreshFigures();
      selected = active?.id ?? figures.find(view => view.role === "plan" && view.topic)?.id ?? figures[0]?.id;
      drawMode(false);
      preview.setDrawing(drawing);
      const selection = loadActive();
      render();
      return { selection, pending: requiresReview && !selection };
    },
    updateDrawing(next) {
      drawing = next;
      preview.setDrawing(drawing);
      render();
    },
    setScale(confirmed) { scaleConfirmed = confirmed; render(); },
    elevationOptions(plan) {
      return { elevations: figures.filter(figure => figure.role === "elevation"), linked: linked(plan).map(view => view.id) };
    },
    projectFloors() {
      const floorFigures = figures.filter(figure => figure.role === "plan");
      return floorFigures.map(figure => {
        const rooms = projectRooms(figure);
        return { figure, rooms: rooms.map(room => {
          const detail = figures.find(view => view.id === roomLinks[figure.id]?.[room.id] && view.role === "plan");
          return { ...room, detail, elevations: linked(detail), finalized: finalizedRooms[figure.id]?.[room.id] };
        }) };
      });
    },
    projectRooms,
    setProjectRoomUse(floor, room, use) {
      const values = { ...roomUses[floor.id] };
      if (Object.hasOwn(conceptRoomTypes, use)) values[room.id] = use;
      else delete values[room.id];
      roomUses[floor.id] = values;
      save();
    },
    projectDrawing(figure) { return scopePlan(drawing, figure); },
    openProjectPlan(figure, savedHeight) {
      if (!scaleConfirmed || !figures.some(view => view.id === figure.id && view.role === "plan")) return false;
      const scoped = scopePlan(drawing, figure);
      if (!scoped.viewBounds) return false;
      const saved = Number.isFinite(savedHeight) && savedHeight >= 150 && savedHeight <= 12000
        ? savedHeight : figure.id === active?.id ? active.height : suggestCeiling(drawing, linked(figure)).value;
      usePlan(figure, scoped, saved);
      return true;
    },
    linkProjectDetail(floor, room, id) {
      const candidate = figures.find(view => view.id === id && view.role === "plan");
      if (!scaleConfirmed || !candidate || !room.detailCandidates.some(match => match.id === id)) return null;
      roomLinks[floor.id] = { ...roomLinks[floor.id], [room.id]: id };
      save();
      return candidate;
    },
    finalizeProjectRoom(floor, room, evidence) {
      finalizedRooms[floor.id] = { ...finalizedRooms[floor.id], [room.id]: evidence };
      save();
    },
    draw() { preview.draw(); }
  };
}
