import { lightingLooks, fixtureDefinitions, applyLightingLook, saveLightingLook, restoreLightingLook, saveLightingScene, restoreLightingScene,
  upsertLightingFixture, duplicateLightingFixture, setLightingGroup } from "./lighting-workspace.js";
import { downloadFile } from "./export-history.js";

const controls = {
  daylight:["Daylight level",0,3,.05], artificial:["Artificial-light level",0,3,.05],
  kelvin:["Artificial light warmth (K)",1800,10000,50], exposure:["Camera exposure (EV)",-4,4,.05],
  azimuth:["Sun compass (°)",0,360,1], elevation:["Sun elevation (°)",-90,90,1],
  sun:["Direct sun",0,3,.05], fill:["Sky fill",0,3,.05], whiteBalance:["Camera white balance (K)",2500,10000,50],
  lift:["Fixture height above floor (mm)",0,6000,10], beam:["Beam spread (°)",5,170,1],
  power:["Assumed source power (W)",0,120,1], dim:["Fixture dimmer",0,1,.05],
  size:["Source width (m)",.02,4,.01], rectangleHeight:["Source length (m)",.02,4,.01],
  softness:["Beam soft edge",0,1,.05], emission:["Visible shade brightness",0,3,.05], angle:["Fixture rotation (°)",-180,360,1],
  backdropLevel:["Exterior brightness",0,2,.05]
};
const field = key => {
  const [label,min,max,step] = controls[key];
  return '<label>'+label+'<input name="'+key+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'"></label>';
};
const options = pairs => pairs.map(([value,label]) => '<option value="'+value+'">'+label+'</option>').join("");
const action = (name,label) => '<button type="button" class="button plain" data-action="'+name+'">'+label+'</button>';

