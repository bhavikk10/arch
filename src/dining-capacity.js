export function seatPatterns(width,depth,chair,count) {
  const result=[];
  for(const ends of count%2 ? [[-1],[1]] : [[],[-1,1]]) {
    const n=(count-ends.length)/2;
    if(n<1 || (ends.length && depth<chair+60)) continue;
    const pitch=width/n;
    if(pitch<Math.max(550,chair+45)) continue;
    result.push({ends,offsets:Array.from({length:n},(_,i)=>(i+.5)/n-.5)});
  }
  return result;
}

export function diningCapacities(width, depth, chairWidth) {
  const perSide = Math.floor(width / Math.max(550,chairWidth+45));
  const maximum = 2*perSide + (depth>=chairWidth+60 ? 2 : 0);
  const counts = [];
  for (let count=2; count<=maximum; count++) {
    if (seatPatterns(width,depth,chairWidth,count).length) counts.push(count);
  }
  return counts;
}

export function diningBenchCapacity(width) {
  return width > 0 ? Math.max(1, Math.floor(width / 550)) : 0;
}

export function diningSeatArrangements(width, depth, chair, count, { blockedEnd, benchWidth } = {}) {
  if (blockedEnd === undefined && !benchWidth) {
    return seatPatterns(width, depth, chair, count).map(({ ends, offsets }) => ({
      ends, sides: [-1, 1].map(side => ({ side, offsets }))
    }));
  }

  const benchSeats = diningBenchCapacity(benchWidth);
  const availableEnds = depth >= chair + 60 ? [-1, 1].filter(end => end !== blockedEnd) : [];
  const endOptions = [[], ...availableEnds.map(end => [end])];
  if (availableEnds.length === 2) endOptions.push(availableEnds);
  const result = [];
  for (const ends of endOptions) {
    const remaining = count - benchSeats - ends.length;
    if (remaining < 1) continue;
    // With an end against the wall, an odd number can be spread across
    // unequal long-side rows. Try both sides for the additional place.
    const half = Math.floor(remaining / 2);
    const counts = benchSeats ? [[0, remaining]] : remaining % 2 ? [[half, half + 1], [half + 1, half]] : [[half, half]];
    for (const [left, right] of counts) {
      if (width / Math.max(left, right) < Math.max(550, chair + 45)) continue;
      const sides = [[-1, left], [1, right]].filter(([, n]) => n > 0).map(([side, n]) => ({
        side, offsets: Array.from({ length: n }, (_, i) => (i + .5) / n - .5)
      }));
      result.push({ ends, sides, benchSeats });
    }
  }
  return result;
}
