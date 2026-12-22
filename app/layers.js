import * as T from "three";
import { json2satrec, propagate, gstime, eciToGeodetic } from "satellite.js";
import { scene, vec, D, U, BASE, view, gridTexture, camera } from "./world";
import { Markers, lineLayer, greatCircle, tickClock } from "./markers";
import * as feeds from "./feeds";
import { field, sample, currentHour, radar, radarAt } from "./weather";

const MINUTE = 60000;
const planesMoved = () =>
  !planesAt || planesAt.angleTo(vec(view.goalLat, view.goalLon)) > 3 * D;
export const layers = {
  planes: {
    group: "Moving now",
    name: "Airplanes",
    color: "#8dffa8",
    every: 10000,
    scope: "within 1,200 km of the map center",
  },
  ships: {
    group: "Moving now",
    name: "Cargo ships",
    color: "#4fd1ff",
    every: MINUTE,
    scope: "Baltic Sea only",
  },
  trains: {
    group: "Moving now",
    name: "Trains",
    color: "#ff7ab6",
    every: MINUTE,
    scope: "US, Canada and Finland",
  },
  satellites: {
    group: "Moving now",
    name: "Satellites and ISS",
    color: "#c9b6ff",
    every: 120 * MINUTE,
  },
  temperature: {
    group: "Weather now",
    name: "Temperature",
    color: "#ff9457",
    weather: true,
  },
  precipitation: {
    group: "Weather now",
    name: "Precipitation",
    color: "#3d9bff",
    weather: true,
    every: 4 * MINUTE,
  },
  wind: { group: "Weather now", name: "Wind", color: "#d7f5ff", weather: true },
  clouds: {
    group: "Weather now",
    name: "Clouds and storms",
    color: "#e6eef5",
    weather: true,
  },
  airports: {
    group: "Networks",
    name: "Airports and flight routes",
    color: "#ffe9b0",
  },
  ports: {
    group: "Networks",
    name: "Ports and shipping lanes",
    color: "#2f9fc4",
  },
  rail: { group: "Networks", name: "Rail lines", color: "#b0648a" },
  city: { group: "Map", name: "City lights and labels", color: "#ffbe6b" },
  daynight: { group: "Map", name: "Day and night", color: "#8fb7ff" },
};
const markers = {
  planes: new Markers("plane", layers.planes.color, 15),
  ships: new Markers("ship", layers.ships.color, 13),
  trains: new Markers("train", layers.trains.color, 13),
  satellites: new Markers("satellite", layers.satellites.color, 16),
  clouds: new Markers("storm", "#ff5b5b", 30),
  airports: new Markers("dot", layers.airports.color, 5),
  ports: new Markers("dot", layers.ports.color, 6),
};
for (const [k, m] of Object.entries(markers))
  m.points.renderOrder = ["airports", "ports"].includes(k) ? 1 : 2;
const statics = {};
const reference = (name) =>
  (statics[name] ??= fetch(BASE + "ref/" + name + ".json").then((r) => {
    if (!r.ok) throw Error("Reference file missing");
    return r.json();
  }));
const objects = {}; // extra scene objects per layer

// Loaders resolve to {text, time} for the status line.
const count = (n, noun) => n.toLocaleString("en-US") + " " + noun;
const moving = (k, noun, coast) => async () => {
  const r = await feeds[k]();
  if (!r.items.length) throw Error("No current positions from " + r.source);
  markers[k].set(r.items, coast);
  return {
    text: count(r.items.length, noun) + " · " + r.source,
    time: r.items.reduce((m, i) => Math.max(m, i.time), 0),
    partial: r.partial,
  };
};
let satellites = [],
  planesAt;
