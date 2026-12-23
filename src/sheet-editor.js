import {
  cameraForSheet, createSheet, moveSheetElement, restoreSheet, saveSheetView,
  sceneFrame, sheetIssue, sheetLayout, sheetPage, titleFields
} from "./sheet-model.js";
import { saveExport } from "./export-history.js";

const handleNames = {
  plan: "Move floor plan",
  scene: "Move 3D view",
  planLabel: "Move floor plan label",
  sceneLabel: "Move schematic 3D label",
  widthLabel: "Move width dimension label",
  depthLabel: "Move depth dimension label"
};

function paint(canvas, commands, sceneImage) {
  const frame = canvas.getBoundingClientRect();
  if (!frame.width) return;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(frame.width * pixelRatio);
  const height = Math.round(frame.height * pixelRatio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(width / sheetPage.width, 0, 0, height / sheetPage.height, 0, 0);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, sheetPage.width, sheetPage.height);
  ctx.lineJoin = "round";
  for (const command of commands) {
    if (command.type === "path") {
      ctx.beginPath();
      const [first, ...rest] = command.points;
      ctx.moveTo(...first);
      for (const point of rest) ctx.lineTo(...point);
      if (command.closed) ctx.closePath();
      if (command.fill) {
        ctx.fillStyle = command.fill;
        ctx.fill();
      }
      ctx.strokeStyle = command.color;
      ctx.lineWidth = command.weight;
      ctx.stroke();
    } else if (command.type === "image") {
      if (sceneImage) ctx.drawImage(sceneImage, command.x, command.y, command.width, command.height);
      else {
        ctx.fillStyle = "#ecf2ed";
        ctx.fillRect(command.x, command.y, command.width, command.height);
        ctx.font = "3.2px Arial";
        ctx.fillStyle = "#52665a";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("Save a 3D angle to preview", command.x + command.width / 2, command.y + command.height / 2);
      }
    } else {
      ctx.save();
      ctx.translate(command.x, command.y);
      if (command.angle) ctx.rotate(-command.angle * Math.PI / 180);
      ctx.font = `${command.bold ? "bold " : ""}${command.size}px Arial`;
      ctx.fillStyle = command.color;
      ctx.textAlign = command.align;
      ctx.textBaseline = "middle";
      if (command.maxWidth) ctx.fillText(command.text, 0, 0, command.maxWidth);
      else ctx.fillText(command.text, 0, 0);
      ctx.restore();
    }
  }
}

const storageKey = fingerprint => fingerprint ? `architectural-cad:sheet:v1:${fingerprint}` : null;

