export const frontReveal = 2;

export function upperFront(layout, part, wallHeight) {
  const low = Math.max(layout.counterHeight + 180, layout.cabinetEdits?.[part.id] ?? part.low);
  const high = Math.min(wallHeight, part.high);
  if (high - low < 140) return null;
  const bay = part.to - part.from;
  const proposed = layout.cabinetWidths?.[part.id];
  const width = Number.isFinite(proposed) && proposed >= 80 && proposed <= bay ? proposed : bay;
  const centre = (part.from + part.to) / 2;
  return { ...part, from: centre - width / 2, to: centre + width / 2, low, high,
    depth: layout.cabinetDepths?.[part.id] ?? part.depth };
}

export function upperFrontItems(stage, wallHeight) {
  if (!stage) return [];
  return Object.values(stage.layout.elevation?.walls ?? {}).flatMap(wall => wall.upper.flatMap(part => {
    const front = upperFront(stage.layout, part, wallHeight);
    if (!front) return [];
    const width = front.to - front.from - 2 * frontReveal;
    const height = front.high - front.low - 2 * frontReveal;
    const finish = stage.frontFinishes?.[part.id] ?? stage.upperFinish;
    const finishKey = finish.id ?? `scheme:${stage.id}`;
    return [{ id: `cabinet:${part.id}`, name: `Upper front · ${finish.label ?? stage.name ?? finish.map}`,
      kind: "upper-front", quantity: Number((width * height / 1e6).toFixed(8)), unit: "m²",
      evidence: part.source, finishKey, face: { width, height }, front }];
  }));
}
