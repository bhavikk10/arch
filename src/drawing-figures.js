export const defaultCeiling = 3048;
export const figureRoles = { plan: "Plan", elevation: "Elevation / section", reference: "Reference", unknown: "Unassigned" };

export function pathBounds(path) {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of path.points) {
    box.minX = Math.min(box.minX, x);
    box.minY = Math.min(box.minY, y);
    box.maxX = Math.max(box.maxX, x);
    box.maxY = Math.max(box.maxY, y);
  }
  return box;
}

function combine(a, b) {
  return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}

export function containsPoint(box, [x, y], margin = 0) {
  return x >= box.minX - margin && x <= box.maxX + margin && y >= box.minY - margin && y <= box.maxY + margin;
}

const contains = (box, other, margin) => containsPoint(box, [other.minX, other.minY], margin)
  && containsPoint(box, [other.maxX, other.maxY], margin);
const intersects = (a, b, margin) => a.minX <= b.maxX + margin && a.maxX + margin >= b.minX
  && a.minY <= b.maxY + margin && a.maxY + margin >= b.minY;
const width = box => box.maxX - box.minX;
const height = box => box.maxY - box.minY;
const area = box => width(box) * height(box);
const wallLayer = layer => /wall/i.test(layer ?? "");
const sheetLayer = layer => /sheet|border|title/i.test(layer ?? "");

function clusters(paths, drawingScale) {
  const join = 150 * drawingScale;
  const shapes = paths.filter(path => path.role === "wall").map(path => ({ id: path.id, box: pathBounds(path) }));
  if (shapes.length > 3500) return [];
  shapes.sort((a, b) => a.box.minX - b.box.minX);
  const parent = shapes.map((_, index) => index);
  function root(index) {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  }
  for (const [i, { box }] of shapes.entries()) {
    for (let j = i + 1; j < shapes.length && shapes[j].box.minX <= box.maxX + join; j++) {
      if (intersects(box, shapes[j].box, join)) parent[root(j)] = root(i);
    }
  }
  const groups = new Map();
  for (const [i, { id, box }] of shapes.entries()) {
    const key = root(i);
    const existing = groups.get(key);
    if (existing) {
      existing.bounds = combine(existing.bounds, box);
      existing.id = id < existing.id ? id : existing.id;
    } else groups.set(key, { id, bounds: box });
  }
  const merged = [...groups.values()];
  for (let i = 0; i < merged.length; i++) {
    for (let j = i + 1; j < merged.length;) {
      if (!intersects(merged[i].bounds, merged[j].bounds, join)) { j++; continue; }
      merged[i].bounds = combine(merged[i].bounds, merged[j].bounds);
      merged[i].id = [merged[i].id, merged[j].id].sort()[0];
      merged.splice(j, 1);
      j = i + 1;
    }
  }
  return merged.filter(({ bounds }) => width(bounds) >= 700 * drawingScale && height(bounds) >= 700 * drawingScale);
}

function noteRole(text) {
  if (/^reference\b/i.test(text)) return null;
  if (/^(?:(?:first|second|third|fourth|ground|upper|lower|basement|terrace|\d+(?:st|nd|rd|th))\s+)?floor\s+plan(?:\s*\((?:furniture\s+layout|layout)\))?$/i.test(text)) return "plan";
  if (/^(?:(?:existing|proposed|kitchen|floor|ground floor|first floor)\s+)*plan(?:\s+[a-z0-9-]{1,6})?$/i.test(text)) return "plan";
  if (/^(?:elevation|section)\s+[a-z0-9][a-z0-9 -]{0,12}$/i.test(text)) return "elevation";
  return null;
}

function labelScore(box, [x, y], drawingScale) {
  const dx = Math.max(box.minX - x, x - box.maxX, 0);
  const dy = box.minY - y;
  if (dx > 850 * drawingScale || dy > Math.max(900 * drawingScale, height(box) * .28)
      || dy < -Math.min(750 * drawingScale, height(box) * .19)) return Infinity;
  return Math.abs(dy) + dx * 3 + Math.abs((box.minX + box.maxX) / 2 - x) * .015;
}

