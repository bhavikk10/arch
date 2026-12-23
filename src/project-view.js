import { residentialKinds } from "./residential-scope.js";
import { createPlan } from "./plan-view.js";
import { roomReviewProgress } from "./room-detail-links.js";
import { interiorWallFaces } from "./elevation-assignment.js";
import { conceptRoomTypes, floorConceptStyles, normalizeFloorConceptStyle } from "./floor-design.js";

const mm = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

function node(tag, text, className) {
  const result = document.createElement(tag);
  if (text) result.textContent = text;
  if (className) result.className = className;
  return result;
}

export function createProjectView(panel, figures, { readSettings, getContext, openPlan, openConcept, openKitchen, openBedroom, openResidential }) {
  const get = id => panel.querySelector(`#project-${id}`);
  const preview = createPlan(get("canvas"), select);
  const list = get("room-list");
  const details = get("room-detail");
  const style = get("concept-style");
  style.replaceChildren(...Object.entries(floorConceptStyles).map(([id, value]) => new Option(value.label, id)));
  let activeFloor, selected, entries = [], regions = [];
  let source, ready = false;

  function button(label, onClick, primary = false) {
    const action = node("button", label, `button ${primary ? "primary" : "plain"}`);
    action.type = "button";
    action.addEventListener("click", onClick);
    return action;
  }

  function select(id) {
    if (!entries.some(room => room.id === id)) return;
    selected = id;
    updateSelection();
  }

  function updateSelection() {
    for (const row of list.children) row.setAttribute("aria-pressed", String(row.dataset.room === selected));
    preview.setRegions(regions, selected);
    const room = entries.find(entry => entry.id === selected);
    details.hidden = !room;
    details.replaceChildren();
    if (!room) return;
    const { dimensions, clearWidth, detail, progress, evidence } = room;
    details.append(node("h3", room.label), node("p", [
      dimensions && `${mm.format(dimensions.width)} × ${mm.format(dimensions.depth)} mm`,
      clearWidth && `${mm.format(clearWidth)} mm wide`,
      progress.total ? `${progress.confirmed} of ${progress.total} elevations reviewed` : progress.status,
      detail?.label, evidence
    ].filter(Boolean).join(" · ")));

    const actions = node("div", null, "project-room-actions");
    const walk = button("Walk from room", () => openPlan(activeFloor, room.anchor ?? room.point));
    walk.disabled = !ready;
    actions.append(walk);
    if (room.inferred || room.kind === "unknown" || room.kind === "circulation" || room.useOverride || room.suggestedLounge) {
      const control = node("select");
      control.setAttribute("aria-label", "Room use");
      control.replaceChildren(new Option("Automatic room use", ""), ...Object.entries(conceptRoomTypes).map(([id, label]) => new Option(label, id)));
      control.value = room.useOverride ?? "";
      control.addEventListener("change", () => { figures.setProjectRoomUse(activeFloor, room, control.value); render(); });
      actions.append(control);
    }
    if (Object.hasOwn(conceptRoomTypes, room.kind) && room.usable) {
      const furnish = button("Furnish room", () => openConcept(activeFloor, style.value, room));
      furnish.disabled = !ready;
      actions.append(furnish);
    }
    if (room.kind === "bedroom" && room.usable) {
      const generate = button("Generate bedroom case", () => openBedroom(activeFloor, room), true);
      generate.disabled = !ready;
      actions.append(generate);
    }
    if (residentialKinds.has(room.kind) && (room.usable || room.kind === "stairs")) {
      const generate = button("Generate room design", () => openResidential(activeFloor, [room], style.value), true);
      generate.disabled = !ready;
      actions.append(generate);
    }
    if (room.kind === "kitchen" && (room.usable || detail || room.detailCandidates.length === 1)) {
      const design = button("Design kitchen", () => {
        const linked = detail ?? (room.detailCandidates.length === 1
          ? figures.linkProjectDetail(activeFloor, room, room.detailCandidates[0].id) : null);
        openKitchen(activeFloor, room, linked, style.value);
      }, true);
      design.disabled = !ready;
      actions.append(design);
    }
    if (readSettings(activeFloor.id)?.interiorConcept?.byRoom?.[room.id]) {
      actions.append(button("Clear room concept", () => openConcept(activeFloor, null, room)));
    }
    if (detail) {
      const review = button("Open room detail", () => openPlan(detail));
      review.disabled = !ready;
      actions.append(review);
    } else {
      for (const candidate of room.detailCandidates) {
        const review = button(`Link and open ${candidate.label}`, () => {
          const match = figures.linkProjectDetail(activeFloor, room, candidate.id);
          if (match) openPlan(match);
        });
        review.disabled = !ready;
        actions.append(review);
      }
    }
    if (progress.evidence) {
      const final = progress.status === "Finalized";
      actions.append(button(final ? "Reopen review" : "Mark finalized", () => {
        figures.finalizeProjectRoom(activeFloor, room, final ? undefined : progress.evidence);
        render();
        const next = details.querySelector("button:last-child");
        next?.focus();
      }, !final));
    }
    details.append(actions);
  }

  function render() {
    const context = getContext();
    ready = context.scaleConfirmed;
    if (source !== context.drawing) {
      source = context.drawing;
      activeFloor = selected = undefined;
    }
    const floors = figures.projectFloors();
    const floor = floors.find(({ figure }) => figure.id === activeFloor?.id) ?? floors[0];
    get("layout").hidden = get("floor-actions").hidden = !floor;
    const summary = get("summary");
    if (!floor) {
      summary.textContent = "Open a plan or assign a plan role in Drawing figures.";
      return;
    }
    const freshFloor = activeFloor !== floor.figure;
    activeFloor = floor.figure;
    const selector = get("floor");
    selector.replaceChildren(...floors.map(({ figure }) => new Option(figure.label, figure.id)));
    selector.hidden = floors.length === 1;
    selector.value = activeFloor.id;
    get("open-floor").disabled = !ready;
    if (freshFloor) preview.setDrawing(figures.projectDrawing(activeFloor));
    entries = floor.rooms.map(room => {
      const storedAssignments = room.detail && readSettings(room.detail.id)?.wallAssignments;
      const assignments = storedAssignments && Object.fromEntries(interiorWallFaces(figures.projectDrawing(room.detail))
        .filter(face => Object.hasOwn(storedAssignments, face.id)).map(face => [face.id, storedAssignments[face.id]]));
      return { ...room, progress: roomReviewProgress(room, room.detail, room.elevations.map(view => view.id), assignments ?? {}, room.finalized) };
    });
    get("furnish-floor").disabled = !ready;
    get("generate-priority").disabled = !ready || !entries.some(room =>
      residentialKinds.has(room.kind) && (room.usable || room.kind === "stairs"));
    let clear = get("clear-concept");
    const concept = readSettings(activeFloor.id)?.interiorConcept;
    if (!clear) {
      clear = button("Clear floor concept", () => openConcept(activeFloor, null));
      clear.id = "project-clear-concept";
      get("furnish-floor").after(clear);
    }
    clear.hidden = !concept?.floor && !Object.keys(concept?.byRoom ?? {}).length;
    if (freshFloor) style.value = normalizeFloorConceptStyle(concept?.floor ?? readSettings(activeFloor.id)?.kitchenSettings?.style) ?? "oak";
    const finalized = entries.filter(room => room.progress.status === "Finalized").length;
    const inferred = entries.filter(room => room.inferred).length;
    summary.textContent = `${activeFloor.label} · ${entries.length} spaces${inferred ? ` · ${inferred} from CAD geometry` : ""} · ${finalized} finalized${ready ? "" : " · Confirm drawing scale"}`;
    regions = entries.map(({ id, point: [x, y], bounds }, i) => ({ id, index: i + 1, role: "plan", marker: true,
      bounds: bounds ?? { minX: x - 220, maxX: x + 220, minY: y - 220, maxY: y + 220 }, point: [x, y] }));
    list.replaceChildren(...entries.map((room, i) => {
      const row = button("", () => select(room.id));
      row.className = "figure-option project-room-option";
      row.dataset.room = room.id;
      const state = node("small", room.progress.status);
      state.dataset.state = room.progress.status;
      row.append(node("span", `${i + 1}. ${room.label}`), state);
      return row;
    }));
    if (!entries.some(room => room.id === selected)) selected = entries.find(room => room.detail || room.detailCandidates.length)?.id ?? entries[0]?.id;
    updateSelection();
  }

  get("floor").addEventListener("change", () => {
    const previous = get("floor").value;
    activeFloor = { id: previous };
    selected = undefined;
    render();
    get("floor").focus();
  });
  get("fit").addEventListener("click", () => preview.fit());
  get("open-floor").addEventListener("click", () => openPlan(activeFloor));
  get("generate-priority").addEventListener("click", () => openResidential(activeFloor,
    entries.filter(room => residentialKinds.has(room.kind) && (room.usable || room.kind === "stairs")), style.value));
  get("furnish-floor").addEventListener("click", () => openConcept(activeFloor, style.value));
  return { render, furnish(style, room) {
    const figure = figures.projectFloors().find(floor=>floor.rooms.some(entry=>entry.id===room?.id))?.figure ?? activeFloor;
    if (figure) openConcept(figure, style, room);
  } };
}
