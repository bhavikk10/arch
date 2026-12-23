const DEGREES = Math.PI / 180;
const wrap = value => (value % 360 + 360) % 360;
const number = (value, fallback, min, max) => Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const vector = (value, length, fallback, min = -1e8, max = 1e8) =>
  Array.isArray(value) && value.length === length && value.every(Number.isFinite)
    ? value.map(item => number(item, 0, min, max)) : [...fallback];
const choices = (value, allowed, fallback) => allowed.includes(value) ? value : fallback;
const record = value => value && typeof value === "object" && !Array.isArray(value) ? value : {};
const key = value => typeof value === "string" && value.trim().length <= 80 && !["__proto__", "prototype", "constructor"].includes(value.trim())
  ? value.trim() : "";
const mounts = ["floor", "tabletop", "wall", "ceiling", "suspended", "recessed"];
const shapes = ["point", "spot", "disc", "rectangle", "linear"];

export const fixtureDefinitions = {
  dome: { label: "Dome table lamp", assetId: "studio-lighting-dome", mount: "tabletop", shape: "point",
    emitterOffset: [0, 310, 0], direction: [0, -1, 0], beam: 100, softness: .4, kelvin: 2700, size: .10,
    emission: .42, power: 12, lift: 480, group: "seating",
    source: "V3 dome GLB geometry. Emitter position and output are concept assumptions." },
  pendant: { label: "Brass dining pendant", assetId: "studio-lighting-pendant", mount: "suspended", shape: "spot",
    emitterOffset: [0, -20, 0], direction: [0, -1, 0], beam: 72, softness: .32, kelvin: 2900, size: .14,
    emission: .28, power: 34, lift: 1700, group: "dining",
    source: "V3 brass pendant GLB geometry. Emitter position and output are concept assumptions." },
  spot: { label: "Recessed spot", mount: "ceiling", shape: "spot", emitterOffset: [0, 0, 0], direction: [0, -1, 0],
    beam: 35, softness: .24, kelvin: 3000, size: .08, emission: .15, power: 16, lift: 2650, group: "accent",
    source: "Generic concept fixture. Output assumed." },
  strip: { label: "Linear strip", mount: "wall", shape: "linear", emitterOffset: [0, 0, 0], direction: [0, -1, 0],
    beam: 100, softness: .35, size: 1.2, rectangleHeight: .05, kelvin: 3000, emission: .25, power: 12, lift: 2000,
    group: "accent", source: "Generic concept fixture. Output assumed." }
};

const look = (label, description, environment, groups) => ({ label, description, environment, groups });
export const lightingLooks = {
  overcast: look("Soft overcast","Diffuse window light for material review.",
    { daylight:1, artificial:.36, kelvin:3100, azimuth:105, elevation:48, sky:"overcast", sun:0, fill:1.22, backdrop:"neutral" },
    { dining:.45, seating:.38, circulation:.3, accent:.24 }),
  daylight: look("Clear daylight","Cool sky fill with a direct sun path where glazing admits it.",
    { daylight:1.12, artificial:.25, kelvin:3200, azimuth:135, elevation:53, sky:"clear", sun:1.18, fill:.77, backdrop:"sky" },
    { dining:.23, seating:.23, circulation:.2, accent:.12 }),
  afternoon: look("Late-afternoon sun","Lower directional light across the floor where openings permit it.",
    { daylight:1, artificial:.32, kelvin:2950, azimuth:255, elevation:19, sky:"hazy", sun:1.35, fill:.60, backdrop:"sky" },
    { dining:.55, seating:.42, circulation:.20, accent:.20 }),
  blue: look("Blue hour","Cool sky at the openings and warmer practical lights inside.",
    { daylight:.32, artificial:1, kelvin:2630, azimuth:270, elevation:-5, sky:"clear", sun:0, fill:.47, backdrop:"sky" },
    { dining:.9, seating:.84, circulation:.42, accent:.65 }),
  hosting: look("Evening hosting","The dining pool leads, with lower light around it.",
    { daylight:.12, artificial:1.20, kelvin:2780, azimuth:270, elevation:-11, sky:"hazy", sun:0, fill:.25, backdrop:"neutral" },
    { dining:1, seating:.43, circulation:.28, accent:.37 }),
  quiet: look("Quiet evening","Local reading pools and low overheads.",
    { daylight:.11, artificial:.88, kelvin:2550, azimuth:270, elevation:-14, sky:"hazy", sun:0, fill:.18, backdrop:"neutral" },
    { dining:.22, seating:1, circulation:.18, accent:.35 })
};