export function createLightingView(root, api) {
  root.innerHTML = '<div class="light-tools" aria-label="Lighting modes">'+
    action("looks","Looks")+action("design","Design")+action("review","Review")+'</div>'+
    '<section data-panel="looks"><div class="light-tools"><label>Lighting look<select name="look">'+
    options(Object.entries(lightingLooks).map(([id,look])=>[id,look.label ?? look.name ?? id]))+'</select></label>'+
    action("apply","Apply")+action("revert","Revert")+action("preview-look","Preview final lighting")+
    '<label>My look name<input name="lookName" placeholder="Dinner" maxlength="60"></label>'+action("save","Save as my look")+
    '<label>My looks<select name="saved"></select></label><label>Project scenes<select name="savedScene"></select></label></div><div class="light-fields">'+
    ["daylight","artificial","kelvin","exposure"].map(field).join("")+'</div>'+
    '<details><summary>Daylight and camera settings</summary><div class="light-fields">'+
    ["azimuth","elevation","sun","fill","whiteBalance","backdropLevel"].map(field).join("")+
    '<label>Sky<select name="sky">'+options([["clear","Clear"],["hazy","Hazy"],["overcast","Overcast"]])+'</select></label>'+
    '<label>Exterior backdrop<select name="backdrop">'+options([["sky","Sky"],["neutral","Neutral"]])+'</select></label>'+
    '<label>Exterior doorway<select name="aperture"></select></label><label>Doorway head (mm, assumed)<input name="apertureHeight" type="number" min="400" max="6000" step="10"></label>'+
    '<label>Sun mode<select name="sunMode">'+options([["manual","Art directed"],["site","Site daylight"]])+'</select></label>'+
    '</div><div class="light-fields" data-site hidden><label>Latitude<input name="site-latitude" type="number" min="-90" max="90" step="any"></label>'+
    '<label>Longitude<input name="site-longitude" type="number" min="-180" max="180" step="any"></label>'+
    '<label>Date<input name="site-date" type="date"></label><label>Local time<input name="site-time" type="time"></label>'+
    '<label>UTC offset (hours)<input name="site-utcOffset" type="number" min="-14" max="14" step=".25"></label>'+
    '<label>Drawing north (°)<input name="site-north" type="number" min="0" max="360" step="any"></label>'+action("north","Set north in plan")+
    '</div></details><div class="light-previews" data-previews></div></section>'+
    '<section data-panel="design" hidden><div class="light-tools"><label>Fixtures<select name="fixture" multiple size="3"></select></label>'+
    '<label>Fixture to place<select name="definition">'+options([["pendant","Dining pendant"],["dome","Dome lamp"],["spot","Accent spotlight"],["strip","Linear strip"]])+'</select></label>'+
    action("place","Place in plan")+action("duplicate","Duplicate")+action("aim","Aim at plan point")+action("frame","Frame fixture and surface")+action("undo","Undo")+
    action("accent","Accent a point")+action("run","Draw light run")+action("suggest","Suggest dining light")+action("reading","Suggest reading lamp")+'</div>'+
    '<div data-inspector hidden><p data-description></p><div class="light-fields">'+
    ["lift","dim","kelvin","beam"].map(k=>field(k).replace('name="'+k+'"','name="fixture-'+k+'"')).join("")+
    '<label>Control group<input name="fixture-group" maxlength="40"></label><label>Group dimmer<input type="range" min="0" max="1" step=".05" name="groupDim"></label>'+
    '</div><details><summary>Emitter settings</summary><div class="light-fields">'+
    ["power","size","rectangleHeight","softness","emission","angle"].map(k=>field(k).replace('name="'+k+'"','name="fixture-'+k+'"')).join("")+
    '<label>Rated output (lm)<input name="fixture-ratedLumens" type="number" min="0" max="100000"></label>'+
    '<label>Source shape<select name="fixture-shape">'+options([["spot","Spot"],["point","Point"],["disc","Disc"],["rectangle","Rectangle"],["linear","Linear"]])+'</select></label>'+
    '<label>Pendant drop from ceiling (mm)<input name="drop" type="number" min="0" max="6000"></label>'+
    '<label>Pendant height over tabletop (mm)<input name="overTable" type="number" min="0" max="6000"></label>'+
    '<label>Replace fixture<select name="swap">'+options([["","Choose compatible fixture"],["pendant","Dining pendant"],["dome","Dome lamp"],["spot","Accent spotlight"],["strip","Linear strip"]])+
    '</select></label></div></details></div></section>'+
    '<section data-panel="review" hidden><div class="light-tools">'+action("camera","Lock current camera")+
    '<label><input name="lockPhoto" type="checkbox" checked> Lock exposure and white balance</label>'+
    '<label>Solo group<select name="solo"></select></label>'+action("before","Set A from current")+action("after","Set B from current")+
    action("show-a","Show A")+action("show-b","Show B")+action("render-pair","Render A/B")+action("export","Export paired views")+
    '</div><div class="light-previews" data-pair></div></section><p class="source-layer" role="status" data-status></p>';
  const fieldFor = name => root.querySelector('[name="'+name+'"]');
  const status = message => root.querySelector("[data-status]").textContent = message;
  let mode="looks", previous=null, undo=[], pictures=[], urls=[], busy=false;
  const update = (next, persist = false, label) => {
    api.set(next, persist);
    if (label) status(label);
    refresh();
  };
  const edit = next => {
    const old=api.state();
    undo.push(old);
    undo=undo.slice(-20);
    update(next,true);
  };
  const withEnvironment = (state, change) => ({...state,active:{...state.active,environment:{...state.active.environment,...change}}});
  const fixtures = () => api.state().active.fixtures;
  function refresh() {
    const state=api.state();
    if (!state?.active) return;
    const {environment,camera,groups}=state.active;
    for (const key of [...Object.keys(controls),"sky","backdrop"]) {
      const input=fieldFor(key);
      if (input && document.activeElement!==input) input.value=camera[key] ?? environment[key] ?? "";
    }
    fieldFor("sunMode").value=environment.mode;
    fieldFor("aperture").replaceChildren(new Option("No exterior doorway reviewed",""),...api.apertures().map(item=>new Option(item.label,item.id)));
    fieldFor("aperture").value=api.review().daylightAperture ?? "";
    if(document.activeElement!==fieldFor("apertureHeight"))fieldFor("apertureHeight").value=api.review().apertureHeight ?? 2200;
    root.querySelector("[data-site]").hidden=environment.mode!=="site";
    for (const input of root.querySelectorAll('[name^="site-"]')) {
      if (document.activeElement!==input) input.value=environment.site?.[input.name.slice(5)] ?? "";
    }
    fieldFor("look").value=state.look ?? "overcast";
    fieldFor("saved").replaceChildren(new Option("Choose a saved look",""),...Object.keys(state.saved).map(name=>new Option(name,name)));
    fieldFor("savedScene").replaceChildren(new Option("Choose a project scene",""),...Object.keys(state.scenes).map(name=>new Option(name,name)));
    const selected=api.selection();
    fieldFor("fixture").replaceChildren(...fixtures().map(item=>new Option(item.label,item.id,false,selected.includes(item.id))));
    const item=fixtures().find(item=>selected.includes(item.id));
    root.querySelector("[data-inspector]").hidden=!item;
    const fixtureGroups=[...new Set(fixtures().map(item=>item.group).filter(Boolean))];
    fieldFor("solo").replaceChildren(new Option("All groups",""),...fixtureGroups.map(group=>new Option(group,group)));
    fieldFor("solo").value=api.review().solo ?? "";
    fieldFor("lockPhoto").checked=api.review().lockPhoto!==false;
    if (item) {
      root.querySelector("[data-description]").textContent=item.label+" · "+(item.proposed===false?"Existing fixture":"Proposed fixture")+
        (item.ratedLumens ? " · "+item.ratedLumens+" lm rated" : " · output assumed");
      for (const input of root.querySelectorAll('[name^="fixture-"]')) {
        if (document.activeElement!==input) input.value=item[input.name.slice(8)] ?? "";
      }
      fieldFor("groupDim").value=groups[item.group] ?? 1;
      fieldFor("drop").value=api.ceiling()-item.lift;
      fieldFor("overTable").value=item.lift-760;
    }
  }
  function changeFixture(change) {
    const ids=api.selection(), state=api.state();
    edit(fixtures().filter(item=>ids.includes(item.id)).reduce((next,item)=>upsertLightingFixture(next,{...item,...change}),state));
  }
  function newFixture(definition,point,changes={}) {
    const state=api.state();
    const def=fixtureDefinitions[definition];
    const mount=definition==="dome"?760:definition==="pendant"?1700:api.ceiling()-75;
    const id="lighting:fixture:"+crypto.randomUUID();
    const fixture={...def,...def?.defaults,id,label:def?.label ?? definition,definition,position:point,lift:mount,
      group:definition==="pendant"?"dining":definition==="dome"?"seating":"accent",proposed:true,...changes};
    edit(upsertLightingFixture(state,fixture));
    api.select([id]);
    refresh();
    return id;
  }
  function aim() {
    const first=fixtures().find(item=>api.selection().includes(item.id));
    if (!first) return status("Select a fixture first.");
    status("Click the point to light in the plan. The target height is 760 mm.");
    api.point(point=>{
      const dx=point[0]-first.position[0], dz=first.position[1]-point[1];
      const angle=(first.angle ?? 0)*Math.PI/180, dy=760-first.lift;
      const local=[dx*Math.cos(angle)-dz*Math.sin(angle),dy,dx*Math.sin(angle)+dz*Math.cos(angle)];
      changeFixture({direction:local.map(value=>value/(Math.hypot(...local)||1))});
      status("Aim updated.");
    });
  }
  function showPreview(container, blob, caption) {
    const url=URL.createObjectURL(blob);
    urls.push(url);
    const figure=document.createElement("figure"), image=document.createElement("img"), title=document.createElement("figcaption");
    image.src=url; image.alt=caption; title.textContent=caption;
    figure.append(image,title); container.append(figure);
  }
  async function renderPair(single) {
    if (busy) return;
    const review=api.review();
    const views=single ? [{active:api.state().active,name:fieldFor("look").selectedOptions[0]?.text ?? "Current look"}] : [review.a,review.b];
    if (views.some(item=>!item)) return status("Set both A and B to compare.");
    const pose=review.camera ?? api.camera();
    if (!pose) return status("Open the 3D room before rendering.");
    busy=true;
    const container=root.querySelector(single?"[data-previews]":"[data-pair]");
    if (!single) { urls.forEach(URL.revokeObjectURL); urls=[]; pictures=[]; container.replaceChildren(); }
    try {
      for (const [index,entry] of views.entries()) {
        const photo=review.lockPhoto!==false && !single ? views[0].active.camera : entry.active.camera;
        const active={...entry.active,camera:photo};
        status(single?"Rendering look preview…":"Rendering comparison "+(index===0?"A":"B")+"…");
        const blob=await api.render(active,pose,review.solo);
        showPreview(container,blob,single?entry.name:index===0?"A":"B");
        if (!single) pictures.push(blob);
        if (single && container.children.length>6) container.firstElementChild.remove();
      }
      status(single?"Final lighting preview ready.":"A/B ready from the locked camera.");
    } catch (error) {status(error.message);} finally {busy=false;}
  }
  async function exportPair() {
    if (pictures.length!==2) return status("Render A/B first.");
    const images=await Promise.all(pictures.map(blob=>createImageBitmap(blob)));
    const canvas=document.createElement("canvas");
    canvas.width=images[0].width+images[1].width;
    canvas.height=Math.max(...images.map(image=>image.height));
    const ctx=canvas.getContext("2d");
    ctx.drawImage(images[0],0,0);ctx.drawImage(images[1],images[0].width,0);
    images.forEach(image=>image.close());
    canvas.toBlob(blob=>{if(blob)downloadFile(blob,"lighting-AB.png");},"image/png");
  }
  root.addEventListener("change", event=>{
    const input=event.target, name=input.name, state=api.state();
    if (!name || !state?.active) return;
    if (name==="look") { previous ??=state; update(applyLightingLook(state,input.value)); }
    else if (name==="saved" && input.value) {previous ??=state;update(restoreLightingLook(state,input.value));}
    else if (name==="savedScene" && input.value) {previous ??=state;update(restoreLightingScene(state,input.value));}
    else if (name==="aperture") api.setReview({daylightAperture:input.value});
    else if (name==="apertureHeight" && input.checkValidity() && input.value) api.setReview({apertureHeight:input.valueAsNumber});
    else if (name==="sunMode") {previous ??=state;update(withEnvironment(state,{mode:input.value}));}
    else if (name.startsWith("site-") && input.checkValidity()) {
      previous ??=state;
      update(withEnvironment(state,{site:{...state.active.environment.site,
        [name.slice(5)]:input.type==="number"?input.valueAsNumber:input.value}}));
    }
    else if (name==="fixture") api.select([...input.selectedOptions].map(option=>option.value));
    else if (name==="groupDim") {
      const item=fixtures().find(item=>api.selection().includes(item.id));
      if (item?.group) edit(setLightingGroup(state,item.group,input.valueAsNumber));
    } else if (name==="solo" || name==="lockPhoto") {
      api.setReview({[name]:name==="solo"?input.value:input.checked});
    } else if (name==="drop" || name==="overTable") {
      if (input.checkValidity()) changeFixture({lift:name==="drop"?api.ceiling()-input.valueAsNumber:760+input.valueAsNumber});
    } else if (name==="swap" && input.value) {
      const first=fixtures().find(item=>api.selection().includes(item.id)), def=fixtureDefinitions[input.value];
      if (first && def && (first.definition===input.value || ["spot","strip"].includes(first.definition) && ["spot","strip"].includes(input.value))) {
        changeFixture({...def,...def.defaults,definition:input.value,position:first.position,lift:first.lift,direction:first.direction,angle:first.angle,group:first.group});
      } else status("Select a fixture with a compatible mounting type.");
      input.value="";
    } else if (name.startsWith("fixture-")) {
      if (input.checkValidity()) changeFixture({[name.slice(8)]:input.type==="number"?(input.value?input.valueAsNumber:null):input.value});
    } else if (["exposure","whiteBalance"].includes(name) && input.checkValidity()) {
      previous ??=state;update({...state,active:{...state.active,camera:{...state.active.camera,[name]:input.valueAsNumber}}});
    } else if ((controls[name] || ["sky","backdrop"].includes(name)) && input.checkValidity()) {
      previous ??=state;
      update(withEnvironment(state,{[name]:input.type==="number"?input.valueAsNumber:input.value}));
    }
  });
  root.addEventListener("click",event=>{
    const name=event.target.closest("[data-action]")?.dataset.action;
    if (!name || busy) return;
    const state=api.state(), review=api.review();
    if (["looks","design","review"].includes(name)) {
      mode=name;
      for (const panel of root.querySelectorAll("[data-panel]")) panel.hidden=panel.dataset.panel!==name;
      for (const button of root.querySelectorAll(".light-tools:first-child [data-action]")) {
        if (["looks","design","review"].includes(button.dataset.action)) button.setAttribute("aria-pressed",String(button.dataset.action===mode));
      }
      api.mode(name);
    } else if (name==="apply") {previous=null;update(state,true,"Lighting applied.");}
    else if (name==="revert" && previous) {const prior=previous;previous=null;update(prior,false,"Lighting preview reverted.");}
    else if (name==="save") {
      const title=fieldFor("lookName").value.trim();
      if (!title) return status("Enter a name for the look.");
      previous=null;
      update(saveLightingScene(saveLightingLook(state,title),title),true,'Saved “'+title+'”.');
    } else if (name==="undo" && undo.length) update(undo.pop(),true,"Last fixture edit undone.");
    else if (name==="duplicate") edit(api.selection().reduce((next,id)=>duplicateLightingFixture(next,id),state));
    else if (name==="aim") aim();
    else if (name==="frame" && !api.frame()) status("Select a fixture in the 3D view to frame it.");
    else if (name==="suggest" || name==="reading") {
      const kind=name==="reading"?"dome":"pendant";
      const proposed=api.suggest(kind);
      if (!proposed) return status("No compatible drawn table is available for this suggestion.");
      if (fixtures().some(item=>item.definition===kind)) return status("A matching light is already available. Select it to adjust the lighting pool.");
      newFixture(proposed.definition,proposed.position,{supportId:proposed.supportId,lift:proposed.lift});
      status("A proposed fixture was added. Undo removes the proposal.");
    } else if (name==="north") {
      status("Click two points along drawing north.");
      api.point(a=>api.point(b=>{
        const active=api.state();
        const north=(Math.atan2(b[0]-a[0],b[1]-a[1])*180/Math.PI+360)%360;
        edit(withEnvironment(active,{site:{...active.active.environment.site,north}}));
        status("Drawing north set.");
      }));
    }
    else if (name==="place" || name==="accent") {
      status("Click the proposed mounting point in plan.");
      api.point(point=> {
        const id=newFixture(name==="accent"?"spot":fieldFor("definition").value,point);
        if (name==="accent") {api.select([id]);aim();}
      });
    } else if (name==="run") {
      status("Click the start and end of the run in plan.");
      api.point(a=>api.point(b=>{
        const delta=b.map((value,i)=>value-a[i]), length=Math.hypot(...delta);
        if (length<200) return status("Choose two points at least 200 mm apart.");
        newFixture("strip",a.map((value,i)=>(value+b[i])/2),{
          rectangleHeight:length/1000,angle:Math.atan2(delta[0],delta[1])*180/Math.PI,group:"Linear runs"
        });
      }));
    } else if (name==="camera") {
      const camera=api.camera();
      if (camera) {api.setReview({camera});status("Comparison camera locked.");}
    } else if (name==="before" || name==="after") {
      const key=name==="before"?"a":"b";
      api.setReview({[key]:{active:structuredClone(state.active)},camera:review.camera ?? api.camera()});
      status((key==="a"?"A":"B")+" saved for comparison.");
    } else if (name==="show-a" || name==="show-b") {
      const selected=review[name.slice(-1)];
      if (selected) {previous ??=state;update({...state,active:selected.active});api.restore(review.camera);}
    } else if (name==="preview-look") void renderPair(true);
    else if (name==="render-pair") void renderPair(false);
    else if (name==="export") void exportPair();
  });
  return { refresh, reset(){previous=null;undo=[];pictures=[];urls.forEach(URL.revokeObjectURL);urls=[];
    for (const container of root.querySelectorAll(".light-previews")) container.replaceChildren();status("");}, status };
}
