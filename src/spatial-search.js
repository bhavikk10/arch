export function diverse(items,key){
  const seen=new Set(),first=[],rest=[];
  for(const item of items){
    const k=key(item);
    (seen.has(k)?rest:first).push(item);
    seen.add(k);
  }
  return first.concat(rest);
}

// Round-robin expansion prevents one prolific parent consuming the entire beam.
export function explore({seeds,key,expand,evaluate,family,budget,width,deadline=Infinity}){
  const seen=new Set(),archive=new Map();
  let beam=seeds,checked=0;
  while(beam.length && checked<budget && performance.now()<deadline){
    const next=[],streams=beam.map(x=>expand(x)[Symbol.iterator]());
    while(streams.length && checked<budget && performance.now()<deadline){
      const it=streams.shift(),step=it.next();
      if(step.done)continue;
      streams.push(it);
      const id=key(step.value);
      if(seen.has(id))continue;
      seen.add(id);checked++;
      const result=evaluate(step.value);
      if(!result)continue;
      const k=family(result);
      if(!archive.has(k)||archive.get(k).score<result.score)archive.set(k,result);
      next.push({candidate:step.value,result});
    }
    beam=diverse(next.sort((a,b)=>b.result.score-a.result.score),x=>family(x.result)).slice(0,width).map(x=>x.candidate);
  }
  return {checked,best:[...archive.values()].sort((a,b)=>b.score-a.score)};
}