function normalizeEnvironment(value) {
  const input = record(value);
  const base = lightingLooks.overcast.environment;
  return {
    daylight: number(input.daylight, base.daylight, 0, 3), artificial: number(input.artificial, base.artificial, 0, 3),
    kelvin: number(input.kelvin, base.kelvin, 1800, 10000),
    azimuth: Number.isFinite(input.azimuth) ? wrap(input.azimuth) : base.azimuth,
    elevation: number(input.elevation, base.elevation, -90, 90), sky: choices(input.sky, ["clear", "hazy", "overcast"], base.sky),
    sun: number(input.sun, base.sun, 0, 3), fill: number(input.fill, base.fill, 0, 3),
    backdrop: choices(input.backdrop, ["neutral", "sky"], base.backdrop),
    backdropLevel: number(input.backdropLevel,1,0,2),
    mode: choices(input.mode, ["manual", "site"], "manual"),
    ...(input.site && { site: { ...record(input.site) } })
  };
}

function normalizeGroups(value) {
  return Object.fromEntries(Object.entries(record(value)).flatMap(([name, dim]) =>
    key(name) && Number.isFinite(dim) ? [[key(name), number(dim, 1, 0, 1)]] : []));
}

function normalizeFixture(value) {
  const source = record(value);
  const id = key(source.id);
  if (!id) return null;
  const definition = Object.hasOwn(fixtureDefinitions,source.definition) ? source.definition : "spot";
  const defaults = fixtureDefinitions[definition];
  const direction = vector(source.direction, 3, defaults.direction, -1, 1);
  const aim = Math.hypot(...direction) > .0001 ? direction.map(term=>term/Math.hypot(...direction)) : [...defaults.direction];
  const assetId = source.assetId === null ? null : key(source.assetId) || defaults.assetId;
  return {
    id, definition, label: key(source.label) || defaults.label, position: vector(source.position, 2, [0, 0]),
    lift: number(source.lift, defaults.lift, -1000, 15000), angle: Number.isFinite(source.angle) ? wrap(source.angle) : 0,
    ...(assetId !== undefined && { assetId }),
    ...(key(source.linkedId) && { linkedId: key(source.linkedId) }),
    ...(key(source.supportId) && { supportId: key(source.supportId) }),
    group: key(source.group) || defaults.group, shape: choices(source.shape, shapes, defaults.shape),
    mount: choices(source.mount, mounts, defaults.mount), emitterOffset: vector(source.emitterOffset, 3, defaults.emitterOffset, -20000, 20000),
    direction: aim, beam: number(source.beam,defaults.beam,2,170), softness: number(source.softness,defaults.softness,0,1),
    kelvin: number(source.kelvin,defaults.kelvin,1800,10000), dim: number(source.dim,1,0,1), power: number(source.power,defaults.power,0,500),
    ratedLumens: Number.isFinite(source.ratedLumens) && source.ratedLumens >= 0 ? Math.min(100000,source.ratedLumens) : null,
    size: number(source.size,defaults.size,.005,8), rectangleHeight: number(source.rectangleHeight,defaults.rectangleHeight ?? .12,.005,8),
    emission: number(source.emission,defaults.emission,0,2), visible: source.visible !== false, proposed: source.proposed !== false,
    ...(Array.isArray(source.color) && { color: vector(source.color,3,[1,1,1],0,1) }),
    ...(key(source.runId) && { runId: key(source.runId) })
  };
}

