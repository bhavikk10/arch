import { downloadFile } from "./export-history.js";
import { drawingViews, generateModelDrawing, modelBounds, modelDrawingDxf } from "./model-drawing.js";
import { createPlan } from "./plan-view.js";
import { quoteCsv, quoteFor, rateInPaise } from "./quote.js";

const defaultScale = 1000;
const formats = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const sizeInMm = values => `${values.map(value => formats.format(Math.abs(value))).join(" × ")} mm`;

export function createModelWorkspace(panel, readCadModel, { cadContext, locateCad } = {}) {
  const get = name => panel.querySelector(`#model-${name}`);
  const plan = createPlan(get("canvas"), () => {});
  const scale = get("scale");
  const up = get("up");
  const rotation = get("rotation");
  const view = get("view");
  const cut = get("cut");
  const cutPreview = get("cut-preview");
  const confirm = get("confirm");
  const exportButton = get("export");
  const status = get("status");
  let active;
  let preview;
  let bounds;
  let settings;
  let segments = [];
  let confirmed = false;
  let loading = false;
  let request = 0;
  let picked, linkedDrawing;
  let readGeometry, modelEdited = false;
  let allowances = new Map();

  for (const [key, label] of drawingViews) view.add(new Option(label, key));

  function showStatus(text, error = false) {
    status.hidden = !text;
    status.textContent = text;
    status.classList.toggle("is-error", error);
  }

  function updateControls() {
    confirm.disabled = loading || !bounds || confirmed;
    confirm.textContent = confirmed ? "Scale and orientation confirmed" : "Confirm scale and orientation";
    exportButton.disabled = loading || !confirmed || !segments.length;
    get("picked-save").disabled = !confirmed || !picked;
    get("picked-export").disabled = !confirmed || !allowances.size;
    get("mesh-apply").disabled = !confirmed || !picked?.editable;
    get("mesh-undo").disabled = !confirmed || !picked?.canUndo;
    get("mesh-export").disabled = !modelEdited;
  }

  function pickMesh(mesh) {
    picked = mesh;
    get("picked").hidden = !mesh;
    if (mesh) {
      get("picked-info").textContent = `${mesh.label} · ${sizeInMm(mesh.size)} · ${active.name}`;
      get("mesh-edit").hidden = !mesh.editable;
      get("picked-source").hidden = !(mesh.cadId && linkedDrawing && cadContext?.() === linkedDrawing);
      get("picked-search").href = `https://www.google.com/search?${new URLSearchParams({ q: `${mesh.label} supplier Delhi India price INR` })}`;
      get("picked-rate").value = allowances.get(mesh.id)?.rate ?? "";
      get("picked-status").textContent = "";
    }
    updateControls();
  }

  function renderDrawing() {
    const isCut = view.value === "plan";
    cut.hidden = get("cut-label").hidden = get("cut-preview-label").hidden = !isCut;
    get("view-name").textContent = drawingViews.get(view.value);
    get("drawing-note").textContent = isCut ? "Linework where the cut plane intersects the model."
      : "Orthographic model linework and feature edges, including hidden edges.";
    const validCut = cut.checkValidity() && cut.valueAsNumber < Number(cut.max);
    renderCut();
    segments = bounds && (!isCut || validCut)
      ? generateModelDrawing(active, settings, view.value, cut.valueAsNumber, bounds) : [];
    get("empty").hidden = Boolean(segments.length);
    get("empty").textContent = !bounds ? "Enter a valid scale to preview the drawing." :
      isCut && !validCut ? "Choose a cut height within the model." : "No lines at this view. Try a different view or cut height.";
    get("canvas").style.visibility = segments.length ? "visible" : "hidden";
    get("drawing-size").textContent = "";
    if (segments.length) {
      const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      for (const segment of segments) {
        for (const [x, y] of segment) {
          box.minX = Math.min(box.minX, x);
          box.minY = Math.min(box.minY, y);
          box.maxX = Math.max(box.maxX, x);
          box.maxY = Math.max(box.maxY, y);
        }
      }
      plan.setDrawing({ bounds: box, viewBounds: box, items: [],
        paths: segments.map(points => ({ points, role: "linework", closed: false })) });
      get("drawing-size").textContent = sizeInMm([box.maxX - box.minX, box.maxY - box.minY]);
    }
    updateControls();
  }

  function renderCut() {
    const height = view.value === "plan" && cutPreview.checked && cut.checkValidity()
      && cut.valueAsNumber < Number(cut.max) ? cut.valueAsNumber : NaN;
    preview?.cut(bounds, height);
  }

  function calibrate(autoCut = false) {
    confirmed = false;
    settings = { millimetres: scale.valueAsNumber, up: up.value, quarterTurns: Number(rotation.value) };
    bounds = scale.checkValidity() ? modelBounds(active.triangles, settings) : null;
    if (bounds && !Object.values(bounds).every(Number.isFinite)) bounds = null;
    if (!bounds) {
      get("size").textContent = "";
    } else {
      const height = bounds.maxZ - bounds.minZ;
      get("size").textContent = sizeInMm([bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, height]);
      cut.max = String(height);
      if (autoCut || !cut.checkValidity() || cut.valueAsNumber >= height) {
        cut.value = String(Math.min(1200, height / 2));
      }
      preview?.show(active, settings, bounds);
    }
    renderDrawing();
  }

  async function load(readFiles, drawing) {
    const current = ++request;
    loading = true;
    updateControls();
    showStatus("Reading model…");
    let loaded;
    try {
      const [files, { readGlTf, disposeModel, readModelGeometry }] = await Promise.all([readFiles(), import("./model-import.js")]);
      loaded = await readGlTf(files);
      if (current !== request) {
        disposeModel(loaded.scene);
        return;
      }
      if (active) {
        active.scene.removeFromParent();
        disposeModel(active.scene);
      }
      active = loaded;
      readGeometry = readModelGeometry;
      modelEdited = false;
      linkedDrawing = drawing;
      allowances = new Map();
      pickMesh(null);
      scale.value = defaultScale;
      up.value = "y";
      rotation.value = "0";
      view.value = "plan";
      cutPreview.checked = false;
      get("name").textContent = active.name;
      get("workbench").hidden = false;
      showStatus(active.skipped ? `${active.skipped} nodes were omitted. Drawings use static mesh and line geometry.` : "");
      calibrate(true);
      if (!preview) {
        try {
          const { createModelPreview } = await import("./model-preview.js");
          if (current !== request) return;
          preview = createModelPreview(get("host"), pickMesh);
          if (bounds) preview.show(active, settings, bounds);
          renderCut();
          get("fit").hidden = false;
          get("preview-status").hidden = true;
          cutPreview.disabled = false;
        } catch {
          if (current !== request) return;
          get("preview-status").textContent = "The 3D preview needs WebGL. You can still export the 2D drawing.";
          get("preview-status").hidden = false;
          cutPreview.disabled = true;
        }
      }
    } catch (error) {
      if (current === request) showStatus(error.message || "Could not read the model.", true);
    } finally {
      if (current === request) {
        loading = false;
        updateControls();
      }
    }
  }

  get("open").addEventListener("click", () => get("files").click());
  get("files").addEventListener("change", event => {
    const files = [...event.target.files];
    event.target.value = "";
    if (files.length) load(() => files);
  });
  get("sample").addEventListener("click", () => load(async () => {
    const response = await fetch(`${import.meta.env.BASE_URL}sample-interior.glb`);
    if (!response.ok) throw new Error("The sample model is unavailable.");
    return [new File([await response.blob()], "sample-interior.glb")];
  }));
  get("cad").addEventListener("click", () => load(async () => [await readCadModel()], cadContext?.()));
  get("picked-source").addEventListener("click", () => {
    if (picked?.cadId && linkedDrawing && cadContext?.() === linkedDrawing) locateCad?.(picked.cadId);
  });
  function refreshGeometry() {
    Object.assign(active, readGeometry(active.scene));
    bounds = modelBounds(active.triangles, settings);
    const height = bounds.maxZ - bounds.minZ;
    cut.max = String(height);
    if (cut.valueAsNumber >= height || !cut.checkValidity()) cut.value = String(Math.min(1200, height / 2));
    get("size").textContent = sizeInMm([bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, height]);
    preview.setBounds(bounds);
    renderDrawing();
  }
  get("mesh-edit").addEventListener("submit", event => {
    event.preventDefault();
    if (!confirmed || !picked?.editable) return;
    const fields = event.target.elements;
    const value = name => fields.namedItem(name).valueAsNumber;
    if (!preview.apply({ offset: [value("east"), value("north"), value("up")], turn: value("yaw"), scale: value("scale") / 100 })) {
      get("picked-status").textContent = "Enter offsets up to 20,000 mm, a turn up to 360°, and a scale from 5% to 2,000%.";
      return;
    }
    modelEdited = true;
    refreshGeometry();
    event.target.reset();
    get("picked-status").textContent = "Mesh updated. Plan and elevation exports use the edited geometry.";
  });
  get("mesh-undo").addEventListener("click", () => {
    if (!confirmed || !preview.undoEdit()) return;
    refreshGeometry();
    get("picked-status").textContent = "Last mesh edit undone.";
  });
  get("mesh-export").addEventListener("click", async () => {
    if (!active || !modelEdited) return;
    const model = active;
    try {
      const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
      const bytes = await new GLTFExporter().parseAsync(model.scene.clone(true), { binary: true });
      if (active === model) downloadFile(new Blob([bytes], { type: "model/gltf-binary" }), `${model.name.replace(/\.(?:glb|gltf)$/i, "")}-edited.glb`);
    } catch (error) { showStatus(error.message || "Could not export the edited model.", true); }
  });
  get("picked-save").addEventListener("click", () => {
    if (!confirmed || !picked) return;
    const rate = get("picked-rate").value.trim();
    if (rate && rateInPaise(rate) === null) {
      get("picked-status").textContent = "Enter a positive INR amount with up to two decimals.";
      return;
    }
    if (rate) allowances.set(picked.id, { label: picked.label, rate });
    else allowances.delete(picked.id);
    get("picked-status").textContent = rate ? "Allowance saved for this open model." : "Allowance removed.";
    updateControls();
  });
  get("picked-export").addEventListener("click", () => {
    if (!confirmed || !allowances.size) return;
    const items = [...allowances].map(([id, value]) => ({ id, name: value.label, kind: "model-allowance", unit: "each", evidence: active.name }));
    const quote = quoteFor(items, Object.fromEntries(allowances));
    downloadFile(new Blob(["\uFEFF", quoteCsv(quote, active.name)], { type: "text/csv;charset=utf-8" }), "model-allowances.csv");
  });
  get("fit").addEventListener("click", () => preview?.fit());
  cutPreview.addEventListener("change", renderCut);
  for (const input of [scale, up, rotation]) input.addEventListener("change", () => calibrate());
  scale.addEventListener("input", () => { confirmed = false; updateControls(); });
  view.addEventListener("change", renderDrawing);
  cut.addEventListener("change", renderDrawing);
  cut.addEventListener("input", () => { exportButton.disabled = true; });
  confirm.addEventListener("click", () => {
    if (!bounds || !scale.checkValidity()) return;
    confirmed = true;
    updateControls();
  });
  exportButton.addEventListener("click", () => {
    if (!confirmed || !segments.length) return;
    const name = active.name.replace(/\.(?:gltf|glb)$/i, "");
    downloadFile(new Blob([modelDrawingDxf(segments, view.value)], { type: "application/dxf" }), `${name}-${view.value}.dxf`);
  });

  return { draw: plan.draw, setCadAvailable(available) { get("cad").disabled = !available; } };
}
