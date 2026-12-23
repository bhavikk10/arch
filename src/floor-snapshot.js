const effortModes = new Set(["low","medium","high"]);

export function encodeFloorSnapshot(plan, context, effort) {
  const { rooms, options, selection, floorIndex } = plan;
  return JSON.stringify({ version:1, context, effort, rooms, options, selection, floorIndex }, (key,value) =>
    key === "accessible" && Array.isArray(value) ? undefined : value);
}

export function decodeFloorSnapshot(raw, context) {
  if (!raw) return;
  const saved = JSON.parse(raw);
  if (saved?.version !== 1 || saved.context !== context || !effortModes.has(saved.effort) ||
      !Array.isArray(saved.rooms) || !Array.isArray(saved.options) || !saved.options.length ||
      !saved.selection || !Number.isInteger(saved.floorIndex) ||
      saved.floorIndex < -1 || saved.floorIndex >= saved.options.length) return;
  const rooms = new Map(saved.rooms.map(room=>[room.id,room.options]));
  if (!Object.entries(saved.selection).every(([id,index])=>Number.isInteger(index) && rooms.get(id)?.[index])) return;
  const { rooms:roomOptions, options, selection, floorIndex, effort } = saved;
  return { rooms:roomOptions, options, selection, floorIndex, effort };
}
