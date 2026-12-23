import * as T from "three";
import { json2satrec, propagate, gstime, eciToGeodetic } from "satellite.js";
import {
  scene,
  project,
  vec,
  D,
  U,
  BASE,
  view,
  gridTexture,
  byteTexture,
  maxTexture,
} from "./world";
import * as models from "./models";
import { where, Markers, lineLayer, arc, tickClock } from "./markers";
import * as feeds from "./feeds";
import {
  field,
  sample,
  currentHour,
  radar,
  radarAt,
  satelliteClouds,
} from "./weather";

const MINUTE = 60000;
const NOAA = ["NOAA", "https://www.nco.ncep.noaa.gov/pmb/products/gfs/"];
export const layers = {
  planes: {
    name: "Airplanes",
    color: "#5dffb0",
    every: 5000,
    source: ["adsb.fi", "https://adsb.fi"],
  },
  ships: {
    name: "Cargo ships",
    short: "Ships",
    color: "#45c8ff",
    every: 15000,
    source: [
      "Open Waters AIS and Fintraffic",
      "https://openwaters.io/ais/#license",
    ],
  },
  trains: {
    name: "Trains",
    color: "#ff5fa8",
    every: MINUTE,
    source: ["Amtraker and Fintraffic", "https://amtraker.com"],
  },
  satellites: {
    name: "Satellites",
    color: "#b9a2ff",
    every: 120 * MINUTE,
    source: ["CelesTrak", "https://celestrak.org"],
  },
  temperature: {
    name: "Temperature",
    color: "#ff9457",
    weather: true,
    source: NOAA,
  },
  precipitation: {
    name: "Rain and snow",
    color: "#4aa3ff",
    weather: true,
    every: 4 * MINUTE,
    source: NOAA,
  },
  wind: { name: "Wind", color: "#a9f0ff", weather: true, source: NOAA },
  clouds: {
    name: "Clouds and storms",
    short: "Clouds",
    color: "#ffffff",
    weather: true,
    every: 15 * MINUTE,
    source: ["NOAA and NASA", "https://registry.opendata.aws/noaa-gmgsi/"],
  },
  airports: {
    name: "Airports",
    color: "#ffe39a",
    source: ["OurAirports", "https://ourairports.com"],
  },
  ports: {
    name: "Ports and lanes",
    short: "Ports",
    color: "#2fb5e0",
    source: [
      "Natural Earth and Benden 2022",
      "https://doi.org/10.5281/zenodo.6361763",
    ],
  },
  rail: {
    name: "Rail lines",
    color: "#d9709f",
    source: ["Natural Earth", "https://www.naturalearthdata.com"],
  },
  city: {
    name: "Cities",
    color: "#ffbe6b",
    source: ["Natural Earth", "https://www.naturalearthdata.com"],
  },
  daynight: {
    name: "Day and night",
    color: "#8fb7ff",
    source: ["Astronomy Engine", "https://github.com/cosinekitty/astronomy"],
  },
};
const markers = {
  planes: new Markers({
    color: layers.planes.color,
    dot: 5.5,
    model: models.plane(),
    size: 46,
    trail: { seconds: 900, pixels: 30, width: 1.5 },
  }),
  ships: new Markers({
    color: layers.ships.color,
    dot: 6,
    model: models.ship(),
    size: 40,
    trail: { seconds: 5400, pixels: 22, width: 2.2, wake: true },
  }),
  trains: new Markers({
    color: layers.trains.color,
    dot: 7,
    model: models.train(),
    size: 42,
  }),
  satellites: new Markers({
    color: layers.satellites.color,
    dot: 7,
    model: models.satellite(),
    size: 46,
    trail: { seconds: 420, pixels: 60, width: 1.6 },
  }),
  station: new Markers({
    color: "#ffffff",
    dot: 12,
    model: models.station(),
    size: 84,
    trail: { seconds: 900, pixels: 140, width: 2.4 },
  }),
  clouds: new Markers({ color: "#ff5470", dot: 46, storm: true }),
  airports: new Markers({ color: layers.airports.color, dot: 3.2 }),
  ports: new Markers({ color: layers.ports.color, dot: 4 }),
};
const layerOf = (k) => (k === "station" ? "satellites" : k);
const statics = {};
const reference = (name) =>
  (statics[name] ??= fetch(BASE + "ref/" + name + ".json").then((r) => {
    if (!r.ok) throw Error("Reference file missing");
    return r.json();
  }));
