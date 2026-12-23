import { livingBriefOptions, livingFinishOptions } from "./living-design.js";
import { kitchenLights } from "./kitchen-design.js";

export function createLivingView(panel, actions) {
  const get = name => panel.querySelector(`#living-${name}`);
  const optionLabel = value => typeof value === "string" ? value : value.label ?? value.name;
  let data;
  const options = (input, choices, value) => {
    if (input.options.length !== choices.length || choices.some(([id, label], i) =>
      input.options[i]?.value !== String(id) || input.options[i]?.text !== label)) {
      input.replaceChildren(...choices.map(([id, label]) => new Option(label, id)));
    }
    input.value = value ?? choices[0]?.[0] ?? "";
  };
  for (const field of ["direction", "budget", "priority"]) {
    const choices = Object.entries(livingBriefOptions[field]).map(([id, value]) => [id, optionLabel(value)]);
    options(get(field), choices);
    get(field).addEventListener("change", event => actions.brief(field, event.target.value));
  }
  for (const field of ["panel", "cabinet", "accent", "upholstery", "tables"]) {
    const choices = Object.entries(livingFinishOptions[field]).map(([id, value]) => [id, optionLabel(value)]);
    options(get(field), [["", "Use concept finish"], ...choices]);
    get(field).addEventListener("change", event => actions.finish(field, event.target.value));
  }
  for (const side of ["width", "depth", "height"]) {
    get(side).addEventListener("change", event => actions.dimension(side, event.target.valueAsNumber));
  }
  options(get("light"), Object.entries(kitchenLights).map(([id, value]) => [id, value.label]), "daylight");
  get("light").addEventListener("change", event => actions.light(event.target.value));
  get("room").addEventListener("change", event => actions.room(event.target.value));
  get("candidate").addEventListener("change", event => actions.candidate(event.target.value));
  get("source").addEventListener("click", () => data?.candidate && actions.source(data.candidate));
  get("confirm").addEventListener("click", () => data?.candidate && actions.confirm(data.candidate.id));
  get("generate").addEventListener("click", () => actions.generate());
  get("quote").addEventListener("click", () => actions.quote());
  get("view").addEventListener("change", event => actions.view(event.target.value));
  get("render").addEventListener("click", () => actions.render(get("size").value));

  function render(context, { visible, ready, views, rendering }) {
    data = context;
    panel.hidden = !visible || !context?.rooms.length;
    if (panel.hidden) return;
    const { rooms, room, selection, candidates, candidate, confirmed, variants, layout, overrides } = data;
    options(get("room"), rooms.map(item => [item.id, item.label]), room?.id);
    options(get("candidate"), candidates.length ? candidates.map(item => [item.id, item.label]) : [["", "No TV mark found"]], candidate?.id);
    get("evidence").textContent = candidate
      ? [candidate.evidence, confirmed && "TV position confirmed", "Drawn furniture and openings retained"].filter(Boolean).join(" · ")
      : "Choose a living or dining area with a recognizable TV mark to generate the media unit.";
    get("source").disabled = !candidate?.pathId;
    get("confirm").disabled = !ready || !candidate || confirmed;
    get("generate").disabled = !ready || !confirmed;
    for (const field of ["direction", "budget", "priority"]) {
      const fieldInput = get(field);
      if (document.activeElement !== fieldInput) fieldInput.value = selection.brief?.[field] ?? fieldInput.options[0]?.value;
    }
    get("options").hidden = !layout;
    if (!layout) return;
    const list = get("shortlist");
    list.replaceChildren(...variants.map((variant, index) => {
      const button = document.createElement("button");
      button.className = "button plain";
      button.type = "button";
      button.dataset.concept = variant.id;
      button.setAttribute("aria-pressed", String(variant.id === layout.conceptId));
      const name = document.createElement("strong");
      name.textContent = `${variant.name}${index === 0 ? " · Best fit" : ""}`;
      const reason = document.createElement("small");
      reason.textContent = variant.reasons?.[0] ?? variant.summary;
      button.append(name, reason);
      button.addEventListener("click", () => actions.concept(variant.id));
      return button;
    }));
    for (const field of ["panel", "cabinet", "accent", "upholstery", "tables"]) {
      const fieldInput = get(field);
      fieldInput.options[0].textContent = layout.finishes?.[field]?.label ?? "Use concept finish";
      fieldInput.value = overrides.finishes?.[field] ?? "";
    }
    for (const side of ["width", "depth", "height"]) {
      const input = get(side);
      if (document.activeElement === input) continue;
      input.value = layout.dimensions?.[side] ?? layout.components.find(part => part.kind === "panel")?.[side] ?? "";
      if (layout.limits?.[side]) [input.min, input.max] = layout.limits[side];
    }
    get("warnings").textContent = (layout.warnings ?? []).join(" ");
    options(get("view"), [["", "Current camera"], ...views.map(shot => [shot.id, shot.label])], selection.view);
    get("light").value = selection.light ?? "daylight";
    get("render").disabled = !ready || rendering;
  }

  return { render, status(value) { get("render-status").textContent = value; } };
}
