export const validModelScale = scale => Array.isArray(scale) && scale.length === 3
  && scale.every(value => Number.isFinite(value) && value >= .05 && value <= 20);

export function validModelPlacement(placement) {
  return Array.isArray(placement?.offset) && placement.offset.length === 3
    && placement.offset.every(value => Number.isFinite(value) && Math.abs(value) <= 20_000)
    && Number.isFinite(placement.yaw) && Math.abs(placement.yaw) <= 360;
}

export function dimensionsToScale(dimensions, original) {
  if (dimensions.length !== 3 || original.length !== 3 || original.some(value => !Number.isFinite(value) || value <= 0)) return null;
  const scale = dimensions.map((value, index) => value / original[index]);
  return validModelScale(scale) ? scale : null;
}