const objects = {}; // extra scene objects per layer

// Loaders resolve to {n, text, time or valid} for the caption.
let satellites = [],
  clouded;
export const weatherFields = {};
const weather = async (name) => (weatherFields[name] = await field(name));
const noaa = (f) => ({ text: "Model estimate for", valid: f.valid });
const newest = (items) => items.reduce((m, i) => Math.max(m, i.time), 0);
const load = {
  async planes() {
    const items = await feeds.planes(
      view.goalZoom > 1.6
        ? {
            lat: view.goalLat,
            lon: ((((view.goalLon + 540) % 360) + 360) % 360) - 180,
          }
        : null,
    );
    markers.planes.set(items, 240, feeds.PLANE_LIFE / 1000);
    return {
      n: items.length,
      text: "in the air, worldwide sweep",
      time: newest(items),
    };
  },
  async ships() {
    const { items, worldwide } = await feeds.ships({
      lat: view.goalLat,
      lon: ((((view.goalLon + 540) % 360) + 360) % 360) - 180,
      zoom: view.zoom,
    });
    markers.ships.set(items, 120, 1200);
    return {
      n: items.length,
      text: worldwide
        ? "cargo ships and tankers, not for navigation"
        : "cargo ships and tankers, Baltic Sea only",
      time: newest(items),
    };
  },
  async trains() {
    const { items, partial } = await feeds.trains();
    markers.trains.set(items);
    return {
      n: items.length,
      text:
        "trains in the US, Canada and Finland" +
        (partial ? ", one feed is down" : ""),
      time: newest(items),
    };
  },
  async satellites() {
    const { list } = await feeds.orbits();
    satellites = list.map((o) => ({
      name: o.OBJECT_NAME,
      kind: o.kind,
      epoch: Date.parse(o.EPOCH + "Z"),
      orbit: json2satrec(o),
    }));
    placeSatellites();
    return {
      n: satellites.length,
      text: "tracked, position updated every second",
    };
  },
  async temperature() {
    const f = await weather("temperature");
    gridTexture(
      "tempMap",
      f.nx,
      f.ny,
      1,
      (i) => (f.values[i] - 273.15 + 70) * 2,
    );
    return noaa(f);
  },
  async precipitation() {
    const [m, o] = await Promise.allSettled([
      Promise.all([weather("rain"), weather("snow")]),
      radar(),
    ]);
    if (m.status === "rejected") throw m.reason;
    const [f, s] = m.value;
    gridTexture("rainMap", f.nx, f.ny, 2, (i, c) =>
      c ? s.values[i] * 255 : Math.sqrt((f.values[i] * 3600) / 30) * 255,
    );
    const r = (weatherFields.radar = o.status === "fulfilled" ? o.value : null);
    if (r) {
      gridTexture("radarMap", r.nx, r.ny, 2, (i, c) =>
        c
          ? (r.values[i] >= 0) * 255
          : Math.sqrt(Math.max(0, r.values[i]) / 30) * 255,
      );
      U.radarBox.value.set(r.west, r.north, r.nx * r.step, r.ny * r.step);
    } else U.radarBox.value.set(0, 0, 1e-6, 1e-6);
    return {
      valid: f.valid,
      text: r
        ? `US: radar at ${new Date(r.time).toISOString().slice(11, 16)} UTC. Elsewhere: model estimate for`
        : "US radar unavailable. Model estimate for",
    };
  },
  async wind() {
    const [u] = await Promise.all([weather("u"), weather("v")]);
    return noaa(u);
  },
  async clouds() {
    // The infrared image needs the ground temperature to tell cloud from cold land.
    const saver = navigator.connection?.saveData;
    const [f, i, s] = await Promise.allSettled([
      weather("cloud"),
      saver
        ? Promise.reject(Error("Data saver is on"))
        : Promise.all([satelliteClouds(maxTexture), weather("skin")]),
      feeds.storms(),
    ]);
    if (f.status === "rejected") throw f.reason;
    gridTexture(
      "cloudMap",
      f.value.nx,
      f.value.ny,
      1,
      (k) => f.value.values[k] * 2.55,
    );
    const seen = i.status === "fulfilled";
    if (seen) {
      const [image, skin] = i.value;
      if (image.time !== clouded)
        byteTexture("irMap", image.nx, image.ny, image.bytes);
      clouded = image.time;
      gridTexture(
        "skinMap",
        skin.nx,
        skin.ny,
        1,
        (k) => (skin.values[k] - 160) * 1.5,
      );
    }
    U.observed.value = +seen;
    const list = s.status === "fulfilled" ? s.value : [];
    markers.clouds.set(list);
    drop("clouds");
    if (list.length)
      objects.clouds = [
        lineLayer(
          list.map((x) => x.track),
          "#ff5470",
          0.7,
          1.0015,
        ),
      ];
    const storms =
      s.status === "rejected"
        ? "Storm list unavailable. "
        : list.length === 1
          ? "1 active storm. "
          : list.length + " active storms. ";
    return seen
      ? { text: storms + "Satellite image from", valid: i.value[0].time }
      : {
          text: storms + "Satellite image unavailable, model estimate for",
          valid: f.value.valid,
        };
  },
  async airports() {
    const list = await reference("airports");
    markers.airports.set(
      list.map(([icao, iata, name, city, lat, lon, large]) => ({
        icao,
        iata,
        name,
        city,
        lat,
        lon,
        large,
      })),
    );
    return { n: list.length, text: "airports with scheduled flights" };
  },
  async ports() {
    const [list, lanes] = await Promise.all([
      reference("ports"),
      reference("lanes"),
    ]);
    markers.ports.set(list.map(([name, lat, lon]) => ({ name, lat, lon })));
    objects.ports ??= lanes.map(([type, l]) =>
      lineLayer(
        l,
        layers.ports.color,
        { Major: 0.6, Middle: 0.3, Minor: 0.13 }[type],
      ),
    );
    return { n: list.length, text: "ports, with typical shipping lanes" };
  },
  async rail() {
    objects.rail ??= [
      lineLayer(await reference("rail"), layers.rail.color, 0.5),
    ];
    return { text: "Main lines, reference map" };
  },
  async city() {
    labels = await reference("labels");
    return { text: "Night lights, with names when zoomed in" };
  },
  async daynight() {
    return { text: "Sunlight as it falls right now" };
  },
};
export let labels = [];
function drop(k) {
  for (const o of objects[k] || []) {
    scene.remove(o);
    o.geometry.dispose();
    o.material.dispose();
  }
  delete objects[k];
}
export const enabled = new Set();
export const state = {};
async function refresh(k) {
  const s = (state[k] ??= {});
  if (s.busy) return;
  s.busy = true;
  s.tried = Date.now();
  try {
    Object.assign(
      s,
      { error: null, n: null, time: 0, valid: 0 },
      await load[k](),
    );
    s.hour = currentHour();
  } catch (e) {
    s.error = e.name === "TimeoutError" ? "Timed out" : e.message;
    // Old positions are worse than none.
    if (markers[k]) markers[k].set([]);
    if (k === "satellites") markers.station.set((satellites = []));
    if (layers[k].weather) s.hour = 0;
  }
  s.busy = false;
}
export function toggle(k, on) {
  on ? enabled.add(k) : enabled.delete(k);
  poll();
}
export function poll() {
  if (document.hidden) return;
  for (const k of enabled) {
    const s = state[k],
      { every, weather } = layers[k];
    const due =
      !s ||
      (s.error
        ? Date.now() - s.tried > (every < MINUTE ? 15000 : MINUTE)
        : every
          ? Date.now() - s.tried > every
          : weather && s.hour !== currentHour());
    if (due) refresh(k);
  }
}
setInterval(poll, 1000);
document.addEventListener("visibilitychange", poll);
export const retry = (k) => refresh(k);

