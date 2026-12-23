import { pointOnWall } from "./elevation-assignment.js";
import { openingHeightIssue } from "./openings.js";

const palette = {
  paper: "#f7f9f6", grid: "#e8eee8", gridMajor: "#dae4dc", wall: "#284039",
  outline: "#557467", furniture: "#dce8de", selected: "#24714f", selectionFill: "#b9dfbd",
  dim: "#61766d", accent: "#879d92"
};

function includesPoint(points, x, y) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

export function createPlan(canvas, onSelect) {
  const ctx = canvas.getContext("2d");
  let drawing;
  let selected;
  let markers = new Map();
  let openings = [];
  let openingReviews = {};
  let wallHeight = 2700;
  let zoom = 1;
  let pan = [0, 0];
  let size;
  let transform;
  let pointer;
  let regions = [];
  let selectedRegion;
  let wallReview = { faces: [] };
  let lightingFixtures = [];
  let lightingSelection = new Set();
  let lightingEnvironment;
  let lightingAim;
  let lightingPins = [];

  function stroke(points, { color, width = 1, fill, closed }) {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (const point of points.slice(1)) ctx.lineTo(...point);
    if (closed) ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  function drawGrid(w, h) {
    ctx.fillStyle = palette.paper;
    ctx.fillRect(0, 0, w, h);
    const step = 20;
    for (let x = 0; x < w; x += step) {
      stroke([[x + .5, 0], [x + .5, h]], { color: x % 100 === 0 ? palette.gridMajor : palette.grid });
    }
    for (let y = 0; y < h; y += step) {
      stroke([[0, y + .5], [w, y + .5]], { color: y % 100 === 0 ? palette.gridMajor : palette.grid });
    }
  }

  function dimension(start, end, text, vertical) {
    const [x1, y1] = start;
    const [x2, y2] = end;
    stroke([start, end], { color: palette.accent });
    for (const [x, y] of [start, end]) {
      stroke([[x - 3, y + 3], [x + 3, y - 3]], { color: palette.accent });
    }
    ctx.save();
    ctx.translate((x1 + x2) / 2, (y1 + y2) / 2);
    if (vertical) ctx.rotate(-Math.PI / 2);
    ctx.font = "11px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillStyle = palette.dim;
    ctx.fillText(text, 0, -6);
    ctx.restore();
  }

  function drawCadLabels(project, scale, width, height) {
    let count = 0;
    for (const note of drawing.annotationNotes ?? []) {
      const [x, y] = project(note.point);
      if (x < -80 || y < -80 || x > width + 80 || y > height + 80) continue;
      const named = /^(?:existing floor plan|kitchen detail|elevation\s\w+|bedroom[- ]\d|kitchen\s\d|living room|toilet[- ]\d|(?:plan|balcony|staircase|lift|shaft)$)/i.test(note.text);
      const size = note.height * scale;
      if (size < 4.2 && !named) continue;
      const fontSize = Math.max(named ? 8 : 5.5, Math.min(62, size * 1.23));
      const lineHeight = fontSize * 1.12;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-note.angle);
      ctx.font = `${named ? 650 : 450} ${fontSize}px system-ui, sans-serif`;
      const wrap = note.width * scale;
      const lines = note.lines.flatMap(line => {
        if (wrap < fontSize * 3 || ctx.measureText(line).width < wrap) return [line];
        const rows = [""];
        for (const word of line.split(" ")) {
          const previous = rows.at(-1);
          const next = previous ? `${previous} ${word}` : word;
          if (previous && ctx.measureText(next).width > wrap) rows.push(word);
          else rows[rows.length - 1] = next;
        }
        return rows;
      });
      const verticalShift = note.baseline === "middle" ? (lines.length - 1) / 2
        : ["bottom", "alphabetic"].includes(note.baseline) ? lines.length - 1 : 0;
      ctx.fillStyle = note.kind === "dimension" ? "#415852" : "#252f2c";
      ctx.textAlign = note.align;
      ctx.textBaseline = note.baseline;
      for (const [index, line] of lines.entries()) ctx.fillText(line, 0, (index - verticalShift) * lineHeight);
      ctx.restore();
      count++;
    }
    canvas.dataset.cadLabels = String(count);
  }

  function draw() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (!size || size[0] !== w || size[1] !== h || size[2] !== ratio) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      size = [w, h, ratio];
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    drawGrid(w, h);
    const bounds = drawing?.viewBounds;
    transform = undefined;
    lightingPins = [];
    if (!bounds) {
      ctx.font = "14px system-ui, sans-serif";
      ctx.fillStyle = palette.dim;
      ctx.textAlign = "center";
      ctx.fillText(drawing ? "No supported model-space geometry" : "Open a CAD file to see the plan", w / 2, h / 2);
      return;
    }
    const width = bounds.maxX - bounds.minX;
    const height = bounds.maxY - bounds.minY;
    const margin = w < 500 ? 35 : 60;
    const scale = Math.min(Math.max(120, w - 2 * margin) / Math.max(1, width),
      Math.max(120, h - 2 * margin) / Math.max(1, height)) * zoom;
    const centerX = (bounds.maxX + bounds.minX) / 2;
    const centerY = (bounds.maxY + bounds.minY) / 2;
    const left = w / 2 + pan[0];
    const top = h / 2 + pan[1];
    const project = ([x, y]) => [left + (x - centerX) * scale, top - (y - centerY) * scale];
    transform = { left, top, scale, centerX, centerY };

    for (const path of drawing.annotationPaths ?? []) {
      if (!path.loops) continue;
      ctx.beginPath();
      for (const loop of path.loops) {
        ctx.moveTo(...project(loop[0]));
        for (const point of loop.slice(1)) ctx.lineTo(...project(point));
        ctx.closePath();
      }
      if (path.solid) {
        ctx.fillStyle = "#71847b35";
        ctx.fill("evenodd");
      } else {
        ctx.lineWidth = .55;
        ctx.strokeStyle = "#778e7d";
        ctx.stroke();
      }
    }

    for (const path of drawing.paths) {
      const wall = path.role === "wall";
      let color = wall ? palette.wall : palette.outline;
      if (!wall && /glaz|window/i.test(path.layer)) color = "#6597a2";
      stroke(path.points.map(project), {
        color, width: wall ? 1.5 : 1, fill: wall && path.closed ? palette.wall : undefined,
        closed: path.closed
      });
    }
    for (const path of drawing.annotationPaths ?? []) {
      if (!path.points) continue;
      ctx.save();
      if (path.kind === "image-frame") ctx.setLineDash([4, 3]);
      for (const line of path.lines ?? [path.points]) {
        stroke(line.map(project), { color: path.kind === "multiline" ? "#577f8a" : "#64796d", width: .65, closed: path.closed });
      }
      if (path.kind === "image-frame") {
        const corners = path.points.map(project);
        const average = i => corners.reduce((sum, corner) => sum + corner[i], 0) / corners.length;
        const width = Math.max(...corners.map(point => point[0])) - Math.min(...corners.map(point => point[0]));
        if (width > 58) {
          ctx.font = "9px system-ui";
          ctx.textAlign = "center";
          ctx.fillStyle = "#65766e";
          ctx.fillText("Image reference", average(0), average(1));
        }
      }
      ctx.restore();
    }

    for (const { bounds: box, id, index, role, marker, point } of regions) {
      const [x, y] = project([box.minX, box.maxY]);
      const [right, bottom] = project([box.maxX, box.minY]);
      ctx.save();
      const color = role === "elevation" ? "#27687d" : role === "plan" ? "#276e4a" : "#866437";
      ctx.strokeStyle = color;
      ctx.fillStyle = id === selectedRegion ? "#579b7340" : "#e1ece73b";
      ctx.lineWidth = id === selectedRegion ? 2.5 : 1.4;
      ctx.setLineDash([5, 3]);
      if (!marker || id === selectedRegion) {
        ctx.fillRect(x, y, right - x, bottom - y);
        ctx.strokeRect(x, y, right - x, bottom - y);
      }
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      const [pinX, pinY] = point ? project(point) : [x, y];
      const badgeX = marker ? pinX - 21 : x;
      const badgeY = marker ? pinY - 13 : y;
      const badgeWidth = marker ? 20 : 24;
      ctx.fillRect(badgeX, badgeY, badgeWidth, 17);
      ctx.font = "bold 11px system-ui";
      ctx.textAlign = "center";
      ctx.fillStyle = "#fff";
      ctx.fillText(String(index), badgeX + badgeWidth / 2, badgeY + 12);
      ctx.restore();
    }

    for (const opening of openings) {
      const { minX, minY, maxX, maxY } = opening.bounds;
      const [x, y] = project([(minX + maxX) / 2, (minY + maxY) / 2]);
      const color = opening.kind === "door" ? "#906136" : "#326a80";
      const active = opening.id === selected;
      ctx.save();
      const review = openingReviews[opening.id];
      if (!review?.confirmed || openingHeightIssue(opening, review, wallHeight)) ctx.setLineDash([4, 3]);
      stroke([[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]].map(project), {
        color, width: active ? 2.3 : 1.4, closed: true, fill: active ? "#f2e0ae90" : undefined
      });
      ctx.restore();
      if (active) {
        const name = opening.kind === "door" ? "Door" : "Window";
        ctx.font = "bold 10px system-ui, sans-serif";
        const labelWidth = ctx.measureText(name).width + 10;
        ctx.fillStyle = color;
        ctx.fillRect(x - labelWidth / 2, y - 8, labelWidth, 16);
        ctx.textAlign = "center";
        ctx.fillStyle = "#fff";
        ctx.fillText(name, x, y + 3.5);
      }
    }

    const selectedItem = drawing.items.find(item => item.id === selected);
    for (const item of drawing.items) if (item !== selectedItem) drawItem(item, false);
    if (selectedItem) drawItem(selectedItem, true);

    function drawItem(item, active) {
      const marker = markers.get(item.id);
      for (const [index, path] of item.paths.entries()) {
        stroke(path.points.map(project), {
          color: marker?.stroke ?? (active ? palette.selected : palette.outline),
          width: active ? 2.5 : marker ? 1.8 : 1,
          fill: path.closed && index === 0 ? (marker?.fill ?? (active ? palette.selectionFill : palette.furniture)) : undefined,
          closed: path.closed
        });
      }
      const box = item.bounds;
      const [x, y] = project([(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2]);
      if (active && (box.maxX - box.minX) * scale > 25) {
        ctx.font = "bold 10px Consolas, monospace";
        const labelWidth = ctx.measureText(item.id).width + 10;
        ctx.fillStyle = marker?.stroke ?? "#246145";
        ctx.fillRect(x - labelWidth / 2, y - 8, labelWidth, 16);
        ctx.textAlign = "center";
        ctx.fillStyle = "#fff";
        ctx.fillText(item.id, x, y + 3.5);
      }
    }

    for (const face of wallReview.faces) {
      for (const range of face.ranges) {
        stroke(range.map(along => project(pointOnWall(face, along))), {
          color: face === wallReview.wall ? "#218257" : "#4b927940", width: face === wallReview.wall ? 5 : 2
        });
      }
    }
    drawCadLabels(project, scale, w, h);
    drawLighting(project);
    if (zoom === 1 && pan.every(value => value === 0) && !(drawing.annotationNotes?.length > 20)) {
      const box = drawing.bounds;
      const [a, b] = project([box.minX, box.maxY]);
      const [c, d] = project([box.maxX, box.minY]);
      if (c > a) dimension([a, b - 20], [c, b - 20], Math.round(box.maxX - box.minX).toLocaleString("en-IN") + " mm", false);
      if (d > b) dimension([a - 18, b], [a - 18, d], Math.round(box.maxY - box.minY).toLocaleString("en-IN") + " mm", true);
    }
  }

  function drawLighting(project) {
    const clusters = [];
    for (const fixture of lightingFixtures) {
      if (!fixture.position) continue;
      const base = project(fixture.position);
      const cluster = clusters.find(({point})=>Math.hypot(point[0]-base[0],point[1]-base[1])<18);
      if (cluster) cluster.items.push({fixture,base});
      else clusters.push({point:base,items:[{fixture,base}]});
    }
    ctx.save();
    for (const {items} of clusters) for (const [index,{fixture,base}] of items.entries()) {
      const x = base[0]+(index-(items.length-1)/2)*24;
      const y = base[1];
      const active = lightingSelection.has(fixture.id);
      const color = active ? "#925527" : "#614a32";
      if (x !== base[0]) stroke([base,[x,y]],{color,width:1});
      if (active && fixture.direction) {
        const [dx,,dz] = fixture.direction, angle = (fixture.angle ?? 0)*Math.PI/180;
        const east = dx*Math.cos(angle)+dz*Math.sin(angle), south = -dx*Math.sin(angle)+dz*Math.cos(angle);
        if (Math.hypot(east,south)>.03) {
          ctx.setLineDash([4,3]);
          stroke([[x,y],[x+east*56,y+south*56]],{color,width:1.6});
          ctx.setLineDash([]);
        }
      }
      ctx.beginPath();
      ctx.arc(x,y,9,0,Math.PI*2);
      ctx.fillStyle = active ? "#ffd397" : "#fff0d8";
      ctx.fill();
      ctx.lineWidth = active ? 2.2 : 1.3;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.font = "bold 9px system-ui";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = color;
      ctx.fillText(items.length>1 ? String(index+1) : "L",x,y);
      lightingPins.push({id:fixture.id,x,y});
    }
    const azimuth = Number(lightingEnvironment?.azimuth);
    if (Number.isFinite(azimuth) && lightingFixtures.length) {
      const x = canvas.clientWidth-40, y = 44;
      const a = azimuth*Math.PI/180;
      const tip = [x+Math.sin(a)*17,y-Math.cos(a)*17];
      ctx.beginPath(); ctx.arc(x,y,23,0,Math.PI*2);
      ctx.fillStyle = "#fff9ed"; ctx.fill();
      stroke([[x,y],tip],{color:"#a46323",width:2});
      ctx.beginPath();ctx.arc(...tip,3,0,Math.PI*2);ctx.fillStyle="#a46323";ctx.fill();
      ctx.fillStyle="#614a32";ctx.fillText("Sun",x,y+15);
    }
    ctx.restore();
  }

  function setZoom(factor) {
    zoom = Math.max(.35, Math.min(8, zoom * factor));
    draw();
  }

  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !transform || pointer) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, pan, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (event.pointerId !== pointer?.id) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (Math.hypot(dx, dy) < 5 && !pointer.moved) return;
    pointer.moved = true;
    pan = [pointer.pan[0] + dx, pointer.pan[1] + dy];
    draw();
  });
  canvas.addEventListener("pointerup", event => {
    if (event.pointerId !== pointer?.id) return;
    const moved = pointer.moved;
    pointer = undefined;
    if (moved || !transform) return;
    const rect = canvas.getBoundingClientRect();
    const { left, top, scale, centerX, centerY } = transform;
    const x = centerX + (event.clientX - rect.left - left) / scale;
    const y = centerY - (event.clientY - rect.top - top) / scale;
    if (lightingAim) { lightingAim([x,y]); return; }
    const pin = lightingPins.find(pin=>Math.hypot(pin.x-(event.clientX-rect.left),pin.y-(event.clientY-rect.top))<=11);
    if (pin) {
      onSelect(pin.id,{additive:event.shiftKey || event.altKey || event.ctrlKey || event.metaKey});
      return;
    }
    const marker = regions.find(region => region.point && Math.abs(region.point[0] - x) * scale <= 23 &&
      Math.abs(region.point[1] - y) * scale <= 15);
    const region = marker ?? regions.findLast(({ bounds }) => x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY);
    if (region) { onSelect(region.id); return; }
    const wall = wallReview.faces.find(face => {
      const axis = face.start[0] === face.end[0] ? 1 : 0;
      const point = [x, y];
      const along = (point[axis] - face.start[axis]) * Math.sign(face.end[axis] - face.start[axis]);
      return Math.abs(point[1 - axis] - face.start[1 - axis]) * scale <= 8
        && face.ranges.some(([a, b]) => along >= a && along <= b);
    });
    if (wall) { onSelect(wall.id); return; }
    const pad = 4 / scale;
    const opening = openings.find(({ bounds }) =>
      x >= bounds.minX - pad && x <= bounds.maxX + pad && y >= bounds.minY - pad && y <= bounds.maxY + pad);
    if (opening) {
      onSelect(opening.id);
      return;
    }
    const candidates = drawing.items.filter(({ bounds }) =>
      x >= bounds.minX - pad && x <= bounds.maxX + pad && y >= bounds.minY - pad && y <= bounds.maxY + pad);
    const hit = candidates.findLast(item => item.paths.some(path => path.closed && includesPoint(path.points, x, y)))
      ?? candidates.at(-1);
    if (hit) onSelect(hit.id);
  });
  canvas.addEventListener("pointercancel", () => { pointer = undefined; });
  canvas.addEventListener("wheel", event => {
    if (!transform) return;
    event.preventDefault();
    setZoom(event.deltaY < 0 ? 1.12 : 1 / 1.12);
  }, { passive: false });
  new ResizeObserver(draw).observe(canvas);

  return {
    setLightingFixtures(fixtures = [], ids = [], environment) {
      lightingFixtures = fixtures;
      lightingSelection = new Set(ids);
      lightingEnvironment = environment;
      draw();
    },
    setLightingAim(callback) {
      lightingAim = callback;
      canvas.style.cursor = callback ? "crosshair" : "";
    },
    setWallReview(review) { wallReview = review; canvas.dataset.wallFace = review.wall?.id ?? ""; draw(); },
    setRegions(next, id) { regions = next; selectedRegion = id; draw(); },
    fitRegion(bounds) {
      if (!transform) return;
      const { centerX, centerY, scale } = transform;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const initialScale = scale / zoom;
      const inset = Math.min(150, Math.round(Math.min(w, h) * .2));
      zoom = Math.min(12, Math.max(.35, Math.min((w - inset) / Math.max(1, bounds.maxX - bounds.minX),
        (h - inset) / Math.max(1, bounds.maxY - bounds.minY)) / initialScale));
      pan = [(centerX - (bounds.minX + bounds.maxX) / 2) * initialScale * zoom,
        ((bounds.minY + bounds.maxY) / 2 - centerY) * initialScale * zoom];
      draw();
    },
    pointAt(clientX, clientY) {
      if (!transform) return null;
      const rect = canvas.getBoundingClientRect();
      const { left, top, scale, centerX, centerY } = transform;
      return [centerX + (clientX - rect.left - left) / scale, centerY - (clientY - rect.top - top) / scale];
    },
    setDrawing(next, highlights = new Map()) { drawing = next; markers = highlights; this.fit(); },
    setOpenings(next, reviews, nextWallHeight) {
      openings = next;
      openingReviews = reviews;
      wallHeight = nextWallHeight;
      draw();
    },
    select(id) { selected = id; canvas.dataset.selected = id ?? ""; draw(); },
    fit() { zoom = 1; pan = [0, 0]; draw(); },
    zoom: setZoom,
    draw
  };
}

