const dot = ([x, y], [a, b]) => x * a + y * b;
const move = ([x, y], [a, b], distance) => [x + a * distance, y + b * distance];
const mix = ([x, y], [a, b], t) => [x + (a - x) * t, y + (b - y) * t];

export function livingCameraViews(room, layout, items) {
  if (!room?.contains || !layout?.candidate) return [];
  const { minX, maxX, minY, maxY } = room.bounds;
  const { point, normal, tangent, candidate } = layout;
  const seat = candidate.seatPoint ?? move(point, normal, 3200);
  const media = move(point, normal, 270);
  const clear = p => room.contains(p) && !items.some(({ bounds }) => p[0] > bounds.minX - 230 &&
    p[0] < bounds.maxX + 230 && p[1] > bounds.minY - 230 && p[1] < bounds.maxY + 230);
  const sees = (from, to) => [.12, .25, .40, .55, .70, .86].every(t => room.contains(mix(from, to, t)));
  const positions = [];
  const step = Math.max(180, Math.max(maxX - minX, maxY - minY) / 60);
  for (let x = minX + 300; x < maxX - 260; x += step) for (let y = minY + 300; y < maxY - 260; y += step) {
    const p = [x, y];
    if (!clear(p) || !sees(p, media)) continue;
    const delta = [x - point[0], y - point[1]];
    const setback = dot(delta, normal);
    const offset = dot(delta, tangent);
    if (setback < 1450 || setback > 6400 || Math.abs(offset) > setback * .9) continue;
    positions.push({ p, setback, offset });
  }
  const choices = [
    { id: "overview", label: "Seating overview", fov: 43, target: mix(media, seat, .34), targetHeight: 1.14, eye: 1.53,
      score: candidate => Math.abs(candidate.setback - 4200) + Math.abs(Math.abs(candidate.offset) - 1060) * .52 },
    { id: "media", label: "TV cabinet detail", fov: 40, target: media, targetHeight: .75, eye: 1.47,
      score: candidate => Math.abs(candidate.setback - 3170) + Math.abs(Math.abs(candidate.offset) - 460) * .90 }
  ];
  const views = [];
  for (const { score, ...view } of choices) {
    const ranked = positions.filter(({ p }) => sees(p, view.target))
      .sort((a, b) => score(a) - score(b));
    const match = ranked.find(({ p }) => !views.some(({ position }) => Math.hypot(p[0] - position[0], p[1] - position[1]) < 540));
    if (match) views.push({ ...view, position: match.p });
  }
  return views;
}