let placed = 0;
function placeSatellites() {
  placed = Date.now();
  const now = new Date(),
    later = new Date(+now + 1000);
  const at = (o, d) => {
    const p = propagate(o, d)?.position;
    if (!p) return null;
    const g = eciToGeodetic(p, gstime(d));
    return [g.latitude / D, g.longitude / D, g.height];
  };
  const placedNow = satellites.flatMap((s) => {
    const a = at(s.orbit, now),
      b = at(s.orbit, later);
    if (!a || !b || !Number.isFinite(a[2])) return [];
    const dLon = Math.sin((b[1] - a[1]) * D) * Math.cos(b[0] * D);
    const heading =
      Math.atan2(
        dLon,
        Math.cos(a[0] * D) * Math.sin(b[0] * D) -
          Math.sin(a[0] * D) * Math.cos(b[0] * D) * Math.cos((b[1] - a[1]) * D),
      ) / D;
    const angle = vec(a[0], a[1]).angleTo(vec(b[0], b[1]));
    return [
      {
        ...s,
        lat: a[0],
        lon: a[1],
        km: a[2],
        alt: a[2] / 6371,
        heading,
        speed: angle * 6371000,
        time: +now,
      },
    ];
  });
  const iss = (s) => s.name.startsWith("ISS (ZARYA)");
  markers.station.set(placedNow.filter(iss), 3);
  // Modules and docked ships share the station's orbit. Show it once.
  markers.satellites.set(
    placedNow.filter(
      (s) =>
        !iss(s) &&
        !(s.kind === "Space station" && docked(s, placedNow.find(iss))),
    ),
    3,
  );
}
const docked = (a, b) =>
  b && Math.abs(a.lat - b.lat) < 0.2 && Math.abs(a.lon - b.lon) < 0.4;

