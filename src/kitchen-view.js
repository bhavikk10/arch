import { kitchenBriefOptions, kitchenEnvelope, kitchenFinishOptions, kitchenFinishes,
  kitchenLights, kitchenSchemes, rankKitchenSchemes, searchKitchenLayouts } from "./kitchen-design.js";
import { readKitchenElevations } from "./kitchen-elevations.js";
import { assetCatalog } from "./asset-library.js";
import { upperFrontItems } from "./kitchen-takeoff.js";

const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
const defaults = { enabled: false, style: "oak", light: "daylight", brightness: 1, depth: null, counterHeight: null, hobOffset: null };

export function createKitchenView(panel, onChange, searchEffort = () => "medium") {
  const get = name => panel.querySelector(`#kitchen-${name}`);
  let drawing, envelope, settings, stage, elevationContext;
  let elevations = { walls: {}, windowReviews: {} };
  let cabinets = [];
  let cabinetId;
  let undoFront;
  let pricingComparison;
  const style = get("style");
  const light = get("light");
  const arrangementLabel = document.createElement("label");
  const arrangement = document.createElement("select");
  arrangementLabel.append("Kitchen layout", arrangement);
  get("layout").before(arrangementLabel);
  arrangement.addEventListener("change", () => update({ alternative: Number(arrangement.value) }));
  for (const scheme of kitchenSchemes({})) style.add(new Option(scheme.name, scheme.id));
  for (const [key, preset] of Object.entries(kitchenLights)) light.add(new Option(preset.label, key));
  for (const [field, options] of Object.entries(kitchenBriefOptions)) {
    const control = get(field);
    for (const [id, label] of Object.entries(options)) control.add(new Option(label, id));
    control.addEventListener("change", () => update({ brief: { ...settings.brief, [field]: control.value } }, false));
  }
  for (const [zone, finishes] of Object.entries(kitchenFinishOptions)) {
    const control = get(`finish-${zone}`);
    control.add(new Option("Scheme finish", ""));
    for (const [id, finish] of Object.entries(finishes)) control.add(new Option(finish.label, id));
    control.addEventListener("change", () => {
      const edits = { ...settings.finishEdits?.[settings.style] };
      if (control.value) edits[zone] = control.value;
      else delete edits[zone];
      update({ finishEdits: { ...settings.finishEdits, [settings.style]: edits } });
    });
  }
  get("clear-worktops").addEventListener("change", event => update({ clearWorktops: event.target.checked }));
  const accessory = get("accessory");
  accessory.add(new Option("Theme accessory", "scheme"));
  accessory.add(new Option("None", ""));
  for (const asset of assetCatalog.filter(item => item.kinds.includes("decoration") || item.kinds.includes("small appliance"))) {
    if (asset.size.height <= .55 && asset.size.width <= .55 && asset.size.depth <= .55) accessory.add(new Option(asset.label, asset.id));
  }

  function render() {
    const { full, figures = [], assignments = {}, openings = [] } = elevationContext ?? {};
    const { options, checked } = searchKitchenLayouts(drawing, envelope, { ...settings, openings, effort: searchEffort(),
      counterHeight: settings.counterHeight ?? 865, preserveElevation: Object.values(assignments).some(value => value?.viewId) });
    const alternative = options[settings.alternative] ? settings.alternative : 0;
    const proposal = options[alternative];
    arrangementLabel.hidden = options.length < 2;
    arrangement.replaceChildren(...options.map((option, i) => new Option(
      `${option.caseName} · ${[...option.runs, option.topRun].filter(Boolean).map(run => run.side).join(" + ")}`, i)));
    arrangement.value = alternative;
    elevations = readKitchenElevations(full, drawing, figures, assignments, proposal, openings);
    const layout = proposal && { ...proposal, counterHeight: settings.counterHeight ?? elevations.counter?.height ?? proposal.counterHeight,
      elevation: elevations, cabinetEdits: settings.cabinetEdits ?? {}, cabinetDepths: settings.cabinetDepths ?? {},
      cabinetWidths: settings.cabinetWidths ?? {} };
    const schemes = kitchenSchemes(layout);
    const scheme = schemes.find(scheme => scheme.id === settings.style) ?? schemes[0];
    const finishEdits = settings.finishEdits?.[scheme?.id];
    const frontFinishes = Object.fromEntries(Object.entries(settings.frontFinishes ?? {}).flatMap(([id, key]) =>
      Object.hasOwn(kitchenFinishOptions.upper, key) ? [[id, { ...kitchenFinishOptions.upper[key], id: key }]] : []));
    stage = settings.enabled && scheme ? { ...kitchenFinishes(scheme, finishEdits), frontFinishes, lighting: kitchenLights[settings.light] ?? kitchenLights.daylight,
      brightness: settings.brightness, accessory: settings.clearWorktops ? null
        : settings.accessory == null || settings.accessory === "scheme" ? scheme.accessory : settings.accessory } : null;
    get("generate").hidden = settings.enabled;
    get("controls").hidden = !settings.enabled;
    get("generate").disabled = !layout;
    get("summary").textContent = envelope
      ? `${number.format(envelope.maxX - envelope.minX)} × ${number.format(envelope.maxY - envelope.minY)} mm inside walls. Cabinet layouts are design proposals.`
      : drawing ? "Kitchen concepts need a rectangular room with identifiable inside wall faces."
        : "Select a kitchen plan in Drawing figures to generate cabinet and lighting schemes.";
    if (!settings.enabled) return;
    style.value = scheme?.id ?? settings.style;
    style.disabled = !layout;
    for (const field of Object.keys(kitchenBriefOptions)) get(field).value = settings.brief?.[field] ?? "";
    get("clear-worktops").checked = Boolean(settings.clearWorktops);
    for (const zone of Object.keys(kitchenFinishOptions)) {
      get(`finish-${zone}`).value = finishEdits?.[zone] ?? "";
      get(`finish-${zone}`).disabled = !layout;
    }
    renderShortlist(layout);
    get("look").textContent = scheme?.look ?? "";
    accessory.value = settings.accessory ?? "scheme";
    accessory.disabled = Boolean(settings.clearWorktops);
    light.value = settings.light;
    get("brightness").value = settings.brightness;
    get("depth").value = settings.depth ?? layout?.depth ?? "";
    get("counter").value = layout?.counterHeight ?? settings.counterHeight ?? 865;
    get("hob").value = settings.hobOffset ?? "";
    get("hob").placeholder = layout?.topRun ? "From CAD" : "Omit";
    get("layout").textContent = !layout ? "No cabinet arrangement passed the aisle and fixture checks."
      : `${layout.caseName} · ${number.format(layout.aisle)} mm aisle between cabinet faces. ${layout.sinkRun ? "CAD sink held in place." : "Sink position needs review."}${layout.tallUnits.length ? ` ${layout.tallUnits.length} labelled bays fitted from CAD.` : ""}${layout.hobRequested && !layout.hob ? " The hob does not fit at that offset." : ""} ${checked} arrangements checked.`;
    const read = Object.values(elevations.walls);
    const summary = read.length ? `${read.length} confirmed elevations · ${read.reduce((count, wall) => count + wall.base.length + wall.upper.length, 0)} cabinet fronts derived from linework.${elevations.counter ? ` Drawn worktop ${number.format(elevations.counter.height)} mm high.` : ""}` : "";
    get("evidence").hidden = !summary && !elevations.issues.length;
    get("evidence").textContent = [summary, ...elevations.issues].filter(Boolean).join(" ");
    cabinets = read.flatMap(wall => wall.upper);
    get("elevation-edit").hidden = !cabinets.length;
    if (cabinets.length) {
      cabinetId = cabinets.some(cabinet => cabinet.id === cabinetId) ? cabinetId : cabinets[0].id;
      get("cabinet").replaceChildren(...cabinets.map((cabinet, i) => new Option(`${cabinet.source} · Cabinet ${i + 1} · ${number.format(cabinet.to - cabinet.from)} mm`, cabinet.id)));
      get("cabinet").value = cabinetId;
      renderCabinet();
    }
  }

  function renderShortlist(layout) {
    const list = get("shortlist");
    const ranked = rankKitchenSchemes(layout, settings.brief);
    get("shortlist-summary").textContent = ranked.length
      ? `${ranked.length} schemes share the ${number.format(layout.aisle)} mm checked aisle and the current camera. Select a scheme to preview it.`
      : "Resolve the aisle and cabinet layout before previewing schemes.";
    list.replaceChildren(...ranked.map((scheme, index) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "kitchen-scheme";
      card.dataset.scheme = scheme.id;
      card.setAttribute("aria-pressed", String(scheme.id === settings.style));
      const name = document.createElement("strong");
      name.textContent = scheme.name;
      const palette = document.createElement("span");
      palette.className = "kitchen-palette";
      palette.setAttribute("aria-hidden", "true");
      const chosen = kitchenFinishes(scheme, settings.finishEdits?.[scheme.id]);
      const cabinetColor = finish => finish.swatch ?? (finish.id ? finish.color : scheme.finishes.front);
      for (const color of [cabinetColor(chosen.upperFinish), cabinetColor(chosen.baseFinish), chosen.finishes.counter, chosen.finishes.handle]) {
        const swatch = document.createElement("i");
        swatch.style.backgroundColor = `#${color.toString(16).padStart(6, "0")}`;
        palette.append(swatch);
      }
      const reason = document.createElement("small");
      reason.textContent = scheme.matched.length ? `${index === 0 ? "Top match · " : ""}${scheme.matched.join(" · ")}` : scheme.look;
      card.append(name, palette, reason);
      card.addEventListener("click", () => {
        if (scheme.id !== settings.style) update({ style: scheme.id });
        list.querySelector(`[data-scheme="${scheme.id}"]`)?.focus();
      });
      return card;
    }));
  }

  function renderCabinet() {
    const cabinet = cabinets.find(entry => entry.id === cabinetId);
    if (!cabinet) return;
    const bottom = settings.cabinetEdits?.[cabinetId];
    const depth = settings.cabinetDepths?.[cabinetId];
    get("cabinet-bottom").max = cabinet.high - 160;
    get("cabinet-bottom").value = bottom ?? cabinet.low;
    get("cabinet-depth").value = depth ?? cabinet.depth;
    const depthSource = cabinet.depthCallout ? `${cabinet.depthCallout}${cabinet.depthBasis === "same row" ? " on an adjoining cabinet" : ""}`
      : cabinet.depthBasis === "conflicting callouts" ? "conflicting projection callouts" : "assumed depth";
    get("cabinet-source").textContent = `${cabinet.source} · Drawn bottom ${number.format(cabinet.low)} mm${bottom == null ? "" : " · Edited"} · ${depthSource}${depth == null ? "" : " · Depth edited"}`;
    get("cabinet-reset").disabled = bottom == null;
    get("depth-reset").disabled = depth == null;
  }

  function update(changes, sceneChanged = true, compare) {
    Object.assign(settings, changes);
    render();
    if (sceneChanged) {
      pricingComparison = null;
      if (compare) {
        const current = new Map(upperFrontItems(stage, compare.height).map(item => [item.id, item]));
        const pairs = compare.before.flatMap(before => {
          const after = current.get(before.id);
          return after && (before.finishKey !== after.finishKey || before.quantity !== after.quantity) ? [[before, after]] : [];
        });
        pricingComparison = { height: compare.height, pairs };
      }
    }
    onChange({ ...settings }, sceneChanged);
  }

  get("generate").addEventListener("click", () => update({ enabled: true }));
  get("clear").addEventListener("click", () => update({ enabled: false }));
  style.addEventListener("change", () => update({ style: style.value }));
  light.addEventListener("change", () => update({ light: light.value }));
  accessory.addEventListener("change", () => update({ accessory: accessory.value }));
  get("brightness").addEventListener("change", event => update({ brightness: event.target.valueAsNumber }));
  for (const [input, field] of [["depth", "depth"], ["counter", "counterHeight"], ["hob", "hobOffset"]]) {
    get(input).addEventListener("change", event => {
      if (event.target.reportValidity()) update({ [field]: event.target.valueAsNumber || null,
        ...(field === "counterHeight" && { counterEdited: true }) });
    });
  }
  get("cabinet").addEventListener("change", event => { cabinetId = event.target.value; renderCabinet(); });
  get("cabinet-bottom").addEventListener("change", event => {
    if (event.target.value && event.target.reportValidity()) update({ cabinetEdits: { ...settings.cabinetEdits, [cabinetId]: event.target.valueAsNumber } });
    else renderCabinet();
  });
  get("cabinet-reset").addEventListener("click", () => {
    const cabinetEdits = { ...settings.cabinetEdits };
    delete cabinetEdits[cabinetId];
    update({ cabinetEdits });
  });
  get("cabinet-depth").addEventListener("change", event => {
    if (event.target.reportValidity()) update({ cabinetDepths: { ...settings.cabinetDepths, [cabinetId]: event.target.valueAsNumber } });
    else renderCabinet();
  });
  get("depth-reset").addEventListener("click", () => {
    const cabinetDepths = { ...settings.cabinetDepths };
    delete cabinetDepths[cabinetId];
    update({ cabinetDepths });
  });

  return {
    open(next, saved) {
      drawing = next;
      envelope = kitchenEnvelope(drawing);
      settings = { ...defaults, ...saved };
      if (settings.counterHeight === 865 && !settings.counterEdited) settings.counterHeight = null;
      elevationContext = null;
      cabinetId = null;
      undoFront = null;
      pricingComparison = null;
      render();
    },
    available() { return !get("generate").disabled; },
    applyScheme(id) {
      if (get("generate").disabled || !kitchenSchemes({}).some(scheme => scheme.id === id)) return false;
      update({ enabled: true, style: id });
      return true;
    },
    clearScheme() { if (settings.enabled) update({ enabled: false }); },
    setElevations(context) { elevationContext = context; render(); },
    selectCabinet(id) {
      if (!cabinets.some(cabinet => cabinet.id === id)) return false;
      cabinetId = id;
      get("cabinet").value = id;
      renderCabinet();
      return true;
    },
    windowReviews() { return elevations.windowReviews; },
    frontItems(wallHeight) { return upperFrontItems(stage, wallHeight); },
    frontEdit(id) {
      const part = cabinets.find(item => item.id === id);
      return part && { bay: part.to - part.from, width: settings.cabinetWidths?.[id] ?? part.to - part.from,
        finish: settings.frontFinishes?.[id] ?? "", locked: Boolean(settings.frontLocks?.[id]), canUndo: Boolean(undoFront) };
    },
    editFront(id, { width, finish, all, wallHeight }) {
      const part = cabinets.find(item => item.id === id);
      if (!part || settings.frontLocks?.[id] || !Number.isFinite(width) || width < 80 || width > part.to - part.from ||
        (finish && !Object.hasOwn(kitchenFinishOptions.upper, finish))) return false;
      undoFront = { cabinetWidths: settings.cabinetWidths, frontFinishes: settings.frontFinishes };
      const before = upperFrontItems(stage, wallHeight);
      const frontFinishes = { ...settings.frontFinishes };
      for (const cabinet of all ? cabinets : [part]) {
        if (settings.frontLocks?.[cabinet.id]) continue;
        if (finish) frontFinishes[cabinet.id] = finish;
        else delete frontFinishes[cabinet.id];
      }
      update({ cabinetWidths: { ...settings.cabinetWidths, [id]: width }, frontFinishes }, true, { before, height: wallHeight });
      return true;
    },
    undoFront() {
      if (!undoFront) return;
      const restore = undoFront;
      undoFront = null;
      update(restore);
    },
    lockFront(id, value) { update({ frontLocks: { ...settings.frontLocks, [id]: value } }, false); },
    frontRate(key) { return settings.frontRates?.[key]; },
    frontChanges(wallHeight) {
      return pricingComparison?.height === wallHeight ? pricingComparison.pairs : [];
    },
    saveFrontRate(key, rate) {
      update({ frontRates: { ...settings.frontRates, [key]: rate ? { value: rate, checkedAt: new Date().toISOString() } : null } }, false);
    },
    setVisible(visible) { panel.hidden = !visible; },
    stage() { return stage; }
  };
}