export const weatherFields = {};
const weather = async (name) => (weatherFields[name] = await field(name));
const noaa = (f) => ({ text: "NOAA GFS model", time: f.valid, valid: true });
const load = {
  async planes() {
    planesAt = vec(view.goalLat, view.goalLon);
    const show = (items) => {
      markers.planes.set(items, 60);
      return Object.assign(state.planes, {
        error: null,
        text: count(items.length, "airborne") + " · adsb.fi",
        time: items.reduce((m, i) => Math.max(m, i.time), 0),
      });
    };
    const r = await feeds.planes(
      { lat: view.goalLat, lon: view.goalLon },
      show,
      planesMoved,
    );
    const { text, time } = show(r.items);
    return { text, time };
  },
  ships: moving("ships", "ships", 90),
  trains: moving("trains", "trains", 0),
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
      text: count(satellites.length, "tracked") + " · CelesTrak orbits",
      live: true,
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
      ...noaa(f),
      text: r
        ? "US: NOAA radar, " +
          new Date(r.time).toISOString().slice(11, 16) +
          " UTC. Elsewhere: NOAA GFS model"
        : "NOAA GFS model, US radar unavailable",
      partial: !r,
    };
  },
  async wind() {
    const [u] = await Promise.all([weather("u"), weather("v")]);
    return noaa(u);
  },
  async clouds() {
    const [f, s] = await Promise.allSettled([weather("cloud"), feeds.storms()]);
    if (f.status === "rejected") throw f.reason;
    gridTexture(
      "cloudMap",
      f.value.nx,
      f.value.ny,
      1,
      (i) => f.value.values[i] * 2.55,
    );
    markers.clouds.set(s.status === "fulfilled" ? s.value : []);
    drop("clouds");
    if (s.status === "fulfilled" && s.value.length)
      objects.clouds = [
        lineLayer(
          s.value.map((x) => x.track),
          "#ff5b5b",
          0.7,
          1.0015,
        ),
      ];
    return {
      ...noaa(f.value),
      text:
        "NOAA GFS model · " +
        (s.status === "fulfilled"
          ? count(
              s.value.length,
              s.value.length === 1 ? "active storm" : "active storms",
            ) + ", NASA EONET"
          : "storm list unavailable"),
      partial: s.status === "rejected",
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
    return { text: count(list.length, "with scheduled flights") };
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
    return { text: count(list.length, "ports") + " · reference map" };
  },
  async rail() {
    objects.rail ??= [
      lineLayer(await reference("rail"), layers.rail.color, 0.5),
    ];
    return { text: "Natural Earth reference map" };
  },
  async city() {
    labels = await reference("labels");
    return { text: "Night lights, " + count(labels.length, "city names") };
  },
  async daynight() {
    return { text: "Sun position computed for now", live: true };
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
      { error: null, partial: false, time: 0, valid: false, live: false },
      await load[k](),
    );
    s.hour = currentHour();
  } catch (e) {
    s.error = e.name === "TimeoutError" ? "Timed out" : e.message;
    // Old positions are worse than none.
    if (markers[k] && layers[k].every) markers[k].set([]);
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
        ? Date.now() - s.tried > (every ? Math.max(MINUTE, every / 2) : MINUTE)
        : every
          ? Date.now() - s.tried > every || (k === "planes" && planesMoved())
          : weather && s.hour !== currentHour());
    if (due) refresh(k);
  }
}
setInterval(poll, 2000);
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
  markers.satellites.set(
    satellites.flatMap((s) => {
      const a = at(s.orbit, now),
        b = at(s.orbit, later);
      if (!a || !b || !Number.isFinite(a[2])) return [];
      const dLon = Math.sin((b[1] - a[1]) * D) * Math.cos(b[0] * D);
      const heading =
        Math.atan2(
          dLon,
          Math.cos(a[0] * D) * Math.sin(b[0] * D) -
            Math.sin(a[0] * D) *
              Math.cos(b[0] * D) *
              Math.cos((b[1] - a[1]) * D),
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
    }),
    3,
  );
}

// Wind: particles carried by the real 10 m wind field, sped up to be visible.
const N = 5000,
  TAIL = 9;