export function detectFigures(drawing) {
  if (!drawing?.viewBounds) return { figures: [], requiresReview: false };
  // A unit override changes measurements, while figure boundaries still follow the source layout.
  const drawingScale = drawing.sourceUnitFactor ? drawing.units.factor / drawing.sourceUnitFactor : 1;
  const groups = clusters(drawing.paths, drawingScale);
  const notes = drawing.notes ?? [];
  const frames = drawing.paths.filter(path => path.closed && /sheet|border|title/i.test(path.layer))
    .map(pathBounds).filter(box => area(box) > 1_000_000 * drawingScale ** 2).sort((a, b) => area(a) - area(b));
  const matched = new Set();
  const figures = [];
  for (const note of notes) {
    const role = noteRole(note.text);
    if (!role) continue;
    const frame = frames.find(box => containsPoint(box, note.point));
    let best;
    let score = Infinity;
    for (const group of groups) {
      if (matched.has(group) || (frame && !contains(frame, group.bounds, 10 * drawingScale))) continue;
      const next = labelScore(group.bounds, note.point, drawingScale);
      if (next < score) { score = next; best = group; }
    }
    if (!best) continue;
    matched.add(best);
    let bounds = best.bounds;
    if (role === "plan" && /\bfloor plan\b/i.test(note.text)) {
      for (const group of groups) {
        if (matched.has(group) || (frame && !contains(frame, group.bounds, 10 * drawingScale))) continue;
        const candidate = group.bounds;
        const gap = Math.max(candidate.minX - best.bounds.maxX, best.bounds.minX - candidate.maxX);
        const vertical = Math.min(candidate.maxY, best.bounds.maxY) - Math.max(candidate.minY, best.bounds.minY);
        if (gap < 0 || gap > 550 * drawingScale || vertical < .7 * Math.max(height(candidate), height(best.bounds))) continue;
        if (notes.some(other => other !== note && noteRole(other.text)
          && Number.isFinite(labelScore(candidate, other.point, drawingScale)))) continue;
        bounds = combine(bounds, candidate);
        matched.add(group);
      }
    }
    const frameNotes = frame ? notes.filter(other => containsPoint(frame, other.point)) : [];
    const sheet = frameNotes.find(other => /^[A-Z]{1,4}-\d{1,4}$/.test(other.text))?.text;
    const topic = frameNotes.map(other => /^([a-z]+) detail\b/i.exec(other.text)?.[1]?.toLowerCase()).find(Boolean);
    const label = note.text.toLowerCase().replace(/^./, letter => letter.toUpperCase()).replace(/\b[a-z]{1,2}$/i,
      abbreviation => role === "elevation" ? abbreviation.toUpperCase() : abbreviation);
    figures.push({ id: `note:${note.id}`, role, bounds, label: [sheet, label].filter(Boolean).join(" · "), sheet, topic });
  }
  for (const item of drawing.items ?? []) {
    if (!sheetLayer(item.layer) || !/\bplan\b/i.test(item.name.replaceAll("_"," ")) ||
        item.paths.filter(path=>wallLayer(path.layer)).length<4 ||
        figures.some(figure=>contains(figure.bounds,item.bounds,150*drawingScale))) continue;
    figures.push({id:`plan-block:${item.id}`,role:"plan",bounds:item.bounds,
      label:"Floor plan in drawing block",planBlockId:item.id});
  }
  const named = figures.length;
  const details = [...(drawing.items ?? []), ...(drawing.referenceBlocks ?? [])]
    .filter(item => /^dim|^detail/i.test(item.layer ?? "") && item.paths.length >= 20
    && Math.min(width(item.bounds), height(item.bounds)) >= 1000 * drawingScale
    && !figures.some(figure => contains(figure.bounds, item.bounds, 150 * drawingScale)))
    .sort((a, b) => a.bounds.minX - b.bounds.minX);
  for (const [index, item] of details.entries()) {
    const labels = (drawing.annotationNotes ?? []).filter(note => note.kind === "text" && containsPoint(item.bounds, note.point));
    const kitchen = labels.some(note => /^cooking hob\b/i.test(note.text))
      && labels.some(note => /^space for refrigerator\b/i.test(note.text));
    figures.push({ id: `detail:${item.id}`, label: `${kitchen ? "Kitchen plan detail" : "Block detail"} ${index + 1}`,
      bounds: item.bounds, role: "unknown", blockId: item.id });
  }
  const unlabelled = groups.filter(group => !matched.has(group)
    && !figures.some(figure => contains(figure.bounds, group.bounds, 150 * drawingScale)));
  const substantial = unlabelled.filter(({ bounds }) => Math.min(width(bounds), height(bounds)) >= 1200 * drawingScale);
  const detached = substantial.some((a, i) => substantial.slice(i + 1).some(b => !intersects(a.bounds, b.bounds, 1000 * drawingScale)));
  const dense = drawing.paths.filter(path => path.role === "wall").length > 3500;
  const distinctSheets = frames.some((a, i) => frames.slice(i + 1).some(b => !intersects(a, b, 50 * drawingScale)));
  const requiresReview = dense || detached || distinctSheets || named > 1 || details.length > 1
    || (named > 0 && unlabelled.some(group => !intersects(figures[0].bounds, group.bounds, 850 * drawingScale)));
  if (requiresReview) {
    for (const [index, group] of unlabelled.entries()) {
      figures.push({ id: `geometry:${group.id}`, role: "unknown", bounds: group.bounds, label: `Unlabelled view ${index + 1}` });
    }
  }
  return { figures, requiresReview };
}

