import { PbfReader } from "pbf";
import { VectorTile } from "@mapbox/vector-tile";
import { RELAY } from "./config";
import CIRCLES from "../relay/tiles.js";
// Live position feeds. Every item carries the time of its own fix, and anything
// older than the feed's limit is dropped rather than shown as current.
const MINUTE = 60000;
async function get(url, options = {}) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(25000),
    ...options,
  });
  if (!r.ok) throw Error(new URL(url).host + " returned " + r.status);
  return r.json();
}
const fresh = (items, limit) => {
  const now = Date.now();
  return items.filter(
    (i) =>
      Number.isFinite(i.lat) &&
      Number.isFinite(i.lon) &&
      now - i.time < limit &&
      i.time - now < 5 * MINUTE,
  );
};

// The relay answers for one circle of sky per second. While the layer is on,
// this keeps asking, taking turns between the area in view and the whole world.
export const PLANE_LIFE = 5 * MINUTE;
const flying = new Map();
const circles = CIRCLES.map(([lat, lon, count], id) => ({
  id,
  lat,
  lon,
  count,
  at: 0,
}));
const RAD = Math.PI / 180;
let looking = null,
  planesWanted = 0,
  sweeping = null,
  planeError = null;
function nextCircle(turn) {
  const now = Date.now();
  let best,
    score = 8000;
  if (turn % 2 && looking)
    for (const c of circles) {
      const near =
        Math.sin(c.lat * RAD) * Math.sin(looking.lat * RAD) +
        Math.cos(c.lat * RAD) *
          Math.cos(looking.lat * RAD) *
          Math.cos((c.lon - looking.lon) * RAD);
      if (near > Math.cos(8 * RAD) && now - c.at > score)
        [score, best] = [now - c.at, c];
    }
  if (best) return best;
  score = 0;
  for (const c of circles) {
    const s = Math.min(now - c.at, 30 * MINUTE) * Math.sqrt(c.count + 0.05);
    if (s > score) [score, best] = [s, c];
  }
  return best;
}
async function sweep() {
  // Unvisited circles count as a minute old, so they never crowd out busy ones.
  for (const c of circles) c.at ||= Date.now() - MINUTE;
  let failures = 0;
  for (
    let turn = 0;
    Date.now() - planesWanted < 15000 && !document.hidden;
    turn++
  ) {
    const started = Date.now(),
      circle = nextCircle(turn),
      before = circle.at;
    let pause = 1100;
    circle.at = started;
    try {
      const r = await fetch(
        new URL(`${RELAY}/api/planes?tile=${circle.id}`, location.href),
        { signal: AbortSignal.timeout(15000) },
      );
      if (!r.ok) throw Error("the relay returned " + r.status);
      const { items } = await r.json(),
        sent = Date.now() - (Number(r.headers.get("Age")) || 0) * 1000;
      circle.count = items.length;
      for (const row of items) {
        const plane = aircraft(row, sent);
        if (!(flying.get(plane.id)?.time > plane.time))
          flying.set(plane.id, plane);
      }
      planeError = null;
      failures = 0;
    } catch (e) {
      circle.at = before;
      // One busy answer only means that other people are watching too. Waiting a
      // varying time keeps visitors from asking in step.
      if (++failures > 3) planeError = e;
      pause = 1500 + Math.random() * 1500 * failures;
      if (failures > 6) pause = 15000;
    }
    await new Promise((r) =>
      setTimeout(r, Math.max(50, started + pause - Date.now())),
    );
  }
}
const aircraft = (
  [
    id,
    callsign,
    model,
    registration,
    lat,
    lon,
    feet,
    knots,
    heading,
    climb,
    age,
  ],
  sent,
) => ({
  id,
  callsign,
  model,
  registration,
  lat,
  lon,
  feet,
  heading,
  climb,
  speed: knots * 0.514444,
  alt: ((feet || 0) * 0.3048) / 6371000,
  time: sent - age * 1000,
});
export async function planes(view) {
  if (!RELAY) throw Error("the relay is not set up yet");
  looking = view;
  planesWanted = Date.now();
  sweeping ??= sweep().finally(() => (sweeping = null));
  // Give the first answers a moment to arrive.
  for (let i = 0; i < 90 && !flying.size && !planeError; i++)
    await new Promise((r) => setTimeout(r, 200));
  for (const [id, p] of flying)
    if (Date.now() - p.time > PLANE_LIFE) flying.delete(id);
  if (!flying.size && planeError) throw planeError;
  return fresh([...flying.values()], PLANE_LIFE);
}

const ais = (
  id,
  lat,
  lon,
  sog,
  cog,
  heading,
  time,
  type,
  name,
  destination,
  draught,
) => ({
  id,
  lat,
  lon,
  time,
  type,
  name,
  destination,
  draught,
  // AIS: 102.3 kn, 360° and 511 mean "not available".
  knots: sog < 102 ? sog : null,
  speed: sog < 102 ? sog * 0.514444 : 0,
  heading:
    sog > 0.5 && cog < 360
      ? cog
      : heading < 360
        ? heading
        : cog < 360
          ? cog
          : 0,
});
// Worldwide ships come as map tiles from Open Waters, which browsers may read
// directly. The whole world reloads every two minutes, the area in view faster.
const TILES = "https://ais.openwaters.io/v1/vessels/";
const WORLD = 4;
const afloat = new Map(),
  empty = new Set();
