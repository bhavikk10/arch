import {gallery,diagramRows} from './room-gallery.js';
import {remoteSolve} from './optimise.js';
import {optimiseFloor} from './floor-layout-options.js';
import { planRoomsInParallel } from "./parallel-room-plans.js";
import { decodeFloorSnapshot, encodeFloorSnapshot } from "./floor-snapshot.js";
import { floorPortalApproaches, floorOptionItems, roomOptionNeedsReview } from "./floor-layout-options.js";
import { auditFloorFurniture } from "./layout-search.js";
import {coordinatedMode,coordinatedCases,matchDesignReferences} from './coordinated-design.js';
import {applyCoordinatedChanges,fitObjectOptions} from './coordinated-options.js';
import {renderAmberPlan} from './amber-plan.js';
import {auditAmberEdits} from './residential-living.js';
import {amber,resolveAmberAnchors} from './amber-case.js';
import { mountVisualSearch } from './visual-search.js';
import "./styles.css";
import { maxDrawingBytes, readDrawing, unitOptions } from "./drawing.js";
import { createPlan } from "./plan-view.js";
import { quoteCsv, quoteFor, rateInPaise } from "./quote.js";
import * as kitchenPlans from "./kitchen-design.js";
import { createSheetEditor } from "./sheet-editor.js";
import { sceneFrame } from "./sheet-model.js";
import { compareDrawings } from "./revision.js";
import { createRevisionView } from "./revision-view.js";
import { downloadFile, saveExport } from "./export-history.js";
import { sourcingCategories } from "./sourcing.js";
import { createSourcingView } from "./sourcing-view.js";
import { detectOpenings, finishes, openingDefaults, openingHeightIssue } from "./openings.js";
import { createOpeningsView } from "./openings-view.js";
import { createModelWorkspace } from "./model-workspace.js";
import { createFigureWorkspace } from "./figure-workspace.js";
import { scopePlan, suggestCeiling } from "./drawing-figures.js";
import { createKitchenView } from "./kitchen-view.js";
import { createWallReview } from "./wall-review.js";
import { surfaceTextures } from "./surface-options.js";
import { designBedroom, softBedroomCase } from "./bedroom-design.js";
import { designBathroom } from "./residential-bathroom.js";
import { designLiving } from "./residential-living.js";
import { decoratedV3, presentationDecisions, presentationFinish, presentationFinishes, presentationLight, presentationModes } from "./living-presentation.js";
import { designStairs } from "./residential-stairs.js";
import { floorBrief, floorBriefOptions, mergeResidentialLocks, quoteWithResidentialScope, residentialKinds } from "./residential-scope.js";
import { assetCatalog, getLibraryAsset } from "./asset-library.js";
import { dimensionsToScale, validModelPlacement, validModelScale } from "./model-scale.js";
import { createViewSuggestions } from "./view-suggestions.js";
import { createProjectView } from "./project-view.js";
import { parseRoomLabel } from "./room-detail-links.js";
import { objectCategories as categories } from "./cad-symbols.js";
import { conceptRoomTypes, floorConceptStyles, furnishPlan, normalizeFloorConceptStyle } from "./floor-design.js";
import { buildLivingConcept, findLivingTvCandidates, livingFinishOptions, livingSchemeId, rankLivingConcepts } from "./living-design.js";
import { createLivingView } from "./living-view.js";
import { livingCameraViews } from "./interior-cameras.js";
import { createLightingView } from "./lighting-view.js";
import { curatedSchemes, placementPoint, resolveSchemeAddition, schemeWallRoles } from "./curated-catalogue.js";
import { applyLightingLook, normalizeLighting, resolveLighting, upsertLightingFixture } from "./lighting-workspace.js";

const { kitchenFinishOptions } = kitchenPlans;
const get = id => document.getElementById(id);
const formatNumber = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
const formatMoney = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const formatRateDate = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const livingFrameFinishes = { ...livingFinishOptions.tables, brass: livingFinishOptions.accent.brass };
const supplyOptions = [
  ["priced", "Price item"], ["supplied", "Client supplied"], ["excluded", "Excluded"]
];
const tabs = [...document.querySelectorAll("[data-view]")];
const panels = {
  plan: get("plan-panel"), scene: get("scene-panel"), quote: get("quote-panel"),
  sheet: get("sheet-panel"), revisions: get("revisions-panel"), model: get("model-panel"), figures: get("figures-panel"),
  project: get("project-panel")
};
const state = {
  source: null, drawing: null, selected: null, view: "plan", scaleConfirmed: false,
  fullDrawing: null, figure: null, figurePending: false, kitchenSettings: null, wallAssignments: {}, objectAssets: {},
  objectScales: {}, modelPlacements: {}, modelUnlocks: new Set(), modelPart: null,
  edits: Object.create(null), wallHeight: 2700, load: 0, sceneVersion: 0,
  openings: [], openingId: null, openingReviews: {}, wallFinish: "sage", floorFinish: "pale",
  wallTexture: "scheme", floorTexture: "scheme", livingDesign: { rooms: {} }, bedroomDesigns: {}, residential: { brief:{}, rooms:{}, rates:{} },
  baseline: null, changes: [], affectedIds: new Set(), inheritedIds: new Set(), carryPending: false
};
const layoutEffort = () => get("project-layout-effort").value;
const plan = createPlan(get("plan-canvas"), pickItem);
let lightingState, lightingReview={}, lightingSelection=[], lightingMode="looks", lightingEnabled=false, lightingRenderRunning=false;
const lighting = createLightingView(get("lighting-controls"),{
  state:()=>lightingState, review:()=>lightingReview, selection:()=>lightingSelection,
  ceiling:()=>state.wallHeight, camera:()=>state.view==="scene"?scene?.pose():null,
  suggest:kind=>lightingSuggestion(kind),
  apertures:()=>lightingApertures(),
  frame:()=>frameLightingFixture(),
  restore:pose=>{if(pose)scene?.restorePose(pose);},
  set(next,persist){ lightingState=normalizeLighting(next); lightingEnabled=true; if(persist) persistRoomSettings(); updateLighting(); },
  select:ids=>selectLighting(ids),
  setReview(change){lightingReview={...lightingReview,...change};persistRoomSettings();updateLighting();},
  mode(mode){lightingMode=mode;plan.setLightingAim?.(null);updateLighting();},
  point(callback){switchView("plan");plan.setLightingAim?.(callback);},
  render:renderLighting
});
get("lighting-workspace").addEventListener("toggle",()=>{
  if (!get("lighting-workspace").open || !state.scaleConfirmed) return;
  openLighting();
});
const figures = createFigureWorkspace(panels.figures, applyFigure);
const project = createProjectView(panels.project, figures, {
  readSettings: readRoomSettings,
  getContext: () => ({ drawing: state.fullDrawing, scaleConfirmed: state.scaleConfirmed }),
  openPlan(figure, walkFrom) {
    if (figures.openProjectPlan(figure, readRoomSettings(figure.id)?.wallHeight) && walkFrom) beginWalkthrough(walkFrom);
  },
  openKitchen(figure, room, detail, style) {
    inspectorMode = "design";
    if (detail && figures.openProjectPlan(detail, readRoomSettings(detail.id)?.wallHeight) && kitchen.applyScheme(style)) {
      showFurnishing = true;
      renderInspectorMode();
      return;
    }
    if (figures.openProjectPlan(figure, readRoomSettings(figure.id)?.wallHeight)) setPlanScheme(style, room, true);
  },
  openBedroom(figure, room) {
    if (!figures.openProjectPlan(figure, readRoomSettings(figure.id)?.wallHeight)) return;
    state.bedroomDesigns = { ...state.bedroomDesigns, [room.id]: state.bedroomDesigns[room.id] ?? {
      caseId: softBedroomCase.id, choices: {}, locks: {} } };
    setPlanScheme("ivory", room);
    const result = bedroomResults.find(entry => entry.room.id === room.id);
    if (result?.shot) scene?.showPlanCamera(result.shot);
  },
  openResidential(figure, rooms, style) {
    if (!rooms.length || !figures.openProjectPlan(figure, readRoomSettings(figure.id)?.wallHeight)) return;
    const configs = { ...state.residential.rooms };
    for (const room of rooms) configs[room.id] ??= { overrides:{}, locks:{}, alternative:0 };
    state.residential = { ...state.residential, rooms:configs };
    const focused = rooms.length === 1 ? rooms[0] : null;
    residentialBriefScope = focused?.id ?? "";
    setPlanScheme(style ?? "ivory", focused);
    get("residential-controls").open = true;
    const result = focused && currentResidentialResults().find(entry => entry.room.id === focused.id);
    if (result?.camera) scene?.showPlanCamera(result.camera);
  },
  async openConcept(figure, style, room) {
    if (!figures.openProjectPlan(figure, readRoomSettings(figure.id)?.wallHeight)) return;
    if (!room && style && canDesignKitchenHere() && kitchen.applyScheme(style)) return;
    if (style) {
      const bedrooms = { ...state.bedroomDesigns };
      const residentialRooms = { ...state.residential.rooms };
      const rooms = room ? [room] : figures.projectRooms(figure);
      for (const entry of rooms) {
        if (entry.usable && entry.kind === "bedroom") {
          bedrooms[entry.id] ??= { caseId: softBedroomCase.id, choices: {}, locks: {} };
        } else if (residentialKinds.has(entry.kind) && (entry.usable || entry.kind === "stairs")) {
          residentialRooms[entry.id] ??= { overrides: {}, locks: {}, alternative: 0 };
        }
      }
      state.bedroomDesigns = bedrooms;
      state.residential = { ...state.residential, rooms: residentialRooms };
      residentialBriefScope = room?.id ?? "";
    }
    if (!style && room && state.bedroomDesigns[room.id]) {
      state.bedroomDesigns = Object.fromEntries(Object.entries(state.bedroomDesigns).filter(([id]) => id !== room.id));
    }
    if (!style && room && state.residential.rooms[room.id]) {
      const { [room.id]: cleared, ...rooms } = state.residential.rooms;
      state.residential = { ...state.residential, rooms };
    } else if (!room && !style) {
      state.residential = { ...state.residential, rooms: {} };
    }
    if (!room && !style) state.bedroomDesigns = {};
    if (style && !room) {
      await generateParallelFloor(figure, style);
      return;
    }
    cancelParallelFloor();
    setPlanScheme(style, room, true);
  }
});
const living = createLivingView(get("living-design"), {
  room: updateLivingRoom,
  candidate(id) { updateLivingSelection({ candidateId: id, confirmedCandidateId: null, conceptId: null }); },
  source(candidate) {
    switchView("plan");
    plan.setRegions([{ id: candidate.id, index: "TV", role: "plan", bounds: candidate.bounds }], candidate.id);
    const b = candidate.bounds;
    plan.fitRegion({ minX: b.minX - 800, minY: b.minY - 700, maxX: b.maxX + 800, maxY: b.maxY + 700 });
  },
  confirm(id) { updateLivingSelection({ confirmedCandidateId: id }); },
  brief(field, value) { updateLivingSelection({ brief: { ...currentLiving().selection.brief, [field]: value } }); },
  generate() {
    const { room } = currentLiving();
    if (room) project.furnish(state.interiorConcept?.floor ?? "ivory", room);
  },
  concept(id) { updateLivingSelection({ conceptId: id }); },
  finish(field, value) {
    const { selection, overrides } = currentLiving();
    const finishes = { ...overrides.finishes };
    if (value) finishes[field] = value;
    else delete finishes[field];
    changeLivingVariant(selection, { ...overrides, finishes });
  },
  dimension(field, value) {
    const { selection, overrides } = currentLiving();
    if (!Number.isFinite(value) || value <= 0) { renderInspectorMode(); return; }
    changeLivingVariant(selection, { ...overrides, dimensions: { ...overrides.dimensions, [field]: value } });
  },
  light(value) { updateLivingSelection({ light: value }); },
  view(id) {
    updateLivingSelection({ view: id }, false);
    if (id) applyLivingView(id);
  },
  quote() {
    switchView("quote");
    quoteElements.get(currentLiving().layout?.quantities[0]?.id)?.object.focus();
  },
  render(size) { renderLiving(size); }
});
const wallReview = createWallReview(get("wall-review"), assignments => {
  state.wallAssignments = assignments;
  persistRoomSettings();
  refreshKitchenEvidence();
  renderOpeningReview();
  updateRoomScene();
}, review => {
  plan.setWallReview(review);
  if (state.view === "scene") scene?.setWallReview(review);
});
const kitchen = createKitchenView(get("kitchen-panel"), (settings, sceneChanged) => {
  state.kitchenSettings = settings;
  persistRoomSettings();
  if (sceneChanged) updateRoomScene();
  else refreshQuoteRows();
}, layoutEffort);
const modelWorkspace = createModelWorkspace(panels.model, async () => {
  const { blob, name } = await exportCurrentModel();
  return new File([blob], name, { type: blob.type });
}, {
  cadContext: () => state.drawing,
  locateCad(id) {
    switchView("scene");
    pickItem(id);
    if (scene?.inspect(id)) get("model-source-link").click();
  }
});
const openingView = createOpeningsView(get("opening-review"), pickItem, editOpening);
const sheet = createSheetEditor(get("sheet-panel"), () => ({
  source: state.source, drawing: state.drawing, scaleConfirmed: state.scaleConfirmed && !state.figurePending,
  figurePending: state.figurePending,
  sceneVersion: state.sceneVersion,
  openingHeightIssue: state.openings.some(opening => {
    const review = effectiveOpeningReviews()[opening.id];
    return review?.confirmed && openingHeightIssue(opening, review, state.wallHeight);
  })
}), captureSheetScene, () => {
  recallCamera = true;
  renderWalkthroughControls(true);
  syncScene();
});
const revisions = createRevisionView(get("revisions-panel"), id => {
  switchView("quote");
  selectObject(id);
  quoteElements.get(id)?.object.focus();
});
const sourcing = createSourcingView(get("sourcing-dialog"), (target, source) => {
  const item = target.drawing === state.drawing && objectButtons.get(target.id)?.item;
  if (!state.scaleConfirmed || !item || kindOf(item) !== target.kind
      || (state.edits[item.id]?.supply ?? "priced") !== "priced") return false;
  if (source.type === "seller" && source.delivery !== "available") return false;
  const rate = (source.amountPaise / 100).toFixed(2);
  saveEdit(item.id, { rate, rateSource: { ...source } });
  quoteElements.get(item.id).rate.value = rate;
  renderQuote();
  return true;
});
const objectButtons = new Map();
const quoteElements = new Map();
let quote = quoteFor([]);
let scene;
let sceneLoad;
let sceneHeightForKind;
let sceneDirty = true;
let exportingModel = false;
let renderingKitchen = false;
let showFurnishing = false;
let resetCamera = true;
let recallCamera = false;
let showSceneGrid = true;
let inspectorMode = "edit";
let transformMode = null;
let undoModelEdit;
let modelInspection;
let walkRequest = 0;
const viewSuggestions = createViewSuggestions(get("scene-panel"), () => scene);
try { showSceneGrid = localStorage.getItem("architectural-cad:grid") !== "off"; } catch { /* Grid remains available in this session. */ }

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function populate(select, entries) {
  select.replaceChildren(...entries.map(([value, name]) => new Option(name, value)));
}

const money = paise => formatMoney.format(paise / 100);
const num = value => formatNumber.format(value);
const sizeOf = box => `${num(box.maxX - box.minX)} × ${num(box.maxY - box.minY)} mm`;
const kindOf = item => state.edits[item.id]?.kind ?? item.kind;
const labelFor = item => categories[kindOf(item)] ?? categories.unknown;

function message(text = "", isError = false) {
  const box = get("message");
  box.textContent = text;
  box.hidden = !text;
  box.classList.toggle("error", isError);
}

function setBusy(busy) {
  get("sample-button").disabled = busy;
  get("open-button").disabled = busy;
}

function refreshDrawing({ dimensionsChanged = true } = {}) {
  sourcing.close();
  state.openings = detectOpenings(state.drawing);
  if (state.openingId && !state.openings.some(opening => opening.id === state.openingId)) state.openingId = null;
  plan.setDrawing(state.drawing);
  plan.setRegions([]);
  refreshKitchenEvidence();
  if (floorSnapshotPending) {
    floorSnapshotPending = false;
    restoreFloorSnapshot();
  }
  refreshWallReview();
  get("legend-openings").hidden = !state.openings.length;
  sceneDirty = true;
  state.sceneVersion++;
  resetCamera ||= dimensionsChanged;
  refreshChanges();
  renderHeading();
  renderImport();
  renderObjects();
  renderQuoteRows();
  renderSelection();
  renderQuote();
  syncScene();
  sheet.update();
  renderRevisions();
  if (state.view === "project") project.render();
}

function refreshChanges() {
  const comparison = state.baseline && state.scaleConfirmed && !state.figurePending && state.drawing?.viewBounds
    ? compareDrawings(state.baseline.drawing, state.drawing) : null;
  state.changes = comparison?.changes ?? [];
  state.affectedIds = new Set(state.changes.map(row => row.after?.id).filter(Boolean));
  if (!comparison || !state.carryPending) return false;
  state.carryPending = false;
  for (const [current, previous] of comparison.unchanged) {
    const currentEdit = state.edits[current] ?? {};
    if (Object.keys(currentEdit).every(field => field === "height") && Object.hasOwn(state.baseline.edits, previous)) {
      state.edits[current] = { ...state.baseline.edits[previous], ...currentEdit };
      state.inheritedIds.add(current);
    }
  }
  return state.inheritedIds.size > 0;
}

function renderRevisions() {
  revisions.render(state.baseline, {
    name: state.source?.name, drawing: state.drawing, confirmed: state.scaleConfirmed,
    revision: sheet.revision()
  }, state.changes);
}

function nextRevision(previous) {
  const match = /^R(\d{1,6})$/i.exec(previous);
  return match ? `R${String(Number(match[1]) + 1).padStart(match[1].length, "0")}` : "R02";
}

function roomStorageKey(figureId = state.figure?.figure.id) {
  const units = state.fullDrawing?.units.code;
  const fingerprint = state.source?.fingerprint;
  return fingerprint && units ? `architectural-cad:room:v1:${fingerprint}:${units}${figureId ? `:${figureId}` : ""}` : null;
}

function readRoomSettings(figureId) {
  try {
    const key = roomStorageKey(figureId);
    if (key) return JSON.parse(localStorage.getItem(key));
  } catch { /* The room remains usable without browser storage. */ }
  return null;
}

