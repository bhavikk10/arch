const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export function gallery(rooms){
 return '<!doctype html><meta charset="utf-8"><title>Room options</title><style>body{font:16px system-ui;background:#f7f6f2;color:#233232;margin:4%}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(460px,100%),1fr));gap:20px}article{background:white;padding:16px;border-radius:8px}summary{cursor:pointer;color:#34605a}b{display:block;min-height:44px}article:hover{outline:1px solid #9db9c6}svg{width:100%;height:540px}h2{margin-top:40px}</style><h1>Furniture layout comparison</h1><p>Proposed objects over CAD wall and opening lines. Hover for dimensions. Dark teal edges indicate seat backs. Grey boxes mark recognised existing fittings. Other fitted items may be absent from these schematic views.</p>'+rooms.map(r=>{
 const b=r.bounds,w=b.maxX-b.minX,h=b.maxY-b.minY;
 const xy=([x,y])=>[x-b.minX,b.maxY-y];
 const cad=r.cad.map(({bounds:t,kind})=>'<rect fill="#e0ded6" stroke="#888" stroke-width="12" x="'+(t.minX-b.minX)+'" y="'+(b.maxY-t.maxY)+'" width="'+(t.maxX-t.minX)+'" height="'+(t.maxY-t.minY)+'"><title>CAD '+esc(kind)+'</title></rect>').join("");
 const paths=r.paths.filter(line=>line.some(p=>{const [x,y]=xy(p);return x>=-350&&y>=-350&&x<=w+350&&y<=h+350})).map(line=>'<polyline fill="none" stroke="#323f42" stroke-width="22" points="'+line.map(xy).join(' ')+'"/>').join('');
 return '<h2>'+esc(r.floor)+' · '+esc(r.room)+' · '+Math.round(w)+' × '+Math.round(h)+' mm</h2><section>'+r.layouts.map((layout,i)=>{
 const objects=layout.filter(p=>p.position&&!p.supportId&&!/rug|light|reader|lamp|curtain|headwall|art|bedding|basin-mixer|mirror|wash$|sconce|wall-panelling/.test(p.role)).map(p=>{
 const [x,y]=xy(p.position),a=p.width??p.size?.[0],d=p.depth??p.size?.[2];
 if(!(a>0&&d>0))return '';
 const name=({'dining-chair':'','desk-chair':'','dining-table':'Dining','coffee-table':'Coffee','media-console':'Media','television':'TV','bedside':'','side-table':'','concept-wc':'WC','concept-vanity':'Vanity','concept-shower':'Shower'})[p.role]??p.role;
 const seat=/^(sofa|armchair|dining-chair|lounge-chair|dining-bench)$/.test(p.role);
 const color=seat?'#9bbab3':/bed/.test(p.role)?'#b5cede':/wardrobe|dresser|sideboard|bookcase|cabinet|console/.test(p.role)?'#d8b688':/tv|television/.test(p.role)?'#293738':'#e4d6bb';
 const detail=seat?'<rect x="'+(-a/2+14)+'" y="'+(-d/2+14)+'" width="'+(a-28)+'" height="'+Math.min(135,d*.17)+'" rx="18" fill="#48726e"/>':p.role==='bed'?[-1,1].map(sign=>'<rect x="'+(sign*a*.235-a*.2)+'" y="'+(-d/2+80)+'" width="'+(a*.4)+'" height="310" rx="68" fill="#f8fafb" stroke="#7390a2" stroke-width="10"/>').join(''):'';
 const text=name==='Media'||/^stair[- ](?:tread|nosing|riser)/i.test(p.role)?'':name==='dining-bench'?'Bench':name;
 return '<g transform="translate('+x+' '+y+') rotate('+(-p.angle||0)+')"><title>'+esc(p.role)+' '+Math.round(a)+' × '+Math.round(d)+' mm</title><rect x="'+(-a/2)+'" y="'+(-d/2)+'" width="'+a+'" height="'+d+'" fill="'+color+'" stroke="#344" stroke-width="14"/>'+detail+'</g><text x="'+x+'" y="'+y+'" font-size="115" text-anchor="middle">'+esc(text)+'</text>';
 }).join('');
 const capacity=r.capacities?.[i];
 const count=capacity ? '<p>'+capacity.estimated+' estimated living seats / '+capacity.served+' within table reach / '+capacity.diningAccessible+' reachable dining places</p>' : '';
 const routes=(r.routes?.[i]??[]).map(line=>'<polyline fill="none" stroke="#1384ad" stroke-opacity=".65" stroke-width="35" points="'+line.map(xy).join(' ')+'"/>').join('');
 const approaches=r.access?.[i]??[];
 const failures=r.routeIssues?.[i]??[];
 const markers=failures.map(issue=>{
   const [x,y]=xy(issue.position);
   const bridge=issue.reachablePoint&&issue.targetSample
     ? '<polyline fill="none" stroke="#b33d21" stroke-width="28" stroke-dasharray="70 45" points="'+[issue.reachablePoint,issue.targetSample].map(xy).join(' ')+'"/>' : '';
   return bridge+'<circle cx="'+x+'" cy="'+y+'" r="65" fill="#b33d21"><title>'+esc(issue.label+' / '+issue.reason)+'</title></circle>';
 }).join('');
 const comparisons=(r.comparisonNotes?.[i]??[]).map(note=>'<li>'+esc(note)+'</li>').join('');
 const failureList=failures.length?'<ul>'+failures.map(issue=>'<li>'+esc(issue.label+' / '+issue.reason)+'</li>').join('')+'</ul>':'';

 const accessPaths=approaches.filter(seat=>seat.path).map(seat=>'<polyline fill="none" stroke="#137c59" stroke-width="45" points="'+seat.path.map(xy).join(' ')+'"><title>'+esc(seat.method)+'</title></polyline>').join('');
 const accessList=approaches.length?'<details><summary>Dining approaches</summary><ol>'+approaches.map(seat=>'<li>'+esc(seat.id.split(':').slice(2).join(' '))+' / '+esc(seat.method)+'</li>').join('')+'</ol></details>':'';
 const matches=(r.allocation?.[i]??[]).map(m=>'<li>'+esc(m.role)+' · '+esc(m.selected??'generated')+' · '+esc(m.search)+(m.suggestions?.length?'<br>Review: '+m.suggestions.map(a=>esc(a.label)+' ('+esc(a.status)+')').join(', '):'')+'</li>').join('');
 return '<article><b>'+esc(r.room)+' · '+(i+1)+'<br>'+esc(r.labels[i])+'</b>'+count+(routes?'<label><input type="checkbox" onchange="this.closest(&quot;article&quot;).querySelector(&quot;.routes&quot;).style.display=this.checked?&quot;inline&quot;:&quot;none&quot;"> Show route centrelines</label>':'')+'<svg viewBox="-200 -200 '+(w+400)+' '+(h+400)+'">'+paths+cad+objects+markers+'<g class="routes" style="display:none">'+routes+accessPaths+'</g></svg>'+accessList+failureList+(comparisons?'<details><summary>Route with furniture omitted</summary><ul>'+comparisons+'</ul></details>':'')+(matches?'<details><summary>Models and visual matches</summary><ul>'+matches+'</ul></details>':'')+'</article>';
 }).join('')+'</section>';
 }).join('');
}