let worldAt = 0,
  sweeps = 0;
async function shipTile(z, x, y) {
  const r = await fetch(
    `${TILES}tiles/${z}/${x}/${y}?kind=vessel&type=70-89&max_age=20m`,
    { signal: AbortSignal.timeout(25000) },
  );
  if (!r.ok) throw Error("openwaters.io returned " + r.status);
  const now = Date.now(),
    layer = new VectorTile(new PbfReader(await r.arrayBuffer())).layers.vessels;
  if (z === WORLD) empty[layer?.length ? "delete" : "add"](x + "/" + y);
  for (let i = 0; i < (layer?.length || 0); i++) {
    const f = layer.feature(i),
      p = f.properties,
      [lon, lat] = f.toGeoJSON(x, y, z).geometry.coordinates,
      time = now - p.age_s * 1000;
    if (afloat.get(p.mmsi)?.time > time) continue;
    afloat.set(p.mmsi, {
      ...ais(
        p.mmsi,
        lat,
        lon,
        p.sog ?? 102.3,
        p.cog ?? 360,
        p.heading ?? 511,
        time,
        p.type,
        p.name,
      ),
      heard: p.source,
    });
  }
}
async function shipTiles(jobs) {
  let failure;
  await Promise.all(
    Array.from({ length: 12 }, async () => {
      for (let job; !failure && (job = jobs.pop());)
        try {
          await shipTile(...job);
        } catch (e) {
          failure = e;
        }
    }),
  );
  if (failure) throw failure;
}
const grid = (z) =>
  Array.from({ length: 4 ** z }, (_, i) => [z, i % 2 ** z, i >> z]);