// Wind: particles carried by the real 10 m wind field, sped up to be visible.
const N = 5000,
  TAIL = 9;
const wind = {
  at: new Float32Array(N * 3), // lat, lon, life
  trail: new Float32Array(N * (TAIL + 1) * 3),
  lines: new T.LineSegments(
    new T.BufferGeometry(),
    new T.ShaderMaterial({
      uniforms: { shown: { value: 0 } },
      transparent: true,
      depthWrite: false,
      vertexShader: `attribute float fade;attribute float speed;varying float f;varying float k;
 void main(){f=fade;k=speed;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform float shown;varying float f;varying float k;void main(){
 vec3 c=mix(vec3(.35,.75,1.),vec3(.75,1.,.95),smoothstep(3.,10.,k));
 c=mix(c,vec3(1.,.86,.45),smoothstep(12.,19.,k));c=mix(c,vec3(1.,.35,.4),smoothstep(20.,30.,k));
 gl_FragColor=vec4(c,clamp(f,0.,1.)*shown*(.35+.5*smoothstep(1.,12.,k)));}`,
    }),
  ),
};
{
  const g = wind.lines.geometry;
  g.setAttribute(
    "position",
    new T.BufferAttribute(new Float32Array(N * TAIL * 6), 3).setUsage(
      T.DynamicDrawUsage,
    ),
  );
  g.setAttribute(
    "fade",
    new T.BufferAttribute(
      Float32Array.from(
        { length: N * TAIL * 2 },
        (_, i) => 1 - (((i >> 1) % TAIL) + (i & 1)) / TAIL,
      ),
      1,
    ),
  );
  g.setAttribute(
    "speed",
    new T.BufferAttribute(new Float32Array(N * TAIL * 2), 1).setUsage(
      T.DynamicDrawUsage,
    ),
  );
  wind.lines.frustumCulled = false;
  wind.lines.visible = false;
  scene.add(wind.lines);
}
function spawn(i) {
  // Seed only the area in view so density holds while zoomed in.
  const reach = Math.min(90, 75 / view.zoom),
    r = Math.sqrt(Math.random()) * reach,
    a = Math.random() * 2 * Math.PI;
  const lat = view.lat + r * Math.cos(a),
    lon = view.lon + (r * Math.sin(a)) / Math.max(0.15, Math.cos(view.lat * D));
  wind.at[i * 3] = Math.max(-88, Math.min(88, lat));
  wind.at[i * 3 + 1] = lon;
  wind.at[i * 3 + 2] = 1 + Math.random() * 3;
  const p = vec(wind.at[i * 3], lon, 1.002);
  for (let j = 0; j <= TAIL; j++)
    p.toArray(wind.trail, (i * (TAIL + 1) + j) * 3);
}
let step = 0;
function blow(dt) {
  const { u, v } = weatherFields;
  if (!u || !v) return;
  step += dt;
  if (step < 1 / 30) return;
  const h = Math.min(step, 0.1);
  step = 0;
  const speeds = wind.lines.geometry.attributes.speed,
    out = wind.lines.geometry.attributes.position,
    rate = 0.55 / Math.sqrt(view.zoom);
  for (let i = 0; i < N; i++) {
    const k = i * 3;
    if ((wind.at[k + 2] -= h) <= 0 || Math.abs(wind.at[k]) > 88) spawn(i);
    const lat = wind.at[k],
      lon = wind.at[k + 1];
    const north = sample(v, lat, lon),
      east = sample(u, lat, lon);
    wind.at[k] += north * rate * h;
    wind.at[k + 1] += (east * rate * h) / Math.max(0.05, Math.cos(lat * D));
    speeds.array.fill(
      Math.hypot(north, east),
      i * TAIL * 2,
      (i + 1) * TAIL * 2,
    );
    const t = i * (TAIL + 1) * 3;
    wind.trail.copyWithin(t + 3, t, t + TAIL * 3);
    vec(wind.at[k], wind.at[k + 1], 1.002).toArray(wind.trail, t);
    for (let j = 0; j < TAIL; j++)
      out.array.set(
        wind.trail.subarray(t + j * 3, t + j * 3 + 6),
        (i * TAIL + j) * 6,
      );
  }
  out.needsUpdate = speeds.needsUpdate = true;
}

