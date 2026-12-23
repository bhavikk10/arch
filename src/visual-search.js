export function mountVisualSearch(host){
 if(!host)return;
 const panel=document.createElement('section');panel.className='semantic-search';
 panel.innerHTML=`<h3>Visual search · local SigLIP 2 trial</h3>
 <label>Find <select data-type><option value="asset">Individual assets</option><option value="scheme">Complete interiors</option><option value="material">Materials</option></select></label>
 <input data-query type="search" placeholder="e.g. upholstered sofa with timber frame" aria-label="Visual search description">
 <input data-image type="file" accept="image/*" aria-label="Visual reference image">
 <button type="button" data-search>Search trial index</button><p data-status role="status">Provisional assets may appear. Placement approval is separate.</p><div data-results></div>`;
 host.prepend(panel);const get=s=>panel.querySelector(s);let renderAnswer;
 get('[data-search]').addEventListener('click',async()=>{
  const status=get('[data-status]'),results=get('[data-results]');results.replaceChildren();status.textContent='Searching local model…';
  try{
   const image=get('[data-image]').files[0];if(image&&image.size>12*1024*1024)throw Error('Use an image smaller than 12 MiB.');
   const data=image?await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(image);}):undefined;
   const category=document.getElementById('asset-library-category')?.value;
   const request={type:get('[data-type]').value,text:get('[data-query]').value,image:data,limit:12,filters:category&&get('[data-type]').value==='asset'?{category}:{}};
   const response=await fetch('/api/semantic/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)});
   if(!response.ok)throw Error((await response.json()).error??'Local search service is unavailable.');
   const answer=await response.json();status.textContent=`${answer.candidateCount} eligible trial candidates · ${answer.latencyMs} ms · ${answer.inference.device??'cached'} · manual search`;
   renderAnswer=data=>{
    results.replaceChildren();
    for(const item of data.results){
    const card=document.createElement('article'),img=document.createElement('img'),label=document.createElement('p');img.src=item.preview;img.alt=item.label;img.width=140;img.height=140;img.style.objectFit='contain';img.loading='lazy';
    label.textContent=`${item.label} · score ${item.score} · ${item.review?.status??'reference'} · licence: ${item.licence??'unknown / review required'}`;
    if(item.preview)card.append(img);
    card.append(label);
    if(item.embeddingSource==="metadata text")label.append(" (metadata embedding)");
    if(item.assetIds?.length){
     const use=document.createElement('button');use.type='button';use.textContent='Use for selected object';const picker=document.getElementById('object-asset');const matching=Array.from(picker?.options??[]).find(o=>item.assetIds.includes(o.value));use.disabled=!matching||picker.disabled;
     use.addEventListener('click',()=>{if(picker.disabled)return;picker.value=matching.value;picker.dispatchEvent(new Event('change',{bubbles:true}));});card.append(use);
     const similar=document.createElement('button');similar.type='button';similar.textContent='Similar assets';similar.onclick=async()=>{get('[data-query]').value=item.label;get('[data-image]').value='';const r=await fetch('/api/semantic/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({similarId:item.id,type:'asset',limit:3})});const d=await r.json();if(!r.ok){status.textContent=d.error;return;}renderAnswer(d);status.textContent=`Similar assets � ${d.latencyMs} ms � manual search`;};card.append(similar);
    }
    results.append(card);
    }
   };renderAnswer(answer);
  }catch(error){status.textContent=error.message+' Start the Python semantic service on port 5198.';}
 });
}
