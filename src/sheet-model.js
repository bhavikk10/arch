export const sheetPage = { width: 420, height: 297, margin: 12, titleTop: 249, scale: 50 };
export const sceneFrame = { width: 196, height: 126 };
export const titleFields = { project: 60, room: 48, revision: 20 };
const positionKeys = ["plan", "scene", "planLabel", "sceneLabel", "widthLabel", "depthLabel"];
const planLabels = ["planLabel", "widthLabel", "depthLabel"];
const ink = "#23372e";
const muted = "#52665a";
const rule = "#9aaca0";
const format = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
const pdfFontText = /^[\x20-\x7E\xA0-\xFF‘’“”–—]*$/u;

export function createSheet(filename) {
  return {
    project: "Interior presentation",
    room: filename === "sample-room.dxf" ? "Sample room" : filename.replace(/\.(?:dxf|dwg)$/i, "").slice(0, titleFields.room),
    revision: "R01",
    plan: [30, 75],
    scene: [194, 56],
    planLabel: [0, 0],
    sceneLabel: [0, 0],
    widthLabel: [0, 0],
    depthLabel: [0, 0],
    activeView: 0,
    views: [{ name: "Perspective", camera: null }, { name: "Detail", camera: null }]
  };
}

const finiteVector = (value, length) =>
  Array.isArray(value) && value.length === length && value.every(Number.isFinite);

export const validCamera = camera => Boolean(camera && Number.isInteger(camera.units)
  && finiteVector(camera.position, 3) && finiteVector(camera.target, 3)
  && camera.position.some((component, index) => component !== camera.target[index]));

export function cameraForSheet(draft) {
  return draft.views[draft.activeView].camera;
}

export function saveSheetView(draft, index, name, camera) {
  if (!draft.views[index] || !validCamera(camera)) return draft;
  const title = String(name ?? "").trim().slice(0, 40) || draft.views[index].name;
  const views = draft.views.map((view, i) => i === index ? { name: title, camera } : view);
  return { ...draft, views, activeView: index };
}

export function restoreSheet(filename, saved) {
  const draft = createSheet(filename);
  if (!saved) return draft;
  for (const [key, length] of Object.entries(titleFields)) {
    if (typeof saved[key] === "string") draft[key] = saved[key].slice(0, length);
  }
  for (const key of positionKeys) {
    if (finiteVector(saved[key], 2)) draft[key] = saved[key];
  }
  if (Array.isArray(saved.views)) {
    draft.views = draft.views.map((view, index) => {
      const previous = saved.views[index];
      return {
        name: typeof previous?.name === "string" && previous.name.trim() ? previous.name.trim().slice(0, 40) : view.name,
        camera: validCamera(previous?.camera) ? previous.camera : null
      };
    });
    if (saved.activeView === 1) draft.activeView = 1;
  } else if (validCamera(saved.camera)) {
    draft.views[0].camera = saved.camera;
  }
  return draft;
}

function inside(box) {
  const { margin, width, titleTop } = sheetPage;
  return box.x >= margin - 1e-8 && box.y >= margin - 1e-8
    && box.x + box.width <= width - margin + 1e-8 && box.y + box.height <= titleTop + 1e-8;
}