// Falling rain and snow, only where it is raining or snowing now.
const DROPS = 2600;
const drops = {
  next: 0,
  mesh: new T.LineSegments(
    new T.BufferGeometry(),
    new T.ShaderMaterial({
      uniforms: { time: U.time, shown: { value: 0 }, tall: { value: 0.03 } },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `attribute vec4 drop;uniform float time,tall;varying float a;varying float snow;
 void main(){
 snow=step(1.5,drop.z);float heavy=drop.z-2.*snow;
 float fall=fract(time*mix(1.5,.35,snow)*(.8+.4*drop.x)+drop.x);
 float len=mix(.30,.06,snow)*(.5+heavy);
 float h=max(0.,(1.-fall)+drop.y*len);
 vec3 p=position*(1.001+h*tall);
 p+=cross(normalize(position),vec3(0.,1.,0.))*snow*sin(time*2.+drop.x*40.)*tall*.08;
 a=drop.w*smoothstep(0.,.2,fall)*(1.-drop.y*.85)*(.45+.55*heavy);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
      fragmentShader: `uniform float shown;varying float a;varying float snow;
 void main(){gl_FragColor=vec4(mix(vec3(.45,.75,1.),vec3(1.,.95,1.),snow),a*shown);}`,
    }),
  ),
};
{
  const g = drops.mesh.geometry;
  g.setAttribute(
    "position",
    new T.BufferAttribute(new Float32Array(DROPS * 6), 3).setUsage(
      T.DynamicDrawUsage,
    ),
  );
  g.setAttribute(
    "drop",
    new T.BufferAttribute(new Float32Array(DROPS * 8), 4).setUsage(
      T.DynamicDrawUsage,
    ),
  );
  drops.mesh.frustumCulled = false;
  drops.mesh.visible = false;
  drops.mesh.renderOrder = 5;
  scene.add(drops.mesh);
}
const rainAt = (lat, lon) =>
  (weatherFields.radar && radarAt(weatherFields.radar, lat, lon)) ??
  sample(weatherFields.rain, lat, lon) * 3600;
function pour() {
  const { position, drop } = drops.mesh.geometry.attributes,
    reach = Math.min(85, 78 / view.zoom);
  // Replace a slice each frame, so drops follow the map and the weather.
  for (let n = 0; n < 45; n++) {
    const i = (drops.next = (drops.next + 1) % DROPS);
    let mm = 0,
      lat,
      lon;
    for (let tries = 0; tries < 10 && mm < 0.25; tries++) {
      const d = Math.sqrt(Math.random()) * reach,
        a = Math.random() * 2 * Math.PI;
      lat = Math.max(-89, Math.min(89, view.lat + d * Math.cos(a)));
      lon =
        view.lon + (d * Math.sin(a)) / Math.max(0.15, Math.cos(view.lat * D));
      mm = rainAt(lat, lon);
    }
    const p = vec(lat, lon),
      snow = weatherFields.snow && sample(weatherFields.snow, lat, lon) > 0.5,
      phase = Math.random(),
      heavy = Math.min(1, Math.sqrt(mm / 10)) * 0.99 + (snow ? 2 : 0);
    for (const end of [0, 1]) {
      p.toArray(position.array, (i * 2 + end) * 3);
      drop.array.set([phase, end, heavy, +(mm >= 0.25)], (i * 2 + end) * 4);
    }
  }
  position.needsUpdate = drop.needsUpdate = true;
  drops.mesh.material.uniforms.tall.value =
    0.05 / Math.max(0.8, view.zoom) ** 0.9;
}

let routeLine;
export function showRoute(leg) {
  if (routeLine) {
    scene.remove(routeLine);
    routeLine.geometry.dispose();
    routeLine.material.dispose();
    routeLine = null;
  }
  if (leg) routeLine = arc(...leg, layers.planes.color);
}
export async function airportsByCode() {
  const list = await reference("airports");
  return new Map(list.map((a) => [a[0], a]));
}
export function pick(x, y, reach) {
  let best;
  for (const k of [
    "station",
    "satellites",
    "planes",
    "ships",
    "trains",
    "clouds",
    "ports",
    "airports",
  ]) {
    const hit = markers[k].pick(x, y, reach);
    // Moving things win over the airport or port underneath them.
    const cost =
      hit && hit.distance + (k === "airports" || k === "ports" ? 6 : 0);
    if (hit && (!best || cost < best.cost))
      best = { k: layerOf(k), item: hit.item, cost };
  }
  return best;
}
export const latest = (k, item) => {
  const same = {
    planes: (i) => i.id === item.id,
    ships: (i) => i.id === item.id,
    trains: (i) => i.id === item.id,
    satellites: (i) => i.name === item.name,
    clouds: (i) => i.name === item.name,
  }[k];
  return same
    ? (markers[k].items.find(same) ??
        (k === "satellites" ? markers.station.items.find(same) : undefined))
    : item;
};
export function conditions(lat, lon) {
  const at = (k) => weatherFields[k] && sample(weatherFields[k], lat, lon);
  const w = {};
  if (enabled.has("temperature") && weatherFields.temperature)
    w.temperature = at("temperature") - 273.15;
  if (enabled.has("precipitation") && weatherFields.rain) {
    const seen = weatherFields.radar && radarAt(weatherFields.radar, lat, lon);
    w.radar = seen != null;
    w.rain = seen ?? at("rain") * 3600;
    w.snow = weatherFields.snow && at("snow") > 0.5;
  }
  if (enabled.has("wind") && weatherFields.u && weatherFields.v) {
    const u = at("u"),
      v = at("v");
    w.wind = Math.hypot(u, v);
    w.from = (Math.atan2(-u, -v) / D + 360) % 360;
  }
  if (enabled.has("clouds") && weatherFields.cloud) w.cloud = at("cloud");
  return w;
}
const ease = (u, to, dt) =>
  (u.value += (to - u.value) * (1 - Math.exp(-dt * 4)));
let nextGather = 0;
export function modelLocations() {
  const out = [];
  for (const m of Object.values(markers)) {
    if (!m.group.visible || !m.solid?.visible) continue;
    for (const item of m.models || []) {
      const xy = project(where(item));
      if (xy) out.push(xy);
    }
  }
  return out;
}
export function update(dt) {
  tickClock();
  const on = (k) => +(enabled.has(k) && !!state[k]?.text && !state[k].error);
  const reserved = [];
  const now = performance.now();
  const redraw = now > nextGather;
  if (redraw) nextGather = now + 175;
  for (const [k, m] of Object.entries(markers))
    m.update(on(layerOf(k)), dt, reserved, redraw);
  for (const [k, list] of Object.entries(objects))
    for (const o of list) o.visible = !!on(k);
  ease(U.daynight, +enabled.has("daynight"), dt);
  // Night lights are a coarse image, so they step back when close.
  ease(
    U.lights,
    +enabled.has("city") * Math.max(0.16, 1.08 - view.zoom * 0.19),
    dt,
  );
  ease(U.clouds, on("clouds"), dt);
  ease(U.heat, on("temperature"), dt);
  ease(U.rain, on("precipitation"), dt);
  if (on("satellites") && Date.now() - placed > 1000) placeSatellites();
  const w = wind.lines.material.uniforms.shown,
    r = drops.mesh.material.uniforms.shown;
  ease(w, on("wind"), dt);
  wind.lines.visible = w.value > 0.01;
  if (wind.lines.visible) blow(dt);
  ease(r, on("precipitation"), dt);
  drops.mesh.visible = r.value > 0.01 && !!weatherFields.rain;
  if (drops.mesh.visible) pour();
}
export function find(q, fold) {
  const out = [];
  for (const [k, key] of [
    ["planes", "callsign"],
    ["ships", "name"],
    ["trains", "name"],
    ["station", "name"],
    ["satellites", "name"],
  ])
    if (enabled.has(layerOf(k)))
      for (const item of markers[k].items) {
        if (item[key] && fold(item[key]).includes(q))
          out.push({ k: layerOf(k), item });
        if (out.length >= 5) return out;
      }
  return out;
}

// Keep the nearest few per feed so aircraft never crowd out other types.
export function nearby(lat, lon) {
  const center = vec(lat, lon);
  const found = [];
  for (const key of ["planes", "ships", "station", "satellites", "trains"]) {
    const k = layerOf(key);
    if (!enabled.has(k) || state[k]?.error) continue;
    const nearest = [];
    for (const item of markers[key].items) {
      const km = Math.round(center.angleTo(item.pos) * 6371);
      if (nearest.length >= 4 && km >= nearest.at(-1).km) continue;
      nearest.push({ k, item, km });
      nearest.sort((a, b) => a.km - b.km);
      if (nearest.length > 4) nearest.pop();
    }
    found.push(...nearest);
  }
  return found.sort((a, b) => a.km - b.km);
}
