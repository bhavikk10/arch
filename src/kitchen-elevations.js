import { elevationProfile, interiorWallFaces, pointOnWall } from "./elevation-assignment.js";
import { kitchenEnvelope, kitchenLayout } from "./kitchen-design.js";

const mm = value => Math.round(value * 10) / 10;
const overlap = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));
const joineryLayer = /sanitary|cabinet|joinery|millwork|casework|kitchen/i;
const defaultUpperDepth = 304.8;

function cabinetLevel(text) {
  const tag = /^\+\s*(\d+)\s*['′]\s*-?\s*(\d+(?:\.\d+)?)?\s*["″]?\s*(?:lvl\.?|level)\s*$/i.exec(text.trim());
  if (!tag || Number(tag[2] ?? 0) >= 12) return null;
  const depth = mm((Number(tag[1]) * 12 + Number(tag[2] ?? 0)) * 25.4);
  return depth >= 150 && depth <= 800 ? depth : null;
}

export function cabinetProjectionDepths(panels, notes) {
  const callouts = notes.flatMap(({ text, point }) => {
    const depth = cabinetLevel(text);
    return depth ? [{ depth, point, text }] : [];
  });
  const result = panels.map(part => {
    const inside = callouts.filter(({ point: [x, y] }) => x > part.from + 4 && x < part.to - 4 && y > part.low + 5 && y < part.high - 5);
    const distinctDepths = new Set(inside.map(note => note.depth));
    return { ...part, depth: distinctDepths.size === 1 ? inside[0].depth : defaultUpperDepth,
      depthBasis: distinctDepths.size === 1 ? "callout" : distinctDepths.size > 1 ? "conflicting callouts" : "assumed",
      depthCallout: distinctDepths.size === 1 ? inside[0].text : null };
  });
  // Adjoining leaves of the same row use a shared note when all notes agree.
  const runs = [];
  for (const part of [...result].sort((a, b) => a.low - b.low || a.high - b.high || a.from - b.from)) {
    const run = runs.at(-1);
    const previous = run?.at(-1);
    if (previous && Math.abs(previous.low - part.low) <= 3 && Math.abs(previous.high - part.high) <= 3 && Math.abs(previous.to - part.from) <= 28) run.push(part);
    else runs.push([part]);
  }
  for (const run of runs) {
    const labelled = run.filter(part => part.depthBasis === "callout");
    if (!labelled.length || run.some(part => part.depthBasis === "conflicting callouts") || new Set(labelled.map(part => part.depth)).size !== 1) continue;
    for (const part of run.filter(part => part.depthBasis === "assumed")) {
      part.depth = labelled[0].depth;
      part.depthBasis = "same row";
      part.depthCallout = labelled[0].depthCallout;
    }
  }
  return result;
}

function axisLines(paths) {
  const rows = [];
  const columns = [];
  for (const { layer, points } of paths) {
    for (const [i, [x, y]] of points.slice(1).entries()) {
      const [a, b] = points[i];
      if (Math.abs(y - b) < 1 && Math.abs(x - a) >= 34) rows.push({ at: mm(y), low: mm(Math.min(a, x)), high: mm(Math.max(a, x)), layer });
      if (Math.abs(x - a) < 1 && Math.abs(y - b) >= 34) columns.push({ at: mm(x), low: mm(Math.min(b, y)), high: mm(Math.max(b, y)), layer });
    }
  }
  return { rows, columns };
}

function distinct(values, gap = 2) {
  return values.sort((a, b) => a - b).filter((value, index, sorted) => !index || value - sorted[index - 1] > gap);
}

const spans = (lines, a, b, fraction = .78) => lines.filter(line => overlap(a, b, line.low, line.high) >= (b - a) * fraction);
const isAbove = (row, low, high) => row.at >= low && row.at <= high;
const roundedKind = text => /cutlery/i.test(text) ? "cutlery drawer" : /vegetable/i.test(text) ? "vegetable drawer"
  : /pot\s*&\s*pan/i.test(text) ? "pot and pan drawer" : /bottle/i.test(text) ? "bottle pull-out" : /trolley/i.test(text) ? "grain trolley" : null;

function joinRails(lines) {
  const rails = [];
  for (const line of [...lines].sort((a, b) => a.at - b.at || a.low - b.low)) {
    const current = rails.at(-1);
    if (current?.at === line.at && line.low <= current.high + 2) current.high = Math.max(current.high, line.high);
    else rails.push({ ...line });
  }
  return rails;
}

export function cabinetEvidence(profile, range) {
  const { rows, columns } = axisLines(profile.sourcePaths);
  const primary = rows.filter(line => joineryLayer.test(line.layer));
  const marked = profile.notes.filter(note => /counter\s*top|worktop/i.test(note.text));
  const counterRows = primary.filter(line => isAbove(line, 700, 1100) && line.high - line.low >= 300
    && marked.some(({ point }) => point[1] >= line.at - 35 && point[1] <= line.at + 115));
  const layers = counterRows.flatMap(high => counterRows.filter(low => high.at - low.at >= 8 && high.at - low.at <= 50
    && overlap(high.low, high.high, low.low, low.high) >= 250).map(low => ({ height: high.at, thickness: mm(high.at - low.at), length: high.high - high.low })));
  layers.sort((a, b) => b.length - a.length);
  const counter = layers[0] ? { height: layers[0].height, thickness: layers[0].thickness } : null;
  const bottom = primary.filter(line => isAbove(line, 45, 250)).sort((a, b) => b.high - b.low - (a.high - a.low))[0];
  const plinth = bottom?.at ?? 95;
  const base = [];
  const upper = [];
  const top = counter ? counter.height - counter.thickness : 820;
  if (counter && range) {
    const [a, b] = range;
    const breaks = distinct([a, b, ...columns.filter(line => joineryLayer.test(line.layer) && line.at > a + 35 && line.at < b - 35
      && overlap(plinth, top, line.low, line.high) > (top - plinth) * .68).map(line => line.at)]);
    for (const [i, from] of breaks.slice(0, -1).entries()) {
      const to = breaks[i + 1];
      if (to - from < 90) continue;
      const rails = spans(primary, from, to).filter(line => isAbove(line, plinth + 70, top - 60));
      const lowerEdges = spans(primary, from, to).filter(line => isAbove(line, 45, plinth)).map(line => line.at);
      const low = lowerEdges.length ? Math.max(...lowerEdges) : plinth;
      const rows = distinct([low, top, ...rails.map(line => line.at)], 30);
      for (const [j, floor] of rows.slice(0, -1).entries()) {
        const high = rows[j + 1];
        const named = profile.notes.filter(({ point }) => point[0] >= from && point[0] <= to && point[1] >= floor && point[1] <= high)
          .map(note => roundedKind(note.text)).find(Boolean);
        base.push({ from, to, low: floor, high, kind: named ?? (rows.length > 2 ? "drawer" : "door") });
      }
    }
  }
  const pillars = columns.filter(line => joineryLayer.test(line.layer) && Math.abs(line.high - profile.ceiling) <= 45
    && line.low < profile.ceiling - 280);
  const continuous = joinRails(primary);
  const supports = distinct([0, profile.width, ...pillars.filter(line => line.at > 2 && line.at < profile.width - 2).map(line => line.at)]);
  for (const [i, from] of supports.slice(0, -1).entries()) {
    const to = supports[i + 1];
    if (to - from < 105 || to - from > 1550) continue;
    if (!pillars.some(line => Math.abs(line.at - from) < 2 || Math.abs(line.at - to) < 2)) continue;
    const rail = spans(continuous, from, to, .85).filter(line => isAbove(line, top + 290, profile.ceiling - 280))
      .find(line => [from, to].every(end => Math.abs(end) < 2 || Math.abs(profile.width - end) < 2
        || pillars.some(pillar => Math.abs(pillar.at - end) < 2 && pillar.low <= line.at + 3)));
    if (rail) {
      const rack = profile.notes.some(({ point, text }) => /plate rack/i.test(text) && point[0] >= from && point[0] <= to && point[1] >= rail.at && point[1] <= profile.ceiling);
      upper.push({ from, to, low: rail.at, high: mm(profile.ceiling), kind: rack ? "plate rack cupboard" : "upper cupboard" });
    }
  }
  const shelfRows = rows.filter(line => /^dim/i.test(line.layer));
  return { counter, plinth, base, upper, primary, rows, columns, shelfRows };
}

function locateUnit(unit, wall) {
  const index = wall.side === "left" || wall.side === "right" ? 1 : 0;
  const bounds = unit.bounds ?? unit;
  const pair = index === 0 ? [bounds.minX, bounds.maxX] : [bounds.minY, bounds.maxY];
  const sign = Math.sign(wall.end[index] - wall.start[index]);
  return pair.map(value => (value - wall.start[index]) * sign).sort((a, b) => a - b);
}

function orient(profile, flipped) {
  if (!flipped) return profile;
  const mirror = ([x, y]) => [profile.width - x, y];
  return { ...profile, notes: profile.notes.map(note => ({ ...note, point: mirror(note.point) })),
    sourcePaths: profile.sourcePaths.map(path => ({ ...path, points: path.points.map(mirror) })) };
}

function alignToPlan(profile, wall, layout) {
  const tolerance = wall.width - profile.width;
  const centered = tolerance / 2;
  const fridge = layout?.tallUnits.find(unit => unit.side === wall.side && unit.kind === "fridge");
  const note = profile.notes.find(note => /space for (?:a )?(?:refrigerator|fridge)/i.test(note.text));
  if (!fridge || !note) return centered;
  const [from, to] = locateUnit(fridge, wall);
  const bay = axisLines(profile.sourcePaths).rows.filter(line => joineryLayer.test(line.layer)
    && line.at > 1600 && line.at < profile.ceiling - 200 && note.point[0] > line.low && note.point[0] < line.high
    && Math.abs(line.high - line.low - to + from) < 90).sort((a, b) => b.at - a.at)[0];
  if (!bay) return centered;
  return [centered, 0, tolerance].sort((a, b) => Math.abs(bay.low + a - from) - Math.abs(bay.low + b - from))[0];
}

export function kitchenElevationOffset(drawing, profile, wall, flipped) {
  return alignToPlan(orient(profile, flipped), wall, kitchenLayout(drawing, kitchenEnvelope(drawing)));
}

export function readKitchenElevations(full, drawing, figures, assignments, layout, openings = []) {
  const walls = {};
  const windowReviews = {};
  const issues = [];
  if (!full || !layout) return { walls, tall: {}, windowReviews, issues };
  const tall = {};
  for (const wall of interiorWallFaces(drawing)) {
    const assignment = assignments[wall.id];
    const figure = figures.find(view => view.id === assignment?.viewId && view.role === "elevation");
    const run = [...layout.runs, layout.topRun].find(run => run?.side === wall.side);
    if (!figure || !run) continue;
    const profile = orient(elevationProfile(full, figure), assignment.flipped);
    if (Math.abs(wall.width - profile.width) > Math.max(180, wall.width * .08)) {
      issues.push(`${figure.label} does not match the ${Math.round(wall.width)} mm wall span.`);
      continue;
    }
    const offset = alignToPlan(profile, wall, layout);
    const units = layout.tallUnits.filter(unit => unit.side === wall.side);
    const frontRun = wall.side !== "top" && layout.topRun ? { ...run, maxY: Math.min(run.maxY, layout.topRun.minY) } : run;
    const bounds = locateUnit(frontRun, wall).map(value => mm(value - offset));
    const evidence = cabinetEvidence(profile, bounds);
    if (!evidence.counter && !evidence.upper.length) {
      issues.push(`No cabinet divisions could be read from ${figure.label}.`);
      continue;
    }
    const axis = wall.side === "left" || wall.side === "right" ? 1 : 0;
    const project = value => pointOnWall(wall, value + offset)[axis];
    const convert = panel => {
      const [from, to] = [project(panel.from), project(panel.to)].sort((a, b) => a - b);
      return { ...panel, from, to, id: `${wall.id}:${figure.id}:${panel.kind}:${[panel.from, panel.to, panel.low, panel.high].map(mm).join(":")}`,
        source: figure.label };
    };
    for (const unit of units) {
      const [a, b] = locateUnit(unit, wall).map(value => value - offset);
      const top = spans(evidence.primary, a, b).filter(line => isAbove(line, 1550, profile.ceiling - 260)).sort((a, b) => b.at - a.at)[0]?.at;
      if (!top) continue;
      const shelves = distinct(spans(evidence.shelfRows, a, b, .75).filter(row => isAbove(row, 260, top - 85)).map(row => row.at), 26);
      const [face] = cabinetProjectionDepths([{ from: a, to: b, low: 150, high: top }], profile.notes);
      tall[unit.kind] = { top, shelves, ...(face.depthBasis === "callout" && { depth: face.depth, depthBasis: face.depthBasis }) };
      if (face.depthBasis === "callout" && face.depth + layout.depth + 1000 > layout.envelope.maxX - layout.envelope.minX) {
        issues.push(`${figure.label} shows a ${face.depth} mm ${unit.kind} depth that needs a clearance review.`);
      }
    }
    const microwave = profile.notes.find(note => /space for\s+micro.?wave/i.test(note.text));
    const niches = microwave ? evidence.primary.filter(line => line.low <= microwave.point[0] && line.high >= microwave.point[0]
      && line.high - line.low >= 360 && line.high - line.low <= 900 && Math.abs(line.at - microwave.point[1]) < 400) : [];
    const lower = niches.filter(line => line.at < microwave.point[1]).sort((a, b) => b.at - a.at)[0];
    const higher = niches.filter(line => line.at > microwave.point[1]).sort((a, b) => a.at - b.at)[0];
    const upper = cabinetProjectionDepths(evidence.upper, profile.notes);
    const aboveNiche = lower && higher && upper.find(part => Math.abs(part.low - higher.at) < 3
      && overlap(part.from, part.to, lower.low, lower.high) > (lower.high - lower.low) * .86);
    const niche = lower && higher && higher.at - lower.at >= 250 ? convert({ from: lower.low, to: lower.high, low: lower.at, high: higher.at,
      kind: "microwave niche", depth: aboveNiche?.depth ?? defaultUpperDepth }) : null;
    const raised = niche && evidence.counter ? spans(evidence.primary, lower.low, lower.high).filter(line =>
      isAbove(line, evidence.counter.height + 90, lower.at - 8)).sort((a, b) => b.at - a.at)[0] : null;
    const raisedFront = raised ? convert(cabinetProjectionDepths([{ from: lower.low, to: lower.high, low: evidence.counter.height,
      high: raised.at, kind: "vegetable drawer" }], profile.notes)[0]) : null;
    const addCornerShelves = (drawing.notes ?? []).some(note => /\bcorner shelves\b/i.test(note.text))
      && profile.notes.some(note => /\bwindow\b/i.test(note.text));
    const cornerShelves = [];
    if (addCornerShelves) for (const edge of [0, profile.width]) {
      const rows = evidence.rows.filter(row => /wall/i.test(row.layer) && isAbove(row, 1300, profile.ceiling - 40)
        && row.high - row.low >= 160 && row.high - row.low <= 380 && Math.min(Math.abs(row.low - edge), Math.abs(row.high - edge)) < 30);
      for (const level of distinct(rows.map(line => line.at), 25)) {
        const rail = rows.find(line => line.at === level);
        cornerShelves.push(convert({ from: rail.low, to: rail.high, low: level, high: level + 19, kind: "corner shelf" }));
      }
    }
    const windowNotes = profile.notes.filter(note => /^window\b/i.test(note.text));
    for (const opening of openings.filter(entry => entry.kind === "window")) {
      const pair = axis === 0 ? [opening.bounds.minY, opening.bounds.maxY] : [opening.bounds.minX, opening.bounds.maxX];
      if (Math.min(...pair.map(value => Math.abs(value - wall.start[1 - axis]))) > 35) continue;
      const [a, b] = locateUnit(opening, wall).map(value => value - offset);
      const inWindow = line => windowNotes.some(({ point }) => point[0] >= a - 22 && point[0] <= b + 22
        && point[1] >= line.low && point[1] <= line.high);
      const posts = evidence.columns.filter(line => joineryLayer.test(line.layer) && line.high - line.low > 400 && inWindow(line));
      const left = posts.find(line => Math.abs(line.at - a) <= 30);
      const right = left && posts.find(line => Math.abs(line.at - b) <= 30 && Math.abs(line.low - left.low) <= 3 && Math.abs(line.high - left.high) <= 3);
      if (!right || ![left.low, left.high].every(y => spans(evidence.primary, a, b, .88).some(line => Math.abs(line.at - y) < 3))) continue;
      windowReviews[opening.id] = { sill: left.low, height: mm(left.high - left.low), confirmed: true, source: figure.label };
    }
    walls[wall.side] = { figure: figure.label, counter: evidence.counter, plinth: evidence.plinth,
      base: evidence.base.map(convert), upper: upper.map(convert), niche, raisedFront, cornerShelves };
  }
  const counters = Object.values(walls).flatMap(wall => wall.counter ? [wall.counter] : []);
  const counter = counters.length && counters.every(item => Math.abs(item.height - counters[0].height) <= 5) ? counters[0] : null;
  return { walls, counter, tall, windowReviews, issues };
}