export function proposedElevations(plan, figures) {
  return figures.filter(view => view.role === "elevation"
    && ((plan.topic && view.topic === plan.topic) || (plan.sheet && view.sheet === plan.sheet)));
}

export function suggestCeiling(drawing, elevations) {
  const options = [];
  for (const figure of elevations) {
    // Vertical dimensions may be drawn immediately outside the elevation outline.
    const ceilingNotes = (drawing?.notes ?? []).filter(note => /ceiling/i.test(note.text) && containsPoint(figure.bounds, note.point, 450));
    const candidates = (drawing?.dimensions ?? []).flatMap(dim => {
      const rise = Math.abs(dim.end[1] - dim.start[1]);
      if (rise < 2100 || rise > 4000 || Math.abs(dim.end[0] - dim.start[0]) > 15 || /structure|slab|parapet/i.test(dim.text)
          || !containsPoint(figure.bounds, dim.start, 450) || !containsPoint(figure.bounds, dim.end, 450)) return [];
      const top = Math.max(dim.start[1], dim.end[1]);
      const delta = Math.min(...ceilingNotes.map(note => Math.abs(note.point[1] - top)), Infinity);
      const explicit = /ceiling/i.test(dim.text);
      if (!explicit && delta > 300) return [];
      return [{ value: Math.round(rise), figure: figure.label, siteCheck: /per site/i.test(dim.text), score: explicit ? -1 : delta }];
    }).sort((a, b) => a.score - b.score);
    if (candidates[0]) options.push(candidates[0]);
  }
  if (!options.length) return { value: defaultCeiling, figure: null, siteCheck: false };
  return options.sort((a, b) => options.filter(other => Math.abs(other.value - b.value) <= 5).length
    - options.filter(other => Math.abs(other.value - a.value) <= 5).length || a.score - b.score)[0];
}

export function scopePlan(drawing, figure) {
  const bounds = figure.bounds;
  const planBlock = figure.planBlockId && drawing.items.find(item=>item.id===figure.planBlockId);
  const paths = drawing.paths.filter(path => !sheetLayer(path.layer) && contains(bounds,pathBounds(path),5));
  if (planBlock) for (const [index,path] of planBlock.paths.entries()) {
    if (sheetLayer(path.layer)) continue;
    paths.push({...path,id:`${planBlock.id}:path:${index}`,role:wallLayer(path.layer)?"wall":"linework"});
  }
  const walls = paths.filter(path => path.role === "wall");
  const items = drawing.items.filter(item => item!==planBlock && contains(bounds,item.bounds,5) && !/^dim/i.test(item.layer??""));
  const geometry = paths.map(pathBounds).concat(items.map(item => item.bounds));
  const combined = geometry.reduce((box, next) => box ? combine(box, next) : next, null);
  const wallBounds = walls.map(pathBounds).reduce((box, next) => box ? combine(box, next) : next, null);
  const annotationNotes=(drawing.annotationNotes ?? []).filter(note=>containsPoint(bounds,note.point));
  const notes=(drawing.notes ?? []).filter(note=>containsPoint(bounds,note.point));
  if (planBlock) {
    const seen=new Set(notes.map(note=>note.id));
    for (const note of annotationNotes) {
      if (note.kind!=="text" || seen.has(note.id)) continue;
      seen.add(note.id);
      notes.push(note);
    }
  }
  return { ...drawing, items, paths, bounds: wallBounds ?? combined, viewBounds: combined,
    referenceBlocks: (drawing.referenceBlocks ?? []).filter(block => contains(bounds, block.bounds, 5)),
    notes, annotationNotes,
    annotationPaths: (drawing.annotationPaths ?? []).filter(path => (path.loops ?? path.lines ?? [path.points])
      .every(points => points.every(point => containsPoint(bounds, point, 5)))),
    dimensions: (drawing.dimensions ?? []).filter(dim => containsPoint(bounds, dim.start, 15) && containsPoint(bounds, dim.end, 15)),
    omissions: (drawing.omissions ?? []).filter(entry => entry.location && containsPoint(bounds, entry.location)),
    approximations: (drawing.approximations ?? []).filter(entry => entry.location && containsPoint(bounds, entry.location)),
    paperSpaceCount: 0 };
}