export function sheetLayout(drawing, draft, filename) {
  const commands = [];
  const annotations = [];
  const handles = {};
  const path = (points, { color = ink, weight = .25, fill, closed, id } = {}) =>
    commands.push({ type: "path", points, color, weight, fill, closed, id });
  const text = (value, x, y, options = {}, output = commands) => output.push({
    type: "text", text: value, x, y, size: 3, color: ink, align: "left", ...options
  });
  const label = (key, value, x, y, width, options = {}) => {
    const anchor = [x + draft[key][0], y + draft[key][1]];
    const angle = options.angle ?? 0;
    const boxWidth = angle ? 7 : width;
    const boxHeight = angle ? width : 7;
    handles[key] = { x: options.align === "center" ? anchor[0] - boxWidth / 2 : anchor[0],
      y: anchor[1] - boxHeight / 2, width: boxWidth, height: boxHeight };
    text(value, ...anchor, { maxWidth: width, ...options }, annotations);
  };
  const bounds = drawing?.viewBounds;
  if (bounds) {
    const [x, y] = draft.plan;
    const project = ([worldX, worldY]) => [
      x + (worldX - bounds.minX) / sheetPage.scale,
      y + (bounds.maxY - worldY) / sheetPage.scale
    ];
    const [right, bottom] = project([bounds.maxX, bounds.minY]);
    handles.plan = { x: x - 12, y: y - 12, width: right - x + 12.5, height: bottom - y + 12.5 };
    for (const entity of drawing.paths) {
      const wall = entity.role === "wall";
      const glazing = /glaz|window/i.test(entity.layer);
      path(entity.points.map(project), {
        color: wall ? ink : glazing ? "#557681" : "#768e80",
        weight: wall ? .38 : .22,
        fill: wall && entity.closed ? ink : undefined,
        closed: entity.closed
      });
    }
    for (const item of drawing.items) {
      for (const [index, entity] of item.paths.entries()) {
        path(entity.points.map(project), { color: "#537060", closed: entity.closed,
          fill: entity.closed && index === 0 ? "#e2ece3" : undefined });
      }
    }

    const box = drawing.bounds;
    const [left, top] = project([box.minX, box.maxY]);
    const [end, base] = project([box.maxX, box.minY]);
    const dimX = x - 8;
    const dimY = y - 8;
    const dim = { color: muted, weight: .2 };
    if (end > left) {
      path([[left, dimY], [end, dimY]], { ...dim, id: "width-span" });
      for (const value of [left, end]) {
        path([[value, dimY - 1.5], [value, top - 1]], dim);
        path([[value - 1, dimY + 1], [value + 1, dimY - 1]], dim);
      }
      label("widthLabel", `${format.format(box.maxX - box.minX)} mm`, (left + end) / 2, dimY - 4,
        38, { size: 2.8, align: "center", color: muted });
    }
    if (base > top) {
      path([[dimX, top], [dimX, base]], { ...dim, id: "depth-span" });
      for (const value of [top, base]) {
        path([[dimX - 1.5, value], [left - 1, value]], dim);
        path([[dimX - 1, value + 1], [dimX + 1, value - 1]], dim);
      }
      label("depthLabel", `${format.format(box.maxY - box.minY)} mm`, dimX - 4, (top + base) / 2,
        38, { size: 2.8, angle: 90, align: "center", color: muted });
    }
    label("planLabel", "Dimensioned floor plan", x, bottom + 12, 53, { size: 3.4, bold: true });
  }

  const [sceneX, sceneY] = draft.scene;
  handles.scene = { x: sceneX, y: sceneY, ...sceneFrame };
  commands.push({ type: "image", ...handles.scene });
  label("sceneLabel", "Schematic 3D view", sceneX, sceneY + sceneFrame.height + 12, 52, { size: 3.4, bold: true });
  commands.push(...annotations);

  const { margin, width, height, titleTop } = sheetPage;
  const right = width - margin;
  const bottom = height - margin;
  const titleBox = { color: rule, weight: .28 };
  path([[margin, titleTop], [right, titleTop], [right, bottom], [margin, bottom]], { ...titleBox, closed: true });
  for (const x of [183, 313, 358]) path([[x, titleTop], [x, bottom]], titleBox);
  const field = (heading, value, x, maxWidth, size = 4.2) => {
    text(heading, x, titleTop + 7, { size: 2.45, color: muted, bold: true });
    text(value, x, titleTop + 17, { size, maxWidth, bold: true });
  };
  field("PROJECT", draft.project, 18, 158, 4.8);
  field("ROOM", draft.room, 189, 116);
  field("REVISION", draft.revision, 319, 33);
  field("PLAN SCALE", "1:50", 364, 36);
  if (pdfFontText.test(filename)) text(filename, 18, titleTop + 28, { size: 2.5, maxWidth: 158, color: muted });
  text("A3 landscape", 364, titleTop + 28, { size: 2.5, color: muted });
  return { commands, handles, fits: Object.values(handles).every(inside) };
}

export function moveSheetElement(draft, layout, key, dx, dy) {
  if (!layout.handles[key] || !Number.isFinite(dx) || !Number.isFinite(dy)) return draft;
  const related = key === "plan" ? ["plan", ...planLabels]
    : key === "scene" ? ["scene", "sceneLabel"] : [key];
  const boxes = related.map(id => layout.handles[id]).filter(Boolean);
  const { margin, width, titleTop } = sheetPage;
  const left = Math.min(...boxes.map(box => box.x));
  const top = Math.min(...boxes.map(box => box.y));
  const right = Math.max(...boxes.map(box => box.x + box.width));
  const bottom = Math.max(...boxes.map(box => box.y + box.height));
  const clamp = (value, min, max) => min > max ? 0 : Math.max(min, Math.min(max, value));
  return { ...draft, [key]: [
    draft[key][0] + clamp(dx, margin - left, width - margin - right),
    draft[key][1] + clamp(dy, margin - top, titleTop - bottom)
  ] };
}

export function sheetIssue(context, draft, layout) {
  if (context.figurePending) return "Review drawing figures and choose a plan before exporting a sheet.";
  if (!context.drawing?.viewBounds) return "Open a drawing with measurable geometry.";
  if (!context.scaleConfirmed) return "Confirm the drawing scale before exporting.";
  if (context.openingHeightIssue) return "Resolve confirmed opening heights before exporting the sheet.";
  if (!layout.fits) return "The layout extends beyond the printable area at 1:50. Reposition the elements if they fit.";
  if (!draft.revision.trim()) return "Enter a drawing revision before exporting.";
  if (!Object.keys(titleFields).every(key => pdfFontText.test(draft[key]))) {
    return "Use basic Latin or Western European characters in the PDF title block.";
  }
  const camera = cameraForSheet(draft);
  if (!validCamera(camera) || camera.units !== context.drawing.units.code) {
    return "Save an angle in the 3D view at the current drawing scale.";
  }
  return "";
}