const wind = {
  at: new Float32Array(N * 3), // lat, lon, life
  trail: new Float32Array(N * (TAIL + 1) * 3),
  lines: new T.LineSegments(
    new T.BufferGeometry(),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `attribute float fade;varying float f;
 void main(){f=fade;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying float f;void main(){gl_FragColor=vec4(.86,.96,1.,f*.75);}`,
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
  const out = wind.lines.geometry.attributes.position,
    rate = 0.55 / Math.sqrt(view.zoom);
  for (let i = 0; i < N; i++) {
    const k = i * 3;
    if ((wind.at[k + 2] -= h) <= 0 || Math.abs(wind.at[k]) > 88) spawn(i);
    const lat = wind.at[k],
      lon = wind.at[k + 1];
    wind.at[k] += sample(v, lat, lon) * rate * h;
    wind.at[k + 1] +=
      (sample(u, lat, lon) * rate * h) / Math.max(0.05, Math.cos(lat * D));
    const t = i * (TAIL + 1) * 3;
    wind.trail.copyWithin(t + 3, t, t + TAIL * 3);
    vec(wind.at[k], wind.at[k + 1], 1.002).toArray(wind.trail, t);
    for (let j = 0; j < TAIL; j++)
      out.array.set(
        wind.trail.subarray(t + j * 3, t + j * 3 + 6),
        (i * TAIL + j) * 6,
      );
  }
  out.needsUpdate = true;
}

let routeLine;
export function showRoute(stops) {
  if (routeLine) {
    scene.remove(routeLine);
    routeLine.geometry.dispose();
    routeLine.material.dispose();
    routeLine = null;
  }
  if (!stops) return;
  const pts = [];
  for (let i = 1; i < stops.length; i++) {
    const arc = greatCircle(stops[i - 1], stops[i]);
    for (let j = 1; j < arc.length; j++) pts.push(arc[j - 1], arc[j]);
  }
  routeLine = new T.LineSegments(
    new T.BufferGeometry().setFromPoints(pts),
    new T.LineBasicMaterial({
      color: layers.planes.color,
      transparent: true,
      opacity: 0.85,
    }),
  );
  scene.add(routeLine);
}
export async function airportsByCode() {
  const list = await reference("airports");
  return new Map(list.map((a) => [a[0], a]));
}
export function pick(x, y, reach) {
  let best;
  for (const k of [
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
    if (hit && (!best || cost < best.cost)) best = { k, item: hit.item, cost };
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
  return same ? markers[k].items.find(same) : item;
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
export function update(dt) {
  tickClock();
  const on = (k) => enabled.has(k) && state[k] && !state[k].error;
  for (const [k, m] of Object.entries(markers)) m.points.visible = on(k);
  for (const [k, list] of Object.entries(objects))
    for (const o of list) o.visible = on(k);
  const near = Math.min(
    1.7,
    0.75 + camera.position.length() ** -1 * 0.35 + view.zoom * 0.06,
  );
  for (const m of Object.values(markers))
    m.points.material.uniforms.size.value = m.size * near;
  U.daynight.value = +enabled.has("daynight");
  U.lights.value = +enabled.has("city");
  U.clouds.value = +(on("clouds") && !!weatherFields.cloud);
  U.heat.value = +(on("temperature") && !!weatherFields.temperature);
  U.rain.value = +(on("precipitation") && !!weatherFields.rain);
  if (on("satellites") && Date.now() - placed > 1000) placeSatellites();
  wind.lines.visible = on("wind");
  if (wind.lines.visible) blow(dt);
}
export function find(q, fold) {
  const out = [];
  for (const [k, key] of [
    ["planes", "callsign"],
    ["ships", "name"],
    ["trains", "name"],
    ["satellites", "name"],
  ])
    if (enabled.has(k))
      for (const item of markers[k].items) {
        if (item[key] && fold(item[key]).includes(q)) out.push({ k, item });
        if (out.length >= 5) return out;
      }
  return out;
}