export function diagramRows(floor,rooms,drawing,results,floors){
 const paths=drawing.paths.filter(p=>p.role==='wall'||/door|swing|window/i.test(p.layer??'')).map(p=>p.points);
 const cad=drawing.items.filter(p=>p.bounds&&/cabinet|wardrobe|basin|sink|toilet|wc|hob|fridge|shower|cupboard/i.test(p.kind));
 const rows=results.flatMap(r=>{
   const room=rooms.find(x=>x.id===r.id);
   if(!room?.bounds||!r.options.length)return [];
   return [{floor,id:r.id,room:room.label,bounds:room.bounds,paths,cad,
     access:r.options.map(o=>o.result.use?.diningAccess),capacities:r.options.map(o=>o.result.capacity), routes:r.options.map(o=>o.result.cameraAccess?.paths),
     allocation:r.options.map(o=>o.result.assetAllocation),
     layouts:r.options.map(o=>o.result.pieces??o.result.parts??[]),
     labels:r.options.map((o,i)=>o.result.optionLabel??o.result.alternatives?.[o.alternative]??('Option '+(i+1)))}];
 });
 const proposals=results.flatMap(r=>r.options[0]?.result.proposals??[]);
 const fixed=[];
 for(const room of rooms){
   const parts=proposals.filter(p=>p.roomId===room.id).map(p=>({role:p.name,position:p.origin,width:p.size.width,depth:p.size.depth,angle:p.angle}));
   if(!parts.length)continue;
   if(!room.bounds||rows.some(r=>r.id===room.id)){fixed.push(...parts);continue;}
   rows.push({floor,id:room.id,room:room.label,bounds:room.bounds,paths,cad,allocation:[null],layouts:[parts],labels:['Secondary room']});
 }
 if(!rows.length)return [];
 const bounds=Object.fromEntries(['minX','minY','maxX','maxY'].map(k=>[k,Math[k.startsWith('min')?'min':'max'](...rows.map(r=>r.bounds[k]))]));
 return [{whole:true,floor,room:'Combined planned rooms',bounds,paths,cad,
   layouts:floors.map(f=>[...fixed,...rows.flatMap(r=>r.layouts[f.selection[r.id]??0]??[])]),
   labels:floors.map((f,i)=>'Floor '+(i+1)+(f.conflicts.length?' · review conflicts':'')+' · '+rows.map(r=>r.room+' '+(1+(f.selection[r.id]??0))).join(', '))},...rows];
}
