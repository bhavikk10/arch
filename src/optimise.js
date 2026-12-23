// Derivative-free coordinate search. Shrink the step after a full failed sweep.
export function refine(start,scoreAt,step,budget,deadline=Infinity){
  let x=start.slice(),score=scoreAt(x),checked=1;
  while(step>.125 && checked<budget && performance.now()<deadline){
    const before=score;
    for(let i=0;i<x.length;i++)for(const sign of [-1,1]){
      if(checked>=budget||performance.now()>=deadline)break;
      const trial=x.slice();trial[i]+=sign*step;
      const value=scoreAt(trial);checked++;
      if(value>score){x=trial;score=value}
    }
    if(before===score)step*=.5;
  }
  return {x,score,checked};
}
export async function remoteSolve(problem){
  const res=await fetch('/api/layout-solve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(problem)});
  if(!res.ok)throw Error('CP-SAT unavailable');
  return res.json();
}

// Called only inside the dedicated worker. The UI thread remains asynchronous.
export function workerSolve(problem){
  const request=new XMLHttpRequest();
  request.open('POST','/api/layout-solve',false);
  request.setRequestHeader('Content-Type','application/json');
  request.send(JSON.stringify(problem));
  if(request.status!==200)throw Error('Local CP-SAT service unavailable');
  return JSON.parse(request.responseText);
}
export function compatibilityProblem(groups,conflict,limit){
  const blocked=[];
  for(let i=0;i<groups.length;i++)for(let j=0;j<i;j++)
    groups[i].forEach((a,x)=>groups[j].forEach((b,y)=>{
      if(conflict(a,b))blocked.push([i,x,j,y]);
    }));
  return {scores:groups.map(g=>g.map(o=>o.score)),blocked,limit};
}