function restoreRoomSettings() {
  const stored = readRoomSettings();
  state.wallHeight = Number.isFinite(stored?.wallHeight) && stored.wallHeight >= 150 && stored.wallHeight <= 12000
    ? stored.wallHeight : (state.figure?.height ?? 2700);
  state.wallFinish = Object.hasOwn(finishes.wall, stored?.wallFinish) ? stored.wallFinish : "sage";
  state.floorFinish = Object.hasOwn(finishes.floor, stored?.floorFinish) ? stored.floorFinish : "pale";
  for (const surface of ["wall", "floor"]) {
    const field = `${surface}Texture`;
    state[field] = Object.hasOwn(surfaceTextures[surface], stored?.[field]) ? stored[field] : "scheme";
    get(`${surface}-texture`).value = state[field];
  }
  state.openingReviews = stored?.openingReviews && typeof stored.openingReviews === "object"
    ? stored.openingReviews : {};
  state.kitchenSettings = stored?.kitchenSettings ?? null;
  state.interiorConcept = stored?.interiorConcept ?? {};
  state.bedroomDesigns = stored?.bedroomDesigns && typeof stored.bedroomDesigns === "object" ? stored.bedroomDesigns : {};
  bedroomResults = [];
  state.residential = {
    brief: stored?.residential?.brief ?? {}, rooms: stored?.residential?.rooms ?? {}, rates: stored?.residential?.rates ?? {}
  };
  residentialBriefScope = state.interiorConcept?.scope ?? "";
  residentialCache = null;
  state.livingDesign = stored?.livingDesign?.rooms ? stored.livingDesign : { rooms: {} };
  lightingEnabled = Boolean(stored?.lighting);
  let studioLooks={};
  try {studioLooks=JSON.parse(localStorage.getItem("architectural-cad:lighting-looks:v1") ?? "{}");} catch { /* Empty studio library. */ }
  lightingState = normalizeLighting({...stored?.lighting,saved:{...stored?.lighting?.saved,...studioLooks}});
  lightingReview = stored?.lightingReview ?? {};
  lightingSelection=[]; lighting.reset();
  syncLightingPanel();
  state.wallAssignments = stored?.wallAssignments && typeof stored.wallAssignments === "object" ? stored.wallAssignments : {};
  state.objectAssets = stored?.objectAssets && typeof stored.objectAssets === "object" ? stored.objectAssets : {};
  state.modelRates = stored?.modelRates ?? {};
  state.objectScales = Object.fromEntries(Object.entries(stored?.objectScales ?? {}).filter(([, scale]) => validModelScale(scale)));
  state.modelPlacements = Object.fromEntries(Object.entries(stored?.modelPlacements ?? {}).filter(([, placement]) => validModelPlacement(placement)));
  state.modelUnlocks = new Set();
  undoModelEdit = null;
  state.modelPart = null;
  kitchen.open(state.figure ? state.drawing : null, state.kitchenSettings);
  for (const item of state.drawing?.items ?? []) {
    if (state.modelRates[item.id]?.cad && !state.edits[item.id]?.rate) {
      state.edits[item.id] = { ...state.edits[item.id], rate: state.modelRates[item.id].rate };
    }
    const height = stored?.objectHeights?.[item.id];
    if (Number.isFinite(height) && height >= 30 && height <= 6000) {
      state.edits[item.id] = { ...state.edits[item.id], height };
    } else if (state.edits[item.id]) {
      delete state.edits[item.id].height;
    }
  }
  get("wall-height").value = state.wallHeight;
  get("reset-wall-height").disabled = state.wallHeight === (state.figure?.height ?? 2700);
  get("wall-finish").value = state.wallFinish;
  get("floor-finish").value = state.floorFinish;
  floorSnapshotPending = true;
}

function restoreObjectCategories() {
  const key = state.source?.fingerprint;
  try {
    const stored = key ? JSON.parse(localStorage.getItem(`architectural-cad:categories:v1:${key}`)) : null;
    for (const [id, value] of Object.entries(stored ?? {})) {
      if (Object.hasOwn(categories, value?.kind)) state.edits[id] = { kind: value.kind, confirmed: value.confirmed === true };
    }
  } catch { /* The drawing remains usable without browser storage. */ }
}

function persistObjectCategories() {
  const key = state.source?.fingerprint;
  if (!key) return;
  const reviews = Object.fromEntries((state.fullDrawing?.items ?? []).flatMap(item => {
    const edit = state.edits[item.id];
    return edit?.kind || edit?.confirmed ? [[item.id, { kind: edit.kind ?? item.kind, confirmed: edit.confirmed === true }]] : [];
  }));
  try {
    localStorage.setItem(`architectural-cad:categories:v1:${key}`, JSON.stringify(reviews));
  } catch { /* Keep the review available for the current session. */ }
}

function identicalBlocks(item) {
  if (!item || item.sourceIds?.length) return [];
  const key = (value) => `${value.name.toUpperCase()}\0${value.layer.toUpperCase()}`;
  const symbol = key(item);
  return (state.fullDrawing?.items ?? []).filter(candidate => !candidate.sourceIds?.length && key(candidate) === symbol);
}

function persistRoomSettings() {
  try {
    const key = roomStorageKey();
    if (!key) return;
    if (lightingEnabled) localStorage.setItem("architectural-cad:lighting-looks:v1",JSON.stringify(lightingState.saved));
    const { wallHeight, wallFinish, floorFinish, wallTexture, floorTexture, openingReviews, kitchenSettings, wallAssignments, objectAssets, interiorConcept, livingDesign, bedroomDesigns, residential } = state;
    const objectHeights = Object.fromEntries(Object.entries(state.edits).filter(([, edit]) => Number.isFinite(edit.height))
      .map(([id, edit]) => [id, edit.height]));
    localStorage.setItem(key, JSON.stringify({ wallHeight, wallFinish, floorFinish, wallTexture, floorTexture,
      openingReviews, objectHeights, kitchenSettings, wallAssignments, objectAssets, interiorConcept, livingDesign, bedroomDesigns, residential, objectScales: state.objectScales,
      modelRates: state.modelRates, modelPlacements: state.modelPlacements,
      lighting:lightingEnabled?lightingState:undefined, lightingReview:lightingEnabled?lightingReview:undefined }));
  } catch { /* Keep the review available for the current session. */ }
}

let floorConceptCache;
function currentFloorConcept() {
  const figure = state.figure?.figure;
  if (!state.drawing ||
      (!state.interiorConcept?.floor && !Object.keys(state.interiorConcept?.byRoom ?? {}).length)) return null;
  const {drawing,interiorConcept,bedroomDesigns,residential,sceneVersion}=state;
  const effort=layoutEffort();
  if (floorConceptCache?.drawing===drawing && floorConceptCache.interiorConcept===interiorConcept &&
      floorConceptCache.bedroomDesigns===bedroomDesigns && floorConceptCache.residential===residential &&
      floorConceptCache.sceneVersion===sceneVersion && floorConceptCache.effort===effort) return floorConceptCache.concept;
  const reviewed = { ...drawing, items: drawing.items.map(item => ({ ...item, kind: kindOf(item) })) };
  const specialisedRoomIds = new Set([...Object.keys(state.bedroomDesigns), ...Object.keys(state.residential.rooms)]);
  const rooms=figure ? figures.projectRooms(figure) : [];
  const background=parallelRoomOption("secondary-zones")?.result;
  const concept=background ? {...background,surfaceRegions:background.surfaceRegions.flatMap(region=>{
    const room=rooms.find(entry=>entry.id===region.id);
    return room?.contains ? [{...region,contains:room.contains}] : [];
  })} : furnishPlan(reviewed,rooms,state.interiorConcept,assetCatalog,specialisedRoomIds,effort,undefined,state.openings);
  const shared = normalizeFloorConceptStyle(state.interiorConcept.floor);
  if (shared) concept.surfaceRegions = concept.surfaceRegions.map(region => {
    const config = state.residential.rooms[region.id];
    if (!config || region.kind==="bathroom" || floorBrief(state.residential.brief,config.overrides).flooring!=="continuous") return region;
    return {...region,style:shared};
  });
  floorConceptCache={drawing,interiorConcept,bedroomDesigns,residential,sceneVersion,effort,concept};
  return concept;
}

let bedroomResults = [];

function currentBedroomResults() {
  if (!Object.keys(state.bedroomDesigns).length || !state.drawing) return [];
  const drawing = { ...state.drawing, items: state.drawing.items.map(item => ({ ...item, kind: kindOf(item) })) };
  const basis = Object.fromEntries(drawing.items.filter(item =>
    state.objectAssets[item.id] || Number.isFinite(state.edits[item.id]?.height))
    .map(item => [item.id, { customDisplay:true }]));
  return sceneConceptRooms().flatMap(room => {
    const choice = state.bedroomDesigns[room.id];
    if (room.kind !== "bedroom" || choice?.caseId !== softBedroomCase.id) return [];
    const ready=parallelRoomOption(room.id)?.result;
    return [{ ...(ready ?? designBedroom({ drawing, room, ceiling:state.wallHeight, openings:state.openings,
      reviews:effectiveOpeningReviews(), choices:choice.choices, basis, layout:choice.layout, effort:layoutEffort() })), room, locks:choice.locks }];
  });
}

function bedroomPiece(id) {
  return bedroomResults.flatMap(result => result.pieces).find(piece => piece.id === id);
}

let residentialBriefScope = "";
let residentialCache;
const coordinatedPreviews=new Map();

let parallelFloor;
let pendingFloor;
let floorSnapshotPending = false;
const secondaryZonesId="secondary-zones";

function floorInputs() {
  return [state.fullDrawing,state.figure?.figure.id,state.residential,state.bedroomDesigns,state.openingReviews,state.modelPlacements,
    state.objectScales,state.objectAssets,state.wallAssignments,state.wallHeight,layoutEffort()];
}

function matchesFloor(inputs) {
  return floorInputs().every((value,index)=>value===inputs[index]);
}

function floorSnapshotContext() {
  const edits = Object.keys(state.edits).sort().map(id=>[id,state.edits[id].kind,state.edits[id].height,state.edits[id].confirmed]);
  return JSON.stringify([...floorInputs().slice(1,-1),state.interiorConcept,kitchen.windowReviews(),edits]);
}

function persistFloorSnapshot() {
  const plan = activeParallelFloor();
  const key = roomStorageKey();
  if (!plan || !key) return;
  try {
    localStorage.setItem(key+":floor-layout:v1",encodeFloorSnapshot(plan,floorSnapshotContext(),layoutEffort()));
  } catch {
    get("scene-scheme-status").textContent = "Layout is available in this session. Browser storage could not save it.";
  }
}

function restoreFloorSnapshot() {
  parallelFloor = undefined;
  const key = roomStorageKey();
  if (!key || !state.figure?.figure) return;
  try {
    const saved = decodeFloorSnapshot(localStorage.getItem(key+":floor-layout:v1"),floorSnapshotContext());
    if (!saved) return;
    get("project-layout-effort").value = saved.effort;
    parallelFloor = { ...saved, inputs:floorInputs() };
  } catch { /* Invalid saved layout data leaves the drawing available for a fresh search. */ }
}

function cancelParallelFloor() {
  pendingFloor?.abort();
  pendingFloor=undefined;
  parallelFloor=undefined;
}

function activeParallelFloor() {
  return parallelFloor && matchesFloor(parallelFloor.inputs) ? parallelFloor : undefined;
}

function parallelRoomOption(id) {
  const plan=activeParallelFloor();
  const room=plan?.rooms.find(entry=>entry.id===id);
  return room?.options[plan.selection[id] ?? 0];
}

async function generateParallelFloor(figure,style) {
  cancelParallelFloor();
  const run=new AbortController();
  pendingFloor=run;
  const inputs=floorInputs();
  const effort=layoutEffort();
  const rooms=figures.projectFloors().find(entry=>entry.figure.id===figure.id)?.rooms ?? [];
  const drawing={...state.drawing,items:state.drawing.items.map(item=>({...item,kind:kindOf(item)}))};
  const reviews=effectiveOpeningReviews();
  const editedHeights=Object.fromEntries(drawing.items.filter(item=>Number.isFinite(state.edits[item.id]?.height))
    .map(item=>[item.id,state.edits[item.id].height]));
  const basis=Object.fromEntries(drawing.items.filter(item=>state.objectAssets[item.id] || Object.hasOwn(editedHeights,item.id))
    .map(item=>[item.id,{customDisplay:true}]));
  const snapshots=rooms.map(({contains,...room})=>room);
  const jobs=rooms.flatMap((room,index)=>{
    const bedroom=state.bedroomDesigns[room.id];
    if (room.kind==="bedroom" && bedroom) {
      return [{id:room.id,kind:room.kind,room:snapshots[index],adjacentRooms:snapshots,effort,
        input:{drawing,ceiling:state.wallHeight,openings:state.openings,reviews,choices:bedroom.choices,basis,layout:bedroom.layout}}];
    }
    if (!state.residential.rooms[room.id]) return [];
    const {input:{room:ignored,adjacentRooms:neighbours,...input}}=
      residentialPlanningInput(room,rooms,drawing,reviews,editedHeights,effort);
    return [{id:room.id,kind:room.kind,room:snapshots[index],adjacentRooms:snapshots,effort,input}];
  });
  jobs.push({id:secondaryZonesId,kind:"generic",adjacentRooms:snapshots,effort,input:{
    drawing,openings:state.openings,selection:{...state.interiorConcept,floor:style},specialisedRoomIds:jobs.map(job=>job.id)
  }});
  get("scene-scheme-status").textContent="Searching room layouts in parallel�";
  try {
    const designs=await planRoomsInParallel({fullDrawing:state.fullDrawing,figure,jobs,signal:run.signal});
    if (!matchesFloor(inputs) || run.signal.aborted) return;
    const secondary=designs.find(entry=>entry.id===secondaryZonesId)?.options[0]?.result;
    const fixedFurniture=(secondary?.proposals ?? []).map(item=>({roomId:item.roomId,position:item.origin,
      width:item.size.width,depth:item.size.depth,angle:item.angle,label:item.name}));
    const choices=designs.filter(entry=>entry.id!==secondaryZonesId && entry.options.length).map(entry=>({
      ...entry,options:entry.options.map(option=>({...option,items:floorOptionItems(entry.id,option.result)}))
    }));
    const options=await optimiseFloor(choices,effort,[...fixedFurniture,...floorPortalApproaches(rooms,drawing,state.openings)],remoteSolve);
    if (!matchesFloor(inputs) || run.signal.aborted) return;
    parallelFloor={inputs,rooms:designs,options,selection:{...options[0]?.selection},floorIndex:0};
    setPlanScheme(style,null,true);
    get("residential-controls").open=true;
    const collisions=options[0]?.conflicts?.length ?? 0;
    const reviewCount=choices.filter(entry=>roomOptionNeedsReview(entry.options[options[0]?.selection[entry.id]??0])).length;
    const count=options.length;
    const summary=collisions ? `${collisions} cross-room conflicts` : `${count} checked floor layout${count===1?"":"s"} (${options[0]?.solver})`;
    get("scene-scheme-status").textContent=reviewCount ? `${summary}. ${reviewCount} rooms need review.` : summary;
    persistFloorSnapshot();
  } catch (error) {
    if (!run.signal.aborted && matchesFloor(inputs)) {
      get("scene-scheme-status").textContent=`Floor search failed � ${error.message}`;
    }
  } finally {
    if (pendingFloor===run) pendingFloor=undefined;
  }
}