function around({ lat, lon, zoom }) {
  if (!(zoom > 2)) return [];
  const z = zoom > 8 ? 7 : zoom > 4 ? 6 : 5,
    n = 2 ** z,
    rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180,
    cx = Math.floor(((lon + 180) / 360) * n),
    cy = Math.floor(((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n);
  return Array.from({ length: 9 }, (_, i) => [
    z,
    (cx - 1 + (i % 3) + n) % n,
    cy - 1 + Math.floor(i / 3),
  ]).filter(([, , y]) => y >= 0 && y < n);
}
async function world(view) {
  let failure;
  const keep = (e) => (failure = e);
  // A coarse world first, so ships appear quickly.
  await shipTiles([...(afloat.size ? [] : grid(2)), ...around(view)]).catch(
    keep,
  );
  if (!failure && Date.now() - worldAt > 2 * MINUTE) {
    worldAt = Date.now();
    // Open ocean is mostly empty, so those tiles are asked for less often.
    const all = sweeps++ % 5 === 0;
    shipTiles(
      grid(WORLD).filter(([, x, y]) => all || !empty.has(x + "/" + y)),
    ).catch(() => (worldAt = Date.now() - MINUTE));
  }
  const items = fresh([...afloat.values()], 20 * MINUTE);
  for (const [id, i] of afloat)
    if (Date.now() - i.time > 20 * MINUTE) afloat.delete(id);
  if (failure && !items.length) throw failure;
  return items;
}
// The map tiles leave out the voyage, so it is looked up for one ship at a time.
export async function voyage(mmsi) {
  try {
    const { properties: p } = await get(TILES + mmsi);
    return {
      destination: p.destination,
      draught: p.draught,
      length: p.length,
      built: p.particulars?.year_built,
    };
  } catch {
    return null;
  }
}
let registry;
async function baltic() {
  const base = "https://meri.digitraffic.fi/api/ais/v1/";
  registry ??= get(base + "vessels").then(
    (list) => new Map(list.map((v) => [v.mmsi, v])),
  );
  registry.catch(() => (registry = null));
  const [names, d] = await Promise.all([
    registry,
    get(base + "locations?from=" + (Date.now() - 20 * MINUTE)),
  ]);
  return fresh(
    d.features
      .map(({ mmsi, geometry: { coordinates: c }, properties: p }) => {
        const v = names.get(mmsi) || {};
        return ais(
          mmsi,
          c[1],
          c[0],
          p.sog,
          p.cog,
          p.heading,
          p.timestampExternal,
          v.shipType,
          v.name,
          v.destination,
          v.draught / 10,
        );
      })
      // AIS types 70-79 are cargo ships, 80-89 tankers.
      .filter((i) => i.type >= 70 && i.type < 90),
    20 * MINUTE,
  );
}
let balticShips = { at: 0 };
export async function ships(view) {
  if (Date.now() - balticShips.at > MINUTE)
    balticShips = { at: Date.now(), result: baltic() };
  const [w, b] = await Promise.allSettled([world(view), balticShips.result]);
  if (w.status === "rejected" && b.status === "rejected") throw b.reason;
  const all = new Map();
  for (const part of [b, w])
    for (const i of part.value || [])
      if (!(all.get(i.id)?.time > i.time))
        // Keep details that only the other feed has.
        all.set(i.id, {
          ...i,
          destination: i.destination ?? all.get(i.id)?.destination,
          draught: i.draught ?? all.get(i.id)?.draught,
        });
  return {
    items: fresh([...all.values()], 20 * MINUTE),
    worldwide: w.status === "fulfilled",
  };
}

const COMPASS = {
  N: 0,
  NE: 45,
  E: 90,
  SE: 135,
  S: 180,
  SW: 225,
  W: 270,
  NW: 315,
};
async function amtraker() {
  const d = await get("https://api-v3.amtraker.com/v3/trains");
  return Object.values(d)
    .flat()
    .filter((t) => t.trainState === "Active")
    .map((t) => ({
      id: "us" + t.trainID,
      name: t.routeName + " " + t.trainNum,
      operator: t.provider || "Amtrak",
      from: t.origName,
      to: t.destName,
      lat: t.lat,
      lon: t.lon,
      heading: COMPASS[t.heading] ?? 0,
      kmh: t.velocity * 1.609344,
      time: Date.parse(t.lastValTS),
    }));
}
async function finland() {
  const d = await get(
    "https://rata.digitraffic.fi/api/v1/train-locations/latest/",
  );
  return d.map((t) => ({
    id: "fi" + t.trainNumber,
    name: "Train " + t.trainNumber,
    operator: "Finland",
    lat: t.location.coordinates[1],
    lon: t.location.coordinates[0],
    kmh: t.speed,
    time: Date.parse(t.timestamp),
  }));
}
export async function trains() {
  const parts = await Promise.allSettled([amtraker(), finland()]);
  const good = parts.filter((p) => p.status === "fulfilled");
  if (!good.length) throw parts[0].reason;
  return {
    source: ["Amtraker", "Fintraffic"]
      .filter((_, i) => parts[i].status === "fulfilled")
      .join(" + "),
    partial: good.length < 2,
    items: fresh(
      good.flatMap((p) => p.value),
      20 * MINUTE,
    ),
  };
}

// CelesTrak asks clients to reuse each file for two hours.
const GROUPS = {
  stations: "Space station",
  visual: "Bright satellite or rocket stage",
  weather: "Weather satellite",
};
// It also refuses repeat downloads, so each group keeps its own copy. Elements
// stay accurate to a few kilometres for a day or two.
export async function orbits() {
  const store = JSON.parse(localStorage.getItem("orbits") || "{}"),
    seen = new Map();
  let failure;
  for (const [group, kind] of Object.entries(GROUPS)) {
    if (!(Date.now() - store[group]?.at < 120 * MINUTE))
      try {
        store[group] = {
          list: await get(
            `https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=json`,
          ),
          at: Date.now(),
        };
      } catch (e) {
        failure = e;
      }
    for (const o of store[group]?.list || [])
      if (
        !seen.has(o.NORAD_CAT_ID) &&
        Date.now() - Date.parse(o.EPOCH + "Z") < 3 * 24 * 60 * MINUTE
      )
        seen.set(o.NORAD_CAT_ID, { ...o, kind });
  }
  try {
    localStorage.setItem("orbits", JSON.stringify(store));
  } catch {
    // Storage full or blocked: fetch again next time.
  }
  if (!seen.size) throw failure || Error("No current orbits");
  return { list: [...seen.values()] };
}

export async function storms() {
  const d = await get(
    "https://eonet.gsfc.nasa.gov/api/v3/events?category=severeStorms&status=open",
  );
  return d.events
    .map((e) => {
      const track = e.geometry.filter((g) => g.type === "Point"),
        last = track.at(-1);
      return (
        last && {
          name: e.title,
          lat: last.coordinates[1],
          lon: last.coordinates[0],
          time: Date.parse(last.date),
          wind: last.magnitudeValue,
          unit: last.magnitudeUnit,
          track: track.flatMap((g) => g.coordinates.slice(0, 2)),
        }
      );
    })
    .filter((s) => s && Date.now() - s.time < 36 * 60 * MINUTE);
}

// Usual airports for a callsign, from the community-kept VRS standing data.
const routes = new Map();
export async function route(callsign) {
  const code = /^[A-Z]{3}(?=\d)/.exec(callsign)?.[0];
  if (!code) return null;
  if (!routes.has(code))
    routes.set(
      code,
      fetch(
        `https://raw.githubusercontent.com/vradarserver/standing-data/main/routes/schema-01/${code[0]}/${code}-all.csv`,
      ).then(async (r) =>
        r.ok
          ? new Map(
              (await r.text())
                .split(/\r?\n/)
                .map((l) => l.split(","))
                .map((c) => [c[0], c[4]?.split("-")]),
            )
          : new Map(),
      ),
    );
  try {
    return (await routes.get(code)).get(callsign) || null;
  } catch {
    routes.delete(code);
    return null;
  }
}
