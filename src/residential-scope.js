export const residentialKinds = new Set(["bathroom", "living", "dining", "stairs", "kitchen"]);

export const floorBriefOptions = {
  budget: { balanced: "Balanced", essential: "Essentials" },
  flooring: { continuous: "Continuous dry flooring", byRoom: "Room finishes" },
  timber: { oak: "Light oak", walnut: "Walnut" },
  metal: { brass: "Brushed brass", chrome: "Satin chrome", black: "Blackened metal" },
  lighting: { daylight: "Daylight and task light", warm: "Warm ambient and task light" }
};

export function floorBrief(common = {}, overrides = {}) {
  return Object.fromEntries(Object.entries(floorBriefOptions).map(([field, options]) => {
    const value = [overrides[field], common[field]].find(key => Object.hasOwn(options, key)) ?? Object.keys(options)[0];
    return [field, value];
  }));
}

const geometryKey = ({position,angle,lift,size,shape,assetId,polygon,thickness,primitives}) =>
  JSON.stringify([position,angle,lift,size,shape,assetId,polygon,thickness,primitives]);

export function mergeResidentialLocks(parts, locks = {}) {
  const proposed = new Map(parts.map(part => [part.id, part]));
  const held = [];
  for (const [id, saved] of Object.entries(locks)) {
    if (!saved || saved.id !== id) continue;
    const next = proposed.get(id);
    const hold = !next || geometryKey(next) !== geometryKey(saved);
    if (hold) held.push(saved.label);
    proposed.set(id, hold ? { ...saved, locked:true, hold:true } : { ...next, locked:true });
  }
  return {parts:[...proposed.values()], held};
}

export function quoteWithResidentialScope(cad, parts) {
  const included = new Map();
  const active = parts.filter(part => part.quote !== null).map(part => {
    const spec = part.quote ?? {};
    const cover = spec.replacesCadIds ?? part.replacesCadIds ?? [];
    const duplicate = cover.some(id => included.has(id));
    const hold = Boolean(part.hold || duplicate || spec.hold);
    const name = spec.name ?? part.label;
    if (!hold) for (const id of cover) included.set(id,{ id:part.id, name });
    return {
      id:part.id, componentId:part.id, name, kind:spec.kind ?? part.role ?? "furnishing",
      unit:spec.unit ?? "each", quantity:spec.quantity ?? 1, evidence:spec.evidence ?? "Proposed design",
      optional:spec.optional ?? part.optional, hold, residential:true
    };
  });
  const source = cad.map(item => {
    const assembly = included.get(item.id);
    return assembly ? { ...item, unit:item.unit ?? "each", includedIn:assembly.id, componentId:assembly.id,
      evidence:`${item.evidence ? item.evidence+" · " : ""}Included in ${assembly.name} (${assembly.id})` } : item;
  });
  return [...source,...active];
}