get('save-layout-gallery').addEventListener('click',()=>{
  const plan=activeParallelFloor();
  if(!plan)return;
  const figure=state.figure.figure;
  const rows=diagramRows(figure.label,figures.projectRooms(figure),state.drawing,plan.rooms,plan.options);
  const url=URL.createObjectURL(new Blob([gallery(rows)],{type:'text/html;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download='layout-options.html';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
});
function renderParallelOptions() {
  const plan=activeParallelFloor();
  const fields=get("floor-layout-options");
  fields.hidden=state.view!=="scene" || !plan;
  if (fields.hidden) return;
  const floor=get("floor-layout-choice");
  populate(floor,plan.options.map((option,index)=>{
    const review=option.conflicts.length || plan.rooms.some(entry=>roomOptionNeedsReview(entry.options[option.selection[entry.id]??0]));
    return [index,`Floor ${index+1}${review?" \u00b7 review":""}`];
  }));
  if (plan.floorIndex<0) floor.add(new Option("Custom room selection","-1"));
  floor.value=String(plan.floorIndex);
  floor.disabled=plan.options.length<=1 && plan.floorIndex===0;
  const room=get("floor-room-choice");
  const current=room.value;
  const labelled=figures.projectRooms(state.figure.figure);
  const roomChoices=plan.rooms.filter(entry=>entry.id!==secondaryZonesId && entry.options.length);
  populate(room,roomChoices.map(entry=>[entry.id,labelled.find(candidate=>candidate.id===entry.id)?.label??entry.id]));
  if (roomChoices.some(entry=>entry.id===current)) room.value=current;
  const chosen=roomChoices.find(entry=>entry.id===room.value);
  const layout=get("floor-room-layout");
  populate(layout,(chosen?.options ?? []).map((option,index)=>{
    const {result,layout,alternative}=option;
    const name=result.optionLabel ?? result.layouts?.[layout] ?? result.alternatives?.[alternative];
    const label=(typeof name==="string"?name:name?.label) ?? `Layout ${index+1}`;
    return [index,roomOptionNeedsReview(option)?`${label} \u00b7 review`:label];
  }));
  layout.value=String(plan.selection[room.value] ?? 0);
  layout.disabled=(chosen?.options.length ?? 0)<=1;
}

// A selection is exploration, never implicit approval or a negative label.
function recordLayoutChoice(scope,index,options){
  try{
    const key='cad.layout.choices.v1';
    const history=JSON.parse(localStorage.getItem(key)||'[]');
    history.push({at:Date.now(),scope,index,options:options.map(o=>o.selection??o.items?.map(p=>[p.role,p.width,p.depth,p.angle,p.position])??o.alternative)});
    localStorage.setItem(key,JSON.stringify(history.slice(-100)));
  }catch{/* Storage restrictions must never block editing. */}
}
function chooseParallelRoom(id,index) {
  const plan=activeParallelFloor();
  if (!plan?.rooms.find(entry=>entry.id===id)?.options[index]) return;
  recordLayoutChoice(id,index,plan.rooms.find(entry=>entry.id===id).options);
  plan.selection={...plan.selection,[id]:index};
  plan.floorIndex=-1;
  persistFloorSnapshot();
  updateRoomScene();
}

get("floor-layout-choice").addEventListener("change",event=>{
  const plan=activeParallelFloor();
  const index=Number(event.target.value);
  if (!plan?.options[index]) return;
  recordLayoutChoice("floor",index,plan.options);
  plan.floorIndex=index;
  plan.selection={...plan.options[index].selection};
  persistFloorSnapshot();
  updateRoomScene();
});
get("floor-room-choice").addEventListener("change",renderParallelOptions);
get("floor-room-layout").addEventListener("change",event=>
  chooseParallelRoom(get("floor-room-choice").value,Number(event.target.value)));

function residentialPlanningInput(room,rooms,drawing,reviews,stairHeights,effort) {
  const config=state.residential.rooms[room.id];
  const brief=floorBrief(state.residential.brief,config.overrides);
  const assignments=room.detail ? readRoomSettings(room.detail.id)?.wallAssignments ?? {} : {};
  const assigned=new Set(Object.values(assignments).map(value=>value?.viewId));
  const elevations=(room.elevations ?? []).filter(value=>assigned.has(value.id));
  const ceiling=suggestCeiling(state.fullDrawing,elevations);
  const planner=room.kind==="bathroom"?designBathroom:room.kind==="stairs"?designStairs:
    room.kind==="kitchen"?kitchenPlans.kitchenForRoom:designLiving;
  const detailDrawing=room.kind==="kitchen" && room.detail && scopePlan(state.fullDrawing,room.detail);
  const input={drawing,detailDrawing,room,adjacentRooms:rooms,openings:state.openings,reviews,
    wallHeight:ceiling.figure?ceiling.value:state.wallHeight,elevations,
    brief:{...brief,stairHeights,caseLocks:config.locks,caseEdits:state.modelPlacements,caseScales:state.objectScales,
      coordinated:config.coordinated,coordinatedProfile:config.coordinatedProfile},
    alternative:config.alternative??0,presentation:planner===designLiving?"floor-auto":"automatic",effort};
  return {planner,input,brief,elevations,ceiling};
}

function currentResidentialResults() {
  const active = state.figure?.figure;
  const { drawing, residential, sceneVersion } = state;
  const effort=layoutEffort();
  if (!active || !drawing || !Object.keys(residential.rooms).length) return [];
  if (residentialCache?.drawing === drawing && residentialCache.config === residential && residentialCache.version === sceneVersion && residentialCache.effort === effort) {
    return residentialCache.results;
  }
  const rooms = figures.projectFloors().find(floor => floor.figure.id === active.id)?.rooms ?? [];
  const reviewed = { ...drawing, items: drawing.items.map(item => ({ ...item, kind:kindOf(item) })) };
  const reviews = effectiveOpeningReviews();
  const stairHeights = Object.fromEntries(reviewed.items.filter(item => item.kind === "stairs" && Number.isFinite(state.edits[item.id]?.height))
    .map(item => [item.id,state.edits[item.id].height]));
  const results = rooms.flatMap(room => {
    const config = residential.rooms[room.id];
    if (!config || !residentialKinds.has(room.kind) || (!room.usable && room.kind !== "stairs")) return [];
    const {planner,input,brief,elevations,ceiling}=residentialPlanningInput(room,rooms,reviewed,reviews,stairHeights,effort);
    if (!planner) return [];
    const selected=parallelRoomOption(room.id);
    const designed=selected?.result ?? planner(input);
    const presentation = planner === designLiving
      ? (designed.resolvedPresentation ?? "automatic") : null;
    const protectedIds = new Set([...Object.keys(state.objectAssets), ...Object.keys(state.modelPlacements),
      ...Object.keys(state.objectScales)]);
    const display = presentationDecisions(designed.displayItems ?? [], {mode:presentation, lookup:getLibraryAsset, protectedIds,
      approvedIds:config.approvedSchemeChairs ?? []});
    if(config.diningGroup==="upholstered"){
      for(const [id,choice]of Object.entries(display)){
        if(choice.role!=="diningChair"||choice.status==="preserved")continue;
        const model=getLibraryAsset("interior_16500"),item=designed.displayItems.find(item=>item.id===id);
        const w=item.size.width/(model.size.width*1000),d=item.size.depth/(model.size.depth*1000);
        if(Math.min(w,d)>=.64&&Math.max(w,d)<=1.28)display[id]={...choice,assetId:model.id,requested:model.id,status:"matched",
          reason:"Architect-selected upholstered dining group",finishUpholstery:true};
      }
    }
    const parts = designed.parts.filter(part => brief.budget !== "essential" || !(part.quote?.optional ?? part.optional))
      .map(part => {
        if (room.kind !== "bathroom" || brief.metal !== "brass") return part;
        if (part.role === "basin-mixer") return {...part,assetId:"studio-bath-mixer"};
        if (part.role === "mirror" && part.size[0] >= 520 && part.size[0] <= 610 && part.size[1] >= 720) {
          return {...part,assetId:"studio-bath-mirror"};
        }
        return part;
      });
    const scheme=presentation?.startsWith("curated:")?curatedSchemes[presentation.slice(8)]:null;
    const supportItems=(designed.displayItems ?? []).map(item=>{
      const model=getLibraryAsset(display[item.id]?.assetId)?.size;
      const height=state.edits[item.id]?.height ?? (model && item.size?.width && item.size?.depth
        ? model.height*1000*Math.max(.76,Math.min(1.06,Math.sqrt(item.size.width*item.size.depth/(1e6*model.width*model.depth))))
        : item.height);
      return {...item,height,locked:item.locked||protectedIds.has(item.id)};
    });
    let decorated=presentation==="v3-trial" || scheme?.id==="living-v3"?decoratedV3(parts,supportItems,room.id,getLibraryAsset):parts;
    const addition=scheme?.additions?.find(item=>item.id===config.curatedAddition);
    const placement=addition && resolveSchemeAddition(addition,supportItems,getLibraryAsset,room);
    if (placement?.support) {
      const {support,asset}=placement;
      decorated=[...decorated.filter(part=>!(support.kind==="coffee table" && part.role==="coffee-bowl") &&
        !(addition.mount==="floor" && part.role==="table-lamp" && !config.locks?.[part.id])),{
        id:`residential:${room.id}:catalogue:${asset.id}`,assetId:asset.id,label:asset.label,role:"catalogue-accessory",
        position:placement.position ?? placementPoint(support),lift:placement.lift ?? support.height ?? (/coffee/.test(support.kind)?405:510),
        angle:support.angle ?? 0,supportId:support.id,...(addition.mount==="floor" && {fixtureDefinition:"dome",
          light:{power:13,size:.2,offset:[0,asset.size.height*1000-180,0],direction:[0,-1,0]}}),
        quote:{kind:addition.mount==="floor"?"lighting":"decor",optional:true,evidence:"Architect-applied catalogue addition beside CAD support "+support.id+"."}
      }];
    }
    const { parts:retained, held } = mergeResidentialLocks(decorated,config.locks);
    const chosenParts=presentation===coordinatedMode?applyCoordinatedChanges(retained,coordinatedPreviews.get(room.id)??config.coordinatedChanges?.[`${designed.profile?.id}:${config.alternative??0}`]):retained;
    const anchored=(presentation?.startsWith('case:amber')||presentation===coordinatedMode)?resolveAmberAnchors(chosenParts,state.modelPlacements,state.objectScales):{parts:chosenParts,notes:[]};
    const clearanceAudit=selected?.audit ?? auditAmberEdits(designed,anchored.parts,room);
    const condition = elevations.length ? "Plan with reviewed elevations" : designed.condition;
    const notes = [...(designed.notes ?? []),...anchored.notes,...(clearanceAudit?.warnings.map(w=>`Clearance review · ${w}`)??[])];
    if (room.elevations?.length && !elevations.length) notes.push("Linked elevations need wall assignment before their heights are used.");
    if (ceiling.figure) notes.push(`Ceiling ${ceiling.value} mm from ${ceiling.figure}${ceiling.siteCheck ? " · verify on site" : ""}.`);
    if (held.length) notes.push(`Locked geometry needs review · ${held.join(", ")}.`);
    if (placement?.reason) notes.push(`Catalogue addition held for review · ${placement.reason}`);
    let camera = designed.camera;
    if (!camera && room.kind !== "stairs" && room.bounds) {
      const {minX,minY,maxX,maxY}=room.bounds;
      const x=(minX+maxX)/2, y=(minY+maxY)/2;
      const position=[x,minY+Math.min(440,(maxY-minY)*.22)];
      if (room.contains(position)) camera={position,target:[x,y],eye:1.52,targetHeight:.95,fov:58};
    }
    const finishId = presentation && Object.hasOwn(presentationFinishes,config.finishSet) ? config.finishSet : "original";
    const curatedFinish=scheme && (config.useCuratedSurfaces || finishId==="original") && scheme.finish;
    const finish=curatedFinish ? {
      floor:state.floorTexture==="scheme" ? curatedFinish.floor : null,
      wall:state.wallTexture==="scheme" ? curatedFinish.wall : null,
      wallRoles:state.wallTexture==="scheme" ? schemeWallRoles(scheme,supportItems) : []
    } : designed.profile?{
      floor:state.floorTexture==='scheme'?designed.profile.finish.floor:null,
      wall:state.wallTexture==='scheme'?designed.profile.finish.wall:null,
      wallRoles:state.wallTexture==='scheme'?designed.parts.filter(p=>p.role==='sofa').map(p=>({role:'wall_behind_sofa',point:p.position,finish:designed.profile.finish.feature})):[]
    } : presentation?.startsWith('case:amber')?{
      floor:state.floorTexture==='scheme'?amber.finishes.main_floor:null,
      wall:state.wallTexture==='scheme'?amber.finishes.remaining_walls:null,
      wallRoles:state.wallTexture==='scheme'?designed.parts.filter(p=>p.role==='sofa').map(p=>({role:'wall_behind_sofa',point:p.position,finish:amber.finishes.wall_behind_sofa})):[]
    }:presentationFinish(finishId);
    return [{ ...designed, room, brief, parts:anchored.parts, notes, condition, camera, display, presentation, finishId,
      scheme,finish,clearanceAudit,unanchoredParts:chosenParts,alternative:selected?.alternative ?? config.alternative ?? 0 }];
  });
  residentialCache = {drawing,config:residential,version:sceneVersion,effort,results};
  return results;
}

function residentialPiece(id) {
  return id ? currentResidentialResults().flatMap(entry => entry.parts).find(part => part.id === id) : undefined;
}

function residentialRate(id, changes) {
  state.residential.rates = { ...state.residential.rates,
    [id]: { ...state.residential.rates[id], ...changes } };
  persistRoomSettings();
}

function setResidentialBrief(field, value) {
  const active = residentialBriefScope;
  if (active) {
    const config = state.residential.rooms[active];
    if (!config) return;
    const overrides = { ...config.overrides };
    if (value) overrides[field] = value;
    else delete overrides[field];
    state.residential = { ...state.residential, rooms:{ ...state.residential.rooms, [active]:{...config,overrides} } };
  } else state.residential = {...state.residential, brief:{...state.residential.brief,[field]:value}};
  persistRoomSettings();
  updateRoomScene();
}

function floorFurnitureWarnings(results) {
  if (!state.interiorConcept?.floor) return [];
  const residential = results.flatMap(({room,parts})=>parts.filter(part=>part.size && !part.supportId &&
    !part.lift && !/^(rug|art|wall-panelling|stair|wet-floor|concept-shower)/.test(part.role))
    .map(part=>({roomId:room.id,position:part.position,width:part.size[0],depth:part.size[2],
      angle:part.angle,label:part.label})));
  const bedrooms=bedroomResults.flatMap(({room,pieces})=>pieces.filter(piece=>
    ["bed","wardrobe","dresser","desk","desk-chair","lounge-chair","lounge-table","bedside"].includes(piece.role))
    .map(piece=>({...piece,roomId:room.id,label:piece.role})));
  const generic=(currentFloorConcept()?.proposals??[]).map(item=>({roomId:item.roomId,
    position:item.origin,width:item.size.width,depth:item.size.depth,angle:item.angle,label:item.name}));
  return auditFloorFurniture([...residential,...bedrooms,...generic])
    .map(conflict=>`Floor review � ${conflict.items.join(" and ")} overlap across room boundaries.`);
}

function renderResidentialControls() {
  const root = get("residential-controls");
  const results = state.view === "scene" ? currentResidentialResults() : [];
  root.hidden = !results.length;
  if (root.hidden) return;
  const scope = get("residential-scope");
  const result = results.find(entry => entry.room.id === residentialBriefScope);
  populate(scope,[["","Whole floor"],...results.map(entry=>[entry.room.id,entry.room.label])]);
  scope.value = result?.room.id ?? "";
  const defaults = floorBrief(state.residential.brief);
  for(const input of root.querySelectorAll("[data-residential-brief]")) {
    const field=input.dataset.residentialBrief;
    populate(input,[...(result ? [["",`Use floor · ${floorBriefOptions[field][defaults[field]]}`]] : []),
      ...Object.entries(floorBriefOptions[field])]);
    input.value = result ? state.residential.rooms[result.room.id].overrides?.[field] ?? "" : defaults[field];
  }
  const viewed = result ?? results.find(entry => entry.room.id === state.interiorConcept?.scope);
  get("residential-camera").disabled = !viewed?.camera;
  get("living-presentation-field").hidden = true;
  get("curated-room-actions").hidden=!viewed?.scheme;
  if(viewed?.scheme){
    const selected=get("curated-addition-picker").value;
    populate(get("curated-addition-picker"),viewed.scheme.additions.map(item=>[item.id,getLibraryAsset(item.id)?.label ?? item.id]));
    if(viewed.scheme.additions.some(item=>item.id===selected))get("curated-addition-picker").value=selected;
    get("curated-dining").value=state.residential.rooms[viewed.room.id].diningGroup ?? "";
  }
  get("living-scheme-transfer").hidden = !viewed?.presentation;
  get("living-finish-field").hidden = !viewed?.presentation;
  get("living-presentation-angle-field").hidden = !viewed?.secondaryCamera;
  if (viewed?.presentation) {
    const study = get("living-presentation-mode");
    populate(study,Object.entries(presentationModes));
    study.value = viewed.presentation;
    const finish = get("living-finish-set");
    populate(finish,Object.entries(presentationFinishes).map(([id,value])=>[id,value.label]));
    finish.value = viewed.finishId;
  }
  get("residential-condition").textContent = viewed?.condition ?? `${results.length} rooms generated`;
  get("residential-notes").replaceChildren(...[...(viewed?.notes ?? []),...floorFurnitureWarnings(results)].map(note=>element("li",note)));
  renderAmberPlan(get("amber-clearance-plan"),viewed?.clearanceAudit,viewed?.parts);
  get("coordinated-controls").hidden=viewed?.presentation!==coordinatedMode;
  if(viewed?.presentation===coordinatedMode){
    populate(get("coordinated-proposal"),(viewed.cases??[]).map(c=>[c.id,c.label]));
    get("coordinated-proposal").value=viewed.profile?.id??"";
  }
  const options = viewed?.alternatives ?? [];
  get("residential-alternative-field").hidden = options.length < 2;
  if (options.length) {
    const select = get("residential-alternative");
    populate(select,options.map((label,index)=>[index,typeof label === "string" ? label : label.label]));
    select.value = String(Math.min(viewed.alternative,options.length-1));
  }
}

function sceneConceptRooms() {
  const figure = state.figure?.figure;
  return figure ? figures.projectRooms(figure).filter(room => (room.usable && Object.hasOwn(conceptRoomTypes, room.kind)) || (room.kind === "stairs" && room.bounds)) : [];
}

function canDesignKitchenHere() {
  const rooms = sceneConceptRooms();
  return kitchen.available() && (Boolean(kitchen.stage()) || state.figure?.figure.topic === "kitchen" ||
    (rooms.length === 1 && rooms[0].kind === "kitchen"));
}

function setPlanScheme(style, room, focus = false) {
  const next = { ...state.interiorConcept, byRoom: { ...state.interiorConcept?.byRoom }, scope: room?.id ?? "" };
  if (room) {
    if (style) next.byRoom[room.id] = style;
    else delete next.byRoom[room.id];
  } else if (style) next.floor = style;
  else { delete next.floor; next.byRoom = {}; }
  state.interiorConcept = next;
  const livingRoom = currentLiving();
  const livingStyle = livingRoom.room && (next.byRoom[livingRoom.room.id] ?? next.floor);
  if (livingRoom.layout && livingStyle && (!room || room.id === livingRoom.room.id)) {
    updateLivingSelection({ conceptId: normalizeFloorConceptStyle(livingStyle) }, false);
  }
  persistRoomSettings();
  updateRoomScene();
  renderSceneSchemes();
  const result = room && currentFloorConcept()?.results.find(entry => entry.id === room.id);
  const scope = room?.label ?? state.figure?.figure.label ?? "Plan";
  get("scene-scheme-status").textContent = style
    ? `${scope} · ${floorConceptStyles[style].label}${result ? ` · ${result.count} proposed items` : ""}`
    : `${scope} concept cleared.`;
  if (focus && room?.bounds) scene?.focusRegion(room.bounds);
}

function renderSceneSchemes() {
  renderParallelOptions();
  renderResidentialControls();
  const caseControls = get("bedroom-case-controls");
  const bedroom = bedroomResults.find(result => result.room.id === state.interiorConcept?.scope);
  caseControls.hidden = state.view !== "scene" || !bedroom;
  const bedroomLayouts = bedroom?.layouts ?? [];
  get("bedroom-layout-field").hidden = bedroomLayouts.length<2;
  if (bedroomLayouts.length>1) {
    const select = get("bedroom-layout");
    populate(select,bedroomLayouts.map((label,index)=>[String(index),label]));
    select.value=String(state.bedroomDesigns[bedroom.room.id]?.layout??bedroom.selectedLayout??0);
  }
  get("bedroom-case-camera").disabled = !bedroom?.shot;
  get("bedroom-case-status").textContent = bedroom
    ? [softBedroomCase.name, ...bedroom.notes].join(" · ") : "";
  const pane = get("scene-schemes");
  pane.hidden = state.view !== "scene" || !state.drawing?.viewBounds || state.figurePending;
  if (pane.hidden) return;
  const rooms = sceneConceptRooms();
  const scope = get("scene-scheme-scope");
  const choices = [["", "Whole plan"], ...rooms.map(room => [room.id, room.label])];
  if (scope.options.length !== choices.length || choices.some(([id, label], index) =>
    scope.options[index]?.value !== id || scope.options[index]?.text !== label)) populate(scope, choices);
  const room = rooms.find(entry => entry.id === state.interiorConcept?.scope);
  scope.value = room?.id ?? "";
  const scheme = get("scene-scheme");
  scheme.value = normalizeFloorConceptStyle((room ? state.interiorConcept?.byRoom?.[room.id] : kitchen.stage()?.id) ??
    state.interiorConcept?.floor) ?? "";
  scope.disabled = scheme.disabled = !state.scaleConfirmed;
  get("scene-scheme-render").disabled = !state.scaleConfirmed || renderingKitchen;
}

let livingCache;
function currentLiving() {
  const drawing = state.drawing;
  const figure = state.figure?.figure;
  const storage = state.livingDesign;
  if (livingCache && livingCache.drawing === drawing && livingCache.figure === figure && livingCache.storage === storage && livingCache.residential === state.residential &&
      livingCache.openings === state.openings && livingCache.height === state.wallHeight) return livingCache.value;
  const rooms = figure ? figures.projectRooms(figure).filter(room => /^(living|dining)$/.test(room.kind) && room.usable) : [];
  const room = rooms.find(value => value.id === storage.roomId) ?? rooms[0];
  const residentialActive = room && state.residential.rooms[room.id];
  const saved = storage.rooms?.[room?.id] ?? {};
  const selection = { ...saved, conceptId: livingSchemeId(saved.conceptId) };
  const candidates = room && (!residentialActive || selection.confirmedCandidateId) ? findLivingTvCandidates(drawing, room, state.openings) : [];
  const candidate = candidates.find(value => value.id === selection.candidateId) ?? candidates[0];
  const confirmed = candidate && candidate.id === selection.confirmedCandidateId;
  const variants = confirmed ? rankLivingConcepts(candidate, selection.brief) : [];
  const overrides = selection.overrides?.[selection.conceptId] ?? selection.overrides?.[saved.conceptId] ?? {};
  const layout = !residentialActive && confirmed && selection.conceptId ? buildLivingConcept(candidate, {
    confirmedCandidateId: selection.confirmedCandidateId, conceptId: selection.conceptId, ...overrides, wallHeight: state.wallHeight
  }) : null;
  const views = layout ? livingCameraViews(room, layout, drawing.items) : [];
  const value = { rooms, room, selection, candidates, candidate, confirmed, variants, overrides, layout, views };
  livingCache = { drawing, figure, storage, residential:state.residential, openings: state.openings, height: state.wallHeight, value };
  return value;
}

function updateLivingRoom(id) {
  state.livingDesign = { ...state.livingDesign, roomId: id };
  persistRoomSettings();
  updateRoomScene();
}

function updateLivingSelection(changes, geometry = true) {
  const { room, selection } = currentLiving();
  if (!room) return;
  state.livingDesign = { roomId: room.id, rooms: { ...state.livingDesign.rooms, [room.id]: { ...selection, ...changes } } };
  persistRoomSettings();
  if (geometry) updateRoomScene();
  else renderInspectorMode();
}

function changeLivingVariant(selection, value) {
  updateLivingSelection({ overrides: { ...selection.overrides, [selection.conceptId]: value } });
}

function applyLivingView(id) {
  const shot = currentLiving().views.find(view => view.id === id);
  if (shot && scene) scene.showPlanCamera(shot);
}

function roomSceneOptions() {
  const design = currentLiving();
  bedroomResults = currentBedroomResults();
  return { openings: state.openings, reviews: effectiveOpeningReviews(), wall: state.wallFinish, floor: state.floorFinish,
    wallTexture: state.wallTexture, floorTexture: state.floorTexture, objectAssets: state.objectAssets, objectScales: state.objectScales,
    modelPlacements: state.modelPlacements, modelUnlocks: state.modelUnlocks, bedrooms:bedroomResults, residential:currentResidentialResults(),
    lightingWorkspace:lightingEnabled ? {...resolvedLighting(),apertures:approvedLightingApertures(),selectedIds:lightingSelection,editing:
      lightingMode==="design" && get("lighting-workspace").open} : undefined,
    kitchen: kitchen.stage(), reviewedPlan: Boolean(state.figure), floorConcept: currentFloorConcept(),
    floorScheme: normalizeFloorConceptStyle(state.interiorConcept?.floor),
    floorOverrides: state.interiorConcept?.byRoom,
    living: design.layout && { layout: design.layout, room: design.room, light: design.selection.light ?? "daylight",
      retainCabinetOnly:Boolean(state.residential.rooms[design.room?.id]),
      objectFinishes: Object.fromEntries(Object.entries(design.overrides.objectFinishes ?? {}).map(([id, values]) => [id, {
        textile: values.upholstery && { ...livingFinishOptions.upholstery[values.upholstery], id: values.upholstery },
        tables: values.tables && { ...livingFinishOptions.tables[values.tables], id: values.tables },
        legs: values.legs && { ...livingFrameFinishes[values.legs], id: values.legs }
      }])) },
    walkAnchors: state.drawing?.notes.filter(note => parseRoomLabel(note.text)).map(note => note.point) };
}

function openRoomSheet() {
  const { fingerprint, name } = state.source;
  sheet.openDrawing(fingerprint && state.figure ? `${fingerprint}:${state.figure.figure.id}` : fingerprint, name);
  if (state.figure) sheet.setDefaultRoom(state.figure.figure.label);
  renderWalkthroughControls(true);
}

function openFigureReview(drawing) {
  state.fullDrawing = drawing;
  const review = figures.open(drawing, state.source.fingerprint);
  state.figure = review.selection;
  state.figurePending = review.pending;
  state.drawing = review.selection?.drawing ?? drawing;
  figures.setScale(state.scaleConfirmed);
}

function applyFigure(selection, pending) {
  const figureChanged = state.figure?.figure.id !== selection?.figure.id;
  if (figureChanged) cancelParallelFloor();
  state.figure = selection;
  state.figurePending = pending;
  state.drawing = selection?.drawing ?? state.fullDrawing;
  if (!state.drawing.items.some(item => item.id === state.selected)) state.selected = state.drawing.items[0]?.id ?? null;
  if (figureChanged) { restoreRoomSettings(); openRoomSheet(); }
  else kitchen.open(selection ? state.drawing : null, state.kitchenSettings);
  if (selection) {
    editWallHeight(selection.height);
    message(`${selection.figure.label} is the active plan for 3D and sheet export.`);
  }
  refreshDrawing();
  if (selection) switchView("scene");
}

function updateRoomScene() {
  sceneDirty = true;
  state.sceneVersion++;
  wallReview.setHeight(state.wallHeight);
  syncScene();
  sheet.update();
  refreshQuoteRows();
}

function resolvedLighting() {
  const resolved=resolveLighting(lightingState,{solo:lightingReview.solo || undefined});
  const results=currentResidentialResults().filter(record=>[coordinatedMode,"case:amber-layouts"].includes(record.presentation));
  const fixtures=resolved.fixtures.flatMap(fixture=>{
    const record=results.find(result=>fixture.linkedId?.startsWith(`residential:${result.room.id}:`));
    if(!record)return [fixture];
    const part=record.parts.find(piece=>piece.id===fixture.linkedId&&piece.light);
    return part?[{...fixture,position:part.position,lift:part.lift??0,angle:part.angle??0}]:[];
  });
  return {...resolved,fixtures, environment:resolved.environment ?? lightingState.active.environment};
}

function syncLightingPanel() {
  const workspace=get("lighting-workspace");
  workspace.hidden=!state.scaleConfirmed || !state.drawing?.viewBounds || !["scene","plan"].includes(state.view);
  if (lightingEnabled) plan.setLightingFixtures?.(resolvedLighting().fixtures,lightingSelection,resolvedLighting().environment);
  else plan.setLightingFixtures?.([],[]);
  lighting.refresh();
}

function updateLighting() {
  syncLightingPanel();
  updateRoomScene();
}

function selectLighting(ids) {
  lightingSelection=ids;
  if (ids.length && lightingMode!=="design") get("lighting-controls").querySelector('[data-action="design"]').click();
  updateLighting();
}

function frameLightingFixture() {
  if (state.view!=="scene" || !scene) return false;
  const fixture=lightingState.active.fixtures.find(item=>lightingSelection.includes(item.id));
  if (!fixture) return false;
  const [x,y]=fixture.position;
  const [px,pz]=scene.planRenderZone({minX:x,minY:y,maxX:x,maxY:y});
  const current=scene.pose(), dx=current.position[0]-px, dz=current.position[2]-pz;
  const distance=Math.hypot(dx,dz);
  if (distance<.1) return false;
  const scale=Math.min(1,2.25/distance);
  scene.restorePose({position:[px+dx*scale,1.55,pz+dz*scale],target:[px,.99,pz],fov:48});
  return true;
}

function openLighting() {
  let changed=false;
  if (!lightingEnabled) {
    lightingState=applyLightingLook(normalizeLighting(lightingState),"overcast");
    lightingEnabled=true;
    changed=true;
  }
  const scoped=currentResidentialResults().find(entry=>entry.room.id===state.interiorConcept?.scope);
  for (const part of scoped?.parts.filter(part=>part.light) ?? []) {
    const definition=part.fixtureDefinition ?? (part.role==="pendant"?"pendant":part.role==="floor-lamp"?"dome":"spot");
    const existing=lightingState.active.fixtures.find(item=>item.linkedId===part.id ||
      part.supportId && item.supportId===part.supportId && item.definition===definition && !item.linkedId);
    if (existing?.linkedId && (!part.fixtureDefinition || existing.assetId===part.assetId && existing.label===part.label)) continue;
    const {power,size,offset,direction}=part.light;
    lightingState=upsertLightingFixture(lightingState,{
      id:"lighting:"+part.id,definition,position:part.position,lift:part.lift ?? 0,angle:part.angle ?? 0,
      shape:definition==="pendant"?"spot":definition==="dome"?"point":"disc",power:definition==="pendant"?55:power,
      size,beam:86,softness:.58,dim:1,kelvin:2950,direction:Array.isArray(direction)?direction:[0,-1,0],
      proposed:true,group:definition==="pendant"?"dining":"seating",...existing,
      linkedId:part.id,label:part.label,supportId:part.supportId,emitterOffset:offset,
      ...(part.fixtureDefinition && {assetId:part.assetId})
    });
    changed=true;
  }
  if(changed) persistRoomSettings();
  updateLighting();
  const known=approvedLightingApertures().length || state.openings.some(item=>item.kind==="window" && effectiveOpeningReviews()[item.id]?.confirmed);
  lighting.status(known?"Daylight uses confirmed glazing. Fixture output is assumed until documented.":
    "No confirmed window glazing in this plan. Confirm an exterior opening to study direct sun. Fixture output is assumed.");
}

function lightingApertures() {
  const room=sceneConceptRooms().find(item=>item.id===state.interiorConcept?.scope);
  return (room?.openings ?? []).flatMap(opening=>{
    const points=state.drawing?.paths.find(path=>path.id===opening.pathId)?.points;
    if (!points?.length) return [];
    const [x,y]=opening.center;
    const [dx,dy]=[points[0],points.at(-1)].map(([a,b])=>[a-x,b-y]).sort((a,b)=>Math.hypot(...a)-Math.hypot(...b))[0];
    const width=Math.hypot(dx,dy)*2;
    if (width<300 || width>4500) return [];
    const axis=Math.abs(dx)>Math.abs(dy)?"x":"y";
    return [{id:opening.pathId,label:"CAD doorway "+opening.pathId+" · "+Math.round(width)+" mm",position:opening.center,width,axis}];
  });
}

function approvedLightingApertures() {
  return lightingApertures().filter(opening=>opening.id===lightingReview.daylightAperture)
    .map(opening=>({...opening,height:Math.min(state.wallHeight,lightingReview.apertureHeight ?? 2200)}));
}

function lightingSuggestion(kind) {
  const room=sceneConceptRooms().find(item=>item.id===state.interiorConcept?.scope);
  const supports=(state.drawing?.items ?? []).filter(item=>item.bounds);
  const table=supports.find(item=>{
    const {minX,minY,maxX,maxY}=item.bounds;
    return kindOf(item)===(kind==="dome"?"side table":"dining table") &&
      (kind!=="dome" || Math.min(maxX-minX,maxY-minY)>=440) &&
      (!room || room.contains([(minX+maxX)/2,(minY+maxY)/2]));
  });
  if (!table) return null;
  const {minX,minY,maxX,maxY}=table.bounds;
  return {definition:kind==="dome"?"dome":"pendant",position:table.modelCenter ?? [(minX+maxX)/2,(minY+maxY)/2],supportId:table.id,
    lift:kind==="dome"?(state.edits[table.id]?.height ?? 510):(state.edits[table.id]?.height ?? 760)+850};
}

async function renderLighting(active,pose,solo) {
  if (lightingRenderRunning || renderingKitchen) throw new Error("Wait for the current render to finish.");
  const original=lightingState, previousSolo=lightingReview.solo, previousPose=scene?.pose();
  const drawing=state.drawing;
  lightingRenderRunning=true;
  try {
    switchView("scene");
    const viewer=await ensureScene();
    lightingState=normalizeLighting({...lightingState,active});
    lightingReview={...lightingReview,solo};
    sceneDirty=true;
    state.sceneVersion++;
    syncScene();
    viewer.restorePose(pose);
    const room=sceneConceptRooms().find(item=>item.id===state.interiorConcept?.scope);
    return await renderConceptImage({id:"lighting",name:"Lighting comparison",preset:active.environment.elevation<0&&active.environment.sky==="clear"?"night":"daylight",
      brightness:1,size:get("scene-scheme-resolution").value,zone:room?.bounds&&viewer.planRenderZone(room.bounds),
      notify:()=>{},workspace:resolvedLighting().environment,resultOnly:true});
  } finally {
    lightingRenderRunning=false;
    if (drawing===state.drawing) {
      lightingState=original; lightingReview={...lightingReview,solo:previousSolo};
      sceneDirty=true; state.sceneVersion++; syncScene();
      if(previousPose) scene?.restorePose(previousPose);
    }
  }
}

function pickItem(id, {additive=false}={}) {
  if (lightingEnabled && lightingState?.active.fixtures.some(item=>item.id===id)) {
    const ids=additive ? (lightingSelection.includes(id)?lightingSelection.filter(value=>value!==id):[...lightingSelection,id]):[id];
    selectLighting(ids);
    return;
  }
  if (wallReview.selectWall(id)) return;
  if (objectButtons.has(id)) {
    if (state.view === "scene") inspectorMode = "edit";
    selectObject(id);
  } else if (state.openings.some(opening => opening.id === id)) {
    state.selected = null;
    state.modelPart = null;
    state.openingId = id;
    renderSelection();
  } else if (state.view === "scene" && id) {
    get("front-status").textContent = "";
    state.selected = state.openingId = null;
    state.modelPart = id;
    inspectorMode = id.startsWith("cabinet:") && kitchen.selectCabinet(id.slice(8)) ? "design" : "edit";
    renderSelection();
  }
}

function refreshWallReview() {
  const active = state.figure?.figure;
  wallReview.open(active && state.scaleConfirmed ? {
    ...figures.elevationOptions(active), full: state.fullDrawing, plan: state.drawing,
    height: state.wallHeight, openings: state.openings, assignments: state.wallAssignments
  } : null);
}

function effectiveOpeningReviews() {
  return { ...kitchen.windowReviews(), ...state.openingReviews };
}

function refreshKitchenEvidence() {
  const active = state.figure?.figure;
  kitchen.setElevations(active ? {
    full: state.fullDrawing, figures: figures.elevationOptions(active).elevations,
    assignments: state.wallAssignments, openings: state.openings
  } : null);
  plan.setOpenings(state.openings, effectiveOpeningReviews(), state.wallHeight);
}

function editOpening(id, changes) {
  const opening = state.openings.find(candidate => candidate.id === id);
  if (!opening) return;
  const { source, ...review } = effectiveOpeningReviews()[id] ?? openingDefaults(opening.kind);
  state.openingReviews = { ...state.openingReviews, [id]: { ...review, ...changes } };
  persistRoomSettings();
  plan.setOpenings(state.openings, effectiveOpeningReviews(), state.wallHeight);
  renderOpeningReview();
  updateRoomScene();
}

function renderOpeningReview() {
  openingView.render({
    openings: state.openings, reviews: effectiveOpeningReviews(), selectedId: state.openingId,
    wallHeight: state.wallHeight, scaleConfirmed: state.scaleConfirmed,
    visible: state.view === "plan" || state.view === "scene"
  });
}

function acceptSource(text, name, fingerprint, baseline, audit) {
  let drawing = null;
  let explanation = "";
  try {
    drawing = readDrawing(text);
  } catch (error) {
    if (error.code !== "UNITS") {
      message(error.message, true);
      return;
    }
    explanation = error.message;
  }
  state.source = { text, name, fingerprint, audit };
  showFurnishing = false;
  state.baseline = baseline;
  state.inheritedIds.clear();
  state.carryPending = Boolean(baseline);
  state.scaleConfirmed = false;
  openFigureReview(drawing);
  state.selected = state.drawing?.items[0]?.id ?? null;
  state.openingId = null;
  state.edits = Object.create(null);
  restoreObjectCategories();
  restoreRoomSettings();
  message(explanation);
  openRoomSheet();
  if (baseline) sheet.setDefaultRevision(nextRevision(baseline.revision));
  switchView(baseline ? "revisions" : "plan");
  refreshDrawing();
}

async function drawingFingerprint(source) {
  if (!globalThis.crypto?.subtle) return null;
  const bytes = typeof source === "string" ? new TextEncoder().encode(source) : source;
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function loadSource(name, read, compare = false) {
  if (compare && (!state.scaleConfirmed || !state.drawing?.viewBounds)) return;
  const baseline = compare ? {
    name: state.source.name, drawing: state.drawing, quote, revision: sheet.revision(),
    edits: structuredClone(state.edits)
  } : null;
  const request = ++state.load;
  setBusy(true);
  message();
  try {
    const data = await read();
    const text = typeof data === "string" ? data : data.text;
    const fingerprint = await drawingFingerprint(data.bytes ?? text);
    if (request === state.load) acceptSource(text, name, fingerprint, baseline, data.audit);
  } catch (error) {
    if (request === state.load) message(error.message || "The drawing could not be opened.", true);
  } finally {
    if (request === state.load) setBusy(false);
  }
}

function loadSample() {
  return loadSource("sample-room.dxf", async () => {
    const response = await fetch(`${import.meta.env.BASE_URL}sample-room.dxf`);
    if (!response.ok) throw new Error("The sample drawing is unavailable.");
    return response.text();
  });
}

function loadRevisedSample() {
  return loadSource("sample-room-revised.dxf", async () => {
    const response = await fetch(`${import.meta.env.BASE_URL}sample-room-revised.dxf`);
    if (!response.ok) throw new Error("The revised sample drawing is unavailable.");
    return response.text();
  }, true);
}

function renderHeading() {
  const { source, drawing, scaleConfirmed } = state;
  modelWorkspace.setCadAvailable(Boolean(scaleConfirmed && drawing?.viewBounds && !state.figurePending));
  get("figure-gate").hidden = !state.figurePending;
  get("figure-gate-message").textContent = "This drawing contains multiple figures. Confirm a plan area before building 3D.";
  get("drawing-name").textContent =
    source?.name === "sample-room.dxf" ? "Sample room" : (source?.name ?? "Open a drawing");
  const summary = get("drawing-summary");
  summary.replaceChildren();
  if (source?.name === "sample-room.dxf") summary.append(element("span", source.name, "drawing-file"));
  if (state.figure) summary.append(element("span", state.figure.figure.label, "drawing-file"));
  if (drawing?.bounds) summary.append(element("span", sizeOf(drawing.bounds), "measured"));
  if (drawing) {
    const walls = drawing.paths.filter(path => path.role === "wall").length;
    summary.append(element("span", `${walls} wall ${walls === 1 ? "path" : "paths"}`));
  }
  if (drawing && !drawing.bounds) summary.append(element("span", "No supported model-space geometry"));
  const select = get("units");
  select.disabled = !source;
  select.value = drawing ? String(drawing.units.code) : "";
  const confirm = get("confirm-scale");
  confirm.disabled = !drawing?.bounds;
  confirm.textContent = scaleConfirmed ? "Scale confirmed" : "Confirm scale";
  confirm.setAttribute("aria-pressed", String(scaleConfirmed));
  confirm.classList.toggle("is-confirmed", scaleConfirmed);
  get("plan-note").hidden = !drawing?.viewBounds;
}

function renderImport() {
  const drawing = state.drawing;
  const layers = get("wall-layers");
  const omissions = get("omissions");
  layers.replaceChildren();
  omissions.replaceChildren();
  get("paper-space").textContent = "";
  get("import-summary").textContent = "";
  const report = get("native-import-audit");
  const audit = state.source?.audit;
  report.hidden = !audit;
  report.textContent = audit?.status === "complete"
    ? [
      audit.recoveredModelSpace && `Recovered saved 2D graphics for ${audit.recoveredModelSpace} model-space entities.`,
      `${audit.missingModelSpace} native model-space entities are missing from the import. ${audit.retainedModelSpace} remain opaque.`,
      audit.classes.map(({ name, missing, recovered }) =>
        `${name} ${missing} missing${recovered ? `, ${recovered} recovered as vectors` : ""}`).join(" · "),
      (audit.unknownOwnership || audit.unknownHandle) && "Some native entities could not be reconciled."
    ].filter(Boolean).join(" ")
    : "Native DWG preflight unavailable. The viewer counts below describe the converted DXF.";
  if (!drawing) {
    layers.append(element("p", state.source ? "Choose drawing units first." : "Open a drawing to see its layers."));
    return;
  }
  for (const layer of drawing.layers) {
    const label = element("label", undefined, "layer-option");
    const check = element("input");
    check.type = "checkbox";
    check.checked = drawing.wallLayers.includes(layer);
    check.value = layer;
    label.append(check, element("span", layer));
    layers.append(label);
  }
  if (drawing.layers.length === 0) layers.append(element("p", "No model-space layers found."));
  if (drawing.paperSpaceCount) {
    get("paper-space").textContent = `${drawing.paperSpaceCount} paper-space entities excluded.`;
  }
  const hidden = [];
  const missing = [];
  const simplified = [];
  for (const entry of drawing.omissions) {
    if (/^Hidden /.test(entry.reason)) hidden.push(entry);
    else if (/retained$/.test(entry.reason)) simplified.push(entry);
    else missing.push(entry);
  }
  simplified.push(...(drawing.approximations ?? []));
  get("import-summary").textContent = [missing.length ? `${missing.length} omitted` : "No geometry omissions",
    simplified.length && `${simplified.length} simplified`, hidden.length && `${hidden.length} hidden by the source`].filter(Boolean).join(" · ");
  if (drawing.notes?.length) {
    omissions.append(element("li", `${drawing.notes.length} CAD text labels · zoom in to read them in the drawing.`));
  }
  if (hidden.length) omissions.append(element("li", `${hidden.length} entities are hidden by the original drawing’s layer or entity settings.`));
  if (!missing.length && !simplified.length && !drawing.notes?.length) omissions.append(element("li", "All supported geometry was read."));
  for (const { reason, id, layer, location } of [...missing, ...simplified]) {
    const source = [id ? `#${id}` : "", layer, location ? `X ${num(location[0])}, Y ${num(location[1])} mm` : ""]
      .filter(Boolean).join(" · ");
    const entry = element("li", reason);
    if (source) entry.append(element("span", source, "omission-location"));
    omissions.append(entry);
  }
}

function renderObjects() {
  objectButtons.clear();
  const list = get("object-list");
  list.replaceChildren();
  const items = state.drawing?.items ?? [];
  get("object-count").textContent = items.length;
  if (!items.length) {
    list.append(element("p", state.drawing ? "No measurable furniture blocks found." : "Open a scaled drawing to review its objects.", "empty-list"));
  }
  for (const item of items) {
    const button = element("button", undefined, "object-button");
    button.type = "button";
    button.dataset.objectId = item.id;
    const glyph = element("span", "", "object-glyph");
    glyph.setAttribute("aria-hidden", "true");
    const label = element("span", labelFor(item), "object-label");
    const id = element("span", item.id, "list-id");
    const status = element("span", "", "review-indicator");
    button.append(glyph, label, id, status);
    button.addEventListener("click", () => selectObject(item.id));
    objectButtons.set(item.id, { button, label, status, item });
    list.append(button);
  }
}

function selectObject(id) {
  if (!objectButtons.has(id)) return;
  state.selected = id;
  state.openingId = null;
  state.modelPart = null;
  renderSelection();
}

function renderModelInspector(inspection) {
  modelInspection = inspection;
  const trace=inspection?.displayTrace;
  get("model-selection-trace").hidden=!trace;
  if (trace) {
    const label=id=>getLibraryAsset(id)?.label ?? id;
    get("model-trace-requested").textContent=`Scheme requests ${label(trace.requested)} (${trace.requested})`;
    get("model-trace-actual").textContent=inspection.actualAsset ? `Loaded ${label(inspection.actualAsset)} (${inspection.actualAsset})` :
      inspection.loadStatus==="pending"?"Loading display model…":"Showing CAD geometry";
    get("model-trace-basis").textContent=inspection.loadStatus==="failed" ? "Model load failed. The CAD display was retained." :
      `${trace.reason}. CAD centre and orientation are retained.${trace.ratios ? ` Requested depth is ${Math.round(100/trace.ratios[1])}% of the measured footprint.`:""}`;
    get("model-use-scheme-chairs").hidden=trace.role!=="diningChair" || !["fallback","approved","matched"].includes(trace.status);
  }
  const piece = bedroomPiece(inspection?.id);
  const locked = piece && Boolean(state.bedroomDesigns[piece.roomId].locks?.[piece.id]);
  get("bedroom-piece-controls").hidden = !piece;
  const residentialPart = residentialPiece(inspection?.id);
  get("coordinated-target").hidden=!(residentialPart && ["sofa","coffee-table","armchair"].includes(residentialPart.role) && currentResidentialResults().some(r=>r.presentation===coordinatedMode&&r.parts.includes(residentialPart)));
  get("coordinated-target").disabled=Boolean(residentialPart?.locked);
  get("residential-lock-field").hidden = !residentialPart;
  get("residential-lock").checked = Boolean(residentialPart?.locked);
  get("residential-lock").disabled = !state.scaleConfirmed;
  const replace = get("bedroom-piece-asset");
  get("bedroom-piece-asset-label").hidden = replace.hidden = !(piece?.options.length > 1);
  replace.disabled = locked || !state.scaleConfirmed;
  if (piece?.options.length) {
    populate(replace,piece.options.map(id => [id,getLibraryAsset(id).label]));
    replace.value = piece.assetId;
  }
  get("bedroom-piece-lock").checked = Boolean(locked);
  get("bedroom-piece-lock").disabled = !state.scaleConfirmed;
  const picker = get("model-object-picker");
  const options = [["", "Click the model or choose an object"], ...(scene?.editableObjects() ?? [])];
  if (options.length !== picker.options.length || options.some(([id, label], i) =>
    picker.options[i]?.value !== id || picker.options[i]?.text !== label)) populate(picker, options);
  picker.value = inspection?.id ?? "";
  get("model-part-name").textContent = inspection?.label || "Select an object";
  get("model-part-info").textContent = inspection
    ? `${inspection.size.map(value => num(value)).join(" × ")} mm · width × height × depth`
    : "Click an object in the model to inspect its dimensions.";
  const form = get("model-size-form");
  form.hidden = !inspection?.editable || !state.scaleConfirmed;
  if (inspection?.editable) for (const [i, name] of ["width", "height", "depth"].entries()) {
    const field = form.elements.namedItem(name);
    if (document.activeElement !== field) field.value = Math.round(inspection.size[i] * 10) / 10;
  }
  get("model-scale-reset").disabled = !inspection?.editable || !Object.hasOwn(state.objectScales, inspection.id);
  const placement = get("model-placement-form");
  placement.hidden = !inspection?.movable || !state.scaleConfirmed;
  if (!placement.hidden) {
    const { offset, yaw } = inspection.placement;
    for (const [name, value] of Object.entries({ east: offset[0], north: offset[1], up: offset[2], yaw })) {
      const field = placement.elements.namedItem(name);
      if (document.activeElement !== field) field.value = Math.round(value * 1000) / 1000;
    }
    get("model-placement-reset").disabled = !Object.hasOwn(state.modelPlacements, inspection.id);
    get("model-transform-undo").disabled = !undoModelEdit;
  }
  const basis = get("model-edit-basis");
  basis.hidden = !inspection;
  basis.textContent = inspection?.movable
    ? "Model-only edit. Drawing, measured quantities, and any fitted cutouts retain their source geometry."
    : "Use the source controls for measured changes, or unlock the display model to edit this part independently.";
  const toggle = get("model-fitted-toggle");
  toggle.hidden = !inspection?.fitted;
  toggle.disabled = !state.scaleConfirmed;
  toggle.textContent = inspection?.movable ? "Lock model geometry" : "Edit model geometry";
  get("model-opening-edit").hidden = !inspection || !state.openingId;
  const finish = livingFurnitureSlot(inspection?.id);
  const surface = finish && inspection.materialSlots?.has(finish.slot === "upholstery" ? "textile" : "tabletop");
  const hasLegs = finish && inspection.materialSlots?.has("legs");
  get("model-living-finish-field").hidden = !surface;
  get("model-living-legs-field").hidden = !hasLegs;
  if (surface) {
    const { id, slot, overrides } = finish;
    const control = get("model-living-finish");
    populate(control, [["", "Use concept finish"], ...Object.entries(livingFinishOptions[slot]).map(([value, option]) => [value, option.label])]);
    control.value = overrides.objectFinishes?.[id]?.[slot] ?? "";
  }
  if (hasLegs) {
    const control = get("model-living-legs");
    populate(control, [["", "Original finish"], ...Object.entries(livingFrameFinishes).map(([value, option]) => [value, option.label])]);
    control.value = finish.overrides.objectFinishes?.[finish.id]?.legs ?? "";
  }
  renderFrontInspector();
  renderObjectActions(inspection);
}

function livingFurnitureSlot(id) {
  const item = id && objectButtons.get(id)?.item;
  const { layout, room, selection, overrides } = currentLiving();
  if (!item || !layout || !room.contains([(item.bounds.minX + item.bounds.maxX) / 2, (item.bounds.minY + item.bounds.maxY) / 2])) return null;
  const kind = kindOf(item);
  const slot = /sofa|chair|bench/.test(kind) ? "upholstery" : /table|desk/.test(kind) ? "tables" : null;
  return slot ? { id, slot, overrides, selection } : null;
}

function modelSource(inspection) {
  const item = objectButtons.get(inspection.residentialSourceId ?? inspection.id)?.item;
  const opening = state.openings.find(value => value.id === inspection.id);
  const path = state.drawing?.paths.find(value => inspection.pathId && value.id === inspection.pathId);
  const note = state.drawing?.notes.find(value => inspection.noteId && value.id === inspection.noteId);
  return { item, opening, path, note, evidence: inspection.elevation ?? (note ? `Proposed model · ${note.text}` : opening ? "Opening in active plan"
    : item ? [item.name, item.layer, item.classification].filter(Boolean).join(" · ") : path ? `${path.layer} · ${path.id}`
      : inspection.id.startsWith("proposal:") ? "Proposed furnishing" : "Generated from room settings") };
}

function renderObjectActions(inspection = modelInspection) {
  const actions = get("model-object-actions");
  actions.hidden = !inspection || state.view !== "scene";
  if (actions.hidden) return;
  const { item, opening, path, note, evidence } = modelSource(inspection);
  get("model-object-source").textContent = evidence;
  get("model-source-link").hidden = !(item || opening || path || note || inspection.elevation);
  const link = get("model-product-link");
  const label = opening ? `${opening.kind} ${num(opening.span)} mm` : item ? labelFor(item) : inspection.label || "interior fitting";
  link.href = `https://www.google.com/search?${new URLSearchParams({ q: `${label} supplier Delhi India price INR` })}`;
  const residentialPart = residentialPiece(inspection.id);
  const measured = Boolean(frontSelection() || residentialPart?.quote === null);
  get("model-object-rate").hidden = get("model-object-price").hidden = measured;
  actions.querySelector('label[for="model-object-rate"]').hidden = measured;
  get("model-object-price").disabled = !state.scaleConfirmed;
  const rate = get("model-object-rate");
  if (document.activeElement !== rate) rate.value = (residentialPart ? state.residential.rates[residentialPart.id]?.rate : item ? state.edits[item.id]?.rate : state.modelRates?.[inspection.id]?.rate) ?? "";
}

function modelQuoteItems() {
  return Object.entries(state.modelRates ?? {}).filter(([, value]) => !value.cad).map(([id, value]) => ({ id, name: value.name,
    kind: "model-allowance", unit: "each", evidence: value.evidence }));
}

function frontSelection() {
  return kitchen.frontItems(state.wallHeight).find(item => item.id === state.modelPart);
}

function frontQuoteEdit(item) {
  const rate = kitchen.frontRate(item.finishKey);
  return { confirmed: true, rate: rate?.value, rateSource: rate && { type: "studio",
    product: `${item.name} · net finish area`, checkedAt: rate.checkedAt, amountPaise: rateInPaise(rate.value) } };
}

function renderFrontInspector() {
  const item = frontSelection();
  get("front-edit").hidden = !item;
  if (!item) return;
  const edit = kitchen.frontEdit(item.front.id);
  const width = get("front-width");
  get("front-evidence").textContent = `${item.evidence} · ${num(edit.bay)} mm drawn bay · ${item.name}`;
  width.max = edit.bay;
  if (document.activeElement !== width) width.value = Math.min(edit.bay, Math.round(edit.width * 1000) / 1000);
  get("front-finish").value = edit.finish;
  get("front-lock").checked = edit.locked;
  for (const id of ["front-width", "front-finish", "front-all", "front-apply"]) get(id).disabled = edit.locked || !state.scaleConfirmed;
  get("front-undo").disabled = !edit.canUndo || !state.scaleConfirmed;
  get("front-lock").disabled = !state.scaleConfirmed;
  get("front-rate-save").disabled = !state.scaleConfirmed;
  const { rows: [line] } = quoteFor([item], { [item.id]: frontQuoteEdit(item) });
  get("front-price").textContent = `${item.quantity} m² net front area · ${line.amountPaise === null ? "Needs rate" : money(line.amountPaise)}`;
  const changes = kitchen.frontChanges(state.wallHeight);
  const delta = get("front-delta");
  delta.hidden = !changes.length;
  let difference = 0;
  let comparable = true;
  for (const pair of changes) {
    const [before, after] = pair.map(value => quoteFor([value], { [value.id]: frontQuoteEdit(value) }).rows[0].amountPaise);
    if (before === null || after === null) comparable = false;
    else difference += after - before;
  }
  delta.textContent = comparable
    ? `Last front edit · ${changes.length} changed · ${difference > 0 ? "+" : ""}${money(difference)}`
    : `Last front edit · ${changes.length} changed · Apply both finish rates to see the difference.`;
  if (document.activeElement !== get("front-rate")) get("front-rate").value = kitchen.frontRate(item.finishKey)?.value ?? "";
}

function refreshQuoteRows() {
  renderQuoteRows();
  renderQuote();
  renderFrontInspector();
}

function renderInspectorMode() {
  const inScene = state.view === "scene";
  const editing = inScene && inspectorMode === "edit";
  const designing = inScene && inspectorMode === "design";
  get("inspector-tabs").hidden = !inScene;
  for (const tab of document.querySelectorAll("[data-inspector]")) tab.setAttribute("aria-pressed", String(tab.dataset.inspector === inspectorMode));
  get("model-inspector").hidden = !inScene;
  get("surface-controls").hidden = !designing;
  get("room-editor").hidden = !designing || !state.drawing?.viewBounds || state.figurePending;
  get("asset-library").hidden = !inScene || inspectorMode !== "library";
  get("objects-heading").hidden = get("object-list").hidden = inScene && !editing && inspectorMode !== "library";
  kitchen.setVisible(designing && Boolean(state.drawing?.viewBounds && !state.figurePending &&
    (kitchen.available() || state.figure?.figure.topic === "kitchen")));
  renderSceneSchemes();
  const livingDesign = currentLiving();
  living.render(livingDesign, { visible: designing && !state.figurePending, ready: state.scaleConfirmed,
    views: livingDesign.views, rendering: renderingKitchen });
}

function applyObjectScale(id, scale) {
  if (!validModelScale(scale)) return;
  saveModelTransform(id, "objectScales", scale);
}

function applyModelPlacement(id, placement) {
  if (!validModelPlacement(placement)) return;
  saveModelTransform(id, "modelPlacements", placement);
}

function saveModelTransform(id, field, value) {
  const inspection = scene?.inspect(id);
  if (!state.scaleConfirmed || !(field === "objectScales" ? inspection?.editable : inspection?.movable)) return;
  undoModelEdit = { id, field, value: state[field][id] };
  if (value === undefined) delete state[field][id];
  else state[field][id] = value;
  persistRoomSettings();
  updateRoomScene();
}

const transformButtons = { scale: "model-scale-handles", translate: "model-move-handles", rotate: "model-rotate-handles" };
function applyTransformControls() {
  for (const [mode, id] of Object.entries(transformButtons)) get(id).setAttribute("aria-pressed", String(transformMode === mode));
  scene?.setScaleHandles(Boolean(transformMode && state.scaleConfirmed), transformMode ?? "scale", get("model-snap").checked);
}

function renderSelection() {
  const id = state.selected;
  plan.select(id ?? state.openingId);
  scene?.select(id ?? state.openingId ?? state.modelPart);
  renderInspectorMode();
  renderOpeningReview();
  for (const { button, label, status, item } of objectButtons.values()) {
    const confirmed = Boolean(state.edits[item.id]?.confirmed);
    label.textContent = labelFor(item);
    button.setAttribute("aria-pressed", String(item.id === id));
    status.classList.toggle("reviewed", confirmed);
    status.title = confirmed ? "Confirmed" : "Review pending";
    status.setAttribute("aria-label", status.title);
  }
  for (const [quoteId, { row, object }] of quoteElements) {
    const selected = String(quoteId === id || quoteId === state.modelPart);
    row.setAttribute("aria-selected", selected);
    object.setAttribute("aria-pressed", selected);
  }
  const item = objectButtons.get(id)?.item;
  get("scene-focus").disabled = !item && !state.modelPart && !effectiveOpeningReviews()[state.openingId]?.confirmed;
  get("object-detail").hidden = !item || (state.view === "scene" && inspectorMode === "design");
  if (!item) return;

  const edit = state.edits[id] ?? {};
  const kind = kindOf(item);
  get("object-name").textContent = labelFor(item);
  get("object-id").textContent = item.id;
  get("object-source").textContent = [item.name, item.layer, item.classification,
    item.sourceIds?.length && `${item.sourceIds.length} source CAD entities`].filter(Boolean).join(" · ");
  get("object-warning").hidden = !item.partial;
  get("object-size").textContent = `${num(item.size.width)} × ${num(item.size.depth)} mm`;
  get("object-angle").textContent = `${num(item.angle)}°`;
  get("category").value = kind;
  const applyCategory = get("classify-matching-blocks");
  const matches = kind === "unknown" ? 0 : identicalBlocks(item).length;
  applyCategory.hidden = matches < 2;
  if (matches >= 2) applyCategory.textContent = `Apply category to ${matches} matching blocks`;
  const models = state.view === "scene" && !bedroomPiece(id) ? assetCatalog.filter(entry => entry.kinds.includes(kind)) : [];
  get("object-asset-field").hidden = !models.length;
  populate(get("object-asset"), [["", "CAD geometry"], ...models.map(entry => [entry.id, entry.label])]);
  get("object-asset").value = models.some(model => model.id === state.objectAssets[id]) ? state.objectAssets[id] : "";
  get("height-field").hidden = state.view !== "scene" || !sceneHeightForKind;
  get("object-height").value = edit.height ?? sceneHeightForKind?.(kind, item) ?? "";
  get("reset-object-height").disabled = edit.height == null;
  const confirm = get("confirm-object");
  confirm.textContent = edit.confirmed ? "Object confirmed" : "Confirm object";
  confirm.setAttribute("aria-pressed", String(Boolean(edit.confirmed)));
  confirm.disabled = kind === "unknown";
  confirm.classList.toggle("is-confirmed", Boolean(edit.confirmed));
}

function saveEdit(id, changes) {
  state.inheritedIds.delete(id);
  state.edits[id] = { ...state.edits[id], ...changes };
  if (state.modelRates?.[id]?.cad && Object.hasOwn(changes, "rate")) {
    if (changes.rate && !state.edits[id].rateSource) state.modelRates[id] = { rate: changes.rate, cad: true };
    else delete state.modelRates[id];
    persistRoomSettings();
  }
}

function proposedQuoteParts() {
  const specialized = currentResidentialResults().flatMap(result => result.parts);
  const bedrooms = currentBedroomResults().flatMap(result => result.pieces.filter(piece => !piece.cadId)
    .map(piece => {
      const measured = piece.role === "headwall" ? {quantity:Math.round(piece.width*piece.height/10000)/100,unit:"m²"}
        : piece.role === "wash" ? {quantity:Math.round(piece.width/10)/100,unit:"m"} : {quantity:1,unit:"each"};
      return {id:piece.id,label:piece.role.replace("wash","Continuous headwall light"),role:piece.role,
        quote:{...measured,optional:/^(art|rug|bedding)$/.test(piece.role),
          evidence:piece.wallId ? `Proposed bedroom concept · CAD wall ${piece.wallId}`
            : piece.windowId ? `Proposed bedroom concept · CAD opening ${piece.windowId}` : "Proposed bedroom concept"}};
    }));
  const generic = (currentFloorConcept()?.proposals ?? []).map(item=>({id:item.id,label:item.name,role:item.kind,
    quote:{quantity:1,unit:"each",evidence:`Proposed floor furnishing · Room ${item.roomId}`,
      optional:/rug|art|accessor|outdoor seat/.test(item.kind)}}));
  return [...specialized,...bedrooms,...generic];
}

function draftQuoteItems() {
  const physical = lightingEnabled ? new Map([
    ...Object.values(lightingState.scenes).flatMap(saved=>saved.fixtures ?? []),
    ...lightingState.active.fixtures
  ].map(item=>[item.id,item])) : new Map();
  const additions = [...physical.values()].filter(item=>item.proposed && !item.linkedId)
    .map(item=>({id:item.id,label:item.label,quote:{kind:"lighting",optional:true,evidence:"Proposed lighting fixture · quantity counts the physical fixture once."}}));
  const parts = [...proposedQuoteParts(),...additions];
  const proposalIds = new Set(parts.map(part=>part.id));
  return [...quoteWithResidentialScope(state.drawing?.items ?? [],parts),...kitchen.frontItems(state.wallHeight),
    ...livingQuoteItems(),...modelQuoteItems().filter(item=>!proposalIds.has(item.id))];
}

function renderQuoteRows() {
  const tbody = get("quote-rows");
  const items = draftQuoteItems();
  tbody.replaceChildren();
  quoteElements.clear();
  if (!items.length) {
    const row = element("tr");
    const cell = element("td", "No furniture objects to quote.", "empty-quote");
    cell.colSpan = 5;
    row.append(cell);
    tbody.append(row);
  }
  for (const item of items) {
    const measured = Boolean(item.unit);
    const concept = item.id.startsWith("living:");
    const row = element("tr");
    row.dataset.quoteId = item.id;
    const object = element("button", "", "quote-object");
    object.type = "button";
    object.addEventListener("click", () => {
      if (measured) {
        switchView("scene");
        const modelId = item.componentId ?? item.id;
        pickItem(modelId);
        if (scene && !scene.inspect(modelId)) message("This priced part is from another scene configuration. Review the allowance before export.");
      }
      else selectObject(item.id);
    });
    const source = element("span", item.id, "quote-id");
    const find = element("button", "Find products", "text-button quote-find");
    find.type = "button";
    find.setAttribute("aria-label", `Find products for ${item.id}`);
    find.addEventListener("click", () => {
      selectObject(item.id);
      sourcing.open(state.source, state.drawing, item, kindOf(item), state.edits[item.id]?.rateSource);
    });
    const supply = element("select");
    supply.setAttribute("aria-label", `Supply for ${item.id}`);
    populate(supply, item.optional ? [...supplyOptions,["optional","Optional"]] : supplyOptions);
    const rate = element("input");
    rate.type = "text";
    rate.inputMode = "decimal";
    rate.placeholder = "—";
    rate.setAttribute("aria-label", `Rate for ${item.id}`);
    const amount = element("span", "—", "amount");
    const status = element("span", "", "line-status");
    const review = element("span", "Needs revision review", "quote-review");
    const provenance = element("div", "", "quote-source");
    const objectCell = element("td");
    objectCell.append(object, source, find);
    if (measured) objectCell.append(element("div", `${item.quantity ?? 1} ${item.unit} · ${item.evidence}`, "quote-source"));
    row.append(objectCell);
    for (const control of [supply, rate, amount, status]) {
      const cell = element("td");
      cell.append(control);
      row.append(cell);
    }
    const reviewNote = element("div");
    reviewNote.append(review);
    row.lastElementChild.append(reviewNote, provenance);
    const entered=state.residential.rates[item.id] ?? state.edits[item.id];
    supply.value = entered?.supply ?? (item.optional ? "optional" : "priced");
    rate.value = entered?.rate ?? "";
    supply.addEventListener("change", () => {
      selectObject(item.id);
      if (item.residential) residentialRate(item.id,{supply:supply.value});
      else saveEdit(item.id,{supply:supply.value});
      renderQuote();
    });
    rate.addEventListener("focus", () => { if (!measured) selectObject(item.id); });
    rate.addEventListener("input", () => {
      if (concept) {
        const { room, selection } = currentLiving();
        state.livingDesign = { ...state.livingDesign, rooms: { ...state.livingDesign.rooms,
          [room.id]: { ...selection, rates: { ...selection.rates, [livingRateKey(item)]: rate.value } } } };
        persistRoomSettings();
      } else if (item.residential) residentialRate(item.id,{rate:rate.value});
      else saveEdit(item.id, {rate:rate.value, rateSource:undefined});
      renderQuote();
    });
    const measurable = !measured && [item.size.width, item.size.depth].every(value => value > 0 && value <= 20_000);
    if (measured) {
      rate.readOnly = !concept && !item.residential;
      supply.disabled = !item.residential || Boolean(item.hold);
    }
    quoteElements.set(item.id, { row, object, supply, rate, amount, status, review, find, measurable, provenance });
    row.setAttribute("aria-selected", String(item.id === state.selected || item.id === state.modelPart));
    tbody.append(row);
  }
}

const livingRateKey = item => item.unit === "each" ? item.id : `${item.kind}:${item.unit}:${item.finishId ?? ""}`;

function livingQuoteItems() {
  return currentLiving().layout?.quantities ?? [];
}

function renderQuote() {
  const fronts = kitchen.frontItems(state.wallHeight);
  const edits = { ...state.edits, ...Object.fromEntries(fronts.map(item => [item.id, frontQuoteEdit(item)])) };
  const allowances = modelQuoteItems();
  const conceptItems = livingQuoteItems();
  const rates = currentLiving().selection.rates;
  for (const item of conceptItems) edits[item.id] = { rate: rates?.[livingRateKey(item)] ?? "", confirmed: false };
  for (const { id } of allowances) edits[id] = { rate: state.modelRates[id].rate, confirmed: false };
  const items = draftQuoteItems();
  const generated = items.filter(item=>item.residential);
  for (const item of generated) {
    const entered=state.residential.rates[item.id];
    edits[item.id]={rate:entered?.rate ?? state.modelRates[item.id]?.rate,supply:entered?.supply,confirmed:false};
  }
  quote = quoteFor(items, edits);
  get("quote-subtotal").textContent = money(quote.pricedPaise);
  const status = get("quote-status");
  status.replaceChildren();
  if (quote.rows.length) {
    status.append(element("span", `${quote.missing} missing ${quote.missing === 1 ? "rate" : "rates"}`, quote.missing ? "attention" : ""));
    if (quote.unidentified) status.append(element("span", `${quote.unidentified} unclassified`, "attention"));
    status.append(element("span", `${quote.unreviewed} pending review`));
  } else status.append(element("span", "No quote items"));
  get("export-quote").disabled = !state.scaleConfirmed || state.figurePending || !quote.rows.length;
  get("quote-note").textContent = state.scaleConfirmed
    ? generated.length ? "Draft quantities from CAD and generated scope. Confirm design and enter studio rates before issue."
      : conceptItems.length ? "The active living design lists finish areas separately from fabrication allowances. Enter studio rates for each before issue."
      : fronts.length ? "Reviewed upper-front finish areas only. Cabinet assemblies and installation are separate."
      : "Manual, studio, or seller rates · One line per drawing object"
    : "Confirm the drawing scale to export.";
  for (const line of quote.rows) {
    const { object, rate, amount, status: lineStatus, review, find, measurable, provenance, supply } = quoteElements.get(line.id);
    object.textContent = (/^(living|residential|proposal|lighting):/.test(line.id)) ? line.name : categories[line.kind] ?? line.name;
    if (line.unit) rate.value = edits[line.id]?.rate ?? "";
    supply.value = line.supply;
    rate.disabled = line.supply !== "priced" || line.kind === "unknown" || Boolean(line.includedIn || line.hold);
    rate.setAttribute("aria-invalid", String(!rate.disabled && Boolean(rate.value) && line.amountPaise === null));
    amount.textContent = line.amountPaise === null ? "—" : money(line.amountPaise);
    lineStatus.textContent = line.status;
    lineStatus.classList.toggle("attention", line.status === "Needs rate" || line.status === "Identify item" || line.status === "Needs layout review");
    review.hidden = line.confirmed || !state.affectedIds.has(line.id);
    find.hidden = !measurable || !sourcingCategories.has(line.kind) || line.supply !== "priced";
    find.disabled = !state.scaleConfirmed;
    provenance.replaceChildren();
    const source = line.rateSource;
    if (source?.type === "seller") {
      const link = element("a", source.seller);
      link.href = source.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.title = source.product;
      provenance.append(link, element("span", ` · Checked ${formatRateDate.format(new Date(source.checkedAt))}`));
    } else if (source?.type === "studio") {
      provenance.textContent = `Studio · ${source.product}`;
    }
  }
}

function ensureScene() {
  if (scene) return Promise.resolve(scene);
  sceneLoad ??= import("./scene-view.js").then(({ createScene, heightForKind }) => {
    scene = createScene(get("scene-host"), pickItem, { onScale: applyObjectScale, onPlacement: applyModelPlacement, onInspection: renderModelInspector,
      onWalkthrough: showWalkthrough });
    scene.setGrid(showSceneGrid);
    sceneHeightForKind = heightForKind;
    return scene;
  }).catch(() => {
    sceneLoad = undefined;
    throw new Error("3D requires WebGL on this device.");
  });
  return sceneLoad;
}

function showWalkthrough(active, focus) {
  panels.scene.classList.toggle("is-walking", active);
  get("walkthrough-controls").hidden = !active;
  viewSuggestions.setActive(!active && state.view === "scene");
  if (focus) get("start-walkthrough").focus();
}

async function beginWalkthrough(point) {
  const request = ++walkRequest;
  const drawing = state.drawing;
  if (state.view !== "scene" || !state.scaleConfirmed || !drawing?.viewBounds || state.figurePending) return;
  try {
    const viewer = await ensureScene();
    await viewer.assetsReady();
    if (request !== walkRequest || state.drawing !== drawing || state.view !== "scene") return;
    message(viewer.startWalkthrough(point) ? "" : "No clear starting point here. Try another room or open the walkthrough from the 3D view.");
  } catch (error) {
    if (request === walkRequest) message(error.message, true);
  }
}

async function captureSheetScene(snapshot, camera, density) {
  const viewer = await ensureScene();
  if (state.source !== snapshot.source || state.drawing !== snapshot.drawing
      || state.sceneVersion !== snapshot.sceneVersion) {
    throw new Error("The drawing changed during 3D capture. Try again.");
  }
  if (sceneDirty) {
    viewer.setDrawing(snapshot.drawing, state.edits, state.wallHeight, false, roomSceneOptions());
    sceneDirty = false;
  }
  await viewer.assetsReady();
  if (state.source !== snapshot.source || state.drawing !== snapshot.drawing || state.sceneVersion !== snapshot.sceneVersion) {
    throw new Error("The drawing changed during 3D capture. Try again.");
  }
  return viewer.capture(camera, sceneFrame.width * density, sceneFrame.height * density);
}

async function exportCurrentModel(options) {
  const { source, drawing, sceneVersion } = state;
  const current = () => source === state.source && sceneVersion === state.sceneVersion && state.scaleConfirmed && !state.figurePending;
  if (!current() || !drawing?.viewBounds) throw new Error("Confirm the CAD scale before using the 3D room.");
  const viewer = await ensureScene();
  if (!current()) throw new Error("The drawing changed during export. Try again.");
  if (sceneDirty) {
    viewer.setDrawing(drawing, state.edits, state.wallHeight, false, roomSceneOptions());
    sceneDirty = false;
  }
  const bytes = await viewer.exportGlb(options);
  if (!current()) throw new Error("The drawing changed during export. Try again.");
  return {
    blob: new Blob([bytes], { type: "model/gltf-binary" }),
    name: `${source.name.replace(/\.(?:dwg|dxf)$/i, "")}-${kitchen.stage() ? "kitchen-concept" : "schematic"}.glb`
  };
}

function syncScene() {
  if (state.view !== "scene") return;
  const status = get("scene-status");
  const save = get("save-angle");
  get("scene-presets").hidden = true;
  get("room-editor").hidden = !state.drawing?.viewBounds || state.figurePending;
  const hasRoom = Boolean(state.drawing?.viewBounds && !state.figurePending);
  const hasScheme = Boolean(kitchen.stage());
  get("scene-enhance").hidden = !state.source;
  get("show-furnishing").disabled = !state.drawing?.viewBounds;
  for (const surface of ["wall", "floor"]) {
    get(`${surface}-finish`).disabled = !hasRoom || hasScheme;
    get(`${surface}-texture`).disabled = !hasRoom;
  }
  get("scene-scheme-colours").hidden = !hasScheme;
  kitchen.setVisible(hasRoom && (Boolean(state.figure) || showFurnishing));
  get("kitchen-review-figures").hidden = Boolean(state.figure);
  get("kitchen-interior").hidden = !state.figure || state.figurePending;
  get("kitchen-render").disabled = renderingKitchen || !state.scaleConfirmed || !kitchen.stage();
  get("export-model").disabled = true;
  save.disabled = true;
  get("restore-angle").disabled = true;
  get("start-walkthrough").disabled = true;
  get("scene-host").hidden = !state.drawing?.viewBounds || state.figurePending;
  if (!state.drawing?.viewBounds || state.figurePending) {
    viewSuggestions.setActive(false);
    status.textContent = state.figurePending ? "Review the drawing figures and choose a plan for 3D." : "Open a scaled drawing to build its 3D view.";
    status.hidden = false;
    get("scene-note").hidden = true;
    return;
  }
  if (!scene) {
    viewSuggestions.setActive(false);
    status.textContent = "Building the 3D view…";
    status.hidden = false;
    ensureScene().then(() => {
      syncScene();
      renderSelection();
    }).catch(() => {
      status.textContent = "3D requires WebGL on this device. The 2D plan and quote are available.";
      status.hidden = false;
    });
    return;
  }
  if (sceneDirty || resetCamera) {
    viewSuggestions.invalidate();
    scene.setDrawing(state.drawing, state.edits, state.wallHeight, resetCamera, roomSceneOptions());
    scene.setWallReview(wallReview.preview());
    recallCamera ||= resetCamera;
    sceneDirty = false;
    resetCamera = false;
  }
  const camera = sheet.camera();
  if (recallCamera && camera?.units === state.drawing.units.code) scene.restorePose(camera);
  recallCamera = false;
  scene.select(state.selected ?? state.openingId ?? state.modelPart);
  viewSuggestions.setActive(!scene.walking);
  applyTransformControls();
  renderInspectorMode();
  scene.draw();
  status.hidden = true;
  get("scene-note").hidden = false;
  get("scene-presets").hidden = false;
  save.disabled = false;
  get("start-walkthrough").disabled = !state.scaleConfirmed;
  get("export-model").disabled = !state.scaleConfirmed || exportingModel;
  get("restore-angle").disabled = camera?.units !== state.drawing.units.code;
}

function renderWalkthroughControls(refreshName = false) {
  const views = sheet.views();
  populate(get("scene-saved-view"), views.map((view, index) => [index, view.camera ? view.name : `${view.name} (unsaved)`]));
  get("scene-saved-view").value = String(sheet.activeView());
  if (refreshName) get("scene-view-name").value = views[sheet.activeView()].name;
}

function switchView(view) {
  if (view === "scene" && state.view !== "scene") inspectorMode = state.figure ? "design" : "edit";
  state.view = view;
  if (view !== "scene") {
    walkRequest++;
    scene?.stopWalkthrough();
    viewSuggestions.setActive(false);
  }
  refreshWallReview();
  wallReview.show(view === "plan" || view === "scene");
  const wide = ["sheet", "revisions", "model", "figures", "project"].includes(view);
  for (const tab of tabs) tab.setAttribute("aria-pressed", String(tab.dataset.view === view));
  for (const [name, panel] of Object.entries(panels)) panel.hidden = name !== view;
  get("legend").hidden = view !== "plan";
  get("room-editor").hidden = view !== "scene";
  get("asset-library").hidden = view !== "scene";
  if (view !== "scene") {
    get("scene-enhance").hidden = true;
    kitchen.setVisible(false);
  }
  get("scene-footer-note").hidden = view !== "scene";
  get("export-model").hidden = view !== "scene";
  get("view-tools").hidden = view === "quote" || wide;
  get("open-quote").hidden = view === "quote";
  get("viewer-footer").hidden = wide;
  get("quote-summary").hidden = wide;
  get("imports").hidden = view === "model";
  document.querySelector(".workgrid").classList.toggle("is-sheet", wide);
  sheet.setActive(view === "sheet");
  revisions.setActive(view === "revisions");
  if (view === "model") modelWorkspace.draw();
  if (view === "figures") figures.draw();
  if (view === "project") project.render();
  if (view === "revisions") renderRevisions();
  if (view === "plan") plan.draw();
  if (view === "scene") syncScene();
  syncLightingPanel();
  renderSelection();
}

function adjustHeight(input, fallback, onChange) {
  const value = input.valueAsNumber;
  if (!input.value || !input.checkValidity()) {
    input.value = fallback;
    return;
  }
  onChange(value);
  updateRoomScene();
}

populate(get("units"), [["", "Choose units"], ...unitOptions.map(({ code, label }) => [code, label])]);
populate(get("front-finish"), [["", "Scheme finish"], ...Object.entries(kitchenFinishOptions.upper).map(([id, finish]) => [id, finish.label])]);
populate(get("category"), Object.entries(categories));
get("asset-library-count").textContent = assetCatalog.length;
const libraryCategories = [...new Set(assetCatalog.map(asset => asset.category))].sort();
populate(get("asset-library-category"), [["", "All categories"], ...libraryCategories.map(category => [category, category])]);
function renderLibrary() {
  const query = get("asset-library-search").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const selected = get("asset-library-category").value;
  const list = get("asset-library-list");
  list.replaceChildren();
  const assets = assetCatalog.filter(asset => (!selected || asset.category === selected) &&
    query.every(token => [asset.label, asset.category, ...asset.kinds, ...(asset.roomTypes ?? []), JSON.stringify(asset.attributes ?? {}), ...(asset.schemeMemberships ?? [])].some(value => value.toLowerCase().includes(token))));
  for (const [category, choices] of Object.entries(Object.groupBy(assets, asset => asset.category))) {
    const section = element("details", undefined, "asset-category");
    section.open = Boolean(query.length || selected);
    section.append(element("summary", `${category} · ${choices.length}`));
    const entries = element("ul", undefined, "asset-library-entries");
    for (const asset of choices) {
      const row = element("li");
      const link = element("a", asset.label);
      link.href = asset.source.url ?? asset.url ?? asset.thumbnails?.[1];
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      row.append(link, element("small", ` · ${asset.source.name ?? "Local library"} · ${asset.review?.status ?? asset.catalogue?.review?.status ?? "legacy"}`));
      entries.append(row);
    }
    section.append(entries);
    list.append(section);
  }
  if (!assets.length) list.append(element("p", "No matching assets."));
}
get("asset-library-search").addEventListener("input", renderLibrary);
get("asset-library-category").addEventListener("change", renderLibrary);
populate(get("curated-scheme-picker"),[["","Browse six schemes"],...Object.values(curatedSchemes).map(scheme=>[scheme.id,scheme.label])]);
get("curated-scheme-picker").addEventListener("change",event=>{
  const scheme=curatedSchemes[event.target.value],content=get("curated-scheme-description");
  content.replaceChildren();
  if(!scheme)return;
  const labels=ids=>(ids ?? []).map(id=>getLibraryAsset(id)?.label ?? id).join(" · ");
  const preview=element("img");
  preview.src="/api/curated-catalogue/preview/"+scheme.id;
  preview.alt=scheme.label+" pack preview";preview.style.maxWidth="100%";
  if(scheme.previews?.length) content.append(preview);
  content.append(element("p",scheme.brief),element("p","Core pieces · "+labels(scheme.core)),
    element("p","Optional pack pieces · "+labels(scheme.optional)),
    element("p","Library additions · "+(scheme.additions ?? []).map(item=>`${getLibraryAsset(item.id)?.label ?? item.id}. ${item.reason ?? ""}`).join(" ")),
    element("p","Floor · "+scheme.finish?.floor?.map+" · walls · "+scheme.finish?.wall?.map));
});
renderLibrary();
populate(get("wall-finish"), Object.entries(finishes.wall).map(([id, [name]]) => [id, name]));
populate(get("floor-finish"), Object.entries(finishes.floor).map(([id, [name]]) => [id, name]));
for (const surface of ["wall", "floor"]) populate(get(`${surface}-texture`), Object.entries(surfaceTextures[surface]));
renderWalkthroughControls(true);
get("sample-button").addEventListener("click", loadSample);
get("open-button").addEventListener("click", () => get("file-input").click());
function openFile(event, compare) {
  const [file] = event.target.files;
  event.target.value = "";
  if (!file) return;
  if (!/\.(?:dxf|dwg)$/i.test(file.name) || file.size > maxDrawingBytes) {
    message("Choose a text DXF or a DWG up to 12 MB.", true);
    return;
  }
  loadSource(file.name, async () => {
    if (/\.dxf$/i.test(file.name)) return file.text();
    const bytes = await file.arrayBuffer();
    const response = await fetch("/api/cad/dwg-to-dxf", {
      method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: bytes
    });
    if (!response.headers.get("Content-Type")?.startsWith("application/dxf")) {
      const detail = response.headers.get("Content-Type")?.startsWith("text/plain") ? await response.text() : "";
      throw new Error(detail || "The local DWG converter is unavailable. Export a text DXF and try again.");
    }
    let audit = { status: "unavailable" };
    try { audit = JSON.parse(response.headers.get("X-CAD-DWG-Audit") || "null") ?? audit; } catch { /* The converted drawing remains available. */ }
    return { text: await response.text(), bytes, audit };
  }, compare);
}
get("file-input").addEventListener("change", event => openFile(event, false));
get("revision-file").addEventListener("change", event => openFile(event, true));
get("export-model").addEventListener("click", async () => {
  if (!scene || !state.scaleConfirmed || !state.drawing?.viewBounds || exportingModel) return;
  exportingModel = true;
  get("export-model").disabled = true;
  try {
    const { blob, name } = await exportCurrentModel();
    downloadFile(blob, name);
  } catch (error) {
    message(error.message || "The 3D model could not be exported.", true);
  } finally {
    exportingModel = false;
    syncScene();
  }
});
get("compare-file").addEventListener("click", () => get("revision-file").click());
get("compare-sample").addEventListener("click", loadRevisedSample);
get("units").addEventListener("change", event => {
  if (!event.target.value) {
    event.target.value = state.drawing?.units.code ?? "";
    return;
  }
  const options = state.drawing ? { wallLayers: state.drawing.wallLayers } : {};
  try {
    const drawing = readDrawing(state.source.text, Number(event.target.value), options);
    state.scaleConfirmed = false;
    openFigureReview(drawing);
    if (!state.drawing.items.some(item => item.id === state.selected)) state.selected = state.drawing.items[0]?.id ?? null;
    if (state.baseline) {
      for (const id of state.inheritedIds) delete state.edits[id];
      state.inheritedIds.clear();
      state.carryPending = true;
      for (const edit of Object.values(state.edits)) edit.confirmed = false;
    }
    restoreRoomSettings();
    openRoomSheet();
    for (const [id, edit] of Object.entries(state.edits)) {
      if (edit.rateSource?.type === "seller") saveEdit(id, { rate: "", rateSource: undefined });
    }
    message();
    refreshDrawing();
  } catch (error) {
    message(error.message, true);
    renderHeading();
  }
});
get("confirm-scale").addEventListener("click", () => {
  state.scaleConfirmed = !state.scaleConfirmed;
  figures.setScale(state.scaleConfirmed);
  refreshWallReview();
  if (refreshChanges()) {
    sceneDirty = true;
    state.sceneVersion++;
    renderQuoteRows();
    renderSelection();
    syncScene();
  }
  renderHeading();
  renderQuote();
  sheet.update();
  renderRevisions();
  renderOpeningReview();
  if (state.view === "project") project.render();
  if (!state.scaleConfirmed) scene?.stopWalkthrough();
  if (state.view === "scene" && scene) syncScene();
});
get("save-angle").addEventListener("click", () => {
  if (!scene || !state.drawing?.bounds || state.figurePending) return;
  sheet.saveCamera(get("scene-view-name").value, { ...scene.pose(), units: state.drawing.units.code });
  renderWalkthroughControls(true);
  syncScene();
  message("3D angle saved for the presentation sheet.");
});
get("scene-saved-view").addEventListener("change", event => sheet.selectView(Number(event.target.value)));
get("restore-angle").addEventListener("click", () => {
  recallCamera = true;
  syncScene();
});
get("start-walkthrough").addEventListener("click", () => beginWalkthrough());
get("stop-walkthrough").addEventListener("click", () => scene?.stopWalkthrough({ focus: true }));
get("walkthrough-controls").addEventListener("keydown", event => {
  if (event.code === "Escape" && scene?.stopWalkthrough({ focus: true })) event.preventDefault();
});
for (const key of document.querySelectorAll("[data-walk]")) {
  key.addEventListener("click", () => scene?.walkStep(key.dataset.walk));
}
get("category").addEventListener("change", event => {
  const replaceRate = state.edits[state.selected]?.rateSource ? { rate: "", rateSource: undefined } : {};
  saveEdit(state.selected, { kind: event.target.value, confirmed: false, ...replaceRate });
  persistObjectCategories();
  sceneDirty = true;
  state.sceneVersion++;
  renderSelection();
  renderQuote();
  syncScene();
});
get("classify-matching-blocks").addEventListener("click", () => {
  const item = objectButtons.get(state.selected)?.item;
  const kind = item && kindOf(item);
  if (!kind || kind === "unknown") return;
  for (const match of identicalBlocks(item)) {
    if (kindOf(match) === kind) continue;
    const rate = state.edits[match.id]?.rateSource ? { rate: "", rateSource: undefined } : {};
    saveEdit(match.id, { kind, confirmed: false, ...rate });
  }
  persistObjectCategories();
  renderSelection();
  updateRoomScene();
});
get("object-asset").addEventListener("change", event => {
  const id = state.selected;
  const item = objectButtons.get(id)?.item;
  if (!item) return;
  const value = event.target.value;
  if (value && !assetCatalog.some(asset => asset.id === value && asset.kinds.includes(kindOf(item)))) return;
  state.objectAssets = { ...state.objectAssets };
  if (value) state.objectAssets[id] = value;
  else delete state.objectAssets[id];
  persistRoomSettings();
  updateRoomScene();
});
get("confirm-object").addEventListener("click", () => {
  saveEdit(state.selected, { confirmed: !state.edits[state.selected]?.confirmed });
  persistObjectCategories();
  renderSelection();
  renderQuote();
});
get("object-height").addEventListener("change", event => {
  const item = objectButtons.get(state.selected)?.item;
  if (!item) return;
  const fallback = state.edits[item.id]?.height ?? sceneHeightForKind(kindOf(item));
  adjustHeight(event.target, fallback, value => {
    saveEdit(item.id, { height: value });
    persistRoomSettings();
    get("reset-object-height").disabled = false;
  });
});
get("reset-object-height").addEventListener("click", () => {
  if (!objectButtons.has(state.selected)) return;
  saveEdit(state.selected, { height: undefined });
  persistRoomSettings();
  renderSelection();
  updateRoomScene();
});
function editWallHeight(value) {
  state.wallHeight = value;
  get("wall-height").value = value;
  get("reset-wall-height").disabled = value === (state.figure?.height ?? 2700);
  plan.setOpenings(state.openings, effectiveOpeningReviews(), value);
  persistRoomSettings();
  renderOpeningReview();
}
get("wall-height").addEventListener("change", event => adjustHeight(event.target, state.wallHeight, editWallHeight));
get("reset-wall-height").addEventListener("click", () => {
  editWallHeight(state.figure?.height ?? 2700);
  updateRoomScene();
});
for (const button of document.querySelectorAll("[data-scene-preset]")) {
  button.addEventListener("click", () => scene?.fit(button.dataset.scenePreset));
}
get("scene-grid").setAttribute("aria-pressed", String(showSceneGrid));
get("scene-grid").addEventListener("click", () => {
  showSceneGrid = !showSceneGrid;
  get("scene-grid").setAttribute("aria-pressed", String(showSceneGrid));
  scene?.setGrid(showSceneGrid);
  try { localStorage.setItem("architectural-cad:grid", showSceneGrid ? "on" : "off"); } catch { /* The toggle still works. */ }
});
get("scene-focus").addEventListener("click", () => scene?.focus(state.selected ?? state.openingId ?? state.modelPart));
get("kitchen-interior").addEventListener("click", () => scene?.interior());
get("show-furnishing").addEventListener("click", () => {
  if (state.figurePending) {
    switchView("figures");
    get("figure-draw").focus();
    return;
  }
  showFurnishing = true;
  inspectorMode = "design";
  renderSelection();
  get("scene-scheme").focus();
});
get("scene-scheme-scope").addEventListener("change", event => {
  state.interiorConcept = { ...state.interiorConcept, scope: event.target.value };
  const room = sceneConceptRooms().find(entry => entry.id === event.target.value);
  if (room?.bounds) scene?.focusRegion(room.bounds);
  persistRoomSettings();
  renderSceneSchemes();
});
populate(get("scene-scheme"), [["", "Choose a scheme"], ...Object.entries(floorConceptStyles).map(([id, profile]) => [id, profile.label])]);
get("scene-scheme").addEventListener("change", event => {
  const style = event.target.value;
  const room = sceneConceptRooms().find(entry => entry.id === get("scene-scheme-scope").value);
  if (!room && canDesignKitchenHere() && style && kitchen.applyScheme(style)) return;
  if (!room && !style) kitchen.clearScheme();
  if (state.figure?.figure && style) project.furnish(style, room);
  else setPlanScheme(style || null, room);
});
get("scene-scheme-render").addEventListener("click", () => {
  const selected = currentResidentialResults().find(entry=>entry.room.id===state.interiorConcept?.scope);
  const id = get("scene-scheme").value || (selected ? "residential" : "cad");
  const room = sceneConceptRooms().find(entry => entry.id === state.interiorConcept?.scope);
  if (!scene) return;
  const lighting = kitchen.stage();
  renderConceptImage({ id, name: floorConceptStyles[id]?.label ?? (selected ? "Residential design" : "CAD view"), preset: selected?.brief.lighting ?? (lighting ? state.kitchenSettings.light : "daylight"),
    recipe: presentationLight(selected?.presentation),
    workspace:lightingEnabled?resolvedLighting().environment:undefined,
    brightness: lighting?.brightness ?? 1, size: get("scene-scheme-resolution").value,
    floorOverview: !room && !lighting,
    zone: room?.bounds && scene.planRenderZone(room.bounds),
    notify: value => { get("scene-scheme-status").textContent = value; } });
});
for (const tab of document.querySelectorAll("[data-inspector]")) tab.addEventListener("click", () => {
  inspectorMode = tab.dataset.inspector;
  transformMode = null;
  applyTransformControls();
  renderSelection();
});
get("model-size-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!modelInspection?.editable) return;
  const dimensions = ["width", "height", "depth"].map(name => event.target.elements.namedItem(name).valueAsNumber);
  const scale = dimensionsToScale(dimensions, modelInspection.original);
  if (scale) applyObjectScale(modelInspection.id, scale);
  else message("Enter dimensions between 5% and 2,000% of the original object size.", true);
});
get("model-object-picker").addEventListener("change", event => {
  if (event.target.value) pickItem(event.target.value);
});
get("residential-scope").addEventListener("change", event => {
  residentialBriefScope = event.target.value;
  if (residentialBriefScope && state.interiorConcept.scope !== residentialBriefScope) {
    state.interiorConcept = {...state.interiorConcept,scope:residentialBriefScope};
    persistRoomSettings();
  }
  renderSceneSchemes();
});
for (const select of document.querySelectorAll("[data-residential-brief]")) {
  select.addEventListener("change", () => setResidentialBrief(select.dataset.residentialBrief,select.value));
}
get("residential-camera").addEventListener("click", () => {
  const design = currentResidentialResults().find(entry => entry.room.id === (residentialBriefScope || state.interiorConcept.scope));
  if (design?.camera) scene?.showPlanCamera(design.camera);
});
get("living-presentation-angle").addEventListener("click", () => {
  const selected = currentResidentialResults().find(entry => entry.room.id === (residentialBriefScope || state.interiorConcept.scope));
  if (selected?.secondaryCamera) scene?.showPlanCamera(selected.secondaryCamera);
});
get("living-presentation-mode").addEventListener("change", event => {
  const id = residentialBriefScope || state.interiorConcept.scope;
  const room = state.residential.rooms[id];
  if (!room || !Object.hasOwn(presentationModes,event.target.value)) return;
  state.residential = {...state.residential, rooms:{...state.residential.rooms,[id]:{...room,presentation:event.target.value}}};
  persistRoomSettings();
  updateRoomScene();
});
const schemeStorageKey="architectural-cad:transferable-room-scheme:v1";
const presentationRoom=()=>currentResidentialResults().find(entry=>entry.room.id===(residentialBriefScope || state.interiorConcept.scope) && entry.presentation);
function changeCuratedRoom(room,patch) {
  const id=room.room.id;
  state.residential={...state.residential,rooms:{...state.residential.rooms,[id]:{...state.residential.rooms[id],...patch}}};
  persistRoomSettings();updateRoomScene();
}
get("curated-addition").addEventListener("click",()=>{
  const room=presentationRoom(),addition=room?.scheme?.additions?.find(item=>item.id===get("curated-addition-picker").value);
  if (!addition)return;
  changeCuratedRoom(room,{curatedAddition:addition.id});
  get("curated-room-status").textContent=addition.reason ?? "Optional catalogue addition selected.";
});
get("curated-dining").addEventListener("change",event=>{
  const room=presentationRoom();if(room)changeCuratedRoom(room,{diningGroup:event.target.value});
});
get("curated-finish").addEventListener("click",()=>{
  const room=presentationRoom();
  if(!room?.scheme)return;
  changeCuratedRoom(room,{useCuratedSurfaces:true});
  get("curated-room-status").textContent="Scheme surfaces applied where the material controls are set to Scheme.";
});
get("save-room-scheme").addEventListener("click",()=>{
  const room=presentationRoom();
  if (!room) return;
  try {
    const config=state.residential.rooms[room.room.id];
    localStorage.setItem(schemeStorageKey,JSON.stringify({presentation:room.presentation,finishSet:room.finishId,
      curatedAddition:config.curatedAddition,useCuratedSurfaces:config.useCuratedSurfaces}));
    get("room-scheme-status").textContent="Saved the presentation and finish choices. CAD edits stay with this room.";
  } catch {get("room-scheme-status").textContent="Browser storage is unavailable.";}
});
get("apply-room-scheme").addEventListener("click",()=>{
  const room=presentationRoom();
  if(!room)return;
  let scheme;
  try {scheme=JSON.parse(localStorage.getItem(schemeStorageKey) ?? "null");} catch { /* No usable scheme. */ }
  if(!scheme || !Object.hasOwn(presentationModes,scheme.presentation) || !Object.hasOwn(presentationFinishes,scheme.finishSet)){
    get("room-scheme-status").textContent="Save an available room scheme first.";return;
  }
  const id=room.room.id;
  state.residential={...state.residential,rooms:{...state.residential.rooms,[id]:{...state.residential.rooms[id],...scheme}}};
  persistRoomSettings(); updateRoomScene();
  const decisions=Object.values(presentationRoom()?.display ?? {});
  const count=status=>decisions.filter(item=>item.status===status).length;
  get("room-scheme-status").textContent=`${count("matched")} preferred models fit · ${count("preserved")} display choices preserved · ${count("fallback")} substitutions to review. CAD positions retained.`;
});
get("model-use-scheme-chairs").addEventListener("click",()=>{
  const room=presentationRoom(), trace=modelInspection?.displayTrace;
  if(!room || trace?.role!=="diningChair" || !getLibraryAsset(trace.requested))return;
  const matching=Object.entries(room.display).filter(([,item])=>item.role===trace.role && item.requested===trace.requested &&
    (item.group===trace.group || !modelInspection.id.includes(":chair:")) && item.status!=="preserved" &&
    item.ratios && Math.min(...item.ratios)>=.52 && Math.max(...item.ratios)<=1.28).map(([id])=>id);
  if(!matching.length)return;
  if(!window.confirm(`Apply the scheme chair to ${matching.length} matching chairs? The model will be resized to the measured CAD footprint. Inspect the resulting proportions before presenting.`))return;
  const id=room.room.id, config=state.residential.rooms[id];
  state.residential={...state.residential,rooms:{...state.residential.rooms,[id]:{...config,
    approvedSchemeChairs:[...new Set([...(config.approvedSchemeChairs ?? []),...matching])]}}};
  persistRoomSettings(); updateRoomScene();
  get("room-scheme-status").textContent=`Applied a reviewed display fit to ${matching.length} chairs.`;
});
get("living-finish-set").addEventListener("change", event => {
  const id = residentialBriefScope || state.interiorConcept.scope;
  const config = state.residential.rooms[id];
  if (!config || !Object.hasOwn(presentationFinishes,event.target.value)) return;
  state.residential = {...state.residential, rooms:{...state.residential.rooms,[id]:{...config,finishSet:event.target.value}}};
  persistRoomSettings();
  updateRoomScene();
});
get("residential-alternative").addEventListener("change", event => {
  const id = residentialBriefScope || state.interiorConcept.scope;
  const config = state.residential.rooms[id];
  if (!config) return;
  const options=activeParallelFloor()?.rooms.find(entry=>entry.id===id)?.options;
  const cachedIndex=options?.findIndex(option=>option.alternative===Number(event.target.value));
  if (cachedIndex>=0) { chooseParallelRoom(id,cachedIndex); return; }
  if(config.presentation===coordinatedMode){
    coordinatedPreviews.delete(id);
    get('coordinated-target-results').replaceChildren();
  }
  state.residential = { ...state.residential, rooms:{...state.residential.rooms,[id]:{...config,alternative:Number(event.target.value)}} };
  persistRoomSettings();
  updateRoomScene();
});
get("residential-lock").addEventListener("change", event => {
  const part = residentialPiece(modelInspection?.id);
  const result = part && currentResidentialResults().find(entry => entry.parts.includes(part));
  if (!result) return;
  const id = result.room.id;
  const config = state.residential.rooms[id];
  const locks = {...config.locks};
  if (event.target.checked) locks[part.id] = {...part};
  else delete locks[part.id];
  state.residential = {...state.residential, rooms:{...state.residential.rooms,[id]:{...config,locks}}};
  persistRoomSettings();
  updateRoomScene();
});
get("bedroom-layout").addEventListener("change",event=>{
  const id=state.interiorConcept?.scope;
  const design=state.bedroomDesigns[id];
  if (!design) return;
  const options=activeParallelFloor()?.rooms.find(entry=>entry.id===id)?.options;
  const cachedIndex=options?.findIndex(option=>option.layout===Number(event.target.value));
  if (cachedIndex>=0) { chooseParallelRoom(id,cachedIndex); return; }
  state.bedroomDesigns={...state.bedroomDesigns,[id]:{...design,layout:Number(event.target.value)}};
  persistRoomSettings();
  updateRoomScene();
});
get("bedroom-case-camera").addEventListener("click", () => {
  const shot = bedroomResults.find(entry => entry.room.id === state.interiorConcept?.scope)?.shot;
  if (shot) scene?.showPlanCamera(shot);
});
get("bedroom-piece-asset").addEventListener("change", event => {
  const piece = bedroomPiece(modelInspection?.id);
  if (!state.scaleConfirmed || !piece?.options.includes(event.target.value)) return;
  const design = state.bedroomDesigns[piece.roomId];
  if (design.locks?.[piece.id]) return;
  design.choices = { ...design.choices, [piece.id]: event.target.value };
  persistRoomSettings();
  updateRoomScene();
});
get("bedroom-piece-lock").addEventListener("change", event => {
  const piece = bedroomPiece(modelInspection?.id);
  if (!state.scaleConfirmed || !piece) return;
  const design = state.bedroomDesigns[piece.roomId];
  design.locks = { ...design.locks, [piece.id]: event.target.checked };
  persistRoomSettings();
  updateRoomScene();
});
get("model-fitted-toggle").addEventListener("click", () => {
  if (!modelInspection?.fitted || !state.scaleConfirmed) return;
  const id = modelInspection.id;
  if (state.modelUnlocks.has(id)) state.modelUnlocks.delete(id);
  else state.modelUnlocks.add(id);
  updateRoomScene();
});
get("model-opening-edit").addEventListener("click", () => {
  const review = get("opening-review");
  review.open = true;
  review.querySelector("summary").focus();
  review.scrollIntoView({ block: "nearest" });
});
get("front-edit").addEventListener("submit", event => {
  event.preventDefault();
  const item = frontSelection();
  if (!item || !state.scaleConfirmed) return;
  const saved = kitchen.editFront(item.front.id, { width: get("front-width").valueAsNumber,
    finish: get("front-finish").value, all: get("front-all").checked, wallHeight: state.wallHeight });
  get("front-status").textContent = saved ? "Front edit saved." : "Enter a width within the drawn bay.";
});
get("front-undo").addEventListener("click", () => {
  kitchen.undoFront();
  get("front-status").textContent = "Last front edit undone.";
});
get("front-lock").addEventListener("change", event => {
  const item = frontSelection();
  if (item && state.scaleConfirmed) kitchen.lockFront(item.front.id, event.target.checked);
});
get("front-rate-save").addEventListener("click", () => {
  const item = frontSelection();
  if (!item || !state.scaleConfirmed) return;
  const rate = get("front-rate").value.trim();
  if (rate && rateInPaise(rate) === null) {
    get("front-status").textContent = "Enter a positive rate with up to two decimal places.";
    return;
  }
  kitchen.saveFrontRate(item.finishKey, rate);
  get("front-status").textContent = rate ? "Rate applied to upper fronts with this finish." : "Finish rate cleared.";
});
get("front-quote").addEventListener("click", () => {
  const item = frontSelection();
  if (!item) return;
  switchView("quote");
  quoteElements.get(item.id)?.object.focus();
});
get("model-source-link").addEventListener("click", () => {
  const selected = modelInspection;
  if (!selected) return;
  const { item, opening, path, note } = modelSource(selected);
  if (selected.elevation) {
    switchView("figures");
    if (figures.showEvidence(selected.elevation)) return;
  }
  switchView("plan");
  plan.setRegions([]);
  if (item) selectObject(item.id);
  else if (opening) pickItem(opening.id);
  let bounds = item?.bounds ?? opening?.bounds;
  if (path?.points.length) {
    const xs = path.points.map(point => point[0]);
    const ys = path.points.map(point => point[1]);
    bounds = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
    plan.setRegions([{ id: path.id, index: "CAD", role: "plan", bounds }], path.id);
  }
  if (note) {
    const [x, y] = note.point;
    const marker = { minX: x - 100, maxX: x + 100, minY: y - 100, maxY: y + 100 };
    plan.setRegions([{ id: note.id, index: "CAD", role: "plan", bounds: marker, marker: true }], note.id);
    bounds = { minX: x - 650, maxX: x + 650, minY: y - 500, maxY: y + 500 };
  }
  if (bounds) plan.fitRegion({ minX: bounds.minX - 120, minY: bounds.minY - 120, maxX: bounds.maxX + 120, maxY: bounds.maxY + 120 });
});
function changeLivingObjectFinish(field, value) {
  const target = livingFurnitureSlot(modelInspection?.id);
  if (!target) return;
  const { id, slot, overrides, selection } = target;
  const key = field ?? slot;
  changeLivingVariant(selection, { ...overrides, objectFinishes: {
    ...overrides.objectFinishes, [id]: { ...overrides.objectFinishes?.[id], [key]: value }
  } });
}
get("model-living-finish").addEventListener("change", event => changeLivingObjectFinish(null, event.target.value));
get("model-living-legs").addEventListener("change", event => changeLivingObjectFinish("legs", event.target.value));
get("model-object-price").addEventListener("click", () => {
  const selected = modelInspection;
  if (!selected || !state.scaleConfirmed || frontSelection()) return;
  const rate = get("model-object-rate").value.trim();
  if (rate && rateInPaise(rate) === null) { message("Enter a positive INR amount with up to two decimals.", true); return; }
  const residentialPart = residentialPiece(selected.id);
  if (residentialPart) {
    if (residentialPart.quote === null || residentialPart.hold) return;
    residentialRate(residentialPart.id,{rate});
    refreshQuoteRows();
    message(rate ? "Item rate saved to the draft quote." : "Item rate cleared.");
    return;
  }
  const { item, opening, evidence } = modelSource(selected);
  if (item) {
    if (kindOf(item) === "unknown") { message("Confirm a category in the object inspector before pricing this CAD item."); return; }
    saveEdit(item.id, { rate, rateSource: undefined });
    state.modelRates ??= {};
    if (rate) state.modelRates[item.id] = { rate, cad: true };
    else delete state.modelRates[item.id];
    persistRoomSettings();
  } else {
    state.modelRates ??= {};
    if (rate) state.modelRates[selected.id] = { name: opening ? `${opening.kind} · allowance`
      : `${selected.label} · allowance`, evidence, rate };
    else delete state.modelRates[selected.id];
    persistRoomSettings();
  }
  refreshQuoteRows();
  message(rate ? "Item price saved to the draft quote." : "Item price cleared.");
});
for (const [mode, id] of Object.entries(transformButtons)) get(id).addEventListener("click", () => {
  transformMode = transformMode === mode ? null : mode;
  applyTransformControls();
});
get("model-snap").addEventListener("change", applyTransformControls);
get("model-placement-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!modelInspection?.movable) return;
  const fields = event.target.elements;
  applyModelPlacement(modelInspection.id, { offset: ["east", "north", "up"].map(name => fields.namedItem(name).valueAsNumber),
    yaw: fields.namedItem("yaw").valueAsNumber });
});
get("model-placement-reset").addEventListener("click", () => {
  if (modelInspection?.movable) saveModelTransform(modelInspection.id, "modelPlacements", undefined);
});
get("model-transform-undo").addEventListener("click", () => {
  if (!undoModelEdit || !state.scaleConfirmed) return;
  const { id, field, value } = undoModelEdit;
  if (value === undefined) delete state[field][id];
  else state[field][id] = value;
  undoModelEdit = null;
  persistRoomSettings();
  updateRoomScene();
});
get("model-scale-reset").addEventListener("click", () => {
  if (!modelInspection?.editable || !state.scaleConfirmed) return;
  saveModelTransform(modelInspection.id, "objectScales", undefined);
});
get("kitchen-review-figures").addEventListener("click", () => {
  switchView("figures");
  get("figure-draw").focus();
});
get("kitchen-render").addEventListener("click", async () => {
  const stage = kitchen.stage();
  if (stage) await renderConceptImage({ id: stage.id, name: stage.name, preset: state.kitchenSettings.light, brightness: stage.brightness,
    size: get("kitchen-render-size").value, notify: value => { get("kitchen-render-status").textContent = value; } });
});

async function renderLiving(size) {
  const { layout, room, selection } = currentLiving();
  if (!layout || !scene || renderingKitchen) return;
  if (selection.view) applyLivingView(selection.view);
  await renderConceptImage({ id: layout.conceptId, name: layout.name, preset: selection.light ?? "daylight", brightness: 1, size,
    notify: value => living.status(value), zone: scene.planRenderZone(room.bounds), view: selection.view });
}

async function renderConceptImage({ id, name, preset, brightness, size, notify, zone, view, recipe, workspace, resultOnly=false, floorOverview = false }) {
  if (!scene || renderingKitchen || !state.scaleConfirmed) return;
  const { position, target } = scene.pose();
  const revision = sheet.revision();
  const source = state.source;
  const figure = state.figure;
  const query = new URLSearchParams({ position: position.join(","), target: target.join(","),
    ceiling: state.wallHeight / 1000, brightness, preset, size });
  if (zone) query.set("zone", zone.join(","));
  if (recipe) query.set("recipe", recipe);
  if (workspace) query.set("lightingWorkspace",JSON.stringify(workspace));
  if (floorOverview) query.set("floorOverview", "1");
  renderingKitchen = true;
  get("kitchen-render").disabled = true;
  get("living-render").disabled = true;
  get("scene-scheme-render").disabled = true;
  notify("Rendering locally in Blender…");
  try {
    const { blob } = await exportCurrentModel({ renderOnly: true });
    const response = await fetch(`/api/cad/render-room?${query}`, { method: "POST",
      body: blob, headers: { "Content-Type": "application/octet-stream" } });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/png")) {
      throw new Error(response.headers.get("content-type")?.startsWith("text/plain") ? await response.text() : "The local render server is unavailable.");
    }
    const image = await response.blob();
    if (resultOnly) return image;
    downloadFile(image, [source.name.replace(/\.(?:dwg|dxf)$/i, ""), revision, id, view, size].filter(Boolean).join("-") + ".png");
    if (source === state.source && figure === state.figure) notify(`${name} PNG downloaded.`);
  } catch (error) {
    if (resultOnly) throw error;
    if (source === state.source && figure === state.figure) notify(error.message);
  } finally {
    renderingKitchen = false;
    syncScene();
  }
}
for (const surface of ["wall", "floor"]) {
  get(`${surface}-finish`).addEventListener("change", event => {
    state[`${surface}Finish`] = event.target.value;
    persistRoomSettings();
    updateRoomScene();
  });
  get(`${surface}-texture`).addEventListener("change", event => {
    state[`${surface}Texture`] = event.target.value;
    persistRoomSettings();
    updateRoomScene();
  });
}
get("wall-layers").addEventListener("change", () => {
  const wallLayers = [...get("wall-layers").querySelectorAll("input:checked")].map(input => input.value);
  state.fullDrawing = readDrawing(state.source.text, state.drawing.units.code, { wallLayers });
  figures.updateDrawing(state.fullDrawing);
  if (state.figure) {
    state.drawing = scopePlan(state.fullDrawing, state.figure.figure);
    kitchen.open(state.drawing, state.kitchenSettings);
  } else state.drawing = state.fullDrawing;
  refreshDrawing({ dimensionsChanged: false });
});
get("diagnostics-button").addEventListener("click", () => {
  get("imports").open = true;
  get("imports").querySelector("summary").focus();
});
for (const tab of tabs) tab.addEventListener("click", () => switchView(tab.dataset.view));
get("open-figures").addEventListener("click", () => switchView("figures"));
get("open-quote").addEventListener("click", () => {
  switchView("quote");
  tabs.find(tab => tab.dataset.view === "quote").focus();
});
const currentView = () => state.view === "scene" ? scene : plan;
get("zoom-out").addEventListener("click", () => currentView()?.zoom(1 / 1.2));
get("zoom-in").addEventListener("click", () => currentView()?.zoom(1.2));
get("fit-view").addEventListener("click", () => currentView()?.fit());
get("export-quote").addEventListener("click", async () => {
  const { name } = state.source;
  const revision = sheet.revision();
  const data = new Blob(["\uFEFF", quoteCsv(quote, name, revision)], { type: "text/csv;charset=utf-8" });
  const saved = await saveExport(data, `${name.replace(/\.(?:dxf|dwg)$/i, "")}-draft-quote.csv`, {
    drawing: name, revision, type: "CSV"
  });
  if (!saved) message("CSV downloaded. Browser storage could not save it to export history.");
});

renderHeading();
renderObjects();
renderQuoteRows();
renderQuote();
loadSample();

mountVisualSearch(document.getElementById('asset-library'));

const semanticSearch=async request=>{
  const response=await fetch('/api/semantic/search',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(request),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error('Local visual search unavailable');
  return response.json();
};
async function designImages(control,objectsOnly=false){
  return Promise.all(Array.from(control.files??[]).map(async file=>{
    const bitmap=await createImageBitmap(file);
    const factor=Math.min(1,768/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*factor));canvas.height=Math.max(1,Math.round(bitmap.height*factor));
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
    bitmap.close();
    return {image:canvas.toDataURL('image/jpeg',.84),objectsOnly,name:file.name};
  }));
}
get('coordinated-generate').addEventListener('click',async()=>{
  const room=presentationRoom();
  if(room?.presentation!==coordinatedMode)return;
  const button=get('coordinated-generate'),status=get('coordinated-status');
  button.disabled=true;status.textContent='Matching references and checking the room…';
  try{
    const text=get('coordinated-brief').value.trim(),scheme=get('coordinated-scheme').value,budget=get('coordinated-budget').value;
    const images=await Promise.all([designImages(get('coordinated-images')),designImages(get('coordinated-crops'),true)]);
    const references=images.flat();
    const semantic=await matchDesignReferences(text,references,semanticSearch);
    if(presentationRoom()?.room.id!==room.room.id)return;
    coordinatedPreviews.delete(room.room.id);
    changeCuratedRoom(room,{coordinated:{text,scheme,budget,semantic,references:references.map(({name,objectsOnly})=>({name,objectsOnly}))},
      coordinatedProfile:null,alternative:0});
    status.textContent=semantic.available?'Visual matches included in the case ranking.':
      semantic.queries?'Visual search unavailable. Curated cases and brief keywords used.':'Curated cases ranked against the room and budget preference.';
  }catch(error){status.textContent=error.message;}
  finally{button.disabled=false;}
});
get('coordinated-proposal').addEventListener('change',event=>{
  const room=presentationRoom();
  if(room?.presentation!==coordinatedMode)return;
  coordinatedPreviews.delete(room.room.id);
  get('coordinated-target-results').replaceChildren();
  changeCuratedRoom(room,{coordinatedProfile:event.target.value,alternative:0});
});
get('coordinated-target').addEventListener('click',async()=>{
  const room=presentationRoom(),target=residentialPiece(modelInspection?.id),list=get('coordinated-target-results');
  if(room?.presentation!==coordinatedMode||!target||target.locked)return;
  const config=state.residential.rooms[room.room.id];
  const ids=coordinatedCases.flatMap(c=>target.role==='sofa'?c.sofas:target.role==='armchair'?c.chairs:c.coffee);
  const original=room.unanchoredParts.find(part=>part.id===target.id);
  // The worker transfers the audit evidence. Recreate its callable checks for live object swaps.
  let design=room;
  if (room.layoutAudit && typeof room.layoutAudit.check!=="function") {
    const rooms=figures.projectFloors().find(entry=>entry.figure.id===state.figure?.figure.id)?.rooms ?? [];
    const drawing={...state.drawing,items:state.drawing.items.map(item=>({...item,kind:kindOf(item)}))};
    const {input}=residentialPlanningInput(room.room,rooms,drawing,effectiveOpeningReviews(),{},layoutEffort());
    design=designLiving({...input,alternative:room.alternative});
  }
  const options=fitObjectOptions({...room,parts:room.unanchoredParts},original,ids,parts=>{
    const anchored=resolveAmberAnchors(parts,state.modelPlacements,state.objectScales);
    return Boolean(auditAmberEdits(design,anchored.parts,room.room)?.feasible);
  });
  const proposalKey=`${room.profile.id}:${room.alternative}`;
  const authored=room.profile?.[target.role==='sofa'?'sofas':target.role==='armchair'?'chairs':'coffee']??[];
  list.replaceChildren(element('p',options.length?'Checking visual matches for fitted alternatives…':'No compatible alternative fits the current arrangement.'));
  if(!options.length)return;
  let scores={};
  try{
    const visual=await semanticSearch({type:'asset',similarId:target.assetId,eligibleIds:options.map(o=>o.id),limit:20});
    scores=Object.fromEntries(visual.results.flatMap(r=>(r.assetIds??[]).map(id=>[id,r.score])));
  }catch{/* Curated ordering remains available offline. */}
  if(presentationRoom()?.room.id!==room.room.id||modelInspection?.id!==target.id)return;
  const score=id=>Number(authored.includes(id))*.12+(scores[id]??0);
  options.sort((a,b)=>score(b.id)-score(a.id));
  function changePreview(changes){
    if(changes)coordinatedPreviews.set(room.room.id,changes);
    else coordinatedPreviews.delete(room.room.id);
    updateRoomScene();
  }
  list.replaceChildren(element('p','Fit checked in the current room. Preview a replacement before applying it.'));
  for(const option of options.slice(0,3)){
    const entry=element('div');
    entry.append(element('span',option.label+' '));
    const preview=element('button','Preview'),apply=element('button','Apply');
    preview.type=apply.type='button';
    const changes={...(config.coordinatedChanges?.[proposalKey]??{}),...option.changes};
    const stillCurrent=()=>{
      const active=presentationRoom();
      return active?.room.id===room.room.id&&active.profile?.id===room.profile.id&&active.alternative===room.alternative;
    };
    preview.onclick=()=>{if(stillCurrent())changePreview(changes);};
    apply.onclick=()=>{
      if(!stillCurrent()||residentialPiece(target.id)?.locked)return;
      coordinatedPreviews.delete(room.room.id);
      changeCuratedRoom(room,{coordinatedChanges:{...config.coordinatedChanges,[proposalKey]:changes}});
      list.replaceChildren(element('p',option.label+' applied.'));
    };
    entry.append(preview,apply);list.append(entry);
  }
  const cancel=element('button','Cancel preview');
  cancel.type='button';cancel.onclick=()=>changePreview(null);list.append(cancel);
});
