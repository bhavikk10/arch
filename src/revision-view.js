import { createPlan } from "./plan-view.js";
import { downloadFile, previousExports } from "./export-history.js";

const colors = {
  Removed: { stroke: "#a44542", fill: "#f3d8d6", tone: "removed" },
  Added: { stroke: "#2d7650", fill: "#d4ead8", tone: "added" },
  Changed: { stroke: "#8a5f27", fill: "#f0e1bd", tone: "changed" }
};
const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const dates = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function changeColor(row) {
  return colors[row.changes[0]] ?? colors.Changed;
}

function footprint(item) {
  return `${number.format(item.size.width)} × ${number.format(item.size.depth)} mm`;
}

function sharedBounds(a, b) {
  return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}

export function createRevisionView(root, openQuote) {
  const get = id => root.querySelector(`#${id}`);
  const before = createPlan(get("revision-before"), id => select(rows.find(row => row.before?.id === id)));
  const after = createPlan(get("revision-after"), id => select(rows.find(row => row.after?.id === id)));
  const buttons = new Map();
  let active;
  let rows = [];
  let historyVersion = 0;

  function select(row) {
    if (!row) return;
    before.select(row.before?.id);
    after.select(row.after?.id);
    for (const [change, button] of buttons) button.setAttribute("aria-pressed", String(row === change));
  }

  function render(base, current, changes) {
    if (!active) return;
    const paired = Boolean(base && current.confirmed && current.drawing?.viewBounds);
    get("compare-file").disabled = !current.confirmed;
    get("compare-sample").hidden = current.name !== "sample-room.dxf";
    get("compare-sample").disabled = !current.confirmed;
    get("revision-message").textContent = paired
      ? "Comparison covers measured furniture blocks. Review import omissions before accepting removals."
      : !current.confirmed
        ? "Confirm the current drawing scale to compare revisions."
        : "Open a revised CAD file to compare it with the drawing currently loaded.";
    get("revision-results").hidden = !paired;
    if (!paired) return;
    get("revision-base-name").textContent = `${base.revision || "Previous"} · ${base.name}`;
    get("revision-current-name").textContent = `${current.revision || "Current"} · ${current.name}`;
    const viewport = sharedBounds(base.drawing.viewBounds, current.drawing.viewBounds);
    const previousColors = new Map();
    const currentColors = new Map();
    const previousQuote = new Map(base.quote.rows.map(line => [line.id, line]));
    for (const row of changes) {
      if (row.before) previousColors.set(row.before.id, changeColor(row));
      if (row.after) currentColors.set(row.after.id, changeColor(row));
    }
    before.setDrawing({ ...base.drawing, viewBounds: viewport }, previousColors);
    after.setDrawing({ ...current.drawing, viewBounds: viewport }, currentColors);

    rows = changes;
    buttons.clear();
    const list = get("revision-changes");
    list.replaceChildren();
    get("revision-count").textContent = `${rows.length} ${rows.length === 1 ? "change" : "changes"}`;
    if (!rows.length) list.append(element("p", "No measured furniture changes found.", "revision-empty"));
    for (const row of rows) {
      const item = row.after ?? row.before;
      const line = previousQuote.get(row.before?.id);
      const card = element("article", "", "revision-row");
      card.dataset.changeId = item.id;
      const caption = element("button", "", "change-selector");
      caption.type = "button";
      caption.append(element("strong", item.name.replaceAll("_", " ")), element("span", item.id, "list-id"),
        element("span", row.changes.join(" · "), `change-tag ${changeColor(row).tone}`));
      caption.addEventListener("click", () => select(row));
      buttons.set(row, caption);
      card.append(caption);
      if (row.changes.includes("Resized")) {
        card.append(element("p", `${footprint(row.before)} → ${footprint(row.after)}`, "change-detail"));
      }
      if (row.changes.includes("Moved")) {
        const delta = row.delta.map(value => number.format(value));
        card.append(element("p", `Shifted ${delta[0]} mm on X and ${delta[1]} mm on Y`, "change-detail"));
      }
      if (row.changes.includes("Rotated")) {
        card.append(element("p", `${number.format(row.before.angle)}° → ${number.format(row.after.angle)}°`, "change-detail"));
      }
      const actions = element("div", "", "change-actions");
      const prior = line?.amountPaise != null ? money.format(line.amountPaise / 100) : line?.status;
      actions.append(element("span", prior ? `Previous quote · ${prior}` : "New quote line"));
      if (row.after) {
        const jump = element("button", "Review quote line", "text-button");
        jump.type = "button";
        jump.addEventListener("click", () => openQuote(row.after.id));
        actions.append(jump);
      } else actions.append(element("span", "Removed from current quote"));
      card.append(actions);
      list.append(card);
    }
    if (rows.length) select(rows[0]);
    else { before.select(undefined); after.select(undefined); }
  }

  async function refreshHistory() {
    const request = ++historyVersion;
    const list = get("revision-exports");
    try {
      const files = await previousExports();
      if (request !== historyVersion) return;
      list.replaceChildren();
      if (!files.length) list.append(element("p", "PDF and CSV exports will appear here.", "revision-empty"));
      for (const file of files) {
        const item = element("div", "", "export-entry");
        const info = element("div");
        info.append(element("strong", file.filename),
          element("p", [file.drawing, file.revision, dates.format(file.time)].filter(Boolean).join(" · ")));
        const action = element("button", `Download ${file.type}`, "button plain");
        action.type = "button";
        action.setAttribute("aria-label", `Download ${file.filename}`);
        action.addEventListener("click", () => downloadFile(file.blob, file.filename));
        item.append(info, action);
        list.append(item);
      }
    } catch {
      if (request === historyVersion) list.replaceChildren(element("p", "Export history is unavailable in this browser."));
    }
  }

  return {
    render,
    setActive(value) {
      active = value;
      if (value) refreshHistory();
    }
  };
}
