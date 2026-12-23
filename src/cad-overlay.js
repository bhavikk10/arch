const rad = Math.PI / 180;
const fullTurn = Math.PI * 2;
const xy = point => point && Number.isFinite(point.x) && Number.isFinite(point.y);

function cadText(value) {
  return value.replace(/\\P/g, "\n")
    .replace(/\\S([^;]+);/g, (_, fraction) => fraction.replace(/[#^]/g, "/"))
    .replace(/\\U\+([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[pFfHhWwQqAaCcTt][^;]*;|\\[LlOoKk]|[{}]/g, "")
    .replace(/%%[dcp]/gi, code => ({ d: "°", c: "⌀", p: "±" })[code.at(-1).toLowerCase()])
    .replace(/\\~/g, " ").split("\n").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
}

export function noteFrom(entity, project, kind = "text") {
  if (typeof entity.text !== "string") return null;
  const multiline = entity.type === "MTEXT";
  const alignment = entity.halign ?? 0;
  const valign = entity.valign ?? 0;
  const anchor = multiline ? entity.position
    : (alignment || valign) && xy(entity.endPoint) ? entity.endPoint : entity.startPoint;
  if (!xy(anchor)) return null;
  const lines = cadText(entity.text.slice(0, 2500));
  if (!lines.length) return null;
  const height = entity.height ?? entity.textHeight ?? 2.5;
  const direction = entity.directionVector;
  const angle = xy(direction) ? Math.atan2(direction.y, direction.x) : (entity.rotation || 0) * rad;
  const point = project(anchor.x, anchor.y);
  const axis = project(anchor.x + Math.cos(angle), anchor.y + Math.sin(angle));
  const scale = Math.hypot(axis[0] - point[0], axis[1] - point[1]);
  const attachment = Math.max(1, Math.min(9, entity.attachmentPoint ?? 1)) - 1;
  return { id: entity.handle, lines, text: lines.join(" "), point, kind, layer: entity.layer,
    height: Number.isFinite(height) && height > 0 ? height * scale : 35,
    width: multiline && entity.width > 0 ? entity.width * scale : null,
    angle: Math.atan2(axis[1] - point[1], axis[0] - point[0]),
    align: multiline ? ["left", "center", "right"][attachment % 3] : ([1, 4].includes(alignment) ? "center" : alignment === 2 ? "right" : "left"),
    baseline: multiline ? ["top", "middle", "bottom"][Math.floor(attachment / 3)] : (["alphabetic", "bottom", "middle", "top"][valign] ?? "alphabetic") };
}

function vertices(groups, xCode, yCode) {
  const points = [];
  let x;
  for (const [code, value] of groups) {
    if (code === xCode) x = Number(value);
    if (code === yCode && Number.isFinite(x) && Number.isFinite(Number(value))) {
      points.push([x, Number(value)]);
      x = undefined;
    }
  }
  return points;
}

function multilineRails(groups, tags, points) {
  const miters = vertices(groups, 13, 23);
  const count = Number(tags.get(73));
  if (miters.length !== points.length || !Number.isInteger(count) || count < 1 || count > 25) return null;
  const elements = [];
  let element;
  for (const [code, value] of groups) {
    if (code === 74) {
      if (Number(value) !== 2) return null;
      element = [];
      elements.push(element);
    } else if (code === 41 && element) element.push(Number(value));
  }
  if (elements.length !== count * points.length || elements.some(pair => pair.length !== 2
    || !Number.isFinite(pair[0]) || Math.abs(pair[1]) > 1e-9)) return null;
  return Array.from({ length: count }, (_, i) => points.map(([x, y], j) => {
    const offset = elements[j * count + i][0];
    return [x + miters[j][0] * offset, y + miters[j][1] * offset];
  }));
}

function boundaryLoops(groups) {
  const loops = [];
  for (let index = 0; index < groups.length; index++) {
    if (groups[index][0] !== 92) continue;
    const flags = Number(groups[index][1]);
    let end = index + 1;
    while (end < groups.length && ![92, 75].includes(groups[end][0])) end++;
    const boundary = groups.slice(index + 1, end);
    const count = Number(boundary.find(([code]) => code === 93)?.[1]);
    if (!Number.isInteger(count) || count < 1 || count > 6000) return null;
    if (flags & 2) {
      if (boundary.some(([code, value]) => code === 42 && Number(value) !== 0)) return null;
      const path = vertices(boundary, 10, 20).slice(0, count);
      if (path.length !== count || count < 3) return null;
      loops.push(path);
    } else {
      const edges = [];
      for (const group of boundary) {
        if (group[0] === 72) edges.push([group]);
        else if (edges.length) edges.at(-1).push(group);
      }
      if (edges.length !== count) return null;
      const points = [];
      for (const edge of edges) {
        const tags = new Map(edge);
        const type = Number(tags.get(72));
        const [center] = vertices(edge, 10, 20);
        if (!center) return null;
        if (type === 1) {
          const [finish] = vertices(edge, 11, 21);
          if (!finish) return null;
          points.push(center, finish);
        } else if (type === 2) {
          const radius = Number(tags.get(40));
          const start = Number(tags.get(50)) * rad;
          const endAngle = Number(tags.get(51)) * rad;
          const sign = tags.get(73) === "0" ? -1 : 1;
          const span = ((sign * (endAngle - start) % fullTurn + fullTurn) % fullTurn) || fullTurn;
          if (![radius, start, span].every(Number.isFinite) || radius <= 0) return null;
          const steps = Math.ceil(span / (Math.PI / 24));
          for (let step = 0; step <= steps; step++) {
            const angle = start + sign * span * step / steps;
            points.push([center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)]);
          }
        } else return null;
      }
      if (points.length < 3) return null;
      loops.push(points);
    }
    index = end - 1;
  }
  return loops.length ? loops : null;
}

export function rawGraphic(record, project, layer) {
  const { type, tags, groups = [] } = record;
  const id = tags.get(5);
  if (type === "LEADER" || type === "MLINE") {
    const points = type === "LEADER" ? vertices(groups, 10, 20) : vertices(groups, 11, 21);
    if (points.length < 2) return null;
    const rails = type === "MLINE" ? multilineRails(groups, tags, points) : null;
    return { id, layer, points: points.map(point => project(...point)), kind: type === "LEADER" ? "leader" : "multiline",
      lines: rails?.map(line => line.map(point => project(...point))), closed: type === "MLINE" && Boolean(Number(tags.get(71)) & 2) };
  }
  if (type === "HATCH") {
    const paths = boundaryLoops(groups);
    if (!paths) return null;
    return { id, layer, kind: "hatch", loops: paths.map(points => points.map(point => project(...point))),
      solid: Number(tags.get(70)) === 1 };
  }
  if (type === "IMAGE") {
    const [x, y, ux, uy, vx, vy, wide, tall] = [10, 20, 11, 21, 12, 22, 13, 23].map(code => Number(tags.get(code)));
    if (![x, y, ux, uy, vx, vy, wide, tall].every(Number.isFinite) || wide <= 0 || tall <= 0) return null;
    let pixels = [[0, 0], [wide, 0], [wide, tall], [0, tall]];
    if (tags.get(280) === "1") {
      const clipping = vertices(groups, 14, 24);
      if (tags.get(71) === "1" && clipping.length === 2) {
        const [[a, b], [c, d]] = clipping;
        pixels = [[a, b], [c, b], [c, d], [a, d]];
      } else if (tags.get(71) === "2" && clipping.length >= 3) pixels = clipping;
    }
    return { id, kind: "image-frame", layer, closed: true,
      points: pixels.map(([u, v]) => project(x + u * ux + v * vx, y + u * uy + v * vy)) };
  }
  return null;
}

export function basicDimension(entity, project) {
  const start = entity.linearOrAngularPoint1;
  const end = entity.linearOrAngularPoint2;
  const anchor = entity.anchorPoint;
  if (![0, 1].includes(entity.dimensionType & 7) || !xy(start) || !xy(end) || !xy(anchor)) return null;
  const axisAngle = (entity.dimensionType & 7) === 0 ? (entity.angle ?? 0) * rad : Math.atan2(end.y - start.y, end.x - start.x);
  const dx = Math.cos(axisAngle);
  const dy = Math.sin(axisAngle);
  const along = point => (point.x - anchor.x) * dx + (point.y - anchor.y) * dy;
  const at = point => [anchor.x + along(point) * dx, anchor.y + along(point) * dy];
  const left = at(start);
  const right = at(end);
  const label = entity.middleOfText;
  const measured = Math.abs(along(end) - along(start));
  const number = String(Number((entity.actualMeasurement > 0 ? entity.actualMeasurement : measured).toFixed(3)));
  const text = (entity.text?.trim() || "<>").replace(/<>/g, number);
  const position = xy(label) ? label : { x: (left[0] + right[0]) / 2, y: (left[1] + right[1]) / 2 };
  const height = Math.min(25, Math.max(.25, measured * .036));
  return { note: noteFrom({ ...entity, type: "MTEXT", text, position, height, attachmentPoint: 5,
    rotation: axisAngle / rad }, project, "dimension"), edges: [[[start.x, start.y], left], [[end.x, end.y], right], [left, right]]
    .map(points => points.map(point => project(...point))) };
}
