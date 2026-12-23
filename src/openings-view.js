import { openingDefaults, openingHeightIssue } from "./openings.js";

const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

export function createOpeningsView(root, select, edit) {
  const get = id => root.querySelector(`#opening-${id}`);
  const list = get("list");
  const confirm = root.querySelector("#confirm-opening");
  let model;
  let rowButtons = new Map();
  let selected;

  function render({ openings, reviews, selectedId, wallHeight, visible, scaleConfirmed }) {
    root.hidden = !visible || !openings.length;
    if (root.hidden) return;
    if (model !== openings) {
      model = openings;
      list.replaceChildren();
      rowButtons = new Map();
      for (const opening of openings) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "opening-row";
        row.dataset.openingId = opening.id;
        const name = document.createElement("span");
        const kind = opening.kind === "door" ? "Door" : "Window";
        name.textContent = `${kind} · ${number.format(opening.span)} mm`;
        const status = document.createElement("span");
        row.append(name, status);
        row.addEventListener("click", () => select(opening.id));
        rowButtons.set(opening.id, { row, status });
        list.append(row);
      }
    }
    let invalid = 0;
    for (const opening of openings) {
      const review = reviews[opening.id] ?? openingDefaults(opening.kind);
      const { row, status } = rowButtons.get(opening.id);
      const issue = review.confirmed && openingHeightIssue(opening, review, wallHeight);
      if (issue) invalid++;
      row.setAttribute("aria-pressed", String(selectedId === opening.id));
      status.textContent = issue ? "Height issue" : review.source ? "From elevation" : review.confirmed ? "Confirmed" : "Proposed";
    }
    get("count").textContent = invalid ? `${openings.length} · ${invalid} height ${invalid === 1 ? "issue" : "issues"}` : openings.length;
    selected = openings.find(opening => opening.id === selectedId);
    get("detail").hidden = !selected;
    if (!selected) return;
    root.open = true;
    const review = reviews[selected.id] ?? openingDefaults(selected.kind);
    const issue = openingHeightIssue(selected, review, wallHeight);
    get("name").textContent = selected.kind === "door" ? "Door opening" : "Glazed window";
    get("evidence").textContent = `CAD span ${number.format(selected.span)} mm · Walls ${selected.wallIds.join(", ")} · Symbols ${selected.sourceIds.join(", ")}`;
    get("assumption").textContent = review.source ? `The sill and head come from ${review.source}. The plan fixes the width and position.`
      : "The measured CAD span stays fixed. Review the vertical dimensions.";
    get("height").value = Number.isFinite(review.height) ? review.height : "";
    get("purpose-field").hidden = selected.kind !== "door";
    get("purpose").value = review.portalRole ?? "";
    get("sill-field").hidden = selected.kind !== "window";
    get("sill").value = Number.isFinite(review.sill) ? review.sill : "";
    get("issue").textContent = issue || (!scaleConfirmed ? "Confirm the drawing scale first." : "");
    confirm.disabled = !scaleConfirmed || (!review.confirmed && Boolean(issue));
    confirm.textContent = review.confirmed ? "Unconfirm opening" : "Confirm opening";
    confirm.setAttribute("aria-pressed", String(review.confirmed));
    confirm.classList.toggle("is-confirmed", review.confirmed);
    confirm.onclick = () => edit(selected.id, { confirmed: !review.confirmed });
  }

  for (const field of ["height", "sill"]) {
    get(field).addEventListener("change", event => {
      if (selected) edit(selected.id, { [field]: event.target.valueAsNumber });
    });
  }
  get("purpose").addEventListener("change", event => {
    if (selected?.kind === "door") edit(selected.id, { portalRole: event.target.value });
  });
  return { render };
}