function normalizeActive(value) {
  const input = record(value);
  const environment = normalizeEnvironment(input.environment);
  const camera = record(input.camera);
  const fixtures = (Array.isArray(input.fixtures) ? input.fixtures : []).map(normalizeFixture).filter(Boolean);
  return { environment, camera: {
    exposure: number(camera.exposure ?? input.environment?.exposure, 0, -4, 4),
    whiteBalance: number(camera.whiteBalance ?? input.environment?.whiteBalance, 6500, 2500, 10000)
  }, fixtures:[...new Map(fixtures.map(fixture=>[fixture.id, fixture])).values()],
  groups:normalizeGroups(input.groups) };
}

export function normalizeLighting(value) {
  const input = record(value);
  const look = key(input.look) || "overcast";
  const saved = Object.fromEntries(Object.entries(record(input.saved)).flatMap(([name, raw]) => {
    if (!key(name) || Object.hasOwn(lightingLooks,name)) return [];
    const recipe = record(raw);
    return [[key(name),{ label:key(name), description:"Saved studio look",
      environment:normalizeEnvironment(recipe.environment), groups:normalizeGroups(recipe.groups) }]];
  }));
  const scenes = Object.fromEntries(Object.entries(record(input.scenes)).flatMap(([name, raw]) =>
    key(name) ? [[key(name),normalizeActive(raw)]] : []));
  const active = normalizeActive(input.active);
  const ids = active.fixtures.map(fixture=>/^light:(\d+)$/.exec(fixture.id)).filter(Boolean).map(match=>Number(match[1])+1);
  return { active,saved,scenes,look,
    nextId:Math.max(1, ...ids, Math.floor(number(input.nextId,1,1,1e8))) };
}

export function applyLightingLook(value,id) {
  const state = normalizeLighting(value);
  const recipe = Object.hasOwn(lightingLooks,id) ? lightingLooks[id] : Object.hasOwn(state.saved,id) ? state.saved[id] : undefined;
  if (!recipe) return state;
  const {mode, site} = state.active.environment;
  state.active.environment = normalizeEnvironment({ ...recipe.environment, mode, ...(site && {site}) });
  state.active.groups = { ...state.active.groups, ...recipe.groups };
  return { ...state,look:id };
}

export function saveLightingLook(value,name) {
  const state = normalizeLighting(value);
  if (!key(name) || Object.hasOwn(lightingLooks,key(name))) return state;
  const {mode,site,...environment} = state.active.environment;
  return { ...state, saved:{ ...state.saved,[key(name)]:{ label:key(name),description:"Saved studio look",
    environment,groups:{ ...state.active.groups } } } };
}

export const restoreLightingLook = applyLightingLook;

export function saveLightingScene(value,name) {
  const state = normalizeLighting(value);
  return key(name) ? { ...state,scenes:{ ...state.scenes,[key(name)]:normalizeActive(state.active) } } : state;
}

export function restoreLightingScene(value,name) {
  const state = normalizeLighting(value);
  return Object.hasOwn(state.scenes,name) ? { ...state,active:normalizeActive(state.scenes[name]) } : state;
}

export function upsertLightingFixture(value, fixture) {
  const state = normalizeLighting(value);
  const source = record(fixture);
  const id = key(source.id) || `light:${state.nextId}`;
  const existing = state.active.fixtures.find(item=>item.id===id);
  const next = normalizeFixture({ ...existing,...source,id });
  if (existing) state.active.fixtures = state.active.fixtures.map(item=>item.id===id ? next : item);
  else state.active.fixtures.push(next);
  return normalizeLighting(state);
}

export function duplicateLightingFixture(value,id) {
  const state = normalizeLighting(value);
  const source = state.active.fixtures.find(item=>item.id===id);
  if (!source) return state;
  const { linkedId,supportId,runId,...fixture } = source;
  return upsertLightingFixture(state,{ ...fixture,id:undefined,position:[fixture.position[0]+350,fixture.position[1]],proposed:true });
}

