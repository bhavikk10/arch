import { diverse } from "./spatial-search.js";

export const layoutEfforts = Object.freeze({
  low: Object.freeze({ timeMs: 3000, candidates: 250, width: 4, stalled: 80, families: 2, results: 1 }),
  medium: Object.freeze({ timeMs: 10000, candidates: 1500, width: 12, stalled: 400, families: 4, results: 3 }),
  high: Object.freeze({ timeMs: 30000, candidates: 6000, width: 32, stalled: 1500, families: 8, results: 5 })
});

export function layoutBudget(effort) {
  return Object.hasOwn(layoutEfforts, effort) ? layoutEfforts[effort] : layoutEfforts.medium;
}

export function searchLayouts({ candidates, evaluate, trace, stageName = "layout", portfolio, rebuild, effort = "medium", budget = layoutBudget(effort) }) {
  const started = performance.now();
  let duplicates=0, passing=0;
  const inspect=(candidate,stage)=>{
    const result=evaluate(candidate);
    if (!trace) return result;
    const ok=Number.isFinite(result?.score);
    if(ok) passing++;
    trace?.({stage,name:stageName,key:candidate?.key,family:candidate?.family,outcome:ok?'passed':'failed',
      score:ok?result.score:null,reason:ok?null:result?.reason??'unspecified',candidate});
    return result;
  };
  const finish = performance.now() + budget.timeMs;
  const seen = new Set();
  const families = new Set();
  const ranked = new Map();
  let best = -Infinity;
  let checked = 0;
  let stalled = 0;
  let reason = "exhausted";
  for (const candidate of candidates) {
    if (checked >= budget.candidates || (checked > 0 && performance.now() >= finish) ||
        (stalled >= budget.stalled && families.size >= budget.families)) {
      reason = "budget";
      break;
    }
    if (candidate?.key !== undefined) {
      if (seen.has(candidate.key)) { duplicates++; trace?.({stage:'initial',name:stageName,outcome:'duplicate',key:candidate.key}); continue; }
      seen.add(candidate.key);
    }
    if (candidate?.family !== undefined) families.add(candidate.family);
    const result = inspect(candidate,'initial');
    checked++;
    if (!result || !Number.isFinite(result.score)) {
      stalled++;
      continue;
    }
    const key = result.key ?? candidate?.key ?? checked;
    const previous = ranked.get(key);
    if (!previous || result.score > previous.score) ranked.set(key, result);
    if (result.score > best) {
      best = result.score;
      stalled = 0;
    } else {
      stalled++;
    }
  }
  // Keep a bounded set of distinct passing families. Rebuild dependent
  // furniture around each new anchor and validate through the same evaluator.
  let refined=0;
  if(rebuild){
    const deadline=performance.now()+budget.timeMs*.25;
    const width=Math.min(8,budget.width);
    const cap=budget.width*32;
    for(let step=237.5;step>=3 && refined<cap && performance.now()<deadline;step/=2){
      const beam=[...ranked.values()].sort((a,b)=>b.score-a.score).slice(0,width);
      const streams=beam.map(item=>rebuild(item.value,step,beam.map(x=>x.value))[Symbol.iterator]());
      let remaining=Math.ceil(cap/7);
      while(streams.length&&remaining-->0&&refined<cap&&performance.now()<deadline){
        const it=streams.shift(),next=it.next();
        if(next.done)continue;
        streams.push(it);
        const r=inspect(next.value,'refinement');refined++;checked++;
        if(!r||!Number.isFinite(r.score))continue;
        const key=r.key??checked;
        if(!ranked.has(key)||ranked.get(key).score<r.score)ranked.set(key,r);
      }
    }
  }
  let finalists=[...ranked.values()].sort((a,b)=>b.score-a.score);
  let selection='rank';
  if (portfolio?.family) finalists=diverse(finalists,item=>portfolio.family(item.value));
  if(portfolio?.solve && budget.results>1 && finalists.length>budget.results){
    const pool=finalists.slice(0,Math.min(256,budget.width*8));
    try{
      const answer=portfolio.solve({portfolio:pool.map(x=>[x.score,portfolio.features(x.value)]),limit:budget.results});
      if(answer.indices.length!==budget.results||answer.indices[0]!==0||new Set(answer.indices).size!==budget.results||answer.indices.some(i=>!pool[i]))throw Error('Invalid portfolio');
      finalists=answer.indices.map(i=>pool[i]);
      selection='CP-SAT '+answer.status;
    }catch(error){selection='rank fallback: '+error.message;}
  }
  const options=finalists.slice(0,budget.results).map(x=>x.value);
  trace?.({stage:'selection',name:stageName,checked,duplicates,passing,failed:checked-passing,distinct:ranked.size,refined,selection,reason,options,elapsedMs:Math.round(performance.now()-started)});
  return {options,checked,reason,...(rebuild&&{refined}),...(portfolio?.solve&&{selection})};
}
export function collectLayoutDiagnostics() {
  const stages = [];
  let failures = Object.create(null);
  function trace(event) {
    if (event.stage === "selection") {
      const { stage, options, ...summary } = event;
      stages.push({ ...summary, selected: options.length,
        passingOptionsOutsideFinalists: Math.max(0, summary.distinct - options.length), failures });
      failures = Object.create(null);
    } else if (event.stage === "planner-summary") {
      stages.push(event.summary);
    } else if (event.outcome === "failed") {
      failures[event.reason] = (failures[event.reason] ?? 0) + 1;
    }
  }
  return { stages, trace };
}

export function auditFloorFurniture(furniture) {
  const footprints = furniture.filter(item => item.roomId && item.position && item.width>0 && item.depth>0)
    .map(item=>{
      const radians=(item.angle ?? 0)*Math.PI/180;
      return {...item,axes:[[Math.cos(radians),Math.sin(radians)],[-Math.sin(radians),Math.cos(radians)]]};
    });
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
  const radius=(part,axis)=>(Math.abs(dot(part.axes[0],axis))*part.width+Math.abs(dot(part.axes[1],axis))*part.depth)/2;
  const conflicts=[];
  for (let index=0; index<footprints.length; index++) {
    const a=footprints[index];
    for (const b of footprints.slice(index+1)) {
      if (a.roomId===b.roomId || (a.clearanceOnly && b.clearanceOnly)) continue;
      const delta=[b.position[0]-a.position[0],b.position[1]-a.position[1]];
      if ([...a.axes,...b.axes].every(axis=>Math.abs(dot(delta,axis))<radius(a,axis)+radius(b,axis)-15)) {
        conflicts.push({ first:a.roomId, second:b.roomId, items:[a.label,b.label] });
      }
    }
  }
  return conflicts;
}
