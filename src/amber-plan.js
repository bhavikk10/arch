export function renderAmberPlan(host,audit){
  host.hidden=!audit;
  host.replaceChildren();
  if(!audit)return;
  const {minX,minY,maxX,maxY}=audit.bounds;
  const width=maxX-minX,height=maxY-minY;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox',`-450 -450 ${width+900} ${height+900}`);
  svg.setAttribute('role','img');
  svg.setAttribute('aria-label','Dimensioned route and furniture clearance plan');
  svg.style.cssText='width:100%;max-height:470px';
  const point=([x,y])=>[x-minX,maxY-y];
  const points=items=>items.map(p=>point(p).join(',')).join(' ');
  function node(tag,attributes,value){
    const el=document.createElementNS(svg.namespaceURI,tag);
    for(const [key,val] of Object.entries(attributes))el.setAttribute(key,val);
    if(value)el.textContent=value;
    svg.append(el);
  }
  function box(shape,fill,stroke='#515752',part){
    const {position:p,right:r,front:f,width:w,depth:d}=shape;
    const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>p.map((n,k)=>n+i*r[k]*w/2+j*f[k]*d/2));
    node('polygon',{points:points(corners),fill,stroke,'stroke-width':18,...(part?{'data-role':part.role,x:point(part.position)[0]}:{})});
  }
  function label(p,value){
    const[x,y]=point(p);
    node('text',{x,y,'font-size':205,'text-anchor':'middle',fill:'#272e28'},value);
  }
  node('rect',{x:0,y:0,width,height,fill:'#f2ebdd',stroke:'#515752','stroke-width':28});
  for(const s of audit.existing)box(s,'#c3c7c4');
  for(const s of audit.doorZones)box(s,'#f5dbbd');
  for(const s of audit.stairs){box(s.zone,'#d3dbeb');label(s.target,'Stair');}
  for(const o of audit.openings){const[x,y]=point(o.center);node('circle',{cx:x,cy:y,r:85,fill:o.kind==='door'?'#a55a36':'#328298'});}
  audit.shapes.forEach((s,i)=>{
    const p=audit.solids[i];
    box(s,p.role==='dining-chair'?'#efc1a5':'#d9c29f',undefined,p);
    if(!p.role.endsWith('chair'))label(s.position,p.role.replaceAll('-',' '));
  });
  for(const part of audit.edited.filter(p=>p.supportId)){
    const [x,y]=point(part.position);
    const fixture=Boolean(part.light);
    node(fixture?'circle':'rect',fixture?{cx:x,cy:y,r:110,fill:'none',stroke:'#986a24','stroke-width':24,'data-role':part.role,x}:{x:x-45,y:y-45,width:90,height:90,fill:'#905938','data-role':part.role});
  }
  for(const path of audit.paths)node('polyline',{points:points(path),fill:'none',stroke:'#42816a','stroke-width':46,'stroke-linejoin':'round'});
  function mark(pinch,color){
    if(!pinch)return;
    const [x,y]=point(pinch.point);
    node('circle',{cx:x,cy:y,r:95,fill:color,stroke:'white','stroke-width':20});
    label([pinch.point[0],pinch.point[1]+190],`${Math.round(pinch.width)} mm`);
  }
  mark(audit.interiorPinch,'#ad3f26');
  if(audit.pinch?.label==='door span')mark(audit.pinch,'#775134');
  label([(minX+maxX)/2,maxY+115],`${Math.round(width)} mm`);
  label([(minX+maxX)/2,minY-270],`Depth ${Math.round(height)} mm`);
  const summary=document.createElement('p');
  summary.textContent=audit.feasible?(audit.thresholdReview?'Interior route checked. Existing narrow opening requires review.':'Clearance check passed for this concept.'):'Clearance review required. See the conflicts below.';
  const measurement=document.createElement('p');
  if(audit.interiorPinch)measurement.textContent=`Interior route pinch about ${Math.round(audit.interiorPinch.width)} mm. CAD door spans ${audit.openings.filter(o=>o.kind==='door').map(o=>Math.round(o.span)+' mm').join(', ') || 'unrecorded'}.`;
  const legend=document.createElement('p');
  legend.textContent='Green route. Red interior pinch. Peach chair pullback of 450 mm. Tan door approach. Blue stair approach. Edit furniture in 3D Top view.';
  host.append(summary,measurement,svg,legend);
  if (audit.use) {
    const access = document.createElement('p');
    const seats = audit.use.diningAccess;
    const samples = audit.use.views.flatMap(view=>view.samples);
    const sightlineRays = samples.reduce((total,sample)=>total+sample.considered,0);
    const visibleRays = samples.reduce((total,sample)=>total+sample.visible,0);
    const blockers = samples.flatMap(sample=>sample.blockers).reduce((totals,{id,rays})=>
      totals.set(id,(totals.get(id)??0)+rays),new Map());
    const primaryBlocker = [...blockers].sort((a,b)=>b[1]-a[1])[0]?.[0];
    const blockerLabel = audit.edited.find(part=>part.id===primaryBlocker)?.label;
    const diagnostics = [];
    if (seats.length) diagnostics.push(`${seats.filter(seat=>seat.reachable).length} of ${seats.length} dining seats with sampled approaches while chairs are out.`);
    if (sightlineRays) diagnostics.push(`${visibleRays} of ${sightlineRays} sampled entry sightlines visible.`);
    if (blockerLabel) diagnostics.push(`Most frequent obstruction is ${blockerLabel}.`);
    if (diagnostics.length) {
      access.textContent = diagnostics.join(' ');
      host.append(access);
    }
  }
}