export function setLightingGroup(value,name,level) {
  const state = normalizeLighting(value);
  if (key(name) && Number.isFinite(level)) state.active.groups[key(name)] = number(level,1,0,1);
  return state;
}

// Approximate black-body RGB suitable for a concept preview.
export function kelvinColor(kelvin) {
  const t = number(kelvin, 3000, 1800, 10000) / 100;
  const r = t <= 66 ? 255 : 329.698727446 * (t-60)**-.1332047592;
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t-60)**-.0755148492;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t-10) - 305.0447927307;
  return [r,g,b].map(channel=>number(channel,255,0,255)/255);
}

export function resolveLighting(value,{solo}={}) {
  const { active } = normalizeLighting(value);
  const { environment,camera,groups } = active;
  const site = environment.mode === "site" ? siteSunPosition(environment.site) : null;
  const resolved = { ...environment,...camera,...(site && { azimuth:site.azimuth,elevation:site.elevation }) };
  if (resolved.elevation <= 0) resolved.sun = 0;
  return { environment:resolved,fixtures:active.fixtures.map(fixture=>{
    const group = groups[fixture.group] ?? 1;
    const dim = !solo || fixture.group === solo ? fixture.dim * group : 0;
    const watts = fixture.ratedLumens === null ? fixture.power : fixture.ratedLumens / 55;
    const kelvin = number(fixture.kelvin + environment.kelvin - 3000,fixture.kelvin,1800,10000);
    return { ...fixture,dim,power:watts*dim,color:fixture.color ?? kelvinColor(kelvin),emission:fixture.emission*dim };
  }),groups,site };
}

/** Approximate geometric sun. NOAA GML fractional-year equations (no refraction or terrain correction).
 *  https://www.gml.noaa.gov/grad/solcalc/solareqns.PDF
 */
export function siteSunPosition(value) {
  const {latitude,longitude,date,time,utcOffset,north=0} = record(value);
  if (![latitude,longitude,utcOffset,north].every(Number.isFinite) || Math.abs(latitude)>90 ||
      Math.abs(longitude)>180 || Math.abs(utcOffset)>14 || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const [hours,minutes] = time.split(":").map(Number);
  if (hours>23 || minutes>59) return null;
  const year = Number(date.slice(0,4));
  if (year<1901 || year>2099) return null;
  const midnight = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(+midnight) || midnight.toISOString().slice(0,10)!==date) return null;
  const days = (Date.UTC(year+1,0,1)-Date.UTC(year,0,1))/86400000;
  const day = (+midnight-Date.UTC(year,0,1))/86400000;
  const hour = hours+minutes/60;
  const y = 2*Math.PI/days*(day+(hour-12)/24);
  const eot = 229.18*(.000075+.001868*Math.cos(y)-.032077*Math.sin(y)-.014615*Math.cos(2*y)-.040849*Math.sin(2*y));
  const decl = .006918-.399912*Math.cos(y)+.070257*Math.sin(y)-.006758*Math.cos(2*y)+.000907*Math.sin(2*y)
    -.002697*Math.cos(3*y)+.00148*Math.sin(3*y);
  const angle = (wrap((hour*60+eot+4*longitude-60*utcOffset)/4)-180)*DEGREES;
  const lat = latitude*DEGREES;
  const vertical = Math.sin(lat)*Math.sin(decl)+Math.cos(lat)*Math.cos(decl)*Math.cos(angle);
  const elevation = Math.asin(Math.max(-1,Math.min(1,vertical)))/DEGREES;
  const siteAzimuth = wrap(Math.atan2(Math.sin(angle),Math.cos(angle)*Math.sin(lat)-Math.tan(decl)*Math.cos(lat))/DEGREES+180);
  return { azimuth:wrap(siteAzimuth+north),siteAzimuth,elevation };
}