function storedDraft(key) {
  try { return key && JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

function sameDrawing(left, right) {
  return left.source === right.source && left.drawing === right.drawing && left.sceneVersion === right.sceneVersion;
}

export function createSheetEditor(root, getContext, captureScene, onViewChange) {
  const control = id => root.querySelector(`#sheet-${id}`);
  const canvas = control("canvas");
  const paper = control("paper");
  const status = control("status");
  const viewSelect = control("saved-view");
  const exportButton = root.querySelector("#export-sheet");
  const handles = new Map();
  let draft = createSheet("");
  let key;
  let active = false;
  let layout;
  let drag;
  let preview;
  let feedback = "";
  let exporting = false;

  function persist() {
    try { if (key) localStorage.setItem(key, JSON.stringify(draft)); }
    catch { feedback ||= "Browser storage is unavailable. This sheet will last for the current session."; }
  }

  function update() {
    if (!active) return;
    const context = getContext();
    layout = sheetLayout(context.drawing, draft, context.source?.name ?? "");
    const issue = sheetIssue(context, draft, layout);
    exportButton.disabled = Boolean(issue) || exporting;
    status.textContent = exporting ? "Preparing PDF…" : feedback || issue;
    updatePreview(context);
    paint(canvas, layout.commands, preview?.image);
    for (const [id, button] of handles) {
      const box = layout.handles[id];
      button.hidden = !box;
      if (!box) continue;
      button.style.left = `${box.x / sheetPage.width * 100}%`;
      button.style.top = `${box.y / sheetPage.height * 100}%`;
      button.style.width = `${box.width / sheetPage.width * 100}%`;
      button.style.height = `${box.height / sheetPage.height * 100}%`;
    }
  }

  function updatePreview(context) {
    const camera = cameraForSheet(draft);
    if (!camera || camera.units !== context.drawing?.units.code || !context.drawing.viewBounds) {
      preview = undefined;
      return;
    }
    if (preview?.camera === camera && sameDrawing(preview.context, context)) return;

    const pending = { context, camera };
    preview = pending;
    captureScene(context, camera, 5).then(async url => {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (preview === pending) {
        pending.image = image;
        update();
      }
    }).catch(() => {
      if (preview === pending && active) {
        feedback = "The saved 3D view could not be previewed. Reopen the 3D view and save the angle again.";
        update();
      }
    });
  }

  function renderViews() {
    viewSelect.replaceChildren(...draft.views.map((view, index) =>
      new Option(view.camera ? view.name : `${view.name} (unsaved)`, index)));
    viewSelect.value = String(draft.activeView);
  }

  function selectView(index) {
    if (!draft.views[index] || index === draft.activeView) return;
    draft = { ...draft, activeView: index };
    feedback = "";
    persist();
    renderViews();
    update();
    onViewChange();
  }

  viewSelect.addEventListener("change", () => selectView(Number(viewSelect.value)));
  renderViews();

  for (const field of Object.keys(titleFields)) {
    const input = control(field);
    input.addEventListener("input", () => {
      feedback = "";
      draft = { ...draft, [field]: input.value };
      persist();
      update();
    });
  }

  function move(id, from, fromLayout, dx, dy) {
    feedback = "";
    draft = moveSheetElement(from, fromLayout, id, dx, dy);
    update();
  }

  for (const [id, name] of Object.entries(handleNames)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "paper-handle";
    button.dataset.sheetElement = id;
    button.setAttribute("aria-label", name);
    handles.set(id, button);
    control("handles").append(button);
    button.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      const frame = paper.getBoundingClientRect();
      drag = { id, draft, layout, frame, x: event.clientX, y: event.clientY };
      button.focus({ preventScroll: true });
      button.setPointerCapture(event.pointerId);
    });
    button.addEventListener("pointermove", event => {
      if (drag?.id !== id) return;
      const { draft: from, layout: fromLayout, frame, x, y } = drag;
      move(id, from, fromLayout, (event.clientX - x) * sheetPage.width / frame.width,
        (event.clientY - y) * sheetPage.height / frame.height);
    });
    button.addEventListener("lostpointercapture", () => {
      if (drag?.id === id) {
        drag = undefined;
        persist();
        update();
      }
    });
    button.addEventListener("keydown", event => {
      const steps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (!Object.hasOwn(steps, event.key)) return;
      event.preventDefault();
      const [x, y] = steps[event.key];
      const step = event.shiftKey ? 10 : 1;
      move(id, draft, layout, x * step, y * step);
      persist();
      update();
    });
  }

  exportButton.addEventListener("click", async () => {
    const context = getContext();
    const currentDraft = draft;
    const currentLayout = sheetLayout(context.drawing, currentDraft, context.source?.name ?? "");
    if (exporting || sheetIssue(context, currentDraft, currentLayout)) return;
    feedback = "";
    exporting = true;
    update();
    try {
      const [{ sheetPdf }, image] = await Promise.all([
        import("./sheet-pdf.js"), captureScene(context, cameraForSheet(currentDraft), 12)
      ]);
      const now = getContext();
      if (!sameDrawing(context, now) || !now.scaleConfirmed || draft !== currentDraft) {
        throw new Error("The drawing or sheet changed during export. Try again.");
      }
      const revision = currentDraft.revision.trim().replace(/[^a-z0-9_-]+/gi, "-");
      const name = context.source.name.replace(/\.(?:dxf|dwg)$/i, "").replace(/[^a-z0-9_-]+/gi, "-").slice(0, 100);
      const saved = await saveExport(sheetPdf(currentLayout, image, currentDraft.project),
        `${name}-${revision}-presentation.pdf`, {
          drawing: context.source.name, revision: currentDraft.revision.trim(), type: "PDF"
        });
      if (!saved && sameDrawing(context, getContext())) feedback = "PDF downloaded. Browser storage could not save it to export history.";
    } catch (error) {
      feedback = error.message || "Could not export this sheet.";
    } finally {
      exporting = false;
      update();
    }
  });

  new ResizeObserver(update).observe(paper);
  return {
    openDrawing(fingerprint, filename) {
      key = storageKey(fingerprint);
      draft = restoreSheet(filename, storedDraft(key));
      renderViews();
      for (const field of Object.keys(titleFields)) control(field).value = draft[field];
      preview = undefined;
      feedback = "";
      drag = undefined;
      update();
    },
    setActive(value) { active = value; update(); },
    camera() { return cameraForSheet(draft); },
    views() { return draft.views; },
    activeView() { return draft.activeView; },
    selectView,
    revision() { return draft.revision.trim(); },
    setDefaultRevision(revision) {
      if (storedDraft(key)) return;
      draft = { ...draft, revision };
      control("revision").value = revision;
    },
    setDefaultRoom(room) {
      if (storedDraft(key)) return;
      draft = { ...draft, room: room.slice(0, 72) };
      control("room").value = draft.room;
    },
    saveCamera(name, camera) {
      draft = saveSheetView(draft, draft.activeView, name, camera);
      feedback = "";
      persist();
      renderViews();
      update();
    },
    update
  };
}
